-- Demo only: the Demo page's Reset gives a clean day without `npm run db:reset`.
--
-- private.reset_demo_day() returns Menagerio's own data to the seeded state:
-- cases, jobs and everything hanging off them, messages, events, handled
-- events, notifications, calls, workflow runs, the Playbook (rules with their times
-- used, learned rules, workflows and their versions), the simulated locks'
-- state in smart_locks, and what a stay change (late check-out, extension)
-- writes into Arbio's mirror: reservations' departure and extras, access codes'
-- end, departure cleanings' date. Arbio's other mirrored data and the sign-in
-- accounts stay as they are.
--
-- Guards, all three needed:
--   - only service_role may call it (the server; the web app never can);
--   - the caller sets menagerio.world = 'on' in its transaction, which the
--     server does only when it runs with WORLD=on (a demo or e2e, never production);
--   - the seed it returns to exists: supabase/seed_app.sql fills
--     private.demo_seed at the end of a local `db reset`. An online project
--     is never seeded, so there it refuses.
--
-- Events are append-only (events_append_only, events_no_truncate). Only this
-- function, owned by the table owner, switches the truncate guard off, inside
-- its own transaction, and on again before it returns.
--
-- The seed is kept as one JSON document per row, so a column added to a table
-- later neither breaks the seed nor shifts columns: a column the snapshot does
-- not have gets its default, a column dropped since is ignored.

create table private.demo_seed (
  table_name text not null check (table_name in ('rules', 'workflows', 'workflow_versions', 'smart_locks', 'reservations', 'access_codes', 'cleaning_and_repairs')),
  doc        jsonb not null
);
alter table private.demo_seed enable row level security;
revoke all on private.demo_seed from public, anon, authenticated, service_role;

/** Called by supabase/seed_app.sql, last: what reset_demo_day() puts back. */
create function private.take_demo_seed() returns void
language sql
set search_path = ''
as $$
  delete from private.demo_seed;
  insert into private.demo_seed select 'rules', to_jsonb(r) from public.rules r;
  insert into private.demo_seed select 'workflows', to_jsonb(w) from public.workflows w;
  insert into private.demo_seed select 'workflow_versions', to_jsonb(v) from public.workflow_versions v;
  insert into private.demo_seed select 'smart_locks', jsonb_build_object('resource_id', l.resource_id, 'status', l.status, 'battery_level', l.battery_level, 'doc', l.doc)
  from public.smart_locks l;
  -- What src/server/stay-changes writes when a guest stays longer or leaves later.
  insert into private.demo_seed select 'reservations', jsonb_build_object('resource_id', r.resource_id, 'departure_date', r.departure_date, 'doc', r.doc)
  from public.reservations r;
  insert into private.demo_seed select 'access_codes', jsonb_build_object('resource_id', a.resource_id, 'valid_until', a.valid_until, 'doc', a.doc)
  from public.access_codes a;
  insert into private.demo_seed select 'cleaning_and_repairs', jsonb_build_object('job_id', c.job_id, 'scheduled_date', c.scheduled_date, 'doc', c.doc)
  from public.cleaning_and_repairs c;
$$;
revoke execute on function private.take_demo_seed() from public, anon, authenticated, service_role;

/** Inserts the seed's rows of one table, with the columns the snapshot and the table have in common. */
create function private.restore_demo_rows(tbl text, drop_keys text[] default '{}') returns void
language plpgsql
set search_path = ''
as $$
declare
  cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
  from pg_attribute a
  where a.attrelid = ('public.' || quote_ident(tbl))::regclass and a.attnum > 0 and not a.attisdropped
    and a.attgenerated = '' and a.attidentity = ''
    and not (a.attname = any (drop_keys))
    and exists (select 1 from private.demo_seed s where s.table_name = tbl and s.doc ? a.attname);
  if cols is null then
    return;
  end if;
  execute format(
    'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_recordset(null::public.%1$I, (select jsonb_agg(doc) from private.demo_seed where table_name = %3$L))',
    tbl, cols, tbl);
