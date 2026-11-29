-- A call as a real call: when the colleague speaks the guest's language, the
-- two browsers talk directly (WebRTC), voice to voice, and the guest hears a
-- person. Otherwise the call stays relayed as before: the colleague's words
-- are translated and the guest hears them in the agent's voice.
--
--   voice_mode  direct: browser to browser, nothing is spoken by the agent.
--               relayed: transcribed, translated, spoken (the default, and every call before this).
--   room        where the two browsers meet to connect (a Realtime channel). A
--               random secret, set when the call is answered; admins read it
--               from the call, the guest only through GET /api/calls/mine.
alter table calls
  add column voice_mode text not null default 'relayed' check (voice_mode in ('direct', 'relayed')),
  add column room text unique check (room ~ '^[0-9a-f]{32}$');
