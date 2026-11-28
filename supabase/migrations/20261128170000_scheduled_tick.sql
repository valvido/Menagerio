-- The background pass on a schedule. On Vercel the server runs per request, so
-- nothing keeps the timers, the SMS dispatcher and the insights sync going
-- between requests. pg_cron calls GET /api/timers/tick every 30 seconds with
-- the CRON_SECRET, through pg_net.
--
-- Where to call and with what secret live in Vault, never in this file. Until
-- both are set the call is skipped, so the local database (where `npm run dev`
-- runs the loops itself) does nothing. To turn it on for a deployment, once:
--
--   select vault.create_secret('https://<deployment>/api/timers/tick', 'tick_url');
--   select vault.create_secret('<CRON_SECRET>', 'cron_secret');
--
-- Change one with vault.update_secret(id, new_value). See the runs in
-- cron.job_run_details and the answers in net._http_response.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function private.scheduled_tick() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  tick_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'tick_url');
  cron_secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  if tick_url is null or cron_secret is null then
    return;
  end if;
  perform net.http_get(
    url := tick_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || cron_secret),
    -- One pass sends SMS and may call the agent: give it longer than pg_net's 5 s default.
    timeout_milliseconds := 55000
  );
end;
$$;

revoke execute on function private.scheduled_tick() from public, anon, authenticated, service_role;

-- Re-running the migration keeps one schedule.
select cron.unschedule(jobid) from cron.job where jobname = 'menagerio-tick';
select cron.schedule('menagerio-tick', '30 seconds', 'select private.scheduled_tick()');
