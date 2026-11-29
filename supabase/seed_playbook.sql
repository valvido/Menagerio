-- The Playbook: Arbio's rules and live workflows, from data/HOW_WE_WORK.md
-- (processes 1 to 11 and "Rules that hold for most cases") and, where it has
-- no process, data/SITUATIONS.md (noise S10, pests S11, pets S13,
-- compensation and old promises S12, S09, S05). Run after seed_app.sql (see
-- [db.seed] in config.toml).
--
-- Idempotent, so it also runs against the hosted database: rules and
-- workflows have fixed ids and are updated in place; a rule seeded earlier
-- under the same title (with a random id) is updated instead of doubled.
-- A published workflow version never changes (the database refuses it), so a
-- version that exists already only gets its note updated, and a new version
-- takes the workflow's next number. times_used is never reset.
--
-- Each version's columns are one JSON document in dollar quotes tagged
-- "workflow": src/domain/workflows/__tests__/seed.test.ts checks that each one
-- passes validate, so keep that shape when editing them.

-- Rules ---------------------------------------------------------------------------

with p (id, category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source) as (values
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000001', 'stay',
  'How we work on every case',
  'Every case, whatever the problem. The rules for a problem come on top of these.',
  '1. Fix first, compensate second. Guest Communication first tries to solve the problem itself. Handing over is not the first step.
2. Hand over to a team, not a person. When another team is needed, hand the case to that team and stay responsible for the guest.
3. How fast: urgent at once, high within 2 hours, medium the same working day, low within 24 hours.
4. A case is done only when the fix is confirmed and the guest has been told. A refund alone does not close a case.
5. Compensation depends on how bad the problem was and how long it lasted. Guest Communication decides within set limits; above them Guest Experience approves; very large cases need senior people and Finance. A threat of a bad review does not change the amount.
6. Owners talk only to Property Management. Repairs above an agreed budget, or any change to the building or the flat, need the owner''s consent in writing.
7. Nights and weekends have fewer people: one person from Guest Communication on the night phone, Property Management on call for emergencies. Most other work waits until Monday.',
  'Tell the guest what you set in motion and what happens next, and keep them posted at every change until they confirm it works. Say honestly when something waits until Monday.',
  'The guest asks for a person. Something needs a decision above Guest Communication''s limits. Nobody on a team can act and the guest cannot wait.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000002', 'stay',
  'Late check-out',
  'The guest asks to check out later on their departure day, by message or with the Late check-out button in the guest app.',
  '1. Many apartments sell a late check-out of one or two hours as an extra. When the guest buys it, the check-out time and the cleaning time move together.
2. When the guest asks by message, look at the cleaning plan before promising anything, and answer the same day, also when the answer is no.
3. A late check-out into the afternoon only works when no new guest arrives that day. Then the day is blocked in the calendar, the cleaning is moved, the cleaning partner is told, and the guest pays by payment link.
The agent does this with lateCheckOut: it checks the calendar and the cleaning plan, offers the latest time and the price, and books it once the guest says yes.',
  'Say yes or no the same day, with the latest possible time and the price. Once booked: the new time, that the cleaning is moved, and the payment link.',
  'It cannot be booked in code. The guest wants a time the tool refuses and insists.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000003', 'stay',
  'Early check-in',
  'The guest asks to check in earlier than the check-in time on their arrival day.',
  '1. On the arrival day, when the cleaner closes the departure cleaning and no repair is planned in the flat, the guest gets a message: before noon it says the flat is ready from 12:00, after noon it says the guest can come now.
2. When the guest asks by message, look at the cleaning plan (ask the cleaning partner) and answer the same day.
Not settled: our own pages disagree on whether an early check-in is free or paid. Never promise a price.',
  'Answer the same day with a time. While the guest waits, give them something: a café nearby.',
  'The cleaning partner does not answer. The guest asks what an early check-in costs.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000004', 'stay',
  'Stay longer',
  'The guest wants to stay longer than booked.',
  '1. Check availability and answer the same day. If the flat is taken, offer alternatives.
2. Usually the guest asks on the platform they booked on, and the extension is accepted there.
3. If that does not work, a new booking is made by hand and the departure cleaning of the original booking is removed.
The agent does this with extendStay: it checks the calendar, offers the nights with the price, and books them once the guest says yes, moving the departure cleaning and the door codes.',
  'Say the same day until when the flat is free and what a night costs.',
  'The flat is taken and the guest wants an alternative. The guest wants a special price or an invoice to a company.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000005', 'stay',
  'Parking space',
  'The guest asks for a parking space or a garage.',
  '1. Check the parking calendar. If it is full, tell the guest and recommend the nearest other garage.
2. If a space is free, hold it with the reservation number and send the guest a payment link.
3. When the payment arrives, the hold becomes a booking and the guest sees how to get into the garage. If the guest does not pay, they get a reminder, and then the hold is released.
Never book before the payment: the guest would see the access instructions and could park without paying.
The agent does this with bookParking: it checks the parking calendar, offers the nights and the price, holds the space and sends the payment link once the guest says yes. FinOps marking the payment done books the space and sends the garage instructions; without it the guest gets one reminder and the hold is released.',
  'Say whether a space is free, the payment link, and the garage instructions only once it is paid.',
  'The space has no price per night. The guest wants other nights than the rest of the stay, or insists after a no.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000006', 'stay',
  'Baby cot or another item',
  'The guest asks for an item (a travel cot, a high chair, more towels), or something that should be in the flat is missing.',
  '1. There is no self service: the guest asks by message.
2. Check whether the building has the item. Not every building has a storage room.
3. Open a job in the cleaning and repair plan for the cleaning partner to bring the item.
4. If something essential should have been in the flat and is missing, Guest Experience confirms it on weekdays and decides about compensation. On weekends Guest Communication decides.
There is no reliable list of what each flat has: check knowledge, do not assume.',
  'Say when the item comes, or honestly that the building has none.',
  'The building has no such item. Something essential is missing and the guest asks for compensation on a weekday.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000007', 'access',
  'Locked out',
  'The guest cannot get into the building or the flat: a code does not work, the lock does not react, or the key box is empty.',
  '1. Only for a signed-in guest of a current reservation, from check-in until check-out. Never give codes to an unverified contact.
2. Try to open the door remotely or give a backup code. Stay in contact until the guest confirms they are inside.
3. If that fails, the guest uses the backup key; say where it is. From that moment a job stays open until the key is back. The cleaning partner checks the key at the next cleaning.
4. If there is still no way in: Property Management on call, a locksmith, or a move to another flat. A move must be offered. If the guest says no, they get a full refund.
5. A child locked inside or a medical need: the guest calls the emergency services (112) first.',
  'Name the exact door and code. Stay with the guest until they confirm they are inside.',
  'There is no backup, or the backup fails: some flats have no backup at all, so a move is the only way out. The guest is outside at night. The agent already opened a door remotely twice in this stay.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000008', 'repair',
  'Something in the flat is broken',
  'Something in the flat is broken or does not work: an appliance, the toilet, a tap, a light, furniture, a window, a smoke detector. Heating and hot water, the wifi, the door and the building have their own rules.',
  '1. First try to fix it remotely with the guest, one step at a time, and write down what was tried.
2. Whoever finds the problem creates a repair job: closest standard type, a short description, photos, a priority and a due date. Urgent means the next day. Less urgent means after the guest leaves.
3. Property Management decides whether to fix, postpone or replace, within budget. The technician does the work and reports back. Anything beyond the job or the budget goes back to Property Management.
4. Visits during a stay are announced. Nobody enters if the guest says no.
5. Over budget or a change to the flat: Property Management gets the owner''s consent first.
6. Property Management checks the work, closes the job and tells whoever reported the problem.
On weekends there are few technicians, so non urgent repairs wait until Monday.',
  'Say what you set in motion and that you write at every change. Technicians and the agent never promise guests dates or money before a visit is booked.',
  'The job was closed but the problem is still there. The repair needs the owner''s consent. The guest asks for a move or money back.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000009', 'repair',
  'No heating or hot water in the unit',
  'The guest says the heating or the hot water is off in their unit, or the boiler or thermostat shows an error code.',
  '1. Ask whether anyone is unwell, and who is staying: a small child, an older or ill guest makes it urgent. If the guest smells gas: leave the unit and call 112.
2. Ask what the boiler or thermostat display shows.
3. Walk the guest through the reset: hold the reset button for 5 seconds, wait two minutes, then feel the radiators.
4. Ask whether the neighbours have heating. If other units are cold too, follow "Building emergency" instead.
5. If the reset does not help, or the fault comes back: open a case and a repair job for a heating technician (as in "Something in the flat is broken"). Urgent with a child on site, high otherwise.
6. Point the guest to the spare electric heater if the unit has one.
Never ask the guest to open the boiler or touch any gas part.',
  'Say sorry and say what happens next. Give the technician''s arrival time as soon as we know it. Update the guest at least every 30 minutes until the heating works.',
  'The guest asks for a person. A child, an older or ill guest is in the cold and no technician can come today. The guest asks for a hotel, a move or money back.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000a', 'repair',
  'Wifi down',
  'The guest says the wifi does not work or is very slow.',
  '1. Send the wifi name and password again.
2. If the router is in the flat, the guest restarts it and enters the password again.
3. If it still does not work, share the wifi of a neighbouring flat where that is possible.
4. Report it to the local repair team and create a repair job: medium, high for a guest who works from the flat and stays three nights or more.
5. Offer compensation within the limits.',
  'Say honestly that it is not a same day fix: the next working day, Monday at weekends. For an urgent call now, a café with good wifi nearby.',
  'The guest works from the flat, stays three nights or more and the fix waits for Monday. The guest asks for more than the limits allow.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000b', 'cleaning',
  'Not clean on arrival',
  'The guest arrives and the flat is not clean or not ready: used linen, dirty bathroom or kitchen, rubbish left behind.',
  '1. Apologise and ask for photos.
2. Tell the cleaning partner and open a case: an urgent cleaning job with the photos.
3. The cleaning partner decides which of three it is: it can be cleaned quickly; it cannot, but a move is possible; or neither.
4. Quick clean: the guest gets a time when the flat is ready, can leave the luggage, and gets a café tip.
5. Move possible: the guest is offered the closest flat, the same building first. If the guest says no, the booking is cancelled with a full refund.
6. Neither: the booking is cancelled with a full refund, and the case goes to Guest Experience.',
  'Never ask a guest to wait without telling them until when. While they wait they can leave their luggage in the flat; suggest a café nearby.',
  'No quick clean is possible, so a move or a cancellation with a full refund is needed. The cleaning partner does not answer. The guest arrives after the cleaner has left.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000c', 'move',
  'Move to another flat',
  'The guest has to move to another flat: a double booking, or a flat that cannot be used and cannot be fixed within a few hours.',
  '1. Every day Guest Experience checks the calendar for double bookings for today and the rest of the week. It only counts cases where both guests have paid.
2. Check that a move is really needed. If the problem can be fixed within 1 to 3 hours and the flat is usable, the guest stays.
3. Look for a replacement in this order: same building and same type, same building and equal or better, nearby and the same category, anywhere in the city. It must fit the same number of guests and beds.
4. Hold the replacement before saying anything to the guest.
5. The guest gets one option, an honest apology, any downgrade said clearly, and the question whether they are happy to move.
6. If yes: the booking is moved, new check-in details are sent (by hand: a booking moved by hand can stop the automatic messages), and Central Ops makes sure the cleanings of both flats are right. The empty flat is blocked and Property Management is told. If no: the booking is cancelled and refunded.
7. The case closes only when the guest confirms. No answer is not a yes.
No flat is free: the guest can cancel the unused nights for free. A group is only split across two flats if they agree. Cancelling within 48 hours of arrival is punished by the booking platforms.',
  'One option at a time, an honest apology, any downgrade said clearly. Never promise a flat before it is held.',
  'No flat is free. A group would have to be split. The guest says no to the move. Not settled: whether a move may start before Guest Experience agrees.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000d', 'building',
  'Building emergency',
  'The building has a problem, not only one flat: a leak or water from the ceiling, no heating or hot water for the building, no water, a power cut, a stuck lift or a broken house door. Most of all at night and at the weekend.',
  '1. First ask whether anyone is in danger. If yes, the guest calls the emergency services (112) and the Property Management lead on duty is called.
2. Within a few minutes work out whether it is the building (neighbours affected, water from the ceiling, lift, house door) or only this flat. Only this flat goes the normal repair way ("Something in the flat is broken").
3. Open a case and send the guest a first message within 5 minutes saying what happens next.
4. Help the guest where possible, call the emergency line of the building management, log every call, and update the guest at least every 30 minutes.
5. No answer or no plan within 15 minutes: call again. No plan within 60 minutes: the Property Management lead decides about spending money or a move.
6. At the end of the night shift the case is marked as solved, contained or open, and handed over. In the morning the local team confirms that it owns the case.
Nobody from Arbio or the cleaning partner touches the heating, hot water, the lift or the building''s wiring.',
  'A first message within 5 minutes that says what happens next. Then an update at least every 30 minutes, also when there is no news. If the heating of the whole building is out at night, say honestly that a fix before the morning is unlikely.',
  'Anyone is in danger. There is no plan after 60 minutes. The building management''s contact details are missing. The guest asks for a hotel or a move. The night shift ends.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000e', 'compensation',
  'Goodwill credit',
  'A problem made the stay worse, and the guest asks for money back or is clearly upset, also after the stay, or a promise to get back to them was not kept.',
  '1. Fix first, compensate second: offer credit only once the fix is under way or done.
2. Size it by how bad the problem was and how long it lasted.
3. Guest Communication''s limits: up to 150 EUR and at most a quarter of what the guest paid. Guest Experience''s: up to 500 EUR and at most half. Above that, senior people and Finance decide.
4. The agent decides within Guest Communication''s limits itself (giveCompensation). Above them it hands the case to Guest Experience with askForCompensation (the reason, what the guest asks, how bad, how long, what we missed). Guest Experience decides Monday to Friday; at weekends Guest Communication decides within its limits.
5. A promise that was not kept is part of what we missed: say sorry for it and answer the same day.
A threat of a bad review does not change the amount. A refund alone does not close the case.',
  'Say sorry, name the amount and how the guest gets it. Never promise an amount that still needs approval.',
  'The amount is above Guest Communication''s limits. The guest asks for a full refund or to cancel.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-00000000000f', 'stay',
  'Noise complaint',
  'The guest complains about noise, or neighbours, the building management or the police complained about noise from a stay.',
  'HOW_WE_WORK has no written process for noise; this is how it goes in practice (S10).
1. Noise from the stay: remind the guest politely of the house rules and the quiet hours at night, and that only the guests on the booking may stay.
2. Email Property Management: it answers the building management and talks to the owner (owners talk only to Property Management).
3. Open a check job: the cleaner checks the flat for damage after check-out, with photos.
4. Noise the guest suffers: ask where it comes from and since when. Building work announced in knowledge: say what it is and until when. Neighbours at night: ask Property Management to contact the building management.',
  'Polite and factual, never accusing. Say what happens next.',
  'A third complaint, the police came, or the owner asks what happened. The guest disputes the complaint.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000010', 'repair',
  'Pests or bed bugs',
  'The guest reports pests in the flat: bed bugs or bites in the bed, cockroaches, mice.',
  'HOW_WE_WORK has no written process for pests; this is how it goes in practice (S11).
1. Say sorry and ask for photos of the insects and where they were seen. The guest keeps the luggage closed and off the bed and the floor.
2. Open an urgent repair job for Property Management and book pest control. Bed bug treatment needs two visits, 14 days apart.
3. Email Property Management: it tells the owner (nobody enters the flat without the owner knowing), and with Central Ops decides whether the next guests must move until pest control cleared the flat.
4. The guest should not have to sleep there: offer another place to stay. A hotel the guest booked themselves and unused nights go to Guest Experience to decide.',
  'Take it seriously, never doubt the guest. Say what you set in motion.',
  'The guest already left. The owner calls. Pest control cannot come before the next arrival.',
  'active', 'written'
),
(
  'b7e3d2a0-4c1f-4a9e-8d00-000000000011', 'stay',
  'Pets',
  'The guest asks whether they may bring a pet.',
  'HOW_WE_WORK has no written process for pets; this is how it goes in practice (S13).
1. Only knowledge that clearly allows pets in this flat and its building counts. "Pets on request" on a booking page is not a yes: some buildings forbid dogs.
2. If allowed: say yes with the house rules for pets, and tell the cleaning partner to plan more time for the departure cleaning.
3. If not clear: ask Property Management to check the owner''s and the building''s rules, and answer the guest the same day.',
  'Answer the same day. Never say yes before the building''s rules are known.',
  'Pets are not allowed and the guest wants to cancel for free.',
  'active', 'written'
)),
-- A rule seeded earlier under the same title, with a random id: updated in place.
adopted as (
  update rules r
  set category = p.category::rule_category, applies_when = p.applies_when, agent_does = p.agent_does, tell_guest = p.tell_guest,
      hand_to_person = p.hand_to_person, status = p.status::rule_status, source = p.source::rule_source
  from p
  where r.title = p.title and r.id <> p.id::uuid
  returning r.id
)
insert into rules (id, category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source)
select p.id::uuid, p.category::rule_category, p.title, p.applies_when, p.agent_does, p.tell_guest, p.hand_to_person, p.status::rule_status, p.source::rule_source
from p
where not exists (select 1 from rules r where r.title = p.title and r.id <> p.id::uuid)
on conflict (id) do update
set category = excluded.category, title = excluded.title, applies_when = excluded.applies_when, agent_does = excluded.agent_does,
    tell_guest = excluded.tell_guest, hand_to_person = excluded.hand_to_person, status = excluded.status, source = excluded.source;

