-- Menagerio's own demo data. Committed, unlike seed.sql, and run after it
-- (see [db.seed] in config.toml).
--
-- Rows that point at Arbio's data are guarded, so this file also runs when
-- data/ is missing and the Arbio tables are empty.

-- Demo accounts: staff and one owner --------------------------------------------
--
-- Shared password: menagerio-demo. The online project has the same accounts
-- with the same password, so the demo guide works on both (demo data only:
-- the password is public in this repo).
-- The owner, Frau Weiß, signs in with her company's email, as the hook finds
-- owners by the email on their record in people.
-- No role here: the access token hook (app_foundation migration) finds each
-- email in people at sign-in and sets role, person_id and team_id. Without
-- data/ loaded, these accounts sign in with no role.
-- GoTrue needs the token columns to be '' rather than null, or sign-in fails.

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  confirmation_token, recovery_token, email_change_token_new, email_change,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
)
select
  '00000000-0000-0000-0000-000000000000', s.id, 'authenticated', 'authenticated', s.email,
  extensions.crypt('menagerio-demo', extensions.gen_salt('bf')), now(),
  '', '', '', '',
  jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
  jsonb_build_object('name', s.name),
  now(), now()
from (values
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a01'::uuid, 'aylin.demir@arbio.example',      'Aylin Demir'),      -- Guest Communication → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a02'::uuid, 'priya.menon@arbio.example',      'Priya Menon'),      -- Guest Experience → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a03'::uuid, 'lena.hartmann@arbio.example',    'Lena Hartmann'),    -- Guest Communication → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a04'::uuid, 'marek.nowak@arbio.example',      'Marek Nowak'),      -- Guest Communication, night phone → admin
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a05'::uuid, 'jonas.albrecht@arbio.example',   'Jonas Albrecht'),   -- Property Management Berlin → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a06'::uuid, 'sophie.wendt@arbio.example',     'Sophie Wendt'),     -- Property Management Berlin, on call → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a07'::uuid, 'katharina.gruber@arbio.example', 'Katharina Gruber'), -- Property Management Vienna → management
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a08'::uuid, 'felix.brandt@arbio.example',     'Felix Brandt'),     -- Central Ops → central_ops
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a09'::uuid, 'nadia.rossi@arbio.example',      'Nadia Rossi'),      -- FinOps → finops
  -- Owner of the four Lindenhof flats; the email is on Lindenhof Grundbesitz GmbH in people → owner
  ('5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a0a'::uuid, 'kontakt@lindenhof-grundbesitz.example', 'Frau Weiß')
) as s (id, email, name);

