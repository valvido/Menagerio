-- The Central Ops calendar (plan package 19, design COps-Calendar).
--
-- 1. Central Ops reads the extensions guests asked for that the agent could not
--    book ("Needs you" and the dashed "asked, not booked" bars). Central Ops
--    reads no cases or events (migration back_office_and_owner_roles), so it
--    gets them through public.central_ops_extension_asks(): per open case, the
--    last extension step when it was a refusal, with the date asked for and the
--    agent's internal summary. Nothing of the guest's own words.
--    Callable by central_ops and admin; anyone else gets no rows.
--
-- The date asked for is written by the agent's tool; one that is not a real
-- date (2026-02-30) is shown as no date rather than failing the whole call.

create function private.date_or_null(value text) returns date
language plpgsql immutable set search_path = '' as $$
begin
  return value::date;
exception when others then
  return null;
end
$$;
revoke execute on function private.date_or_null(text) from public, anon;

create function public.central_ops_extension_asks()
returns table (
  case_id        text,
  reservation_id text,
  until          date,
  summary        text,
  at             timestamptz
)
language sql stable security definer set search_path = '' as $$
  with latest as (
    select distinct on (e.case_id) e.case_id, e.kind, e.data, e.summary, e.occurred_at
    from public.events e
    where e.visibility = 'internal' and e.data ->> 'change' = 'extension'
      and e.kind in ('stay_change_offered', 'stay_change_booked', 'stay_change_refused')
    order by e.case_id, e.occurred_at desc, e.id desc
  )
  select c.id, c.reservation_resource_id,
         case when l.data ->> 'until' ~ '^\d{4}-\d{2}-\d{2}$' then private.date_or_null(l.data ->> 'until') end,
         l.summary, l.occurred_at
  from latest l
  join public.cases c on c.id = l.case_id
  where (select private.app_role()) in ('central_ops', 'admin')
    and l.kind = 'stay_change_refused'
    and coalesce(l.data ->> 'reason', '') not in ('not_the_guest', 'not_current', 'stay_over')
    and c.status <> 'resolved'
  order by l.occurred_at
$$;
revoke execute on function public.central_ops_extension_asks() from public, anon;
grant execute on function public.central_ops_extension_asks() to authenticated;
