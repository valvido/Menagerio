-- A cancelled job says when and why (GLOSSARY: Job status). Like done, it is
-- closed: no timers, nobody works on it, its cases no longer wait for it.
alter table jobs
  add column cancelled_at  timestamptz,
  add column cancel_reason text check (cancel_reason is null or length(btrim(cancel_reason)) between 1 and 4000),
  add constraint jobs_cancelled check (
    (status = 'cancelled') = (cancelled_at is not null)
    and (cancelled_at is null) = (cancel_reason is null)
  );
