-- Live updates for the links between cases and jobs, and for the playbook.
--
-- The admin dashboard reads case_jobs (which jobs serve a case, which cases a
-- team's job serves) and rules (learned rules waiting for approval) live. They
-- were not in the Realtime publication, so a job handed to a team from a case,
-- or a rule another colleague approved, only showed after a reload.
-- Row-level security still decides who receives which row: admins all,
-- management the links of its jobs and the rules, guests nothing.
alter publication supabase_realtime add table case_jobs, rules;