-- A rule the agent learned from past cases, waiting for Guest Communication to
-- approve or reject it on the Playbook screen (design/screens/Admin-Playbook).
insert into rules (id, category, title, applies_when, agent_does, tell_guest, hand_to_person, status, source)
select 'b7e3d2a0-4c1f-4a9e-8d00-0000000000ff', 'cleaning',
  'Stay extended by hand: remove the old departure cleaning',
  'A colleague extends a guest''s stay by hand, outside the channel, so the old departure date still has a cleaning planned.',
  '1. Find the departure cleaning planned for the old check-out date.
2. Move it to the new check-out date, or remove it when another cleaning already covers that day.
3. Tell the cleaning partner the new date.',
  'Nothing: the guest does not need to know about the cleaning plan.',
  'The cleaning partner cannot do the new date.',
  'waiting_for_approval', 'learned'
where not exists (select 1 from rules where title = 'Stay extended by hand: remove the old departure cleaning')
on conflict (id) do nothing;

-- Workflows -------------------------------------------------------------------------
--
-- One live workflow per process in HOW_WE_WORK, plus the situations it does
-- not cover. All start on a guest's message: the agent reads each trigger's
-- condition and picks one, so the conditions do not overlap. Each runs as its
-- rule. The scripted agent (no Gemini key) picks a workflow by words in its
-- topic and condition, the first by name: only "Guest can't get in" and the
-- workflows named after it may speak of doors or locks, and only "No heating
-- or hot water" and those after it of heating or hot water.

insert into workflows (id, name, rule_id)
select v.id::uuid, v.name, (select id from rules where title = v.rule order by created_at limit 1)
from (values
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000001', 'Guest can''t get in',                  'Locked out'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000002', 'No heating or hot water',              'No heating or hot water in the unit'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000003', 'Late check-out',                       'Late check-out'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000004', 'Early check-in',                       'Early check-in'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000005', 'Stay longer',                          'Stay longer'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000006', 'Parking space',                        'Parking space'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000007', 'Baby cot or another item',             'Baby cot or another item'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000008', 'Something in the flat is broken',      'Something in the flat is broken'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000009', 'Wifi does not work',                   'Wifi down'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000a', 'Not clean on arrival',                 'Not clean on arrival'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000b', 'Move to another flat',                 'Move to another flat'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000c', 'Whole-building emergency',             'Building emergency'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000d', 'Noise complaint',                      'Noise complaint'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000e', 'Pests or bed bugs',                    'Pests or bed bugs'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000f', 'Bringing a pet',                       'Pets'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000010', 'Compensation or a promise not kept',   'Goodwill credit')
) as v (id, name, rule)
on conflict (id) do update set name = excluded.name, rule_id = excluded.rule_id;

