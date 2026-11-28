-- Who reads workflows, narrowed. Management read every version and every
-- case's run; a version the agent drafted from a case, and the runs of cases
-- they do not work on, are Guest Communication's (admins) only.
--
--   workflows          staff (the playbook's names, as rules)
--   workflow_versions  admin all; management the versions colleagues wrote
--   workflow_runs      admin all; management the runs of the cases its jobs serve

drop policy "staff reads" on workflow_versions;
drop policy "staff reads" on workflow_runs;

create policy "admin reads all, management reads written versions" on workflow_versions for select to authenticated using (
  (select private.is_admin())
  or ((select private.is_staff()) and source = 'written')
);

create policy "admin reads all, management reads its jobs' cases' runs" on workflow_runs for select to authenticated using (
  (select private.is_admin())
  or case_id in (select private.management_case_ids())
);