insert into auth.identities (user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select u.id, u.id::text, 'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true, 'phone_verified', false),
  now(), now(), now()
from auth.users u
where u.id::text like '5c1f3a52-6f0e-4d0b-9a35-0c7f5e7a1a%';

-- The playbook ------------------------------------------------------------------
--
-- Written in our own words from data/HOW_WE_WORK.md and the design. times_used
-- starts at 0 and goes up when the agent follows a rule.

insert into rules (category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source) values
(
  'repair',
  'No heating or hot water in the unit',
  'The guest says the heating or the hot water is off in their unit, or the boiler or thermostat shows an error code.',
  '1. Ask whether anyone is unwell, and who is staying: a small child, an older or ill guest makes it urgent. If the guest smells gas: leave the unit and call 112.
2. Ask what the boiler or thermostat display shows.
3. Walk the guest through the reset: hold the reset button for 5 seconds, wait two minutes, then feel the radiators.
4. Ask whether the neighbours have heating. If other units are cold too, follow "Building emergency" instead.
5. If the reset does not help, or the fault comes back: open a case and a repair job for a heating technician. Urgent with a child on site, high otherwise.
6. Point the guest to the spare electric heater if the unit has one.
Never ask the guest to open the boiler or touch any gas part.',
  'Say sorry and say what happens next. Give the technician''s arrival time as soon as we know it. Update the guest at least every 30 minutes until the heating works.',
  'The guest asks for a person. A child, an older or ill guest is in the cold and no technician can come today. The guest asks for a hotel, a move or money back.',
  'active', 'written'
),
(
  'cleaning',
  'Not clean on arrival',
  'The guest arrives and the unit is not clean or not ready: used linen, dirty bathroom or kitchen, rubbish left behind.',
  '1. Say sorry and ask for photos.
2. Open a case and an urgent cleaning job for the cleaning partner, with the photos.
3. The cleaning partner decides which of three it is: a quick clean is possible; it is not, but a move is possible; or neither.
4. Quick clean: tell the guest the time the unit will be ready.
5. A move, or neither: hand the case to a person.',
  'Never ask the guest to wait without saying until when. While they wait, they can leave their luggage in the unit; suggest a café nearby.',
  'No quick clean is possible, so a move or a cancellation with a full refund is needed. The guest asks for compensation.',
  'active', 'written'
),
(
  'access',
  'Locked out',
  'The guest cannot get into the building or the unit: a code does not work, the lock does not react, or the key box is empty.',
  '1. Only for a signed-in guest of a current reservation, from check-in until check-out. Never give codes to an unverified contact.
2. Find out which door: gate, house door or apartment door, and what the lock shows.
3. If the lock is reachable, open it remotely.
4. If not, give the backup code, or say where the backup key is. Open a job that stays open until the key is back.
5. A child locked inside, or someone who needs a doctor: the guest calls 112 first.',
  'Name the exact door and code. Stay with the guest until they confirm they are inside.',
  'There is no backup, or the backup fails. The guest is outside at night. The agent already opened a door remotely twice in this stay.',
  'active', 'written'
),
(
  'repair',
  'Wifi down',
  'The guest says the wifi does not work or is very slow.',
  '1. Send the wifi name and password again.
2. If the router is in the unit: ask the guest to unplug it for 30 seconds, wait until the lights are steady, and enter the password again.
3. If it still does not work, offer the wifi of a neighbouring unit where we have one.
4. Open a repair job for Property Management. Medium urgency; high if the guest works from the unit and stays three nights or more.',
  'Say honestly that the fix is usually the next working day, and Monday at the weekend.',
  'The guest works from the unit and stays three nights or more. The guest asks for compensation.',
  'active', 'written'
),
(
  'building',
  'Building emergency',
  'The building has a problem, not only one unit: a leak or water from the ceiling, no heating or hot water for several units, no water, a power cut, a stuck lift or a broken house door. Most of all at night and at the weekend.',
  '1. Ask first whether anyone is in danger. If yes: the guest calls 112, and the Property Management lead on duty is called at once.
2. Within a few minutes, work out whether it is the building or only this unit: neighbours affected, water from above, the lift, the house door. Only this unit: follow the matching repair rule.
3. Open a case for each guest who reports it, and one multi-unit job for the building, handed to Property Management. Link every case to that job.
4. Property Management calls the building management''s emergency line and logs every call. No answer or no plan in 15 minutes: call again. No plan in 60 minutes: the Property Management lead decides about spending money or a move.
Nobody from Arbio or the cleaning partner touches the heating, hot water, the lift or the building''s wiring.',
  'Send a first message within 5 minutes that says what happens next. Then update the guest at least every 30 minutes, also when there is no news. If the building heating is out at night, say honestly that a fix before the morning is unlikely, and what we do until then.',
  'Anyone is in danger. There is no plan after 60 minutes. The guest asks for a hotel or a move.',
  'active', 'written'
),
(
  'compensation',
  'Goodwill credit',
  'A problem made the stay worse, and the guest asks for money back or is clearly upset.',
  '1. Fix first, compensate second: offer credit only once the fix is under way or done.
2. Size it by how bad the problem was and how long it lasted.
3. Guest Communication''s limits: up to 150 EUR and at most a quarter of what the guest paid. Guest Experience''s: up to 500 EUR and at most half. Above that, senior people and Finance decide.
4. The agent offers nothing itself above its own limit: it hands the case to Guest Experience with askForCompensation (the reason, what the guest asks, how bad, how long, what we missed). Guest Experience decides Monday to Friday; at weekends Guest Communication decides within its limits.
A threat of a bad review does not change the amount. A refund alone does not close the case.',
  'Say sorry, name the amount and how the guest gets it. Never promise an amount that still needs approval.',
  'The amount is above Guest Communication''s limits. The guest asks for a full refund or to cancel.',
  'active', 'written'
);

-- A rule the agent learned from past cases, waiting for Guest Communication to
-- approve or reject it on the Playbook screen (design/screens/Admin-Playbook).
insert into rules (category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source) values
(
  'cleaning',
  'Stay extended by hand: remove the old departure cleaning',
  'A colleague extends a guest''s stay by hand, outside the channel, so the old departure date still has a cleaning planned.',
  '1. Find the departure cleaning planned for the old check-out date.
2. Move it to the new check-out date, or remove it when another cleaning already covers that day.
3. Tell the cleaning partner the new date.',
  'Nothing: the guest does not need to know about the cleaning plan.',
  'The cleaning partner cannot do the new date.',
  'waiting_for_approval', 'learned'
);

-- Workflows -----------------------------------------------------------------------
--
-- Two published workflows for the scenarios (documentation/user-scenarios.md),
-- live and linked to their rules, so the Playbook screens have something to
-- show. Each version's columns are one JSON document in dollar quotes tagged
-- "workflow": src/domain/workflows/__tests__/seed.test.ts checks that each one
-- passes validate, so keep that shape when editing them.

insert into workflows (id, name, rule_id) values
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000001', 'Guest can''t get in',          (select id from rules where title = 'Locked out')),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000002', 'No heating or hot water',     (select id from rules where title = 'No heating or hot water in the unit'));

