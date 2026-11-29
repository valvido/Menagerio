-- The emails the agent sends (package 31): to the cleaning partner, a
-- technician it books, or a back-office team. The fake sender delivers
-- nothing; the admin panel lists them so a colleague sees who was told what.
--
-- Admins read the email rows of notifications. Management does not: some go
-- to guests (payment links), and management never reads guest communication.
-- SMS rows (the on-call alerts, with phone numbers) stay server only, as
-- before. Nobody but the server writes.

grant select on notifications to authenticated;

create policy "admins read emails" on notifications for select to authenticated
  using (channel = 'email' and (select private.app_role()) = 'admin');

-- Live updates for the outbox.
alter publication supabase_realtime add table notifications;
