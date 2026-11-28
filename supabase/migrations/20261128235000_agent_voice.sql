-- The agent's voice: how Erio sounds when it writes to guests and drafts for
-- colleagues (tone, length, what to leave out, punctuation). Guest
-- Communication writes it in the Playbook, in plain words, like a style guide.
--
-- Versioned: every save is a new row and nothing is overwritten, so the
-- Playbook can show who changed the voice when, and bring an older version
-- back by saving it again. The agent always reads the newest row.
--
-- Writes go through the server (src/server/playbook), which checks that the
-- colleague is Guest Communication.

create table agent_voices (
  id            uuid primary key default gen_random_uuid(),
  body          text not null check (char_length(btrim(body)) between 1 and 4000),
  -- The colleague who saved this version. Null: the version Arbio started with.
  written_by_id text references people (id),
  -- The version this one was edited from. Unique: two colleagues saving over
  -- the same version at once cannot both win; the second is told to reload.
  replaces_id   uuid unique references agent_voices (id),
  created_at    timestamptz not null default now()
);

create index agent_voices_newest on agent_voices (created_at desc);

comment on table agent_voices is
  'The agent''s voice, one row per saved version; the newest is the one the agent follows.';

alter table agent_voices enable row level security;
create policy "staff reads" on agent_voices for select to authenticated using ((select private.is_staff()));

revoke all on agent_voices from anon, authenticated;
grant select on agent_voices to authenticated;
grant select, insert on agent_voices to service_role; -- append-only
revoke update, delete, truncate on agent_voices from service_role;

alter publication supabase_realtime add table agent_voices;

insert into agent_voices (body) values (
'Sound like a calm, capable host texting a guest, not a call centre.

- Use the guest''s first name in the first message, then leave it out.
- Keep it short: two or three sentences. No bullet lists in chat.
- Say sorry once, in the first answer to a problem. After that, only news and next steps.
- Be direct about what happens next and when. No filler like "rest assured" or "we appreciate your patience".
- No emojis. No exclamation marks when the news is bad.'
);