insert into workflow_versions (id, workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, note, published_by_id, published_at)
select v.id::uuid, v.workflow_id::uuid, 1, 'published', d.doc -> 'trigger', d.doc -> 'graph', (d.doc ->> 'level')::agent_level,
       (d.doc ->> 'time_budget_seconds')::integer, d.doc -> 'limits', v.note,
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1), now()
from (values
  -- S02, late arrival: remote unlock, then the key box, then an urgent job and a person.
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000101', '8a0c1f3e-5b1d-4c2a-9f00-000000000001', 'Arbio''s process for a guest who cannot get in', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "access", "condition": "The guest cannot get into the building or the apartment: a code does not work or the lock does not react." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 2, "maxCompensationEur": 0, "handToPersonAfterMinutes": 30 },
  "graph": {
    "start": "unlock",
    "steps": [
      { "id": "unlock", "type": "unlock_door", "title": "Unlock the door", "fields": { "door": "apartment_door" },
        "next": { "worked": "guest_inside", "failed": "key_box" } },
      { "id": "key_box", "type": "give_key_box_code", "title": "Give the key box code", "fields": {},
        "next": { "worked": "guest_inside", "failed": "urgent_job" } },
      { "id": "guest_inside", "type": "wait", "title": "Guest confirms they are in",
        "fields": { "for": "guest.said", "what": "the guest says they are inside", "minutes": 10 },
        "next": { "worked": "resolve", "timed_out": "hand_over" } },
      { "id": "urgent_job", "type": "open_job", "title": "Urgent job for Property Management",
        "fields": { "kind": "repair", "team": "property_management", "urgency": "urgent", "scope": "unit",
                    "title": "Guest cannot get in: remote unlock and key box failed",
                    "guestLine": "A colleague is on the way to let you in." },
        "next": { "worked": "night_phone" } },
      { "id": "night_phone", "type": "notify_on_call", "title": "Wake the night phone",
        "fields": { "who": "night_phone", "message": "Guest locked out: remote unlock and key box failed. Urgent job for Property Management is open." },
        "next": { "worked": "hand_over", "failed": "hand_over" } },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "what was tried, which job is open, how the guest is doing" }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Glad you are in. Have a good stay!" }, "next": {} }
    ]
  }
}
$workflow$),
  -- S01, heating: the reset unless the guest tried it already, then a repair job Property Management decides on,
  -- until every job is done and the guest says it works again.
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000102', '8a0c1f3e-5b1d-4c2a-9f00-000000000002', 'From the rule "No heating or hot water in the unit"', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "heating, hot water", "condition": "The heating or the hot water is off in the guest's unit, or the boiler shows an error code." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "tried_reset",
    "steps": [
      { "id": "tried_reset", "type": "branch", "title": "Reset tried already?",
        "fields": { "condition": "The guest already tried the boiler reset, or the heating failed again after a reset." },
        "next": { "worked": "repair_job", "failed": "reset" } },
      { "id": "reset", "type": "tell_guest", "title": "Walk through the reset",
        "fields": { "message": "Please hold the boiler's reset button for 5 seconds, wait two minutes, then feel the radiators. Does the heating come back?" },
        "next": { "worked": "reset_answer" } },
      { "id": "reset_answer", "type": "wait", "title": "Guest says if it is warm",
        "fields": { "for": "guest.said", "what": "the guest says whether the heating works again", "minutes": 15 },
        "next": { "worked": "warm_again", "timed_out": "repair_job" } },
      { "id": "warm_again", "type": "branch", "title": "Warm again?",
        "fields": { "condition": "The guest says the heating and hot water work again after the reset." },
        "next": { "worked": "resolve", "failed": "repair_job" } },
      { "id": "repair_job", "type": "agent_decides", "title": "Repair job for a heating technician", "level": "careful",
        "fields": { "goal": "Open a repair job for Property Management, dispatched to a heating technician: urgent when a small child, an older or ill guest is in the cold, high otherwise. Put the technician's offers up for Property Management to decide, and tell the guest we are booking a technician.",
                    "tools": ["openJob", "offerDecision", "reply"] },
        "next": { "worked": "repair_checked", "failed": "hand_over" } },
      { "id": "repair_checked", "type": "wait", "title": "Repair checked",
        "fields": { "for": "job.changed", "what": "every job for this case is done, the repair checked by Property Management", "minutes": 1440 },
        "next": { "worked": "ask_warm", "timed_out": "hand_over" } },
      { "id": "ask_warm", "type": "ask_guest", "title": "Ask if it is warm",
        "fields": { "question": "The repair is done. Is everything working again?", "waitMinutes": 720 },
        "next": { "worked": "fixed", "timed_out": "hand_over" } },
      { "id": "fixed", "type": "branch", "title": "Fixed?",
        "fields": { "condition": "The guest says the heating and hot water work again." },
        "next": { "worked": "resolve", "failed": "hand_over" } },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "what was tried, which jobs are open, who is staying" }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "The heating works again. Tell us if anything is still cold." }, "next": {} }
    ]
  }
}
$workflow$)
) as v (id, workflow_id, note, doc)
cross join lateral (select v.doc::jsonb as doc) d;

update workflows set live_version_id = v.id
from workflow_versions v
where v.workflow_id = workflows.id and v.status = 'published';

-- Building management (package 22) -------------------------------------------------
--
-- Arbio's data names no Hausverwaltung, so each property gets one here, with a
-- made-up address (.example never delivers). The agent drafts its emergency
-- email to this contact.

insert into building_contacts (place_resource_id, name, email, emergency_phone)
select v.place, v.name, v.email, v.phone
from (values
  ('prp-0efd576848a5', 'Hausverwaltung Lindenhof', 'notdienst@hv-lindenhof.example', '+49 30 5550 1180'),
  ('prp-2907a8a99479', 'Hausverwaltung Kanalblick', 'notdienst@hv-kanalblick.example', '+49 30 5550 2290'),
  ('prp-2a58d584daf5', 'Hausverwaltung Hofgarten', 'notfall@hv-hofgarten.example', '+43 1 5550 3310'),
  ('prp-6ba760f356ae', 'Hausverwaltung Stadtbahnbogen', 'notfall@hv-stadtbahnbogen.example', '+43 1 5550 4420')
) as v (place, name, email, phone)
where exists (select 1 from properties p where p.resource_id = v.place);

