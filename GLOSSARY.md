# Glossary

The words we use in code, on screens and when we talk about Menagerio. Arbio's own words come first, from `data/README.md` and `data/HOW_WE_WORK.md` in Arbio's data pack (the pack is not part of this repository). Where Arbio has no word, we picked the one that makes the most sense, mostly from the design.

Code uses the same words: `snake_case` in the database, `camelCase` in TypeScript. Words for code design (module, interface, seam, adapter) are in [.claude/skills/codebase-design/SKILL.md](.claude/skills/codebase-design/SKILL.md).

## Places and stays

| Term | Meaning |
|---|---|
| **City, property, building** | The layers above a unit. A unit inherits their fields, and its own values win. (`properties.layer`) |
| **Unit** | One apartment. Say *unit* in code, data and ops screens; say *apartment* to guests. Arbio's team also says *flat*. |
| **Listing** | A unit's ad on a channel. Its id is the unit's `id_reference`, e.g. `LST-7301`. |
| **Reservation** | One stay in a unit. Guests call it a *booking*. |
| **Booking code** | The channel's code for a reservation (`channel_reservation_id`): `HM…` on Airbnb, ten digits on Booking.com, `DIR-…` for direct bookings. Guests sign in with booking code and last name. |
| **Channel** | Where a reservation was booked: `airbnbOfficial`, `bookingcom`, `expedia`, `homeaway` (Vrbo), `direct`. |
| **Channel manager** | The booking system where reservations from all channels come together. |
| **Lifecycle state** | Where a reservation stands: `booked, confirmed, pre_checkin, during_stay, post_checkout, completed, cancelled, expired, no_show`. |
| **Current reservation** | Not cancelled, expired or no-show, and the departure date is today or later. Only these can sign in. |
| **Snapshot** | The moment the data pack was taken: Saturday 28 November 2026, 10:00, Europe/Berlin. |
| **Check-in guide** | The automatic message with codes and steps, sent two days before arrival. |
| **Check-in steps** | Gate, house door, apartment door. They sit on the property, the building and the unit. |
| **Pin pad, smart lock** | Pin pads (`vendor_a`) at gates and house doors; smart locks with a keypad (`vendor_b`) on apartment doors. Only smart locks run on batteries. |
| **Access code** | A code for one lock and one reservation, valid from check-in to check-out. |
| **Backup code, backup key** | The way in when the access code fails. Once the backup key is used, a job stays open until it is back. |
| **Extras** | Paid add-ons such as a late check-out, paid by **payment link**. |

## Teams and people

| Term | Meaning |
|---|---|
| **People** | Arbio's directory of teams and everyone in them (`people`): `Team, Employee, Cleaner, Technician, Owner, System, Tool`. |
| **Guest Communication** | Answers guests in all channels, 07:00 to 23:00, with one person on the **night phone**. Stays responsible for the guest for the whole case. |
| **Property Management** | *The local team* on the ground, one for Berlin and one for Vienna: owners, technicians, cleaning partners, visits. Decides whether to fix, postpone or replace, within budget. |
| **Guest Experience** | Compensation above the limits, refunds, reviews. |
| **Central Ops** | Calendars, availability, moves, and the listings on the channels. |
| **FinOps** | Payments and deposits. |
| **Cleaning partner** | The cleaning company: CleanCrew Berlin, Sauber & Co Wien. Cleaners belong to it. |
| **Technician** | An outside company: electrician, heating, plumber, pest control. |
| **Owner** | Owns the apartment; Arbio runs it. Talks only to Property Management. Repairs over budget and any change to the flat need the owner's **consent in writing**. |
| **Building management** | *Hausverwaltung*. Runs the common parts of a building, like central heating, the house door or the lift. Not Arbio and not the owner. |
| **Auto-reply** | Arbio's existing automatic replies. Not our agent. |
| **On call** | Who is reachable at night and at weekends: the night phone in Guest Communication, the Property Management lead for emergencies. |

## Who uses Menagerio