insert into workflow_versions (id, workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, note, created_by_id, published_by_id, published_at)
select v.id::uuid, v.workflow_id::uuid,
       coalesce((select max(x.number) from workflow_versions x where x.workflow_id = v.workflow_id::uuid), 0) + 1,
       'published', d.doc -> 'trigger', d.doc -> 'graph', (d.doc ->> 'level')::agent_level,
       (d.doc ->> 'time_budget_seconds')::integer, d.doc -> 'limits', v.note,
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1),
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1), now()
from (values
  -- HOW_WE_WORK 6, S02: remote unlock, then the key box, then an urgent job and a person.
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000101', '8a0c1f3e-5b1d-4c2a-9f00-000000000001', 'HOW_WE_WORK 6: a guest cannot get into the flat (S02)', $workflow$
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
  -- HOW_WE_WORK 7 for heating and hot water in one flat, S01: the reset unless the guest tried it already,
  -- then a repair job Property Management decides on, until every job is done and the guest says it works again.
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000102', '8a0c1f3e-5b1d-4c2a-9f00-000000000002', 'HOW_WE_WORK 7 for heating and hot water in one flat (S01)', $workflow$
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
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000103', '8a0c1f3e-5b1d-4c2a-9f00-000000000003', 'HOW_WE_WORK 1: a guest asks to check out late', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "check-out time", "condition": "The guest asks to check out later than the check-out time on their departure day (also the Late check-out button in the guest app)." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 360 },
  "graph": {
    "start": "offer",
    "steps": [
      { "id": "offer", "type": "agent_decides", "title": "Check the calendar and the cleaning plan, offer a time",
        "fields": { "goal": "Call lateCheckOut with the check-out time the guest named, or with nothing when they named none. In code it checks the calendar and the cleaning plan (an afternoon check-out only works when no new guest arrives that day) and tells the guest the latest possible time and the price. Do not reply yourself. stepDone worked when the guest got an offer; failed when a late check-out is not possible or is booked already.",
                    "tools": ["lateCheckOut"] },
        "next": { "worked": "answer", "failed": "no_late" } },
      { "id": "answer", "type": "wait", "title": "Guest answers the offer",
        "fields": { "for": "guest.said", "what": "the guest answers whether they want the late check-out", "minutes": 240 },
        "next": { "worked": "accepted", "timed_out": "no_answer" } },
      { "id": "accepted", "type": "branch", "title": "Guest says yes?",
        "fields": { "condition": "The guest says yes to the late check-out offer." },
        "next": { "worked": "book", "failed": "declined" } },
      { "id": "book", "type": "agent_decides", "title": "Book it, move the cleaning, email the cleaning partner",
        "fields": { "goal": "The guest said yes: call lateCheckOut with accept: true. It books the new time, moves the departure cleaning and the door codes with it, emails the cleaning partner the new cleaning time and sends the guest the payment link. Do not reply yourself. stepDone failed only when it could not be booked.",
                    "tools": ["lateCheckOut"] },
        "next": { "worked": "booked", "failed": "hand_over" } },
      { "id": "booked", "type": "resolve_case", "title": "Resolve: booked", "fields": {}, "next": {} },
      { "id": "declined", "type": "resolve_case", "title": "Resolve: the guest does not want it",
        "fields": { "guestLine": "All right, your check-out time stays as it is. Have a good last day!" }, "next": {} },
      { "id": "no_answer", "type": "resolve_case", "title": "Resolve: no answer",
        "fields": { "guestLine": "I have not heard back, so your check-out time stays as it is. Write here if you still want to check out later." }, "next": {} },
      { "id": "no_late", "type": "resolve_case", "title": "Resolve: not possible",
        "fields": { "guestLine": "If you need anything else for your departure day, just write here." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the late check-out could not be booked: check the calendar and ask the cleaning partner by hand, answer the guest today" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000104', '8a0c1f3e-5b1d-4c2a-9f00-000000000004', 'HOW_WE_WORK 2: a guest asks to check in early', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "check-in time", "condition": "The guest asks to arrive earlier than the check-in time on their arrival day, or to come into the apartment before it is ready." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 300 },
  "graph": {
    "start": "ask_partner",
    "steps": [
      { "id": "ask_partner", "type": "send_email", "title": "Ask the cleaning partner when it is ready",
        "fields": { "to": "cleaning_partner", "subject": "Early check-in today: when is the apartment ready?",
                    "message": "A guest arrives today and asks to check in early. When will the departure cleaning of this apartment be finished, and is any repair planned in it today? Please reply with a time." },
        "next": { "worked": "tell_asked", "failed": "hand_over" } },
      { "id": "tell_asked", "type": "agent_decides", "title": "Tell the guest we are asking",
        "fields": { "goal": "Tell the guest in one or two sentences that we asked the cleaning partner when the apartment is ready and that you write the time here today. Give them something for the wait: a café near the apartment (webLookup, no personal data in the query). Never promise an early time or a price before the cleaning partner answers: our pages disagree on whether an early check-in is free or paid.",
                    "tools": ["reply", "webLookup"] },
        "next": { "worked": "ready", "failed": "ready" } },
      { "id": "ready", "type": "wait", "title": "Cleaning partner says when",
        "fields": { "for": "partner.reported", "what": "the cleaning partner says when the apartment is ready", "minutes": 180 },
        "next": { "worked": "tell_time", "timed_out": "hand_over" } },
      { "id": "tell_time", "type": "agent_decides", "title": "Tell the guest the time",
        "fields": { "goal": "From the cleaning partner's answer: when the departure cleaning is finished and no repair is planned, tell the guest the apartment is ready from 12:00 (before noon) or that they can come now (after noon). stepDone failed when the apartment cannot be ready before the usual check-in time.",
                    "tools": ["reply"] },
        "next": { "worked": "resolve", "failed": "usual_time" } },
      { "id": "usual_time", "type": "resolve_case", "title": "Resolve: usual time",
        "fields": { "guestLine": "I am sorry, the apartment cannot be ready earlier today. It is ready at the usual check-in time, and I will write here if that changes." }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "See you soon, and safe travels!" }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the cleaning partner did not answer: call them and give the guest a time today" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000105', '8a0c1f3e-5b1d-4c2a-9f00-000000000005', 'HOW_WE_WORK 3: a guest wants to stay longer (S07)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "extension", "condition": "The guest wants to stay longer than booked: more nights or a later departure date." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 360 },
  "graph": {
    "start": "check",
    "steps": [
      { "id": "check", "type": "agent_decides", "title": "Check availability, offer the nights",
        "fields": { "goal": "Call extendStay with the new departure date the guest named, or with nothing when they named none. In code it checks whether the apartment is free and tells the guest until when and what a night costs. Do not reply yourself. stepDone worked when the guest got an offer; failed when the apartment is taken for those nights.",
                    "tools": ["extendStay"] },
        "next": { "worked": "answer", "failed": "taken" } },
      { "id": "answer", "type": "wait", "title": "Guest answers the offer",
        "fields": { "for": "guest.said", "what": "the guest answers whether they want the extra nights", "minutes": 240 },
        "next": { "worked": "accepted", "timed_out": "no_answer" } },
      { "id": "accepted", "type": "branch", "title": "Guest says yes?",
        "fields": { "condition": "The guest says yes to the extension offer." },
        "next": { "worked": "book", "failed": "declined" } },
      { "id": "book", "type": "agent_decides", "title": "Book the nights, move the departure cleaning",
        "fields": { "goal": "The guest said yes: call extendStay with accept: true. It books the nights, moves the departure cleaning of the original booking and the door codes, emails the cleaning partner and sends the payment link. Do not reply yourself. stepDone failed only when it could not be booked.",
                    "tools": ["extendStay"] },
        "next": { "worked": "booked", "failed": "hand_over" } },
      { "id": "taken", "type": "tell_guest", "title": "Tell the guest it is taken",
        "fields": { "message": "I am sorry, your apartment is booked by another guest for those nights. A colleague is looking for another apartment for the extra nights and will write to you here today." },
        "next": { "worked": "alternatives" } },
      { "id": "alternatives", "type": "hand_to_person", "title": "Hand over: offer alternatives",
        "fields": { "reason": "rule", "note": "the apartment is taken: offer an alternative for the extra nights today. A new booking made by hand needs the departure cleaning of the original booking removed" }, "next": {} },
      { "id": "booked", "type": "resolve_case", "title": "Resolve: booked", "fields": {}, "next": {} },
      { "id": "declined", "type": "resolve_case", "title": "Resolve: the guest does not want it",
        "fields": { "guestLine": "All right, your booking stays as it is. Enjoy the rest of your stay!" }, "next": {} },
      { "id": "no_answer", "type": "resolve_case", "title": "Resolve: no answer",
        "fields": { "guestLine": "I have not heard back, so your booking stays as it is. Write here if you still want to stay longer." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the extension could not be booked in code: accept it on the booking platform or book it by hand, and remove the old departure cleaning" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000106', '8a0c1f3e-5b1d-4c2a-9f00-000000000006', 'HOW_WE_WORK 4: a guest asks for a parking space (S05, S14)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "parking", "condition": "The guest asks for a parking space or a garage for their car during the stay." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 60 },
  "graph": {
    "start": "has_parking",
    "steps": [
      { "id": "has_parking", "type": "branch", "title": "Does the building have parking of ours?",
        "fields": { "condition": "Knowledge says this building has parking spaces Arbio rents to guests (a garage with a parking calendar)." },
        "next": { "worked": "checking", "failed": "elsewhere" } },
      { "id": "elsewhere", "type": "agent_decides", "title": "Recommend the nearest garage",
        "fields": { "goal": "This apartment has no parking space of ours, or none is free: tell the guest and recommend the nearest other garage (webLookup for a public parking garage near the apartment's street, no personal data in the query).",
                    "tools": ["reply", "webLookup"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "checking", "type": "tell_guest", "title": "Tell the guest how it works",
        "fields": { "message": "I am checking the parking calendar for you now. If a space is free, we hold it for you and send you a payment link; the instructions for the garage follow once it is paid." },
        "next": { "worked": "hold" } },
      { "id": "hold", "type": "hand_to_person", "title": "Hand over: hold, payment link, then book",
        "fields": { "reason": "rule", "note": "check the parking calendar. Free: hold the space with the reservation number and send the payment link; book it and send the garage instructions only once paid; no payment: one reminder, then release the hold. Full: tell the guest and recommend the nearest other garage" }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case", "fields": {}, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000107', '8a0c1f3e-5b1d-4c2a-9f00-000000000007', 'HOW_WE_WORK 5: a guest asks for a baby cot or another item (S14, S05)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "items", "condition": "The guest asks for an item for their stay (a travel cot, a high chair, more towels or blankets), or says something that should be in the apartment is missing (towels, bed linen, kitchen basics)." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 150, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "missing",
    "steps": [
      { "id": "missing", "type": "branch", "title": "Missing, or an extra?",
        "fields": { "condition": "The guest says something that should be in the apartment is missing, rather than asking for an extra item like a travel cot or a high chair." },
        "next": { "worked": "bring_missing", "failed": "bring_extra" } },
      { "id": "bring_extra", "type": "agent_decides", "title": "Item in the building? Job for the cleaning partner",
        "fields": { "goal": "Check in knowledge whether this building has the item in a storage room (not every building has one). If it has: open a bring_item job for the cleaning partner (it is emailed to them) with the item, the apartment and when the guest needs it, and tell the guest when it comes. If it has not, or you cannot tell: stepDone failed and do nothing else.",
                    "tools": ["openJob", "reply"] },
        "next": { "worked": "brought", "failed": "no_item" } },
      { "id": "bring_missing", "type": "agent_decides", "title": "Say sorry, job for the cleaning partner",
        "fields": { "goal": "Say sorry. Open a bring_item job for the cleaning partner with what is missing (urgent when the guest cannot do without it tonight, high otherwise) and tell the guest when it comes. If something is broken rather than missing, open a repair job for Property Management instead.",
                    "tools": ["openJob", "reply"] },
        "next": { "worked": "brought", "failed": "hand_over" } },
      { "id": "no_item", "type": "tell_guest", "title": "Tell the guest there is none",
        "fields": { "message": "I am sorry, there is none in store in your building. A colleague from our guest team is looking for another way and will write to you here." },
        "next": { "worked": "hand_over" } },
      { "id": "brought", "type": "wait", "title": "Item brought",
        "fields": { "for": "job.changed", "what": "the item is in the apartment: every job for this case is done", "minutes": 960 },
        "next": { "worked": "ask_got", "timed_out": "hand_over" } },
      { "id": "ask_got", "type": "ask_guest", "title": "Ask if the guest has it",
        "fields": { "question": "Our cleaning partner says it is in the apartment now. Did you get it, and is everything as you need it?", "waitMinutes": 360 },
        "next": { "worked": "got_it", "timed_out": "resolve_quiet" } },
      { "id": "got_it", "type": "branch", "title": "Guest has it?",
        "fields": { "condition": "The guest says they got it and everything is fine." },
        "next": { "worked": "was_missing", "failed": "hand_over" } },
      { "id": "was_missing", "type": "branch", "title": "Was something essential missing?",
        "fields": { "condition": "Something essential that should have been in the apartment was missing (not an extra the guest asked for)." },
        "next": { "worked": "compensate", "failed": "resolve" } },
      { "id": "compensate", "type": "agent_decides", "title": "Compensation: Guest Experience on weekdays",
        "fields": { "goal": "Something essential was missing. Monday to Friday Guest Experience confirms it and decides about compensation: call askForCompensation with the facts. At weekends Guest Communication decides: call giveCompensation, which stays within the limits. Never promise an amount yourself.",
                    "tools": ["askForCompensation", "giveCompensation"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Enjoy your stay, and write here if you need anything else." }, "next": {} },
      { "id": "resolve_quiet", "type": "resolve_case", "title": "Resolve: no answer",
        "fields": { "guestLine": "It is in your apartment now. Write here if anything is still missing." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the item could not be brought (no storage room, or the job did not finish), or the guest says it is still not right" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000108', '8a0c1f3e-5b1d-4c2a-9f00-000000000008', 'HOW_WE_WORK 7: something in the flat is broken (S05 washing machine, S06 smoke detector)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "repair", "condition": "Something inside the apartment is broken or does not work: an appliance (washing machine, dishwasher, fridge, oven), the toilet, a tap or a small leak inside the apartment, a light or a socket, furniture, a window, a beeping smoke detector. Not for heating or hot water, the wifi, getting in, mould, pests, or a problem of the whole building: those have their own workflows." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 150, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "troubleshoot",
    "steps": [
      { "id": "troubleshoot", "type": "ask_guest", "title": "Troubleshoot with the guest",
        "fields": { "question": "I am sorry about that. What exactly does not work, and what does it show? If there is a reset button, a fuse or a power switch for it, could you try it once and tell me what happens?", "waitMinutes": 30 },
        "next": { "worked": "fixed_remote", "timed_out": "repair_job" } },
      { "id": "fixed_remote", "type": "branch", "title": "Works again?",
        "fields": { "condition": "The guest says it works again after what they tried." },
        "next": { "worked": "resolve_remote", "failed": "repair_job" } },
      { "id": "repair_job", "type": "agent_decides", "title": "Repair job, book a technician", "level": "careful",
        "fields": { "goal": "Open a repair job for Property Management: the closest standard type, a short description with what the guest tried, photos if they sent any, and an urgency: urgent when the guest cannot do without it during the stay (fixed the next day), otherwise low, to fix after the guest leaves. When it needs an outside company, book one with bookTechnician (appliances, electrician, heating_plumbing). Tell the guest what you set in motion: a visit during the stay is announced first and nobody enters if the guest says no. Never promise a date or money before it is booked.",
                    "tools": ["openJob", "bookTechnician", "reply"] },
        "next": { "worked": "during_stay", "failed": "hand_over" } },
      { "id": "during_stay", "type": "branch", "title": "Fixed during the stay?",
        "fields": { "condition": "The repair job is urgent or high and is planned during the guest's stay." },
        "next": { "worked": "repaired", "failed": "after_stay" } },
      { "id": "after_stay", "type": "resolve_case", "title": "Resolve: repair after the stay",
        "fields": { "guestLine": "Thank you for telling us. We repair it after your stay; if it gets worse or you need it after all, write here." }, "next": {} },
      { "id": "repaired", "type": "wait", "title": "Repair done and checked",
        "fields": { "for": "job.changed", "what": "every job for this case is done and Property Management checked the work", "minutes": 960 },
        "next": { "worked": "ask_works", "timed_out": "hand_over" } },
      { "id": "ask_works", "type": "ask_guest", "title": "Ask if it works",
        "fields": { "question": "The repair is done. Does everything work again?", "waitMinutes": 360 },
        "next": { "worked": "works", "timed_out": "hand_over" } },
      { "id": "works", "type": "branch", "title": "Works?",
        "fields": { "condition": "The guest says it works again." },
        "next": { "worked": "compensate", "failed": "hand_over" } },
      { "id": "compensate", "type": "agent_decides", "title": "Compensation within the limits",
        "fields": { "goal": "If the problem made the stay clearly worse (something the guest needed was out for a night or more), give compensation with giveCompensation; code keeps it within the limits and sends anything above them to Guest Experience. Otherwise call stepDone worked and do nothing.",
                    "tools": ["giveCompensation"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Glad it works again. Thank you for your patience!" }, "next": {} },
      { "id": "resolve_remote", "type": "resolve_case", "title": "Resolve: fixed remotely",
        "fields": { "guestLine": "Great, glad it works again. Write here if it happens again." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the repair did not finish in time, the guest did not confirm, or the job was closed but the problem is still there" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000109', '8a0c1f3e-5b1d-4c2a-9f00-000000000009', 'HOW_WE_WORK 8: the wifi does not work (S09)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "wifi, internet", "condition": "The wifi or the internet does not work, or is very slow, in the guest's apartment." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 150, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "details",
    "steps": [
      { "id": "details", "type": "agent_decides", "title": "Send the wifi details again", "level": "fast",
        "fields": { "goal": "Send the guest the wifi name and password again: call giveWifiDetails. Code writes them to the guest; never write a password yourself.",
                    "tools": ["giveWifiDetails"] },
        "next": { "worked": "restart", "failed": "restart" } },
      { "id": "restart", "type": "ask_guest", "title": "Router restart",
        "fields": { "question": "If the router is in your apartment, please unplug it for 30 seconds, plug it in again, wait until its lights are steady and enter the password again. Does the wifi work now?", "waitMinutes": 30 },
        "next": { "worked": "works", "timed_out": "neighbour" } },
      { "id": "works", "type": "branch", "title": "Works now?",
        "fields": { "condition": "The guest says the wifi works now." },
        "next": { "worked": "resolve_ok", "failed": "neighbour" } },
      { "id": "neighbour", "type": "agent_decides", "title": "Neighbouring flat's wifi, where possible",
        "fields": { "goal": "Where possible, share the wifi of a neighbouring flat: if knowledge shows another Arbio apartment in this building with its own wifi, email Property Management (sendEmail to property_management) to share its details with the guest, and tell the guest. You never get a password, so do not write one. If there is no such flat, stepDone failed and do nothing.",
                    "tools": ["sendEmail", "reply"] },
        "next": { "worked": "repair_job", "failed": "repair_job" } },
      { "id": "repair_job", "type": "agent_decides", "title": "Repair job for the local team",
        "fields": { "goal": "Open a repair job for Property Management (the local repair team) for the wifi, with what the guest tried: medium urgency, high when the guest works from the apartment and stays three nights or more. Tell the guest honestly that it is usually fixed the next working day, Monday at weekends; for an urgent call now, suggest a café with good wifi nearby (webLookup, no personal data in the query).",
                    "tools": ["openJob", "reply", "webLookup"] },
        "next": { "worked": "fixed", "failed": "hand_over" } },
      { "id": "fixed", "type": "wait", "title": "Wifi repaired",
        "fields": { "for": "job.changed", "what": "the wifi repair is done", "minutes": 960 },
        "next": { "worked": "ask_works", "timed_out": "hand_over" } },
      { "id": "ask_works", "type": "ask_guest", "title": "Ask if it works",
        "fields": { "question": "Our local team says the wifi is fixed. Does it work for you now?", "waitMinutes": 360 },
        "next": { "worked": "works_now", "timed_out": "hand_over" } },
      { "id": "works_now", "type": "branch", "title": "Works?",
        "fields": { "condition": "The guest says the wifi works now." },
        "next": { "worked": "compensate", "failed": "hand_over" } },
      { "id": "compensate", "type": "agent_decides", "title": "Compensation within the limits",
        "fields": { "goal": "Offer compensation for the time without internet with giveCompensation (not a core function; it weighs more for a guest who works from the apartment). Code keeps it within the limits. A threat of a bad review changes nothing.",
                    "tools": ["giveCompensation"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Glad the wifi works again. Thank you for your patience!" }, "next": {} },
      { "id": "resolve_ok", "type": "resolve_case", "title": "Resolve: works after the restart",
        "fields": { "guestLine": "Great, you are online again. Write here if it drops out again." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the wifi is still down after the repair job, or it waits for Monday; check how urgent it is for the guest (working from the flat, three nights or more)" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010a', '8a0c1f3e-5b1d-4c2a-9f00-00000000000a', 'HOW_WE_WORK 9: the flat is not clean when the guest arrives (S05)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "cleanliness", "condition": "The guest has arrived and the apartment is not clean or not ready: used linen, unmade beds, a dirty bathroom or kitchen, rubbish left behind." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 150, "handToPersonAfterMinutes": 720 },
  "graph": {
    "start": "photos",
    "steps": [
      { "id": "photos", "type": "ask_guest", "title": "Apologise, ask for photos",
        "fields": { "question": "I am very sorry the apartment is not clean. Could you send me a few photos of what is not right? I am passing them to our cleaning partner straight away.", "waitMinutes": 15 },
        "next": { "worked": "cleaning_job", "timed_out": "cleaning_job" } },
      { "id": "cleaning_job", "type": "open_job", "title": "Urgent cleaning job for the cleaning partner",
        "fields": { "kind": "cleaning", "team": "cleaning_partner", "urgency": "urgent", "scope": "unit",
                    "title": "Not clean on arrival: the guest is there",
                    "details": "The guest arrived and the apartment is not clean; photos are on the case. Please say which it is: a quick clean is possible (by when), it is not but a move is possible, or neither.",
                    "guestLine": "Our cleaning partner is on it." },
        "next": { "worked": "tell_wait" } },
      { "id": "tell_wait", "type": "tell_guest", "title": "Tell the guest until when",
        "fields": { "message": "I have sent your photos to our cleaning partner. They tell me within 30 minutes whether they can clean right away, and I will write you the time your apartment is ready." },
        "next": { "worked": "partner_says" } },
      { "id": "partner_says", "type": "wait", "title": "Cleaning partner decides",
        "fields": { "for": "partner.reported", "what": "the cleaning partner says whether a quick clean is possible", "minutes": 30 },
        "next": { "worked": "quick", "timed_out": "chase" } },
      { "id": "chase", "type": "send_email", "title": "Chase the cleaning partner",
        "fields": { "to": "cleaning_partner", "subject": "Urgent: a guest is waiting in an apartment that is not clean",
                    "message": "The guest is waiting. Please tell us now whether a quick clean is possible and by when, or whether a move is needed." },
        "next": { "worked": "partner_again", "failed": "hand_over" } },
      { "id": "partner_again", "type": "wait", "title": "Cleaning partner decides, second try",
        "fields": { "for": "partner.reported", "what": "the cleaning partner says whether a quick clean is possible", "minutes": 30 },
        "next": { "worked": "quick", "timed_out": "hand_over" } },
      { "id": "quick", "type": "branch", "title": "Quick clean possible?",
        "fields": { "condition": "The cleaning partner says a quick clean is possible." },
        "next": { "worked": "quick_clean", "failed": "move_possible" } },
      { "id": "quick_clean", "type": "agent_decides", "title": "Time, luggage, café tip",
        "fields": { "goal": "Tell the guest the time the apartment will be ready (from the cleaning partner's answer), that they can leave their luggage in the apartment, and give them a café tip nearby (webLookup, no personal data in the query).",
                    "tools": ["reply", "webLookup"] },
        "next": { "worked": "cleaned", "failed": "cleaned" } },
      { "id": "cleaned", "type": "wait", "title": "Cleaning done",
        "fields": { "for": "job.changed", "what": "the cleaning job is done", "minutes": 240 },
        "next": { "worked": "ask_clean", "timed_out": "hand_over" } },
      { "id": "ask_clean", "type": "ask_guest", "title": "Ask if it is clean now",
        "fields": { "question": "The cleaning is done. Is everything clean and as it should be now?", "waitMinutes": 240 },
        "next": { "worked": "clean_ok", "timed_out": "hand_over" } },
      { "id": "clean_ok", "type": "branch", "title": "Clean now?",
        "fields": { "condition": "The guest says the apartment is clean now." },
        "next": { "worked": "compensate", "failed": "hand_over" } },
      { "id": "compensate", "type": "agent_decides", "title": "Compensation within the limits",
        "fields": { "goal": "The guest arrived to an apartment that was not clean and had to wait: give compensation with giveCompensation (a core function only when the bed could not be used). Code keeps it within the limits. Do not reply about the amount yourself.",
                    "tools": ["giveCompensation"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "move_possible", "type": "branch", "title": "Move possible?",
        "fields": { "condition": "The cleaning partner says a quick clean is not possible, but a move to another apartment is." },
        "next": { "worked": "tell_move", "failed": "to_guest_experience" } },
      { "id": "tell_move", "type": "tell_guest", "title": "Tell the guest about the move",
        "fields": { "message": "I am sorry, the apartment cannot be cleaned quickly. A colleague is holding the closest free apartment for you, in your building first, and writes to you here with one option. If it does not suit you, we cancel your booking with a full refund." },
        "next": { "worked": "hand_move" } },
      { "id": "hand_move", "type": "hand_to_person", "title": "Hand over: offer the closest flat",
        "fields": { "reason": "rule", "note": "no quick clean, a move is possible: offer the closest apartment, the same building first; if the guest says no, cancel with a full refund" }, "next": {} },
      { "id": "to_guest_experience", "type": "send_email", "title": "Email Guest Experience",
        "fields": { "to": "guest_experience", "subject": "Not clean on arrival: no quick clean, no move",
                    "message": "The apartment cannot be cleaned quickly and no other apartment is free. The booking is cancelled with a full refund; please take over the case for the guest." },
        "next": { "worked": "tell_cancel", "failed": "tell_cancel" } },
      { "id": "tell_cancel", "type": "tell_guest", "title": "Tell the guest: full refund",
        "fields": { "message": "I am very sorry: the apartment cannot be cleaned in time and we have no other apartment free. Your booking is cancelled with a full refund, and a colleague from our guest team writes to you here." },
        "next": { "worked": "hand_cancel" } },
      { "id": "hand_cancel", "type": "hand_to_person", "title": "Hand over: cancel with a full refund",
        "fields": { "reason": "rule", "note": "neither a quick clean nor a move: cancel with a full refund, the case goes to Guest Experience" }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Thank you for your patience, and enjoy your stay." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the cleaning partner did not answer, the cleaning did not finish, or the guest says it is still not clean" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010b', '8a0c1f3e-5b1d-4c2a-9f00-00000000000b', 'HOW_WE_WORK 10: a guest has to move to another flat, also for double bookings (S03, S08)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "move", "condition": "The guest cannot stay in the apartment and needs another one: someone else is already living in it (a double booking), or it cannot be used (mould, no water, a health risk) and the guest asks to move. Not for an apartment that is only not clean on arrival." },
  "level": "careful",
  "time_budget_seconds": 90,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "needed",
    "steps": [
      { "id": "needed", "type": "branch", "title": "Is a move really needed?",
        "fields": { "condition": "A move is really needed: the problem cannot be fixed within 1 to 3 hours, or the apartment cannot be used now." },
        "next": { "worked": "find", "failed": "fix_instead" } },
      { "id": "fix_instead", "type": "agent_decides", "title": "Fix it, the guest stays",
        "fields": { "goal": "The problem can be fixed within 1 to 3 hours and the apartment is usable, so the guest stays: say so honestly, open the job for the team that does the work (book an outside company with bookTechnician when it needs one) and tell the guest when it is fixed and that you write at every change.",
                    "tools": ["openJob", "bookTechnician", "reply"] },
        "next": { "worked": "fix_done", "failed": "hand_over" } },
      { "id": "fix_done", "type": "wait", "title": "Fixed",
        "fields": { "for": "job.changed", "what": "every job for this case is done", "minutes": 480 },
        "next": { "worked": "ask_fixed", "timed_out": "hand_over" } },
      { "id": "ask_fixed", "type": "ask_guest", "title": "Ask if all is well",
        "fields": { "question": "The work is done. Is everything all right in the apartment now?", "waitMinutes": 360 },
        "next": { "worked": "fixed", "timed_out": "hand_over" } },
      { "id": "fixed", "type": "branch", "title": "All right now?",
        "fields": { "condition": "The guest says everything is all right now." },
        "next": { "worked": "resolve_fixed", "failed": "hand_over" } },
      { "id": "find", "type": "agent_decides", "title": "Find and hold a replacement, one option",
        "fields": { "goal": "Call findAnotherPlace. In code it looks for a replacement in this order: same building and same type, same building and equal or better, nearby and the same category, anywhere in the city, for the same number of guests and beds, and holds it for Central Ops before the guest hears of it. It tells the guest what happens next: one option, an honest apology, any downgrade said clearly. Do not reply yourself; never promise a flat, a hotel or an amount. stepDone failed when nothing could be prepared.",
                    "tools": ["findAnotherPlace"] },
        "next": { "worked": "answered", "failed": "no_flat" } },
      { "id": "answered", "type": "wait", "title": "Guest says yes or no, move done",
        "fields": { "for": "job.changed", "what": "the move is settled: the guest said yes and was moved, or said no and the booking was cancelled", "minutes": 1080 },
        "next": { "worked": "moved", "timed_out": "hand_over" } },
      { "id": "moved", "type": "branch", "title": "Did the guest move?",
        "fields": { "condition": "The guest said yes and moved to the other apartment." },
        "next": { "worked": "settled", "failed": "cancelled" } },
      { "id": "settled", "type": "ask_guest", "title": "Guest confirms the new flat",
        "fields": { "question": "Have you settled in to the new apartment, and is everything all right there? If you did not get the new check-in details, tell me and I send them again.", "waitMinutes": 240 },
        "next": { "worked": "settled_ok", "timed_out": "hand_over" } },
      { "id": "settled_ok", "type": "branch", "title": "All right in the new flat?",
        "fields": { "condition": "The guest says everything is all right in the new apartment." },
        "next": { "worked": "central_ops", "failed": "hand_over" } },
      { "id": "central_ops", "type": "send_email", "title": "Central Ops: cleanings of both flats",
        "fields": { "to": "central_ops", "subject": "Move done: check the cleanings of both apartments",
                    "message": "A guest moved to another apartment. Please make sure the cleanings of both apartments are right (the old departure cleaning moved or removed, the new one planned), block the empty apartment, and check that the automatic messages still go out for the moved booking." },
        "next": { "worked": "property_management", "failed": "property_management" } },
      { "id": "property_management", "type": "send_email", "title": "Tell Property Management",
        "fields": { "to": "property_management", "subject": "An apartment is empty and blocked after a move",
                    "message": "A guest moved out of this apartment. It is blocked; please look at what made it unusable." },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "cancelled", "type": "resolve_case", "title": "Resolve: cancelled and refunded",
        "fields": { "guestLine": "I am sorry it did not work out. Your booking is cancelled and the nights you do not stay are refunded." }, "next": {} },
      { "id": "no_flat", "type": "tell_guest", "title": "No flat free",
        "fields": { "message": "I am very sorry: no apartment is free that fits your group. You can cancel the nights you do not use for free; a colleague takes care of it and writes to you here." },
        "next": { "worked": "hand_over" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Welcome to your new apartment. Write here if you need anything." }, "next": {} },
      { "id": "resolve_fixed", "type": "resolve_case", "title": "Resolve: fixed, the guest stayed",
        "fields": { "guestLine": "Glad everything is all right now. Enjoy your stay!" }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "no flat is free, the guest did not answer (no answer is not a yes), or the new flat is not right. A group is split only if they agree; cancelling within 48 hours of arrival is punished by the platforms" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010c', '8a0c1f3e-5b1d-4c2a-9f00-00000000000c', 'HOW_WE_WORK 11: a building emergency at night or on a weekend (S04)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "building", "condition": "A problem that may be the whole building's, not only this apartment: water coming from the ceiling or a leak, no heating or hot water for the building, no water, a power cut, a stuck lift, a broken house door. Most of all at night and at the weekend, or when other guests in the building report the same." },
  "level": "careful",
  "time_budget_seconds": 60,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 720 },
  "graph": {
    "start": "danger",
    "steps": [
      { "id": "danger", "type": "ask_guest", "title": "Danger first, building or flat?",
        "fields": { "question": "I am sorry, we are on it. First: is anyone in danger or hurt? If so, please call 112 now. And: do your neighbours have the same problem, is water coming from the ceiling, or is it the lift or the house door?", "waitMinutes": 5 },
        "next": { "worked": "in_danger", "timed_out": "call_lead" } },
      { "id": "in_danger", "type": "branch", "title": "Anyone in danger?",
        "fields": { "condition": "Someone is in danger or hurt: water near electricity, smoke or a smell of gas, someone stuck in the lift, someone unwell in the cold." },
        "next": { "worked": "call_112", "failed": "building" } },
      { "id": "call_112", "type": "tell_guest", "title": "Guest calls 112",
        "fields": { "message": "Please call 112 now if you have not yet. I am calling the Property Management lead on duty at the same time." },
        "next": { "worked": "call_lead" } },
      { "id": "call_lead", "type": "notify_on_call", "title": "Call the Property Management lead on duty",
        "fields": { "who": "property_management_on_call", "message": "Building emergency: someone may be in danger, or the guest did not answer whether anyone is. Please call the guest and decide what is needed." },
        "next": { "worked": "building", "failed": "building" } },
      { "id": "building", "type": "branch", "title": "The building, or only this flat?",
        "fields": { "condition": "It is the building, not only this apartment: neighbours or other guests in the building report the same (see nearby), water comes from the ceiling, or it is the lift, the house door, or the building's heating, water or power." },
        "next": { "worked": "building_job", "failed": "unit_only" } },
      { "id": "unit_only", "type": "agent_decides", "title": "Only this flat: the normal repair way",
        "fields": { "goal": "Only this apartment: the normal repair way (Something in the flat is broken). Open an urgent repair job for Property Management, book an outside company for the trade with bookTechnician, and tell the guest what you set in motion and that you write at every change.",
                    "tools": ["openJob", "bookTechnician", "reply"] },
        "next": { "worked": "unit_fixed", "failed": "hand_over" } },
      { "id": "unit_fixed", "type": "wait", "title": "Repair done",
        "fields": { "for": "job.changed", "what": "every job for this case is done", "minutes": 600 },
        "next": { "worked": "ask_fixed", "timed_out": "hand_over" } },
      { "id": "ask_fixed", "type": "ask_guest", "title": "Ask if it works",
        "fields": { "question": "The repair is done. Does everything work again?", "waitMinutes": 100 },
        "next": { "worked": "fixed", "timed_out": "hand_over" } },
      { "id": "fixed", "type": "branch", "title": "Works?",
        "fields": { "condition": "The guest says it works again." },
        "next": { "worked": "resolve", "failed": "hand_over" } },
      { "id": "building_job", "type": "open_job", "title": "Building job for Property Management",
        "fields": { "kind": "check", "team": "property_management", "urgency": "urgent", "scope": "building",
                    "title": "Building emergency: call the building management",
                    "details": "Call the building management's emergency line and log every call. No answer or no plan in 15 minutes: call again. No plan in 60 minutes: the Property Management lead decides about spending money or a move. Nobody from Arbio or the cleaning partner touches the heating, hot water, the lift or the building's wiring. If the heating of the whole building is out at night, assume no fix before the morning.",
                    "guestLine": "Our local team is calling the building management." },
        "next": { "worked": "email_bm" } },
      { "id": "email_bm", "type": "agent_decides", "title": "Emergency email to the building management",
        "fields": { "goal": "Draft the emergency email to the building management with emailBuildingManagement, the facts in German: what, since when, which apartments, who is staying. Property Management sends it. stepDone failed when no building management is on file.",
                    "tools": ["emailBuildingManagement"] },
        "next": { "worked": "first_message", "failed": "no_contact" } },
      { "id": "no_contact", "type": "notify_on_call", "title": "No building management on file",
        "fields": { "who": "property_management_on_call", "message": "Building emergency: no building management contact on file for this building. Please find and call their emergency line." },
        "next": { "worked": "first_message", "failed": "first_message" } },
      { "id": "first_message", "type": "tell_guest", "title": "What happens next",
        "fields": { "message": "Here is what happens next: it is a problem of the building, so our local team is calling the building management's emergency line now. I will write to you at least every 30 minutes, also when there is no news. Please do not touch the heating, the boiler, the lift or the wiring yourself." },
        "next": { "worked": "wait15" } },
      { "id": "wait15", "type": "wait", "title": "15 minutes",
        "fields": { "for": "guest.said", "what": "the guest says it works again", "minutes": 15 },
        "next": { "worked": "resolve", "timed_out": "call_again" } },
      { "id": "call_again", "type": "notify_on_call", "title": "No plan in 15 minutes: call again",
        "fields": { "who": "property_management_on_call", "message": "15 minutes: if the building management has not answered or has no plan, call their emergency line again and log the call." },
        "next": { "worked": "wait30", "failed": "wait30" } },
      { "id": "wait30", "type": "wait", "title": "Until 30 minutes",
        "fields": { "for": "guest.said", "what": "the guest says it works again", "minutes": 15 },
        "next": { "worked": "resolve", "timed_out": "update30" } },
      { "id": "update30", "type": "agent_decides", "title": "Update the guest (30 minutes)",
        "fields": { "goal": "Update the guest: what we know, what happens next, and that you write again within 30 minutes. If the building's heating is out at night, say honestly that a fix before the morning is unlikely, and what helps until then.",
                    "tools": ["reply"] },
        "next": { "worked": "wait60", "failed": "wait60" } },
      { "id": "wait60", "type": "wait", "title": "Until 60 minutes",
        "fields": { "for": "guest.said", "what": "the guest says it works again", "minutes": 30 },
        "next": { "worked": "resolve", "timed_out": "lead_decides" } },
      { "id": "lead_decides", "type": "notify_on_call", "title": "No plan in 60 minutes: the lead decides",
        "fields": { "who": "property_management_on_call", "message": "60 minutes without a plan from the building management: the Property Management lead decides about spending money or a move for the guests." },
        "next": { "worked": "update", "failed": "update" } },
      { "id": "update", "type": "agent_decides", "title": "Update the guest (every 30 minutes)",
        "fields": { "goal": "Update the guest: what we know, what happens next, and that you write again within 30 minutes, also when there is no news. If the building's heating is out at night, say honestly that a fix before the morning is unlikely, and what helps until then.",
                    "tools": ["reply"] },
        "next": { "worked": "every30", "failed": "every30" } },
      { "id": "every30", "type": "wait", "title": "30 minutes",
        "fields": { "for": "guest.said", "what": "the guest says it works again", "minutes": 30 },
        "next": { "worked": "resolve", "timed_out": "update" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Good to hear it works again. Thank you for your patience." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "mark it solved, contained or open and hand it over; in the morning the local team confirms that it owns the case" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010d', '8a0c1f3e-5b1d-4c2a-9f00-00000000000d', 'S10: noise complaints (no process in HOW_WE_WORK)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "noise", "condition": "Noise: the guest complains about noise (neighbours, the staircase, the street, building work), or says that neighbours, the building management or the police complained about noise from their own stay." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "own_noise",
    "steps": [
      { "id": "own_noise", "type": "branch", "title": "Noise from this stay?",
        "fields": { "condition": "The complaint is about noise from this guest's own stay (neighbours, the building management or the police complained about them)." },
        "next": { "worked": "house_rules", "failed": "where_from" } },
      { "id": "house_rules", "type": "tell_guest", "title": "Remind the guest of the house rules",
        "fields": { "message": "Thank you for telling us. Please keep to the building's quiet hours at night, keep music low on the terrace and in the staircase, and keep to the number of guests on your booking. The building management passes further complaints on to the owner." },
        "next": { "worked": "tell_pm" } },
      { "id": "tell_pm", "type": "send_email", "title": "Tell Property Management",
        "fields": { "to": "property_management", "subject": "Noise complaint about a current stay",
                    "message": "Neighbours, the building management or the police complained about noise from this stay. The guest was reminded of the house rules. Please answer the building management and talk to the owner (owners talk only to Property Management)." },
        "next": { "worked": "damage_check", "failed": "damage_check" } },
      { "id": "damage_check", "type": "open_job", "title": "Damage check after check-out",
        "fields": { "kind": "check", "team": "cleaning_partner", "urgency": "low", "scope": "reservation",
                    "title": "Check the apartment for damage after a noise complaint",
                    "details": "At the departure cleaning: broken items, stains, cigarette ends, the terrace. Report to Property Management with photos." },
        "next": { "worked": "resolve_own" } },
      { "id": "resolve_own", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "Thank you for your understanding, and enjoy the rest of your stay." }, "next": {} },
      { "id": "where_from", "type": "ask_guest", "title": "Where does it come from?",
        "fields": { "question": "I am sorry about the noise. Where does it come from (a neighbour, the staircase, the street, building work), and since when?", "waitMinutes": 30 },
        "next": { "worked": "act", "timed_out": "act" } },
      { "id": "act", "type": "agent_decides", "title": "Explain, or ask Property Management",
        "fields": { "goal": "If knowledge announces building work at this time, tell the guest what it is and until when. If it is neighbours or the staircase at night, email Property Management (sendEmail to property_management) to contact the building management, and tell the guest what you did. Never contact the neighbours or the owner yourself.",
                    "tools": ["reply", "sendEmail"] },
        "next": { "worked": "quiet", "failed": "quiet" } },
      { "id": "quiet", "type": "wait", "title": "Quiet again",
        "fields": { "for": "guest.said", "what": "the guest says it is quiet now", "minutes": 720 },
        "next": { "worked": "resolve_quiet", "timed_out": "resolve_later" } },
      { "id": "resolve_quiet", "type": "resolve_case", "title": "Resolve: quiet",
        "fields": { "guestLine": "Glad it is quiet now. Sleep well!" }, "next": {} },
      { "id": "resolve_later", "type": "resolve_case", "title": "Resolve: no news",
        "fields": { "guestLine": "I hope it is quieter now. Write here if the noise comes back." }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010e', '8a0c1f3e-5b1d-4c2a-9f00-00000000000e', 'S11: pests and bed bugs (no process in HOW_WE_WORK)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "pests", "condition": "The guest reports pests in the apartment: bed bugs or bites in the bed, cockroaches, mice or other vermin." },
  "level": "careful",
  "time_budget_seconds": 60,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 720 },
  "graph": {
    "start": "photos",
    "steps": [
      { "id": "photos", "type": "ask_guest", "title": "Apologise, ask for photos",
        "fields": { "question": "I am very sorry. Could you send me photos of the insects and of where you saw them? Please keep your suitcase closed and off the bed and the floor.", "waitMinutes": 30 },
        "next": { "worked": "pest_job", "timed_out": "pest_job" } },
      { "id": "pest_job", "type": "open_job", "title": "Urgent job: pest control",
        "fields": { "kind": "repair", "team": "property_management", "urgency": "urgent", "scope": "unit",
                    "title": "Pests reported: pest control needed",
                    "details": "The guest reports pests (photos on the case). Pest control checks the apartment; nobody new checks in before it is cleared. Property Management tells the owner before anyone enters. Bed bug treatment needs two visits, 14 days apart.",
                    "guestLine": "Our local team is arranging pest control." },
        "next": { "worked": "book_pest" } },
      { "id": "book_pest", "type": "book_technician", "title": "Book pest control",
        "fields": { "job": "pest_job", "trade": "pest_control", "message": "Suspected pests (photos on the case). Please send your earliest visit and the price; bed bugs may need a second visit." },
        "next": { "worked": "tell_pm", "failed": "tell_pm" } },
      { "id": "tell_pm", "type": "send_email", "title": "Tell Property Management: owner, next guests",
        "fields": { "to": "property_management", "subject": "Pests in an apartment: the owner and the next guests",
                    "message": "A guest reports pests. Pest control is asked (or needs finding, if none could be booked). Please tell the owner, and decide with Central Ops whether the next guests must move until pest control cleared the apartment." },
        "next": { "worked": "another_place", "failed": "another_place" } },
      { "id": "another_place", "type": "agent_decides", "title": "Another place to stay, or money to Guest Experience",
        "fields": { "goal": "The guest should not have to sleep with pests. If they want to leave, call findAnotherPlace (it prepares options for Central Ops and tells the guest). If they already left or booked a hotel themselves, call askForCompensation instead with the facts (reason left_flat: what they paid, the nights they do not use). Never promise an amount.",
                    "tools": ["findAnotherPlace", "askForCompensation"] },
        "next": { "worked": "resolve", "failed": "hand_over" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "I am sorry again for this. I keep you posted here on everything that is still open." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "pests: the guest needs another place to stay or money back, and the owner and the next arrivals must be told" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000010f', '8a0c1f3e-5b1d-4c2a-9f00-00000000000f', 'S13: pets (no process in HOW_WE_WORK)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "pets", "condition": "The guest asks whether they may bring a pet (a dog, a cat) to the apartment." },
  "level": "balanced",
  "time_budget_seconds": 30,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 60 },
  "graph": {
    "start": "allowed",
    "steps": [
      { "id": "allowed", "type": "branch", "title": "Clearly allowed?",
        "fields": { "condition": "Knowledge clearly says pets are allowed in this apartment and in its building. \"Pets on request\" on a booking page is not enough." },
        "next": { "worked": "welcome", "failed": "ask_pm" } },
      { "id": "welcome", "type": "tell_guest", "title": "Say yes, with the house rules",
        "fields": { "message": "Good news: your pet is welcome. Please keep it off the beds and the sofa, and do not leave it alone in the apartment for long." },
        "next": { "worked": "tell_cleaning" } },
      { "id": "tell_cleaning", "type": "send_email", "title": "Tell the cleaning partner",
        "fields": { "to": "cleaning_partner", "subject": "A pet stays in this apartment",
                    "message": "A guest brings a pet. Please plan more time for the departure cleaning (hair on the sofa and the floors)." },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "ask_pm", "type": "send_email", "title": "Ask Property Management",
        "fields": { "to": "property_management", "subject": "A guest asks to bring a pet",
                    "message": "A guest asks whether they may bring a pet. The booking page may say \"pets on request\". Please check the owner's and the building's rules (some buildings forbid dogs) and answer today." },
        "next": { "worked": "tell_asked", "failed": "tell_asked" } },
      { "id": "tell_asked", "type": "tell_guest", "title": "Tell the guest we check today",
        "fields": { "message": "Thank you for asking first. I am checking with our local team whether pets are allowed in this building and will answer you here today." },
        "next": { "worked": "hand_over" } },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand over: answer today",
        "fields": { "reason": "rule", "note": "answer the guest today once Property Management checked the owner's and the building's rules. If pets are not allowed and the guest wants to cancel, decide about a free cancellation" }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case",
        "fields": { "guestLine": "See you both soon!" }, "next": {} }
    ]
  }
}
$workflow$),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000110', '8a0c1f3e-5b1d-4c2a-9f00-000000000010', 'Compensation and old promises (S12, S09, S05), from "Rules that hold for most cases"', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "compensation", "condition": "The guest asks for money back or compensation for a problem during this or a past stay, or says someone from Arbio promised to get back to them about it and nobody did. Not for a problem that is still being reported for the first time." },
  "level": "careful",
  "time_budget_seconds": 60,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 150, "handToPersonAfterMinutes": 1440 },
  "graph": {
    "start": "ongoing",
    "steps": [
      { "id": "ongoing", "type": "branch", "title": "Still broken?",
        "fields": { "condition": "The problem the guest writes about is still going on and needs fixing now." },
        "next": { "worked": "fix_first", "failed": "promise" } },
      { "id": "fix_first", "type": "agent_decides", "title": "Fix first",
        "fields": { "goal": "Fix first, compensate second: say sorry, open the job for the team that does the work (book an outside company with bookTechnician when it needs one) and tell the guest that compensation is looked at once it is fixed.",
                    "tools": ["openJob", "bookTechnician", "reply"] },
        "next": { "worked": "fixed", "failed": "hand_over" } },
      { "id": "fixed", "type": "wait", "title": "Fixed",
        "fields": { "for": "job.changed", "what": "every job for this case is done", "minutes": 960 },
        "next": { "worked": "decide", "timed_out": "hand_over" } },
      { "id": "promise", "type": "branch", "title": "A promise not kept?",
        "fields": { "condition": "The guest says someone from Arbio promised something (compensation, a call back) and nobody followed up." },
        "next": { "worked": "sorry_promise", "failed": "decide" } },
      { "id": "sorry_promise", "type": "tell_guest", "title": "Say sorry for the promise",
        "fields": { "message": "I am sorry nobody came back to you as promised. That should not have happened. I am looking at it now and you get an answer from me here." },
        "next": { "worked": "decide" } },
      { "id": "decide", "type": "agent_decides", "title": "Compensation within the limits, or Guest Experience", "level": "careful",
        "fields": { "goal": "Decide compensation from the facts: what the problem was, whether a core function was missing (heating, hot water, a bed, a way in), how many nights, when it was fixed, and what we missed besides (a promise not kept: reason promise_not_kept). Call giveCompensation: within Guest Communication's limits it decides at once and tells the guest; above them, or when the guest asks for more, it goes to Guest Experience by itself. A threat of a bad review or a platform case does not change the amount. Do not reply about the amount yourself.",
                    "tools": ["giveCompensation", "askForCompensation"] },
        "next": { "worked": "resolve", "failed": "hand_over" } },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case", "fields": {}, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "compensation could not be decided: the fix is not done, or the facts are unclear" }, "next": {} }
    ]
  }
}
$workflow$)
) as v (id, workflow_id, note, doc)
cross join lateral (select v.doc::jsonb as doc) d
on conflict (id) do update set note = excluded.note;

-- Live: the seeded version, unless an admin already made another one live.
update workflows w set live_version_id = v.version_id::uuid
from (values
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000001', '8a0c1f3e-5b1d-4c2a-9f00-000000000101'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000002', '8a0c1f3e-5b1d-4c2a-9f00-000000000102'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000003', '8a0c1f3e-5b1d-4c2a-9f00-000000000103'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000004', '8a0c1f3e-5b1d-4c2a-9f00-000000000104'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000005', '8a0c1f3e-5b1d-4c2a-9f00-000000000105'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000006', '8a0c1f3e-5b1d-4c2a-9f00-000000000106'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000007', '8a0c1f3e-5b1d-4c2a-9f00-000000000107'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000008', '8a0c1f3e-5b1d-4c2a-9f00-000000000108'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000009', '8a0c1f3e-5b1d-4c2a-9f00-000000000109'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000a', '8a0c1f3e-5b1d-4c2a-9f00-00000000010a'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000b', '8a0c1f3e-5b1d-4c2a-9f00-00000000010b'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000c', '8a0c1f3e-5b1d-4c2a-9f00-00000000010c'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000d', '8a0c1f3e-5b1d-4c2a-9f00-00000000010d'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000e', '8a0c1f3e-5b1d-4c2a-9f00-00000000010e'),
  ('8a0c1f3e-5b1d-4c2a-9f00-00000000000f', '8a0c1f3e-5b1d-4c2a-9f00-00000000010f'),
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000010', '8a0c1f3e-5b1d-4c2a-9f00-000000000110')
) as v (workflow_id, version_id)
where w.id = v.workflow_id::uuid and w.live_version_id is null
  and exists (select 1 from workflow_versions x where x.id = v.version_id::uuid and x.status = 'published');

-- Stay longer, version 2 (package 32): when the next guest is in the way,
-- extendStay offers the nights in another free apartment itself (same
-- building first) and books it there on the guest's yes, instead of handing
-- over. A guest who names another date is asked again. Made live only while
-- the live version is still the seeded first one: an admin's own choice stays.
insert into workflow_versions (id, workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, note, created_by_id, published_by_id, published_at)
select v.id::uuid, v.workflow_id::uuid,
       coalesce((select max(x.number) from workflow_versions x where x.workflow_id = v.workflow_id::uuid), 0) + 1,
       'published', d.doc -> 'trigger', d.doc -> 'graph', (d.doc ->> 'level')::agent_level,
       (d.doc ->> 'time_budget_seconds')::integer, d.doc -> 'limits', v.note,
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1),
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1), now()
from (values
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000205', '8a0c1f3e-5b1d-4c2a-9f00-000000000005', 'HOW_WE_WORK 3: a guest wants to stay longer (S07); another apartment when the flat is taken', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "extension", "condition": "The guest wants to stay longer than booked: more nights or a later departure date." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 360 },
  "graph": {
    "start": "check",
    "steps": [
      { "id": "check", "type": "agent_decides", "title": "Check availability, offer the nights",
        "fields": { "goal": "Call extendStay with the new departure date the guest named, or with nothing when they named none. In code it checks whether the apartment is free and tells the guest until when and what a night costs; when the next guest is in the way, it offers the nights in another free apartment itself, or says none is free. Do not reply yourself. stepDone worked when the guest got an answer from the tool; failed only when the tool handed the case to a person (a stay too long for the agent).",
                    "tools": ["extendStay"] },
        "next": { "worked": "answer", "failed": "hand_over" } },
      { "id": "answer", "type": "wait", "title": "Guest answers",
        "fields": { "for": "guest.said", "what": "the guest answers the offer, or names another date", "minutes": 240 },
        "next": { "worked": "accepted", "timed_out": "no_answer" } },
      { "id": "accepted", "type": "branch", "title": "Yes to the offer?",
        "fields": { "condition": "The guest says yes to the nights offered, in their apartment or in the other one." },
        "next": { "worked": "book", "failed": "other_date" } },
      { "id": "other_date", "type": "branch", "title": "Another date?",
        "fields": { "condition": "The guest asks for other dates or another number of nights instead." },
        "next": { "worked": "check", "failed": "declined" } },
      { "id": "book", "type": "agent_decides", "title": "Book the nights",
        "fields": { "goal": "The guest said yes: call extendStay with accept: true. In their apartment it books the nights and moves the departure cleaning and the door codes; in another apartment it makes the new booking by hand, emails the cleaning partner and Central Ops (check-in details, cleanings) and sends the payment link. Do not reply yourself. stepDone failed only when it could not be booked.",
                    "tools": ["extendStay"] },
        "next": { "worked": "booked", "failed": "hand_over" } },
      { "id": "booked", "type": "resolve_case", "title": "Resolve the case", "fields": {}, "next": {} },
      { "id": "declined", "type": "resolve_case", "title": "Booking stays",
        "fields": { "guestLine": "All right, your booking stays as it is. Enjoy the rest of your stay!" }, "next": {} },
      { "id": "no_answer", "type": "resolve_case", "title": "No answer",
        "fields": { "guestLine": "I have not heard back, so your booking stays as it is. Write here if you still want to stay longer." }, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the extension could not be booked in code (a stay longer than the agent may book, or the apartment was taken meanwhile): set it up by hand, and remove the old departure cleaning" }, "next": {} }
    ]
  }
}
$workflow$)
) as v (id, workflow_id, note, doc)
cross join lateral (select v.doc::jsonb as doc) d
on conflict (id) do update set note = excluded.note;

update workflows set live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-000000000205'
where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000005'
  and (live_version_id is null or live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-000000000105')
  and exists (select 1 from workflow_versions x where x.id = '8a0c1f3e-5b1d-4c2a-9f00-000000000205' and x.status = 'published');

-- Parking space, version 2 (package 32): the agent books the garage space
-- itself with bookParking: it holds the space and sends the payment link, the
-- space is booked and the guest gets the garage instructions only once FinOps
-- sees the payment, and an unpaid hold gets one reminder and is released. Made
-- live only while the live version is still the seeded first one.
insert into workflow_versions (id, workflow_id, number, status, trigger, graph, level, time_budget_seconds, limits, note, created_by_id, published_by_id, published_at)
select v.id::uuid, v.workflow_id::uuid,
       coalesce((select max(x.number) from workflow_versions x where x.workflow_id = v.workflow_id::uuid), 0) + 1,
       'published', d.doc -> 'trigger', d.doc -> 'graph', (d.doc ->> 'level')::agent_level,
       (d.doc ->> 'time_budget_seconds')::integer, d.doc -> 'limits', v.note,
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1),
       (select id from people where type = 'Employee' and name = 'Lena Hartmann' limit 1), now()
from (values
  ('8a0c1f3e-5b1d-4c2a-9f00-000000000206', '8a0c1f3e-5b1d-4c2a-9f00-000000000006', 'HOW_WE_WORK 4 with bookParking: the agent holds the space and sends the payment link; paid, it is booked (S05, S14)', $workflow$
{
  "trigger": { "event": "guest.said", "topic": "parking", "condition": "The guest asks for a parking space or a garage for their car during the stay." },
  "level": "fast",
  "time_budget_seconds": 10,
  "limits": { "unlocksPerStay": 0, "maxCompensationEur": 0, "handToPersonAfterMinutes": 360 },
  "graph": {
    "start": "check",
    "steps": [
      { "id": "check", "type": "agent_decides", "title": "Check the parking calendar, offer the space",
        "fields": { "goal": "Call bookParking. In code it checks whether the apartment has a garage space of ours and whether it is free for the nights left of the stay, and tells the guest the price; with no space, or a full garage, it tells the guest where else to park. Do not reply yourself. stepDone worked when the guest got an offer; failed when there is no space for them.",
                    "tools": ["bookParking"] },
        "next": { "worked": "answer", "failed": "elsewhere" } },
      { "id": "elsewhere", "type": "agent_decides", "title": "Recommend the nearest garage",
        "fields": { "goal": "bookParking told the guest there is no space of ours for them. Only when it named no other place to park: look up a public parking garage near the apartment's street (webLookup, no personal data in the query) and tell the guest the nearest one in one or two sentences.",
                    "tools": ["webLookup", "reply"] },
        "next": { "worked": "resolve", "failed": "resolve" } },
      { "id": "answer", "type": "wait", "title": "Guest answers the offer",
        "fields": { "for": "guest.said", "what": "the guest answers whether they want the garage space", "minutes": 240 },
        "next": { "worked": "accepted", "timed_out": "no_answer" } },
      { "id": "accepted", "type": "branch", "title": "Guest says yes?",
        "fields": { "condition": "The guest says yes to the parking offer." },
        "next": { "worked": "hold", "failed": "declined" } },
      { "id": "hold", "type": "agent_decides", "title": "Hold the space, send the payment link",
        "fields": { "goal": "The guest said yes: call bookParking with accept: true. It holds the space with the reservation number, opens the payment for FinOps and emails the payment link. Once FinOps sees the payment the space is booked and the guest gets the garage instructions; without it the guest gets one reminder and the hold is released. Never give the garage instructions yourself. Do not reply yourself. stepDone failed only when it could not be held.",
                    "tools": ["bookParking"] },
        "next": { "worked": "resolve", "failed": "hand_over" } },
      { "id": "declined", "type": "resolve_case", "title": "Resolve: the guest does not want it",
        "fields": { "guestLine": "All right, nothing is held. Write here if you need a parking space after all." }, "next": {} },
      { "id": "no_answer", "type": "resolve_case", "title": "Resolve: no answer",
        "fields": { "guestLine": "I have not heard back, so nothing is held. Write here if you still need a parking space." }, "next": {} },
      { "id": "resolve", "type": "resolve_case", "title": "Resolve the case", "fields": {}, "next": {} },
      { "id": "hand_over", "type": "hand_to_person", "title": "Hand to a person",
        "fields": { "reason": "rule", "note": "the space could not be held in code: hold it with the reservation number and send the payment link by hand; the garage instructions only once paid" }, "next": {} }
    ]
  }
}
$workflow$)
) as v (id, workflow_id, note, doc)
cross join lateral (select v.doc::jsonb as doc) d
on conflict (id) do update set note = excluded.note;

update workflows set live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-000000000206'
where id = '8a0c1f3e-5b1d-4c2a-9f00-000000000006'
  and (live_version_id is null or live_version_id = '8a0c1f3e-5b1d-4c2a-9f00-000000000106')
  and exists (select 1 from workflow_versions x where x.id = '8a0c1f3e-5b1d-4c2a-9f00-000000000206' and x.status = 'published');
