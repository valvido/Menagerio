-- Agent control (admin, design/screens/Agent-Control and Agent-Session):
-- Guest Communication supervises the agent live. They switch agents and tools
-- on and off, set a tool to ask first, pause or stop the agent on one case or
-- on all, approve what the agent holds for them, and undo what can be undone.
--
-- Writes go through the server like every write: each change is an event into
-- casework.handle (agent.switched, tool.set, agent.paused, action.approved…),
-- which enforces the settings below when the agent decides and acts. Admins
-- read these tables directly (row-level security + Realtime).

-- A case the agent no longer works on goes to a person with this reason ----------

alter type needs_you_reason add value if not exists 'agent_off';

-- Which agents are on ----------------------------------------------------------------
--
-- 'all' is the master switch (Pause all, the switch in the sidebar). The others
-- are the agents by what woke them: a guest writing in the chat, a guest
-- talking by voice, work on jobs (job updates, lock and partner reports, job
-- timers) and workflow runs. An agent that is off does not call the model:
-- the case goes to a person instead, so a guest is never left in silence.

create table agent_switches (
  agent         text primary key check (agent in ('all', 'guest_chat', 'voice', 'tickets', 'workflows')),
  is_on         boolean not null default true,
  changed_by_id text references people (id),
  changed_at    timestamptz not null default now()
);

insert into agent_switches (agent) values ('all'), ('guest_chat'), ('voice'), ('tickets'), ('workflows');

-- What each tool may do ----------------------------------------------------------------
--
-- A tool without a row is on, with no limit beyond its own rules.
--   on   the agent uses it
--   ask  the agent's call is held for a person to approve (agent_held_actions)
--   off  the tool is not offered to the model; a call to it is refused
-- max_per_stay: how often the agent may use it for one stay; a call over it is
-- refused on the case's timeline.

create type agent_tool_mode as enum ('on', 'ask', 'off');

create table agent_tools (
  tool          text primary key check (tool ~ '^[A-Za-z]{1,60}$'),
  mode          agent_tool_mode not null default 'on',
  max_per_stay  integer check (max_per_stay between 0 and 100),
  changed_by_id text references people (id),
  changed_at    timestamptz not null default now()
);

-- The agent on one case ----------------------------------------------------------------

alter table cases
  -- A colleague paused the agent on this case: it does not call the model here until resumed.
  add column agent_paused_at    timestamptz,
  add column agent_paused_by_id text references people (id),
  -- The agent level a colleague set for this case; null: the default (balanced).
  -- Careful also holds every message to the guest for approval.
  add column agent_level        agent_level,
  add constraint cases_agent_paused check ((agent_paused_at is null) = (agent_paused_by_id is null));

-- What the agent wants to do and holds for a person -----------------------------------
--
-- A call to a tool set to ask first, with the arguments the model proposed and
-- what the agent knew when it decided (the trigger, the guest's message, the
-- lock, the partners it was shown), so approving runs it as the agent would
-- have. Approved: it ran (maybe with changed arguments). Dismissed: a colleague
-- told the agent what to do instead, or stopped it.

create type held_action_status as enum ('held', 'approved', 'dismissed');

create table agent_held_actions (
  id            uuid primary key default gen_random_uuid(),
  case_id       text not null references cases (id),
  tool          text not null,
  args          jsonb not null,
  why           text not null,                 -- why it is held, for the colleague
  wake          jsonb not null,                -- server only: what the agent knew
  status        held_action_status not null default 'held',
  created_at    timestamptz not null default now(),
  decided_by_id text references people (id),
  decided_at    timestamptz,
  constraint agent_held_actions_decided check ((status = 'held') = (decided_at is null))
);
create index on agent_held_actions (case_id, created_at);
create index on agent_held_actions (created_at) where status = 'held';

-- Row-level security, grants, live updates --------------------------------------------

alter table agent_switches     enable row level security;
alter table agent_tools        enable row level security;
alter table agent_held_actions enable row level security;

create policy "admin reads" on agent_switches     for select to authenticated using ((select private.is_admin()));
create policy "admin reads" on agent_tools        for select to authenticated using ((select private.is_admin()));
create policy "admin reads" on agent_held_actions for select to authenticated using ((select private.is_admin()));

revoke all on agent_switches, agent_tools, agent_held_actions from anon, authenticated;
grant select on agent_switches, agent_tools, agent_held_actions to authenticated;
grant select, insert, update, delete on agent_switches, agent_tools, agent_held_actions to service_role;

alter publication supabase_realtime add table agent_switches, agent_tools, agent_held_actions;
