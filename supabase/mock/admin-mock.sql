-- Mock cases and jobs, so the admin dashboard (Marek, Aylin, Lena, Priya) and
-- the management app are not empty when you click around. Load it after a
-- reset with `npm run db:mock`. Needs Arbio's data pack (data/) loaded.
--
-- Not part of `npm run db:reset` on purpose: supabase/tests/s01.test.sql and
-- the e2e tests count what each person can see, and these rows would change
-- the counts.
--
-- Stays clear of the demo:
--   * Only guests outside S01/S02 and the takeover test (not Anna, Camille,
--     Daniel or Sarah). Berlin gets little, so Jonas's Decisions and Sophie's
--     route stay as the S01/S02 story expects.
--   * Fixed ids below the sequences (cases C-1970.., jobs J-5100..), so new
--     cases still start at C-2040 and running this twice changes nothing.
--   * Dated before the snapshot (Sat 28 Nov 2026, 10:00 Berlin). No timer
--     fires on them during the demo day: open jobs are due on Sunday or later,
--     or already carry their "Overdue" event; untaken jobs are low or medium.

set search_path = public, extensions;

do $mock$
declare
  -- Reservations (guests not in the demo scenarios)
  r_henrik  text := 'rsv-c3c3c18f9dec'; -- Henrik Lund, Kanalblick Work and Stay, Berlin, 21 Nov – 3 Dec
  r_rhys    text := 'rsv-7cb7747f20b4'; -- Rhys Pendlebury, Hofgarten Penthouse, Vienna, 26 – 29 Nov
  r_chloe   text := 'rsv-3a2725a885d0'; -- Chloé Laurent, Stadtbahn Studio, Vienna, 25 – 29 Nov
  r_arjun   text := 'rsv-42e3c5922f83'; -- Arjun Mehta, Hofgarten Classic 3, Vienna, 23 – 30 Nov
  r_emma    text := 'rsv-a461f8854adb'; -- Emma Berger, Hofgarten Family 7, Vienna, arrives 28 Nov
  r_markus  text := 'rsv-20f03ee86992'; -- Markus Hoffmann, Hofgarten Family 7, Vienna, 25 – 28 Nov
  r_tobias  text := 'rsv-844fbcc19919'; -- Tobias Keller, Kanalblick Loft, Berlin, 24 – 28 Nov
  -- Units
  u_henrik  text := 'unt-467bd4d4d64f'; -- Kanalblick Work and Stay
  u_chloe   text := 'unt-cab3955b7c25'; -- Stadtbahn Studio
  u_family7 text := 'unt-7c8c5824772c'; -- Hofgarten Family 7
  -- Teams
  t_pm_de   text := '9b16942684b928b98f33f5f4'; -- Property Management Berlin
  t_pm_at   text := 'e309a2241b05cd22a6e76725'; -- Property Management Vienna
  t_sauber  text := 'fb7bdca5867c9faacdfdf684'; -- Sauber & Co Wien (cleaning partner)
  -- People
  p_marek   text := '17f8847be6bf83c9f64c669a';
  p_lena    text := '80204b2637f39f058f9823c3';
  p_jonas   text := '8f743b3dd2a2a18bd68c8663';
  p_kath    text := '0f4b0b0bd3d1d4ea1f71edbf';
  p_stefan  text := '01f71cca89fc6c9d72a79c46';
  -- Rules
  rule_wifi     uuid;
  rule_cleaning uuid;