| Term | Meaning |
|---|---|
| **Guest app** | For guests, on the phone. They sign in with booking code and last name, chat with the agent and follow their request. |
| **Admin dashboard** | For Arbio's office teams, on desktop, and later on the phone for the night phone. **Guest Communication** works its cases here: every case, conversation and job, and the *Needs you* queue. **Guest Experience** sees the cases handed to it, like compensation above the limits, and sends the refunds guests accepted on *Moves*. |
| **Management app** | For **Property Management**, Arbio's local team on the ground in Berlin and Vienna. They sign in with their Arbio email. On desktop: **decisions** waiting for them. On the phone: the **field route** of whoever is on call. |
| **Unverified contact** | Someone who reaches us without signing in. Goes straight to a person, and gets no door codes before they are verified. |
| **Role** | Which app someone uses: `guest`, `admin` (Guest Communication and Guest Experience), `management` (Property Management), `central_ops`, `finops` or `owner`. Their **team** (from `people`) decides what they see: Guest Communication opens on *Needs you*, Guest Experience on its own cases, Property Management Berlin on Berlin's jobs. Carried in the session token, together with `person_id` and `team_id` (colleagues), `person_id` (owners, who have no team) or `reservation_id` (guests). For colleagues it comes from their team in `people`, for owners from their owner record, both matched by email. With 2FA on, a colleague's session has no role until the SMS code is checked. |
| **Person** | A human, as opposed to the agent, as in *hand to a person* or *talk to a person*. A person on Arbio's team is a **colleague**. |

## Cases and jobs