end;
$$;
revoke execute on function private.restore_demo_rows(text, text[]) from public, anon, authenticated, service_role;

create function private.reset_demo_day() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('menagerio.world', true), '') <> 'on' then
    raise exception 'reset_demo_day is for the demo only: set menagerio.world = on (the server does when WORLD=on)';
  end if;
  if not exists (select 1 from private.demo_seed where table_name = 'rules') then
    raise exception 'reset_demo_day has no seed to return to: supabase/seed_app.sql never ran on this database';
  end if;

  -- Truncate, not delete: Realtime streams every deleted row to the open screens, and after a
  -- played day that many rows at once trip its rate limit (MessagePerSecondRateLimitReached), so
  -- it stops delivering changes for a while and screens stop updating after a write. Truncate is
  -- not streamed: screens show the clean day once reloaded. Event ids keep counting (no restart
  -- identity: the insights sync ships events by id). Workflows and their versions are emptied too:
  -- an agent's draft points at a case. They come back from the seed below.
  alter table public.events disable trigger events_no_truncate;
  truncate public.events, public.handled_events, public.notifications, public.messages,
           public.call_lines, public.calls, public.workflow_runs, public.workflow_versions, public.workflows,
           public.job_members, public.case_jobs, public.jobs, public.cases
  -- Cascade: a table added later that hangs off cases or jobs (offers) is emptied with them.
  cascade;
  alter table public.events enable trigger events_no_truncate;
  -- Case and job numbers start again at C-2040 and J-5120, as after a fresh seed.
  alter sequence public.case_number_seq restart;
  alter sequence public.job_number_seq restart;

  -- The Playbook: rules first, then the workflows that point at them, then their versions and which one is live.
  delete from public.rules;
  perform private.restore_demo_rows('rules');
  perform private.restore_demo_rows('workflows', array['live_version_id']);
  perform private.restore_demo_rows('workflow_versions');
  -- Linking the live version is not an edit: updated_at stays as seeded.
  alter table public.workflows disable trigger touch_updated_at;
  update public.workflows w set live_version_id = (s.doc ->> 'live_version_id')::uuid
  from private.demo_seed s
  where s.table_name = 'workflows' and (s.doc ->> 'id')::uuid = w.id and s.doc ->> 'live_version_id' is not null;
  alter table public.workflows enable trigger touch_updated_at;

  update public.smart_locks l
  set status = s.doc ->> 'status', battery_level = (s.doc ->> 'battery_level')::int, doc = s.doc -> 'doc'
  from private.demo_seed s
  where s.table_name = 'smart_locks' and s.doc ->> 'resource_id' = l.resource_id;

  -- Stay changes undone. Only the rows that changed are written, so Realtime is not flooded.
  update public.reservations r
  set departure_date = (s.doc ->> 'departure_date')::date, doc = s.doc -> 'doc'
  from private.demo_seed s
  where s.table_name = 'reservations' and s.doc ->> 'resource_id' = r.resource_id
    and (r.departure_date, r.doc) is distinct from ((s.doc ->> 'departure_date')::date, s.doc -> 'doc');
  update public.access_codes a
  set valid_until = (s.doc ->> 'valid_until')::timestamptz, doc = s.doc -> 'doc'
  from private.demo_seed s
  where s.table_name = 'access_codes' and s.doc ->> 'resource_id' = a.resource_id
    and (a.valid_until, a.doc) is distinct from ((s.doc ->> 'valid_until')::timestamptz, s.doc -> 'doc');
  update public.cleaning_and_repairs c
  set scheduled_date = (s.doc ->> 'scheduled_date')::date, doc = s.doc -> 'doc'
  from private.demo_seed s
  where s.table_name = 'cleaning_and_repairs' and (s.doc ->> 'job_id')::bigint = c.job_id
    and (c.scheduled_date, c.doc) is distinct from ((s.doc ->> 'scheduled_date')::date, s.doc -> 'doc');
end;
$$;

revoke execute on function private.reset_demo_day() from public, anon, authenticated;
grant execute on function private.reset_demo_day() to service_role;