begin
  if not exists (select 1 from reservations where resource_id = r_henrik) then
    raise exception 'Arbio''s data pack is not loaded: put it in data/ and run npm run db:reset first';
  end if;
  if exists (select 1 from cases where id = 'C-1970') then
    raise notice 'Mock data is already loaded; nothing to do';
    return;
  end if;

  select id into rule_wifi     from rules where title = 'Wifi down';
  select id into rule_cleaning from rules where title = 'Not clean on arrival';

  -- Cases -------------------------------------------------------------------

  insert into cases (id, reservation_resource_id, title, guest_title, status, urgency, rule_id,
                     needs_you_reason, handover_note, taken_over_by_id, taken_over_at,
                     guest_confirmed_at, resolved_at, created_at, updated_at) values
  -- Needs you: works from the flat, wifi down, asks for money back.
  ('C-1971', r_henrik, 'Wifi down in Kanalblick Work and Stay, guest works from the unit', 'Wifi',
   'needs_you', 'high', rule_wifi, 'rule',
   'Henrik works from the flat and stays until 3 Dec. Router restart did not help (no internet light). I opened a repair job for Property Management Berlin; Jonas plans to come by tomorrow at 10:00. Henrik now asks for a discount for two lost working days. A credit needs a person under "Wifi down".',
   null, null, null, null, '2026-11-28 09:12+01', '2026-11-28 09:31+01'),
  -- Needs you, overdue: noise at night, the agent is unsure what to offer.
  ('C-1972', r_rhys, 'Loud music from the flat above at night, Hofgarten Penthouse', 'Noise at night',
   'needs_you', 'high', null, 'agent_unsure',
   'Rhys says music from the flat above kept them awake until 3:00, the second night in a row. No playbook rule covers noise from neighbours. They ask whether they can move or get part of the stay back. Hofgarten Residenz has no free unit tonight (Family 7 gets a new guest today). Please decide what we offer; I have drafted an apology.',
   null, null, null, null, '2026-11-28 07:35+01', '2026-11-28 07:48+01'),
  -- Marek took it over: leaking dishwasher, a decision is pending for Vienna.
  ('C-1973', r_chloe, 'Dishwasher leaking in Stadtbahn Studio', 'Dishwasher',
   'in_progress', 'medium', null, null, null,
   p_marek, '2026-11-28 08:34+01', null, null, '2026-11-28 08:05+01', '2026-11-28 08:40+01'),
  -- The agent handles it: towels and a baby cot; the cleaning partner is late.
  ('C-1974', r_arjun, 'Extra towels and a baby cot for Hofgarten Classic 3', 'Towels and baby cot',
   'in_progress', 'low', null, null, null,
   null, null, null, null, '2026-11-28 08:52+01', '2026-11-28 09:30+01'),
  -- Waiting on the guest: early luggage drop, the agent asked for the arrival time.
  ('C-1975', r_emma, 'Early luggage drop before check-in, Hofgarten Family 7', 'Early arrival',
   'waiting_on_guest', 'medium', null, null, null,
   null, null, null, null, '2026-11-28 09:20+01', '2026-11-28 09:36+01'),
  -- Lena took it over and is still on it.
  ('C-1976', r_tobias, 'Luggage storage after check-out, Kanalblick Loft', 'Luggage after check-out',
   'in_progress', 'low', null, null, null,
   p_lena, '2026-11-28 09:05+01', null, null, '2026-11-28 08:41+01', '2026-11-28 09:08+01'),
  -- Resolved: not clean on arrival (Wednesday).
  ('C-1977', r_markus, 'Not clean on arrival, Hofgarten Family 7', 'Cleaning',
   'resolved', 'high', rule_cleaning, null, null,
   null, null, '2026-11-25 18:32+01', '2026-11-25 18:32+01', '2026-11-25 16:10+01', '2026-11-25 18:32+01'),
  -- Resolved: coffee machine (yesterday).
  ('C-1970', r_henrik, 'Coffee machine does not heat, Kanalblick Work and Stay', 'Coffee machine',
   'resolved', 'low', null, null, null,
   null, null, '2026-11-27 15:05+01', '2026-11-27 15:05+01', '2026-11-27 08:15+01', '2026-11-27 15:05+01');

  -- Jobs --------------------------------------------------------------------

  -- Wifi repair, Berlin: Jonas holds it and goes tomorrow.
  insert into jobs (id, kind, title, details, scope, unit_resource_id, handed_to_id, held_by_id,
                    urgency, due_at, planned_for, status, stage, created_at, updated_at)
  values ('J-5101', 'repair', 'Wifi down · Kanalblick Work and Stay',
          'Router shows no internet light after a restart. Guest works from the unit until 3 Dec. Check the line and the router; bring a spare router.',
          'unit', u_henrik, t_pm_de, p_jonas,
          'high', '2026-11-29 12:00+01', '2026-11-29 10:00+01', 'in_progress', 'accepted',
          '2026-11-28 09:18+01', '2026-11-28 09:26+01');

  -- Dishwasher, Vienna: waits for Katharina to pick the plumber's time.
  insert into jobs (id, kind, title, details, scope, unit_resource_id, handed_to_id, held_by_id,
                    urgency, due_at, status, waiting_for, stage, decision_options, created_at, updated_at)
  values ('J-5102', 'repair', 'Dishwasher leaking · Stadtbahn Studio',
          'Water under the dishwasher after every run. Guest turned the water tap under the sink off. Installateur Wagner offered two times.',
          'unit', u_chloe, t_pm_at, p_kath,
          'medium', '2026-11-29 18:00+01', 'waiting', 'decision', 'accepted',
          $j$[{"id": "today", "label": "Wagner today 15:00, weekend surcharge", "cost_eur": 140, "when": "2026-11-28T15:00:00+01:00", "needs_owner_consent": false},
              {"id": "monday", "label": "Wagner Monday 09:00", "cost_eur": 85, "when": "2026-11-30T09:00:00+01:00", "needs_owner_consent": false}]$j$::jsonb,
          '2026-11-28 08:12+01', '2026-11-28 08:58+01');

  -- Towels and cot, Vienna: the cleaning partner has not come yet (overdue).
  insert into jobs (id, kind, title, details, scope, reservation_resource_id, handed_to_id,
                    urgency, due_at, status, created_at, updated_at)
  values ('J-5103', 'bring_item', 'Bring 4 towels and a baby cot · Hofgarten Classic 3',
          'Guest travels with a 1-year-old. Cot from the Hofgarten storage room, code at the cleaning partner.',
          'reservation', r_arjun, t_sauber,
          'low', '2026-11-28 09:30+01', 'to_do', '2026-11-28 08:55+01', '2026-11-28 08:55+01');

  -- Turnover cleaning, Vienna: Markus leaves today, Emma arrives today.
  insert into jobs (id, kind, title, details, scope, unit_resource_id, handed_to_id,
                    urgency, due_at, status, created_at, updated_at)
  values ('J-5104', 'cleaning', 'Turnover cleaning · Hofgarten Family 7',
          'Markus Hoffmann leaves at 11:00, Emma Berger arrives today. Last time the unit was not clean on arrival: check the bathroom and the kitchen.',
          'unit', u_family7, t_sauber,
          'medium', '2026-11-29 08:00+01', 'to_do', '2026-11-28 09:24+01', '2026-11-28 09:24+01');

  -- Done: the urgent cleaning on Wednesday.
  insert into jobs (id, kind, title, details, scope, reservation_resource_id, handed_to_id, held_by_id,
                    urgency, due_at, status, stage, outcome, report, reported_at, created_at, updated_at)
  values ('J-5105', 'cleaning', 'Urgent clean on arrival · Hofgarten Family 7',
          'Used towels in the bathroom, crumbs in the kitchen. Photos from the guest in the chat.',
          'reservation', r_markus, t_pm_at, p_stefan,
          'urgent', '2026-11-25 17:10+01', 'done', 'done', 'fixed_on_site',
          'Sauber & Co cleaned bathroom and kitchen, fresh towels. Guest happy. Reminded the partner about the checklist.',
          '2026-11-25 18:05+01', '2026-11-25 16:14+01', '2026-11-25 18:05+01');

  -- Done: coffee machine descaled yesterday.
  insert into jobs (id, kind, title, scope, unit_resource_id, handed_to_id, held_by_id,
                    urgency, due_at, status, stage, outcome, report, reported_at, created_at, updated_at)
  values ('J-5100', 'repair', 'Coffee machine does not heat · Kanalblick Work and Stay',
          'unit', u_henrik, t_pm_de, p_jonas,
          'low', '2026-11-28 08:15+01', 'done', 'done', 'fixed_on_site',
          'Descaled the machine, works again. Left descaler in the cupboard.',
          '2026-11-27 14:40+01', '2026-11-27 08:20+01', '2026-11-27 14:40+01');

  insert into case_jobs (case_id, job_id, created_at) values
    ('C-1971', 'J-5101', '2026-11-28 09:18+01'),
    ('C-1973', 'J-5102', '2026-11-28 08:12+01'),
    ('C-1974', 'J-5103', '2026-11-28 08:55+01'),
    ('C-1975', 'J-5104', '2026-11-28 09:24+01'),
    ('C-1977', 'J-5105', '2026-11-25 16:14+01'),
    ('C-1970', 'J-5100', '2026-11-27 08:20+01');

  -- Conversations -----------------------------------------------------------

  insert into messages (reservation_resource_id, case_id, author_kind, author_person_id, author_name,
                        visibility, body, draft_status, created_at) values
  -- Henrik, coffee machine (yesterday)
  (r_henrik, 'C-1970', 'guest', null, null, 'guest', 'Hi, the coffee machine turns on but the water stays cold.', null, '2026-11-27 08:15+01'),
  (r_henrik, 'C-1970', 'agent', null, null, 'guest', 'Sorry about that, Henrik. A colleague from our Berlin team will look at it today. Until then there is a kettle and a French press in the cupboard above the sink.', null, '2026-11-27 08:16+01'),
  (r_henrik, 'C-1970', 'agent', null, null, 'guest', 'Our colleague descaled the machine and it heats again. Does it work for you?', null, '2026-11-27 14:42+01'),
  (r_henrik, 'C-1970', 'guest', null, null, 'guest', 'Yes, works perfectly, thanks!', null, '2026-11-27 15:05+01'),
  -- Henrik, wifi
  (r_henrik, 'C-1971', 'guest', null, null, 'guest', 'The wifi is down since this morning. I have calls all day, this is a problem.', null, '2026-11-28 09:12+01'),
  (r_henrik, 'C-1971', 'agent', null, null, 'guest', 'Sorry, Henrik. Please unplug the router in the hallway cupboard for 30 seconds, plug it back in and wait until the lights are steady. Does the internet light come on?', null, '2026-11-28 09:13+01'),
  (r_henrik, 'C-1971', 'guest', null, null, 'guest', 'Did that twice. Power light is on, internet light stays off.', null, '2026-11-28 09:17+01'),
  (r_henrik, 'C-1971', 'agent', null, null, 'guest', 'Thank you for trying. I have asked our Berlin team to fix it; a colleague comes tomorrow at 10:00. Until then the coworking space at Kanalblick''s ground floor has free wifi for guests, password KANAL-GUEST.', null, '2026-11-28 09:19+01'),
  (r_henrik, 'C-1971', 'guest', null, null, 'guest', 'Tomorrow? I lose two working days. I expect a discount for this.', null, '2026-11-28 09:30+01'),
  (r_henrik, 'C-1971', 'agent', null, null, 'internal', 'I understand, Henrik, losing two working days is a real problem. A colleague will look at a credit for the days without wifi and come back to you within the hour. The repair stays booked for tomorrow at 10:00.', 'open', '2026-11-28 09:31+01'),
  -- Rhys, noise
  (r_rhys, 'C-1972', 'guest', null, null, 'guest', 'Second night with loud music from upstairs until 3am. We barely slept. Can we move or get something back?', null, '2026-11-28 07:35+01'),
  (r_rhys, 'C-1972', 'agent', null, null, 'guest', 'I am sorry you had another bad night, Rhys. I am passing this to a colleague who can decide what we can offer. You will hear from us this morning.', null, '2026-11-28 07:37+01'),
  (r_rhys, 'C-1972', 'agent', null, null, 'internal', 'Dear Rhys, I am very sorry about the two nights of noise. We have spoken to the building management, who will contact the neighbours today. As an apology we would like to offer you a credit of 60 EUR on this stay. Would that be all right for you?', 'open', '2026-11-28 07:48+01'),
  -- Chloé, dishwasher (Marek took over)
  (r_chloe, 'C-1973', 'guest', null, null, 'guest', 'Bonjour, the dishwasher leaks water on the floor every time I use it.', null, '2026-11-28 08:05+01'),
  (r_chloe, 'C-1973', 'agent', null, null, 'guest', 'Sorry, Chloé. Please turn off the small tap under the sink and do not use the dishwasher for now. Is the water only on the floor, or also in the cupboard below?', null, '2026-11-28 08:06+01'),
  (r_chloe, 'C-1973', 'guest', null, null, 'guest', 'Tap is off. A bit in the cupboard too. Can someone come today? I leave tomorrow morning.', null, '2026-11-28 08:30+01'),
  (r_chloe, 'C-1973', 'colleague', p_marek, 'Marek', 'guest', 'Hi Chloé, Marek from Arbio here. Thanks for turning the tap off, that is exactly right. I am checking with our Vienna team whether the plumber can come today and will let you know before noon.', null, '2026-11-28 08:40+01'),
  -- Arjun, towels and cot
  (r_arjun, 'C-1974', 'guest', null, null, 'guest', 'Hello, could we get some extra towels? And do you have a baby cot? Our son is 1.', null, '2026-11-28 08:52+01'),
  (r_arjun, 'C-1974', 'agent', null, null, 'guest', 'Of course, Arjun. Our cleaning partner brings 4 towels and a baby cot this morning. I will tell you when they are on the way.', null, '2026-11-28 08:53+01'),
  (r_arjun, 'C-1974', 'guest', null, null, 'guest', 'Any news? Nobody came yet.', null, '2026-11-28 09:30+01'),
  -- Emma, early arrival
  (r_emma, 'C-1975', 'guest', null, null, 'guest', 'Hi! We land in Vienna at 9:40. Can we drop our bags at the flat before check-in?', null, '2026-11-28 09:20+01'),
  (r_emma, 'C-1975', 'agent', null, null, 'guest', 'Welcome, Emma! The flat is cleaned after the previous guest leaves at 11:00. Around what time would you be at the door? Then I can tell you whether a bag drop works.', null, '2026-11-28 09:36+01'),
  -- Tobias, luggage (Lena took over)
  (r_tobias, 'C-1976', 'guest', null, null, 'guest', 'We check out today at 11 but our train is at 19:00. Can we leave our luggage somewhere?', null, '2026-11-28 08:41+01'),
  (r_tobias, 'C-1976', 'agent', null, null, 'guest', 'Kanalblick has no luggage room, sorry. Berlin Hauptbahnhof has lockers. I asked a colleague whether we can do something better for you.', null, '2026-11-28 08:42+01'),
  (r_tobias, 'C-1976', 'colleague', p_lena, 'Lena', 'guest', 'Hi Tobias, Lena here. The next guest only arrives tomorrow, so you can keep your bags in the flat until 17:00. Just pull the door shut when you leave.', null, '2026-11-28 09:08+01'),
  -- Markus, not clean (Wednesday)
  (r_markus, 'C-1977', 'guest', null, null, 'guest', 'We just arrived and the flat is not clean. Used towels in the bathroom, crumbs everywhere in the kitchen.', null, '2026-11-25 16:10+01'),
  (r_markus, 'C-1977', 'agent', null, null, 'guest', 'I am very sorry, Markus. Could you send a few photos? I am sending our cleaning partner right away.', null, '2026-11-25 16:11+01'),
  (r_markus, 'C-1977', 'agent', null, null, 'guest', 'The cleaner arrives at 16:45 and needs about an hour. You can leave your luggage inside; Café Hofgarten around the corner is open until 19:00.', null, '2026-11-25 16:20+01'),
  (r_markus, 'C-1977', 'agent', null, null, 'guest', 'The flat is clean now. Is everything all right?', null, '2026-11-25 18:06+01'),
  (r_markus, 'C-1977', 'guest', null, null, 'guest', 'Yes, all good now. Thank you.', null, '2026-11-25 18:32+01');

  -- Timelines ---------------------------------------------------------------

  insert into events (case_id, job_id, kind, summary, why, actor_kind, actor_person_id, rule_id,
                      visibility, guest_line, data, occurred_at) values
  -- C-1970 coffee machine
  ('C-1970', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-27 08:15+01'),
  ('C-1970', null, 'case_opened', 'Opened: Coffee machine does not heat', null, 'agent', null, null, 'internal', null, '{}', '2026-11-27 08:15+01'),
  (null, 'J-5100', 'job_opened', 'Opened: Coffee machine does not heat · Kanalblick Work and Stay', null, 'agent', null, null, 'internal', null, '{"urgency": "low", "caseIds": ["C-1970"]}', '2026-11-27 08:20+01'),
  ('C-1970', 'J-5100', 'job_opened', 'We are arranging a repair.', null, 'agent', null, null, 'guest', 'We are arranging a repair.', '{}', '2026-11-27 08:20+01'),
  (null, 'J-5100', 'report', 'Report: fixed on site', null, 'colleague', p_jonas, null, 'internal', null, '{}', '2026-11-27 14:40+01'),
  ('C-1970', null, 'guest_confirmed', 'The guest confirmed the fix works', null, 'guest', null, null, 'internal', null, '{}', '2026-11-27 15:05+01'),
  ('C-1970', null, 'case_resolved', 'Your request is closed.', null, 'system', null, null, 'guest', 'Your request is closed.', '{}', '2026-11-27 15:05+01'),
  -- C-1971 wifi
  ('C-1971', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 09:12+01'),
  ('C-1971', null, 'case_opened', 'Opened: Wifi down in Kanalblick Work and Stay', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 09:12+01'),
  ('C-1971', null, 'rule_followed', 'Following "Wifi down"', null, 'agent', null, rule_wifi, 'internal', null, '{}', '2026-11-28 09:13+01'),
  (null, 'J-5101', 'job_opened', 'Opened: Wifi down · Kanalblick Work and Stay', null, 'agent', null, null, 'internal', null, '{"urgency": "high", "caseIds": ["C-1971"]}', '2026-11-28 09:18+01'),
  ('C-1971', 'J-5101', 'job_opened', 'We are arranging a repair.', null, 'agent', null, null, 'guest', 'We are arranging a repair.', '{}', '2026-11-28 09:18+01'),
  (null, 'J-5101', 'stage', 'Jonas took the job, plans tomorrow 10:00', null, 'colleague', p_jonas, null, 'internal', null, '{}', '2026-11-28 09:26+01'),
  ('C-1971', null, 'needs_you', 'Handed to a person', 'The guest asks for a discount; a credit needs a person under "Wifi down".', 'agent', null, null, 'internal', null, '{"reason": "rule"}', '2026-11-28 09:31+01'),
  -- C-1972 noise
  ('C-1972', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 07:35+01'),
  ('C-1972', null, 'case_opened', 'Opened: Loud music from the flat above at night', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 07:35+01'),
  ('C-1972', null, 'needs_you', 'Handed to a person', 'No rule covers noise from neighbours; the guest asks for a move or money back.', 'agent', null, null, 'internal', null, '{"reason": "agent_unsure"}', '2026-11-28 07:37+01'),
  -- C-1973 dishwasher
  ('C-1973', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 08:05+01'),
  ('C-1973', null, 'case_opened', 'Opened: Dishwasher leaking in Stadtbahn Studio', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 08:05+01'),
  (null, 'J-5102', 'job_opened', 'Opened: Dishwasher leaking · Stadtbahn Studio', null, 'agent', null, null, 'internal', null, '{"urgency": "medium", "caseIds": ["C-1973"]}', '2026-11-28 08:12+01'),
  ('C-1973', 'J-5102', 'job_opened', 'We are arranging a repair.', null, 'agent', null, null, 'guest', 'We are arranging a repair.', '{}', '2026-11-28 08:12+01'),
  ('C-1973', null, 'taken_over', 'Marek took over from the agent', null, 'colleague', p_marek, null, 'internal', null, '{}', '2026-11-28 08:34+01'),
  (null, 'J-5102', 'partner_reported', 'Installateur Wagner offered today 15:00 or Monday 09:00', null, 'colleague', p_kath, null, 'internal', null, '{}', '2026-11-28 08:58+01'),
  -- C-1974 towels and cot
  ('C-1974', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 08:52+01'),
  ('C-1974', null, 'case_opened', 'Opened: Extra towels and a baby cot', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 08:52+01'),
  (null, 'J-5103', 'job_opened', 'Opened: Bring 4 towels and a baby cot · Hofgarten Classic 3', null, 'agent', null, null, 'internal', null, '{"urgency": "low", "caseIds": ["C-1974"]}', '2026-11-28 08:55+01'),
  ('C-1974', 'J-5103', 'job_opened', 'We are arranging to bring it to you.', null, 'agent', null, null, 'guest', 'We are arranging to bring it to you.', '{}', '2026-11-28 08:55+01'),
  (null, 'J-5103', 'job_overdue', 'Overdue', null, 'system', null, null, 'internal', null, '{}', '2026-11-28 09:30+01'),
  -- C-1975 early arrival
  ('C-1975', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 09:20+01'),
  ('C-1975', null, 'case_opened', 'Opened: Early luggage drop before check-in', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 09:20+01'),
  (null, 'J-5104', 'job_opened', 'Opened: Turnover cleaning · Hofgarten Family 7', null, 'agent', null, null, 'internal', null, '{"urgency": "medium", "caseIds": ["C-1975"], "tellGuest": false}', '2026-11-28 09:24+01'),
  -- C-1976 luggage
  ('C-1976', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-28 08:41+01'),
  ('C-1976', null, 'case_opened', 'Opened: Luggage storage after check-out', null, 'agent', null, null, 'internal', null, '{}', '2026-11-28 08:41+01'),
  ('C-1976', null, 'taken_over', 'Lena took over from the agent', null, 'colleague', p_lena, null, 'internal', null, '{}', '2026-11-28 09:05+01'),
  -- C-1977 not clean on arrival
  ('C-1977', null, 'case_opened', 'We got your request.', null, 'agent', null, null, 'guest', 'We got your request.', '{}', '2026-11-25 16:10+01'),
  ('C-1977', null, 'case_opened', 'Opened: Not clean on arrival', null, 'agent', null, null, 'internal', null, '{}', '2026-11-25 16:10+01'),
  ('C-1977', null, 'rule_followed', 'Following "Not clean on arrival"', null, 'agent', null, rule_cleaning, 'internal', null, '{}', '2026-11-25 16:11+01'),
  (null, 'J-5105', 'job_opened', 'Opened: Urgent clean on arrival · Hofgarten Family 7', null, 'agent', null, null, 'internal', null, '{"urgency": "urgent", "caseIds": ["C-1977"]}', '2026-11-25 16:14+01'),
  ('C-1977', 'J-5105', 'job_opened', 'We are arranging a cleaning.', null, 'agent', null, null, 'guest', 'We are arranging a cleaning.', '{}', '2026-11-25 16:14+01'),
  (null, 'J-5105', 'report', 'Report: fixed on site', null, 'colleague', p_stefan, null, 'internal', null, '{}', '2026-11-25 18:05+01'),
  ('C-1977', null, 'guest_confirmed', 'The guest confirmed the fix works', null, 'guest', null, null, 'internal', null, '{}', '2026-11-25 18:32+01'),
  ('C-1977', null, 'case_resolved', 'Your request is closed.', null, 'system', null, null, 'guest', 'Your request is closed.', '{}', '2026-11-25 18:32+01');

  update rules set times_used = times_used + 1 where id in (rule_wifi, rule_cleaning);
  raise notice 'Mock data loaded: 8 cases (C-1970..C-1977), 6 jobs (J-5100..J-5105)';
end
$mock$;

-- Guest Experience desk: compensation requests waiting for a decision and
-- decided ones, the refunds they sent to FinOps, and so the review windows of
-- those guests. On the mock cases above; fixed ids, so running this twice
-- changes nothing. Loaded with the rest by `npm run db:mock`.
do $gx$
declare
  p_priya text := '326e4d325e96b1ed479694dd'; -- Priya Menon, Guest Experience
  p_marek text := '17f8847be6bf83c9f64c669a'; -- Marek Nowak, Guest Communication
begin
  if not exists (select 1 from cases where id = 'C-1971') then
    raise notice 'Load the mock cases first; Guest Experience desk data skipped';
    return;
  end if;
  if exists (select 1 from compensation_requests where id = '7b1e0000-0000-4000-8000-000000001971') then
    raise notice 'Guest Experience desk data is already loaded; nothing to do';
    return;
  end if;

  -- Refunds for FinOps: Rhys's night back (open), and an older one already paid.
  insert into money_items (id, kind, status, reservation_resource_id, amount_eur, reason, case_id, requested_by_id, source_key, created_at, done_at, done_by_id, done_note) values
  ('M-9001', 'refund', 'open', 'rsv-7cb7747f20b4', 219.00, '1 night back, loud music from the flat above', 'C-1972', p_priya, 'refund:mock-C-1972', '2026-11-29 09:40+01', null, null, null),
  ('M-9002', 'refund', 'done', 'rsv-c3c3c18f9dec', 30.00, 'Coffee machine not heating for a day', 'C-1970', p_priya, 'refund:mock-C-1970', '2026-11-27 15:10+01', '2026-11-28 10:20+01', p_priya, 'Paid back to the card');

  insert into compensation_requests (id, case_id, reservation_resource_id, reason, asks, asked_percent, asked_eur, problem, core_function, nights_affected,
                                     fixed_at, our_miss, asked_by_kind, asked_by_id, status, option_id, kind, amount_eur, message, money_item_id,
                                     decided_by_id, decided_at, created_at) values
  -- Waiting for a decision
  ('7b1e0000-0000-4000-8000-000000001971', 'C-1971', 'rsv-c3c3c18f9dec', 'asks_back', 'A discount for two working days without wifi', null, 120.00,
   'No wifi, guest works from the flat', false, 2, null, 'Router replaced on 15 Nov and failed again', 'agent', null,
   'waiting', null, null, null, null, null, null, null, '2026-11-28 09:35+01'),
  ('7b1e0000-0000-4000-8000-000000001974', 'C-1974', 'rsv-42e3c5922f83', 'promise_not_kept', 'Something for the wait', null, null,
   'Baby cot promised, not brought', false, 1, null, 'The cleaning partner did not take the job', 'colleague', p_marek,
   'waiting', null, null, null, null, null, null, null, '2026-11-28 18:10+01'),
  ('7b1e0000-0000-4000-8000-000000001973', 'C-1973', 'rsv-3a2725a885d0', 'after_fix', '20% back', 20.00, null,
   'Dishwasher leaking, no dishwasher', false, 2, '2026-11-28 15:00+01', null, 'agent', null,
   'waiting', null, null, null, null, null, null, null, '2026-11-28 15:30+01'),
  -- Decided
  ('7b1e0000-0000-4000-8000-000000001972', 'C-1972', 'rsv-7cb7747f20b4', 'asks_back', 'A night back', null, 219.00,
   'Loud music at night, two nights', false, 2, '2026-11-28 23:00+01', 'Neighbour was told after the first night only', 'agent', null,
   'decided', 'nights', 'refund', 219.00, 'We are sorry about the two loud nights, Rhys. We refund one night, 219 €, to your card within 5 days.', 'M-9001',
   p_priya, '2026-11-29 09:40+01', '2026-11-29 08:15+01'),
  ('7b1e0000-0000-4000-8000-000000001977', 'C-1977', 'rsv-20f03ee86992', 'after_fix', 'Something for the unclean arrival', null, null,
   'Not clean on arrival', false, 1, '2026-11-25 18:05+01', 'Turnover cleaning was not checked', 'agent', null,
   'decided', 'voucher', 'voucher', 75.00, 'Sorry the flat was not ready when you arrived, Markus. Here is a 75 € voucher for your next stay with us.', null,
   p_priya, '2026-11-26 10:15+01', '2026-11-25 19:00+01');

  raise notice 'Guest Experience desk data loaded: 5 compensation requests (3 waiting), 2 refunds (M-9001, M-9002)';
end
$gx$;

-- Emails to outside partners ------------------------------------------------
-- What the agent emailed the cleaning partners and technicians about the mock
-- cases, for the admin's Emails tab (notifications, channel 'email') and the
-- case timelines (email_sent). A block of its own, so it also loads on a
-- database that already has the mock cases. Fixed ids: running it twice
-- changes nothing.

do $emails$
declare
  t_sauber     text := 'fb7bdca5867c9faacdfdf684'; -- Sauber & Co Wien
  t_cleancrew  text := '2aec7d45f8cb75e49400c780'; -- CleanCrew Berlin
  p_wagner     text := '7e44e81f4cea178f780ffa7e'; -- Installateur Wagner
  p_kowalczyk  text := 'b70fe5232d0d2703da973a5d'; -- Haustechnik Kowalczyk
  p_elektro    text := 'dd54e7d341657b56b714fe19'; -- ElektroBlitz Berlin
begin
  if not exists (select 1 from cases where id = 'C-1970') then
    raise exception 'The mock cases are not loaded: run the block above first';
  end if;
  if exists (select 1 from notifications where id = 'e0000000-0000-4000-8000-000000000001') then
    raise notice 'Mock emails are already loaded; nothing to do';
    return;
  end if;

  create temp table mock_emails (
    id uuid, to_person_id text, to_name text, to_address text, case_id text, job_id text,
    subject text, body text, status notification_status, attempts int, last_error text, at timestamptz
  ) on commit drop;

  insert into mock_emails values
  -- C-1977: not clean on arrival, Hofgarten Family 7 (Wednesday)
  ('e0000000-0000-4000-8000-000000000001', t_sauber, 'Sauber & Co Wien', 'team@sauberundco.example', 'C-1977', 'J-5105',
   'Urgent: unit not clean on arrival · Hofgarten Family 7',
   E'Hello Sauber & Co team,\n\nour guest Markus Hoffmann just arrived at Hofgarten Family 7 and the unit was not cleaned after the previous stay: used towels in the bathroom and crumbs all over the kitchen. The guest sent photos.\n\nPlease send someone right away. The guest is waiting and can leave their luggage inside.\n\nPlease bring:\n- fresh towels for 4 people\n- a full bathroom and kitchen clean\n\nWhen you are done, please reply with a short note so we can tell the guest.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-25 16:15+01'),
  ('e0000000-0000-4000-8000-000000000002', t_sauber, 'Sauber & Co Wien', 'team@sauberundco.example', 'C-1977', 'J-5105',
   'Checklist reminder after today''s clean · Hofgarten Family 7',
   E'Hello Sauber & Co team,\n\nthank you for coming quickly today, the guest confirmed the unit is clean now.\n\nThe turnover clean before this arrival was missed. Please make sure the checklist is signed off for every turnover at Hofgarten Residenz, bathroom and kitchen included. We will check the next turnover of Family 7 on Saturday.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-25 18:34+01'),
  -- C-1970: coffee machine, Kanalblick Work and Stay (yesterday)
  ('e0000000-0000-4000-8000-000000000003', p_elektro, 'ElektroBlitz Berlin', 'info@elektroblitz.example', 'C-1970', 'J-5100',
   'Availability today? Coffee machine does not heat · Kanalblick Work and Stay',
   E'Hello ElektroBlitz team,\n\nthe coffee machine in Kanalblick Work and Stay (Berlin) turns on but does not heat the water. Our colleague Jonas Albrecht from Property Management Berlin will try descaling it first.\n\nIf that does not help, could you come by today or tomorrow? Please reply with a time and an estimate.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-27 08:22+01'),
  ('e0000000-0000-4000-8000-000000000004', p_elektro, 'ElektroBlitz Berlin', 'info@elektroblitz.example', 'C-1970', 'J-5100',
   'No longer needed: coffee machine · Kanalblick Work and Stay',
   E'Hello ElektroBlitz team,\n\nthe coffee machine works again after descaling, so we no longer need a visit. Thank you for keeping the slot open.\n\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-27 14:44+01'),
  -- C-1973: dishwasher, Stadtbahn Studio
  ('e0000000-0000-4000-8000-000000000005', p_wagner, 'Installateur Wagner', 'office@wagner-installateur.example', 'C-1973', 'J-5102',
   'Repair request: dishwasher leaking · Stadtbahn Studio, Vienna',
   E'Hello Mr Wagner,\n\nthe dishwasher in our Stadtbahn Studio leaks water onto the floor after every run, and a little into the cupboard below. The guest has closed the water tap under the sink.\n\nThe guest leaves tomorrow morning. Could you come today? If not, please give us your next free time.\n\nPlease reply with:\n- the times you can come\n- the cost, including any weekend surcharge\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-28 08:13+01'),
  -- C-1971: wifi, Kanalblick Work and Stay (the building's line)
  ('e0000000-0000-4000-8000-000000000006', p_kowalczyk, 'Haustechnik Kowalczyk', 'auftrag@kowalczyk-haustechnik.example', 'C-1971', 'J-5101',
   'Please check the building''s internet line · Kanalblick',
   E'Hello Haustechnik Kowalczyk,\n\nthe router in Kanalblick Work and Stay shows no internet light, also after a restart. Before our colleague comes tomorrow at 10:00, could you check whether the building''s line in the basement distribution room is working?\n\nThe guest works from the unit, so a quick answer helps a lot.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'failed', 3, '552 Mailbox full: auftrag@kowalczyk-haustechnik.example', '2026-11-28 09:20+01'),
  -- C-1974: towels and baby cot, Hofgarten Classic 3
  ('e0000000-0000-4000-8000-000000000007', t_sauber, 'Sauber & Co Wien', 'team@sauberundco.example', 'C-1974', 'J-5103',
   'Please bring 4 towels and a baby cot · Hofgarten Classic 3',
   E'Hello Sauber & Co team,\n\nour guest Arjun Mehta in Hofgarten Classic 3 travels with a 1-year-old and asks for:\n- 4 extra towels\n- a baby cot, from the Hofgarten storage room (you have the code)\n\nPlease bring them by 9:30 this morning and reply when you are on the way, so we can tell the guest.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-28 08:56+01'),
  ('e0000000-0000-4000-8000-000000000008', t_sauber, 'Sauber & Co Wien', 'team@sauberundco.example', 'C-1974', 'J-5103',
   'Overdue: towels and baby cot · Hofgarten Classic 3',
   E'Hello Sauber & Co team,\n\nthe towels and the baby cot for Hofgarten Classic 3 were due at 9:30 and the guest has not received them yet. They just asked again.\n\nPlease reply with the time you can be there. If nobody can come this morning, tell us and we will find another way.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-28 09:32+01'),
  -- C-1975: turnover cleaning, Hofgarten Family 7 (early bag drop)
  ('e0000000-0000-4000-8000-000000000009', t_sauber, 'Sauber & Co Wien', 'team@sauberundco.example', 'C-1975', 'J-5104',
   'Turnover cleaning today · Hofgarten Family 7',
   E'Hello Sauber & Co team,\n\nplease clean Hofgarten Family 7 today: Markus Hoffmann checks out at 11:00 and Emma Berger arrives today. The guest may drop their bags before check-in, so please start as soon as the unit is free.\n\nOn Wednesday this unit was not clean on arrival. Please check the bathroom and the kitchen carefully and sign off the checklist.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-28 09:25+01'),
  -- C-1976: luggage after check-out, Kanalblick Loft
  ('e0000000-0000-4000-8000-000000000010', t_cleancrew, 'CleanCrew Berlin', 'dispo@cleancrew.example', 'C-1976', null,
   'Departure clean after 17:00 · Kanalblick Loft',
   E'Hello CleanCrew team,\n\nthe guest in Kanalblick Loft checks out today at 11:00 but keeps their luggage in the unit until 17:00. Please start the departure clean after 17:00; the next guest only arrives tomorrow.\n\nIf the bags are still there when you arrive, please do not move them and let us know.\n\nThank you,\nArbio Operations (sent by the Arbio agent)',
   'sent', 1, null, '2026-11-28 09:09+01');

  insert into notifications (id, channel, to_address, to_person_id, case_id, job_id, subject, body, dedupe_key,
                             status, attempts, last_error, created_at, updated_at, sent_at)
  select id, 'email', to_address, to_person_id, case_id, job_id, subject, body,
         'email:' || case_id || ':' || to_person_id || ':' || subject,
         status, attempts, last_error, at, at, case when status = 'sent' then at end
  from mock_emails;

  -- On each case's timeline, as the agent wrote them.
  insert into events (case_id, job_id, kind, summary, actor_kind, visibility, data, occurred_at)
  select case_id, job_id, 'email_sent', 'Email to ' || to_name || ': ' || subject, 'agent', 'internal',
         jsonb_build_object('notificationId', id::text, 'to', to_name, 'toPersonId', to_person_id,
                            'address', to_address, 'subject', subject, 'body', body),
         at
  from mock_emails where status = 'sent';

  raise notice 'Mock emails loaded: 10 emails to cleaning partners and technicians';
end
$emails$;
