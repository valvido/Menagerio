-- Package 11: the agent manages jobs. A job can be cancelled (with a reason),
-- next to done. Its own migration: Postgres cannot use a new enum value in the
-- transaction that adds it, and the next migration's constraint uses it.
alter type job_status add value if not exists 'cancelled';