| Term | Meaning |
|---|---|
| **Case** | Arbio's word for a ticket: one guest problem, from the first message until it is done. Guest Communication holds it from start to end; the work goes out as jobs. Id `C-` plus a number. |
| **Request** | What the guest calls their case, as in *Request status*. |
| **Job** | One piece of work for one team, an entry in the cleaning and repair plan: departure cleaning, extra cleaning, repair job, a check, bringing an item. Id `J-` plus a number. A case can have several jobs, and one job can serve several cases. |
| **Cleaning and repair plan** | The plan cleaners and technicians work from (`cleaning_and_repairs`). Department `housekeeping` or `maintenance`. |
| **Scope** | What a job covers: **reservation**, **unit** or **multi-unit**. |
| **Hand over** | Give a case or job to a team. Arbio's rule: *hand over to a team, not a person.* Guest Communication stays responsible for the guest. |
| **Handed to** | The team a job is handed to. |
| **Held by** | The colleague who has taken a job, for example Jonas in Property Management. Until then it is **not taken yet**, and anyone in the team can **take** it. |
| **Hand-off** | A recorded change of who holds a job. In the management app, whoever holds a job can hand it over to a colleague or **ask someone to join**. |
| **Dispatched to** | The outside company doing the work of a job, a technician or a cleaning partner, with the time it is **booked for**. Property Management holds the job; the company does it. |
| **Decision** | A job waiting for Property Management to choose, with the options the agent prepared: for example book today with the weekend surcharge or Monday at the normal rate, and whether the owner must agree. |
| **Field route** | The visits of the Property Management colleague on call: bring a heater, change lock batteries, check a boiler room. Each visit is a job they hold. |
| **Checked** | Property Management has checked a repair after the technician finished. Only then is the job done. |
| **Urgency** | **Urgent**: at once. **High**: within 2 hours. **Medium**: the same working day. **Low**: within 24 hours. Sets the **due** time. |
| **Case status** | **Needs you**, **in progress**, **waiting on guest**, **resolved**. |
| **Job status** | **To do**, **in progress**, **waiting** (for a decision, the owner's consent, parts), **done**, **cancelled** (no longer needed, with the reason), **overdue**. Done and cancelled jobs are **closed**. A repair job: decision → dispatched to a technician, booked for a time → in progress → done once Property Management has **checked** it. Each change is recorded with a time. |
| **Done** (case) | The fix is confirmed and the guest has been told. A refund alone does not close a case. |
| **Move** | The guest sleeps somewhere else: another flat, for example after a double booking, or a hotel when no flat is free. Arbio's order of preference: same building first, then nearby (the same property), then anywhere in the city; it must fit everyone. **Central Ops** decides which option the guest gets; a refund the guest accepts goes to **Guest Experience**. A **move job** is the decision for Central Ops, with the options the agent prepared in code. |
| **Double booking** | Two current bookings on one flat for at least one same night, where both guests paid (HOW_WE_WORK §10 step 1). Central Ops sees it on the calendar, **holds** a replacement flat before telling anyone, and the guest whose booking came in last moves, unless they are already in the flat. A **clash** on the calendar is any overlap, paid or not. |
| **Offer** | The one option the guest is asked to say yes or no to on their request: a move to a flat, a hotel, or cancelling the unused nights with a refund. One at a time, any downgrade said plainly, answered by a set time. **No answer is not a yes**: an offer that runs out changes nothing, and a person in Guest Communication contacts the guest. |
| **Compensation** | Money or credit for a problem. Guest Communication decides within set limits; above them Guest Experience approves. |
| **Building emergency** | A problem with the building, not just one flat: leaks, no heating or water, power cuts, lift, house door. |
| **Event** | Anything that may change a case: a guest message, a job update, a takeover, a timer, a webhook. Every event goes through `casework.handle(event)`. |

## The agent and its know-how

| Term | Meaning |
|---|---|
| **Agent** | Menagerio's AI. It talks to guests and works on cases; on screen it is the orb. |
| **Needs you** | Guest Communication's queue: cases the agent hands to a person because the guest asked for one, the agent is unsure, a rule says so, or the contact is unverified. |
| **Take over, hand back** | A Guest Communication colleague takes the conversation from the agent, or gives it back. |
| **Handover note** | The agent's summary when it hands a case to a person: what it tried, what it opened, why it stopped. |
| **Agent draft** | A reply or next step the agent suggests to Guest Communication. |
| **Live assist** | The agent following a live call or chat and suggesting what to say and do. |
| **Playbook** | Everything the agent knows how to do: rules and workflows. |
| **Playbook brain** | Arbio's company knowledge as one 3D graph organized into six sectors around the Helios core: places, equipment, knowledge entries, past jobs, emails from the mailbox, people and teams, topics, rules and workflows. The agent reads the *AI brief* for the guest's unit before it decides, and colleagues explore the same sectors in the Playbook, query them with *Ask Brain*, and review what *needs checking* where sources disagree. |
| **Ontology** | The blueprint of the Playbook brain: which kinds of things exist and how they may be linked. A link it does not allow is left out. Two links are worked out, never written by hand: *is newer than* and *disagrees with*. |
| **Agent control** | Where Guest Communication steers the agent live: each agent (Guest agent, Voice agent, Ticket agent, Workflow runner) on or off, each tool *on*, *ask* (held for a person) or *off*, with a limit per stay, and a case paused. `reply` and `handToPerson` always stay on. |
| **Agent level** | How much the agent thinks for a decision: **Fast**, **Balanced** (the default) or **Careful**. Each level has its own thinking setting and can run on its own Gemini model. A workflow has a level, a step can have its own, and a colleague can set one for a case. *Careful* on a case also holds every message to the guest for a person. |
| **Rule** | A written rule: *when*, *agent does*, *tell the guest*, *hand to a person*, and the workflow it *runs as*. A **learned rule** waits for Guest Communication to approve or reject it in the Playbook. The agent no longer writes them: it drafts a workflow instead (below). |
| **Workflow** | A rule as runnable steps on a canvas. Versioned, either draft or active. One execution for a case is a **workflow run**. When a case no workflow fitted is resolved, the agent drafts one from what it did; it stays off until Guest Communication approves it. |
| **Knowledge entry** | A note written by Arbio's team (`knowledge`). Some are out of date. Input for the agent, not a rule. |
| **Conversation, message** | A guest's chat thread and its messages. A message is sent by the guest, by Auto-reply, by *Arbio (automatic message)*, by a colleague, or by our agent. |
| **Visibility** | Every message and status is **guest-visible** or **internal**. Guests hear only what they need. |

## Words to avoid

| Avoid | Use | Why |
|---|---|---|
| ticket | case or job | Arbio calls a ticket a *case*; the work for teams is a *job*. |
| owner (meaning "responsible") | handed to, held by | *Owner* is the person who owns the apartment. |
| bot, auto-reply (for ours) | agent | *Auto-reply* is Arbio's existing system. |
| user (as a role) | guest, admin, management, central_ops, finops, owner | Says which app they use. |
| operator, console, field | admin (the role and dashboard), management (the role and app) | One name per app. For the team, say Guest Communication or Property Management. |
| booking (in code) | reservation | *Booking* is fine on guest screens, as in *booking code*. |
| flat, apartment (in code) | unit | Keep one word in code. |
| escalate | hand over, hand to a person | Arbio's words. |
| policy | rule | The design's word. |
| relocation | move | Arbio's word. |
| assignee | held by | Matches *handed to* and *held by*. |

## Open questions

- **Ids.** The design uses both `A-` and `C-` for cases. This glossary says `C-` for cases and `J-` for jobs.
- **Night shift.** Arbio marks cases *solved*, *contained* or *open* at the end of the night shift. Do we need *contained* as a case status?
