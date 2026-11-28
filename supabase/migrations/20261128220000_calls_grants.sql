-- Live assist's tables were created without grants (new tables give nothing by
-- default, see handled_events), so admins could not read them and Live assist
-- stayed empty. Admins read through row-level security; only our server writes.
grant select on calls, call_lines to authenticated;
grant select, insert, update, delete on calls, call_lines to service_role;
