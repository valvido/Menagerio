-- Workflows: the playbook's runnable steps (package 12). A workflow has
-- versions: one draft an admin edits (or one the agent drafted, waiting for
-- approval) and published versions. New cases start the live version; a case
-- keeps the version it started with, so a published version never changes.
-- A workflow run is one execution for a case. The graph, trigger and limits
-- are JSON checked by src/domain/workflows (validate) before publishing.
--
-- Access as for rules: staff read, only our server writes (service_role).

create type workflow_status as enum ('draft', 'published', 'waiting_for_approval');
create type workflow_source as enum ('written', 'drafted_by_agent');
-- Which model and how much reasoning the agent uses; the server maps each to Gemini.
create type agent_level as enum ('fast', 'balanced', 'careful');
-- running: on a step, maybe waiting for an event or a time · stopped: a colleague took over or the case closed
create type workflow_run_status as enum ('running', 'resolved', 'handed_to_person', 'stopped');

create table workflows (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 1 and 120),
  rule_id         uuid references rules (id) on delete set null, -- the rule this workflow runs as
  live_version_id uuid,                                          -- the published version new cases start; null: off
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table workflow_versions (
  id                   uuid primary key default gen_random_uuid(),
  workflow_id          uuid not null references workflows (id) on delete cascade,
  number               integer not null check (number > 0),  -- v1, v2…
  status               workflow_status not null default 'draft',
  source               workflow_source not null default 'written',
  drafted_from_case_id text references cases (id) on delete set null, -- the case no workflow fit
  trigger              jsonb not null check (jsonb_typeof(trigger) = 'object'),           -- event, topic, condition
  graph                jsonb not null check (jsonb_typeof(graph) = 'object'),             -- start and steps
  level                agent_level not null default 'balanced',
  time_budget_seconds  integer not null default 30 check (time_budget_seconds between 1 and 600),
  limits               jsonb not null default '{}' check (jsonb_typeof(limits) = 'object'),
  note                 text,                                  -- what this version changed, in plain words
  created_by_id        text references people (id),           -- null: the agent
  published_by_id      text references people (id),
  published_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (workflow_id, number),
  unique (id, workflow_id), -- lets workflows and runs check a version belongs to its workflow
  constraint workflow_versions_published_at check ((status = 'published') = (published_at is not null)),
  constraint workflow_versions_published_by check (status = 'published' or published_by_id is null),
  constraint workflow_versions_only_agent_waits check (status <> 'waiting_for_approval' or source = 'drafted_by_agent')
);
-- At most one version in the making per workflow.
create unique index workflow_versions_one_draft on workflow_versions (workflow_id) where status <> 'published';

alter table workflows
  add constraint workflows_live_version foreign key (live_version_id, id) references workflow_versions (id, workflow_id);

create table workflow_runs (
  id              uuid primary key default gen_random_uuid(),
  case_id         text not null references cases (id) on delete cascade,
  workflow_id     uuid not null references workflows (id),
  version_id      uuid not null,
  status          workflow_run_status not null default 'running',
  current_step_id text,                                    -- the step it is on; null once it ended
  waiting_until   timestamptz,                             -- a wait step's deadline; the timer wakes the run
  steps           jsonb not null default '[]' check (jsonb_typeof(steps) = 'array'), -- [{stepId, outcome, at, summary}]
  started_at      timestamptz not null default now(),
  finished_at     timestamptz,
  updated_at      timestamptz not null default now(),
  foreign key (version_id, workflow_id) references workflow_versions (id, workflow_id),
  constraint workflow_runs_finished check ((status = 'running') = (finished_at is null)),
  constraint workflow_runs_current_step check (status = 'running' or (current_step_id is null and waiting_until is null))
);
-- One running workflow per case.
create unique index workflow_runs_one_running on workflow_runs (case_id) where status = 'running';
create index on workflow_runs (workflow_id, started_at desc);
create index on workflow_runs (waiting_until) where waiting_until is not null;

-- A published version is what running cases follow: its content never changes.
create function private.freeze_published_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status = 'published' and (
    new.status, new.trigger, new.graph, new.level, new.time_budget_seconds, new.limits, new.number, new.workflow_id
  ) is distinct from (
    old.status, old.trigger, old.graph, old.level, old.time_budget_seconds, old.limits, old.number, old.workflow_id
  ) then
    raise exception 'workflow version % is published and cannot change; edit a new draft', old.id
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger freeze_published before update on workflow_versions
  for each row execute function private.freeze_published_version();

-- Only a published version can be live.
create function private.check_live_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.live_version_id is not null and not exists (
    select 1 from public.workflow_versions v where v.id = new.live_version_id and v.status = 'published'
  ) then
    raise exception 'the live version of a workflow must be published' using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger check_live_version before insert or update of live_version_id on workflows
  for each row execute function private.check_live_version();

grant execute on function private.freeze_published_version(), private.check_live_version() to service_role;

create trigger touch_updated_at before update on workflows         for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on workflow_versions for each row execute function private.touch_updated_at();
create trigger touch_updated_at before update on workflow_runs     for each row execute function private.touch_updated_at();

-- Access ------------------------------------------------------------------------

alter table workflows         enable row level security;
alter table workflow_versions enable row level security;
alter table workflow_runs     enable row level security;

create policy "staff reads" on workflows         for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on workflow_versions for select to authenticated using ((select private.is_staff()));
create policy "staff reads" on workflow_runs     for select to authenticated using ((select private.is_staff()));

revoke all on workflows, workflow_versions, workflow_runs from anon, authenticated;
grant select on workflows, workflow_versions, workflow_runs to authenticated;
grant select, insert, update, delete on workflows, workflow_versions, workflow_runs to service_role;

-- Live updates for the Playbook screens: a draft the builder changed, a version
-- published, a run moving on. RLS decides who receives which row.
alter publication supabase_realtime add table workflows, workflow_versions, workflow_runs;
