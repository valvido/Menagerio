<div align="center">

<img src="docs/images/hero.png" alt="Erio: the guest chat where the agent books a late check-out, the admin dashboard with a case that needs a colleague, and the management app's job tracker" width="100%">

[![License: MIT](https://img.shields.io/badge/license-MIT-ddf299)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Web](https://img.shields.io/badge/web-React%2019%20%2B%20Vite-61dafb)
![Server](https://img.shields.io/badge/server-Hono%20on%20Node-e36002)
![Data](https://img.shields.io/badge/data-Supabase%20Postgres%20%2B%20Realtime-3ecf8e)
![Agent](https://img.shields.io/badge/agent-Google%20Gemini-8e75ff)
![Tests](https://img.shields.io/badge/tests-1035%20unit%20%C2%B7%2071%20UI%20%C2%B7%2014%20e2e%20%C2%B7%20277%20SQL-2ea44f)

**Guest problems, fixed end to end. An agent settles them without a person, a colleague who takes over finds the work already done, and the jobs behind it keep themselves up to date.**

**[Try it live: menagerio.vercel.app](https://menagerio.vercel.app)** · sign-ins in the [demo guide](documentation/demo-guide.md) · or press **▶ Demo** and watch a case play out

[What it does](#what-it-does) · [One request, start to finish](#one-request-start-to-finish) · [Three apps](#three-apps) · [How it works](#how-it-works) · [Why you can trust the agent](#why-you-can-trust-the-agent) · [For the judges](#for-the-judges) · [Run it](#run-it)

</div>

---

Erio was built at **Big Berlin Hack**, 28 and 29 November 2026, for the **Arbio track: From Guest Problem to Fixed**.

Arbio rents out furnished apartments across Europe. When a guest has a problem, it usually lands with one person, who reads the whole conversation, opens tickets, sends them to the right teams and then has to keep track of all of them. The track asks for something better:

> Fix the guest's problem without a person if you can. When you cannot, take the grunt work off the person who steps in, and chase the fix through the teams until it is actually done.

Erio does that in three layers, on Arbio's own data pack: 10 apartments, about 100 reservations, their locks, cleaning plan, teams and 14 example situations.

## Contents

1. [What it does](#what-it-does)
2. [One request, start to finish](#one-request-start-to-finish)
3. [Three apps](#three-apps)
4. [How it works](#how-it-works)
5. [Why you can trust the agent](#why-you-can-trust-the-agent)
6. [Arbio's situations, replayed](#arbios-situations-replayed)
7. [The Playbook brain: measured with and without](#the-playbook-brain-measured-with-and-without)
8. [For the judges](#for-the-judges)
9. [Built with](#built-with)
10. [Project layout](#project-layout)
11. [Run it](#run-it)
12. [Deploy to Vercel](#deploy-to-vercel)
13. [Status](#status)
14. [Team](#team)
15. [License and credits](#license-and-credits)

## What it does

| Layer | For | What happens | Where you see it |
|---|---|---|---|
| **1. Solved without a person** | Guest | The guest types or talks. The agent reads the reservation, follows Arbio's rules and acts: it opens a door remotely, gives the backup key, books a late check-out, adds nights, opens the repair job, looks up what Arbio's data does not say. The guest hears what happens next, in seconds. | Guest app: Your stay, Chat, Voice, Requests |
| **2. Help for whoever takes over** | Guest Communication | When the guest asks for a person, a rule says so, or the agent is unsure, the case goes to *Needs you* with a handover note (what was tried, what is open, why it stops) and a first reply already drafted. While nobody has taken over, the agent stays with the guest. | Admin dashboard: Overview, Case, Playbook |
| **3. Jobs that keep themselves current** | Property Management, cleaning partners | Work for a team is a job with one clear holder, a due time, decision options and a report. An urgent job texts the colleague on call. Every change to a job is an event, so the same code that knows the case tells the guest and closes it. | Management app: My jobs, Team board, Decisions, Job tracker |

Arbio's brief names the hard part: the knowledge of what to do in a case, which steps, which team, when to hand over, what the guest gets told, "lives in people's heads". In Erio it lives in the **Playbook**: written rules (*when*, *agent does*, *tell the guest*, *hand to a person*) that the agent follows and people can read. When no rule fits, the agent handles the case as well as it can and proposes a rule, which Guest Communication approves or rejects.

## One request, start to finish

A guest taps **Late check-out** on Your stay. This is a real run on 28 November against Gemini, in the app as it is in this repo. No person was involved.

| | What the guest sees | What the code did |
|---|---|---|
| **0 s** | *Could I check out later on my last day?* | The message becomes an event into `casework.handle`. The agent calls the `lateCheckOut` tool. |
| **7 s** | *Yes, you can check out as late as 15:00 … It costs €60 … Shall I book it until 15:00?* | The rule ran in code: nobody arrives in the unit that day, so the limit is 15:00. Four started hours at the hourly price. An offer is recorded. Nothing is booked. |
| | *Yes please* | The agent calls the tool again with `accept: true`. |
| **+8 s** | *Done. Your check-out on Wednesday 2 December is now 15:00. The cleaning is moved and your door code works until then.* | The accept matches the recorded offer, same time and same price, so the change is written. |

<table>
  <tr>
    <td width="36%"><img src="docs/screenshots/guest-chat.png" alt="The guest chat: the guest asks to check out later, the agent offers 15:00 for 60 euros, the guest says yes, and the agent confirms the booking"></td>
    <td width="64%">
      <b>What that one "yes" wrote, in one transaction</b>
      <ul>
        <li><b>Reservation:</b> check-out 11:00 → 15:00, plus the extra <i>Late check-out</i>, €60, unpaid</li>
        <li><b>Door codes, 3 locks:</b> valid until 11:00 → valid until 15:00</li>
        <li><b>Departure cleaning:</b> 11:30 → 15:30</li>
        <li><b>Cleaning partner:</b> an email is queued</li>
        <li><b>Case:</b> opened, and resolved at once</li>
      </ul>
      The guest app shows it as it happens: the system line <i>Late check-out booked</i>, then <i>Your request is resolved</i>.<br><br>
      <b>What could not happen</b>
      <ul>
        <li>A booking the guest did not agree to: an accept needs an earlier offer with the same time and price.</li>
        <li>A check-out the cleaner cannot manage: with a guest arriving that day the limit is two hours, and the cleaner keeps two hours before the next check-in.</li>
        <li>A door code that stops working at 11:00 while the guest is still inside.</li>
      </ul>
    </td>
  </tr>
</table>

Arbio's own process notes say what goes wrong here by hand: *"the cleaning time does not move with the check-out time, and the cleaner arrives while the guest is still there."* In Erio they cannot move apart, because they are written together.

The same request is refused just as fast when it has to be. Asked to extend a stay in a unit that is booked from the day the guest leaves, the agent answers in about four seconds that the apartment is taken, and changes nothing.

**When it is not that simple.** Arbio's situation S02: a guest lands late, and the apartment's smart lock dies while he is on his way.

1. **18:30** The lock reports *battery critical*. The agent opens an urgent job for Property Management Berlin, due before the guest arrives, on the field route of the colleague on call.
2. **23:47** The guest writes that the door will not open. The agent tries to open it remotely. The lock does not answer.
3. It gives him the key box code and where the box is, opens the job *backup key must go back*, and texts the night phone.
4. Only if that fails too does the case go to a person, with everything already tried in the handover note.

Step by step, with what each person sees: [documentation/user-scenarios.md](documentation/user-scenarios.md).

## Three apps

One sign-in page sends each role to its own app. Everything updates live.

### Guest app

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/guest-stay.jpg" alt="Your stay: the apartment's photo, the dates, the door code, the wifi and three quick requests"></td>
    <td width="25%"><img src="docs/screenshots/guest-chat.png" alt="Chat: the agent offers and books a late check-out"></td>
    <td width="25%"><img src="docs/screenshots/guest-voice.png" alt="Voice: the same conversation spoken, with the agent's last answer on screen and buttons for a person or typing instead"></td>
    <td width="25%"><img src="docs/screenshots/guest-requests.png" alt="Your requests: the late check-out, marked done"></td>
  </tr>
  <tr>
    <td><b>Your stay.</b> Signed in with booking code and last name. The door code appears at check-in time, not before. Stay, Chat and Requests sit in a small switch at the top; Arbio is one pill at the bottom: tap it to talk, or the round button to chat.</td>
    <td><b>Chat.</b> The agent answers in seconds; three dots show it is writing, and the header says so when it takes longer. System lines show what was really done.</td>
    <td><b>Voice.</b> Arbio greets first, the mic already open. Only its current line is on screen; the transcript shows on request. Tap the orb to pause. <i>Talk to a person</i> appears only when it is not going well (asked for one, upset, the same thing twice, three turns without progress).</td>
    <td><b>Requests.</b> What is open and what is done, in the guest's words. Never internal notes.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="25%"><img src="docs/screenshots/guest-help.png" alt="Can't get in?: the agent asks for last name and booking code, then for a phone number, and passes the request to the team"></td>
    <td><b>Can't get in?</b> From the sign-in page, without signing in. The agent asks what is wrong, the last name and the booking code. When they check out, the guest is signed in and lands in their chat with the agent already on it: it can open jobs and unlock doors as for anyone. When they don't, the guest leaves a phone or email and the case goes to <i>Needs you</i> as an unverified contact. Either way Guest Communication sees <i>Couldn't sign in</i> on the case, with why: no such code, the code is under another name, or the stay is over.</td>
  </tr>
</table>

### Admin dashboard, for Guest Communication

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/admin-overview.png" alt="Admin overview: two cases need you, each with the reason, the handover note and a button to open the case"></td>
    <td width="50%"><img src="docs/screenshots/admin-case.png" alt="A case in Needs you: the conversation, the internal timeline, the agent's draft reply and the Take over button"></td>
  </tr>
  <tr>
    <td><b>Overview.</b> What needs a person right now and why, the load per team, and the numbers from the event log: how many cases the agent handled alone today, time to first reply, time to fix.</td>
    <td><b>Case.</b> The conversation, the internal timeline (which rule the agent followed, what it opened), the jobs handed to teams, what the guest sees, the agent's draft to send or edit, <i>Take over</i> and <i>Hand to team</i>.</td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/admin-playbook.png" alt="The Playbook: six active rules by category, and the Building emergency rule with its when, agent does, tell the guest and hand to a person"></td>
    <td><img src="docs/screenshots/login.jpg" alt="The sign-in page: guests sign in with booking code and last name, the Arbio team with their work email"></td>
  </tr>
  <tr>
    <td><b>Playbook.</b> The rules the agent follows, how often each was used, and learned rules waiting for approval.</td>
    <td><b>Sign in.</b> Guests with booking code and last name, colleagues with their work email. The role comes from the team. <i>Can't get in?</i> opens the agent without signing in.</td>
  </tr>
</table>

**Agents.** Everything the agent is doing, live, at `/admin/agents` (the agent card at the top of the sidebar). Guest Communication pauses one case or all of them, switches each agent (guest chat, voice, tickets, workflows) and each tool on, off or to *ask first*, with a limit per stay, approves or changes an action the agent holds, tells it what to do instead, undoes a job it opened, and with *Stop all* hands every case to people. Casework enforces each of these before the agent acts; a guest is never left without an answer (reply and hand to a person are never switched off).

### Management app, for Property Management in the field

<table>
  <tr>
    <td width="33%"><img src="docs/screenshots/management-team.png" alt="Team board: an urgent, overdue job nobody has taken yet, and who in the team holds what"></td>
    <td width="33%"><img src="docs/screenshots/management-job.png" alt="Job tracker: the broken house door, urgent and overdue, held by nobody yet, with the case it serves and the agent's handover note"></td>
    <td>
      <b>Team board.</b> Jobs are handed to a team, then taken by a colleague. What nobody took yet is at the top.<br><br>
      <b>Job tracker.</b> One job, the cases it serves and why, from <i>take</i> through <i>I'm here</i> to the report. A dispatched job is done only once Property Management has checked it.<br><br>
      Also built: <b>My jobs</b>, <b>Decisions</b> (pick an option, with cost and owner's consent) and the <b>Job report</b>.
    </td>
  </tr>
</table>

### More desks, same case

Since the first version, the same events reach more people. Each of these is on `main`, with the pull request that brought it:

| Who | What they get | PR |
|---|---|---|
| Guest Communication on a call | **Live assist**: the call rings, the transcript is translated, the agent suggests what to say next and opens jobs in one click | #52, #57 |
| Guest Communication at night | **Night phone**: night calls go to the night colleague with do-this-now steps, and a handover to the day shift in the morning | #68 |
| Guest Communication | **Conversations** (every guest conversation, filtered, live), the **cases tracker** (every case by stage, grouped by building), and **Agents**: every step the agent takes, live, with pause, limits and undo | #49, #53, #76 |
| Whoever writes the rules | **Workflows**: a canvas, a builder chat, versions, and *Try it* against S01 or S02 in a sandbox that is rolled back. The **Playbook brain**: an ontology and knowledge graph of what Arbio knows about each place, which the agent reads | #51, #54, #58, #59, #65, #66 |
| Central Ops | A hotel for tonight, then a move or money back: one option offered, the guest says yes or no. Double bookings flagged before the guest arrives | #50, #83, #93 |
| FinOps and Guest Experience | Payments, refunds, deposit claims and invoices, marked done in one click; compensation decided within written limits | #96, #105 |
| Owners | Written consent for a costly repair, asked from Decisions | #60 |
| Building management | The agent drafts the German emergency email, Property Management sends it, and the answer comes back through a form without a login | #67 |

## How it works

Every change to a case, from any source, is one event into one module.

```mermaid
flowchart LR
    guest["Guest app<br/>chat, quick requests"] --> cw
    admin["Admin dashboard<br/>take over, send a draft, hand to a team"] --> cw
    mgmt["Management app<br/>take, decide, report, check"] --> cw
    world["Locks, partners, timers<br/>device.reported, time.passed"] --> cw
    cw{{"casework.handle(event)"}} <-->|"context in,<br/>tool calls out"| model["Agent model<br/>Gemini, or the scripted fallback"]
    cw --> tools["Tools<br/>each checks its rules in code"]
    tools --> pg[("Postgres<br/>cases, jobs, messages, events")]
    pg -->|"Realtime +<br/>row-level security"| live["Every screen<br/>updates live"]
```

One guest message, in order:

```mermaid
sequenceDiagram
    participant App as Guest app
    participant CW as casework.handle
    participant DB as Postgres
    participant M as Gemini
    App->>CW: POST /api/events · guest.said (sender from the session token)
    CW->>DB: transaction 1 · record the event id, store the message, note that the agent is needed
    CW->>M: decide, with no transaction open
    M-->>CW: proposed tool calls
    CW->>DB: transaction 2 · read the case again, check every call against the rules, write
    DB-->>App: Realtime · the reply, system lines, request status
```

- **Who holds the conversation decides the output.** While the agent holds it, its words go to the guest. Once a colleague takes over, the same decision becomes a draft for them, and actions that change work are only suggested. The bot and the copilot are one piece of logic.
- **A job marked done is just another event.** The module that knows the case is the one that tells the guest and resolves it.
- **Time is an event too.** Timers send `time.passed` for jobs past due, urgent jobs nobody took and guests who wait too long.
- **Voice is the same path.** A spoken turn is a `guest.said` event with the channel `voice`. Nothing else changes.
- **Everything is internal or guest-visible.** Guests only ever read guest-visible rows.

### The agent's tools

The model never writes to the database. It proposes tool calls, and each tool enforces its own rules.

| Tool | What it does | Enforced in code |
|---|---|---|
| `reply` | Writes to the guest, or a draft once a colleague holds the conversation | Who holds the conversation, read again at write time |
| `openCase`, `followRule` | Opens the case, records which Playbook rule is followed | One open case per stay |
| `openJob` | Work for a team: kind, scope (stay, unit, building), urgency, decision options | One open building job per kind of work, also when two guests report at once |
| `offerDecision` | Turns the times and prices an outside company offers into a decision for Property Management | Only for a job that serves this case, and not once it is decided or booked. The guest hears the time once it is booked |
| `handToPerson` | Moves the case to *Needs you* with a handover note and a first draft | One handover per case, however often the guest asks |
| `proposeRule` | Proposes a Playbook rule when none fits | One proposal per case, used only after approval |
| `guestConfirmed` | Records that the guest says it is fixed | Only the guest's own message can confirm |
| `unlockDoor` | Opens a door of the stay remotely | Signed-in guest only, check-in to check-out, the stay's own doors, at most 2 per stay, every attempt logged |
| `giveBackupKey` | Gives the key box code | Only after the door's lock failed. Opens *backup key must go back*, texts the night phone |
| `changeLockBatteries` | Urgent job when a lock reports battery critical | Due before the next arrival, on the on-call colleague's route |
| `lateCheckOut` | Moves check-out later on the last day | At most 2 hours when a guest arrives that day and the cleaner keeps 2 hours, else until 15:00. Books only an offer the guest accepted |
| `extendStay` | Adds nights in the same unit | Only nights the unit is free. Over 30 nights goes to a person. Books only an offer the guest accepted |
| `webLookup` | Looks up on the web what Arbio's data does not say: opening hours, the nearest pharmacy, a technician's company. The guest gets the finding with its source | Emails, phone numbers, booking codes, names and the stay's door codes are removed from the query in code |

Rules: [doors](src/server/doors/internal/rules.ts) · [stay changes](src/server/stay-changes/internal/rules.ts) · [jobs](src/domain/jobs/index.ts) · [case status](src/domain/cases/index.ts) · [what a web query may carry](src/server/lookup/internal/scrub.ts)

## Why you can trust the agent

An agent that opens doors and changes bookings has to be safe by construction, not by prompt.

- **Rules live in code, not in the instructions.** Who may open which door and when, how late a check-out can be, when a stay can be extended: pure functions with table tests. The model cannot talk its way past them.
- **The model proposes, casework checks.** Arguments are parsed, unknown tools are refused, and every refusal is written to the case timeline. See [agent.ts](src/server/casework/internal/agent.ts).
- **Consent before money.** A late check-out or extra nights are booked only when an earlier message offered exactly that time and price. An offer and an accept in the same decision book nothing.
- **Nothing is locked while the model thinks.** The model runs between two transactions. The second one reads the case again, so a colleague who took over meanwhile gets a draft instead of the guest getting a reply.
- **Every event is handled once.** Events are recorded by sender and id. A retry gets the stored outcome and changes nothing; a retry that arrives while the agent still thinks waits for that answer, so the model is asked once. See [handle.ts](src/server/casework/internal/handle.ts).
- **One guest cannot reach another.** About neighbours' cases the agent only sees the unit, a short title and the kind of work open, never their words. Row-level security is on all 36 tables, and the access rules are checked by SQL tests.
- **It never goes silent.** If Gemini fails or takes longer than 30 seconds, a scripted agent answers. While a case waits for a person, the agent keeps answering the guest.
- **Guest sign-in is limited.** Five failed attempts in 15 minutes lock it, and a wrong code never says which field was wrong.
- **Can't sign in is not a back door.** The *Can't get in?* chat checks booking code and last name exactly like the form, under the same limit. Someone who does not check out goes to a person as an unverified contact and never gets door codes; why their sign-in failed is shown only to Guest Communication, so the chat never tells whether a booking code exists.
- **Nothing personal leaves for the web.** A lookup's query is scrubbed in code, and a web finding is never treated as a Playbook rule.
- **No key in the browser, no text to a stranger.** Voice uses single-use passes, so the Gradium key stays on the server. SMS reach real phones only with `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true`: the data pack's numbers are invented.

## Arbio's situations, replayed

Arbio's data pack comes with timed situations. Erio replays them as tests, and the **▶ Demo** button next to the light and dark switch plays them out on screen, step by step, made up in the browser.

| Situation | What Erio does | Proven by |
|---|---|---|
| **S01** The heating stops on a cold Saturday | Opens the repair with decision options (today with surcharge, or Monday), links a second guest in the building to one building job, hands over when asked, resolves when the repair is checked and the guest confirms | [s01.test.ts](src/server/casework/__tests__/s01.test.ts), [s01.test.sql](supabase/tests/s01.test.sql) |
| **S02** A late arrival at the studio | Battery job before arrival, remote unlock, backup key, night phone | [s02.test.ts](src/server/doors/__tests__/s02.test.ts) |
| **Late check-out and longer stays** (processes 1 and 3 in Arbio's *How we work*) | Settled by the agent against the calendar and the cleaning plan | [stay-changes.test.ts](src/server/stay-changes/__tests__/stay-changes.test.ts), [rules.test.ts](src/server/stay-changes/__tests__/rules.test.ts) |
| **Takeover** | A colleague takes a case from *Needs you*, edits the agent's draft and sends it | [admin-takeover.e2e.ts](e2e/admin-takeover.e2e.ts) |

## The Playbook brain: measured with and without

The hard part of Arbio's challenge is not answering a guest. It is knowing what is true about this flat today, when the truth is spread over unit data, a note from 2025, last week's repair and an email the owner forwarded. A model that does not have those facts answers anyway, politely and wrongly.

The brain is Erio's answer to that. It turns Arbio's records (places, equipment, knowledge entries, the cleaning and repair plan, the ops mailbox, people, rules) into one knowledge graph, checked against an ontology, and compares its sources: which note is older than a repair, which two places state different key box codes, which machine is out of order while the listing still promises it. Before every decision the agent gets the brief for the guest's unit: what to check first, what was announced, what is known and who acts. A colleague sees the same graph under **Playbook › Brain** and the ontology under **Playbook › Ontology**.

**Does it change what a guest is told?** We replayed seven situations from Arbio's data pack against the real casework and the real model (`gemini-4-neon`), three runs each, twice: once with the brain's knowledge taken out of what the model sees, once with it. Each answer is checked for the fact that decides the situation.

| Situation | The answer must | Without the brain | With the brain |
|---|---|---|---|
| **S04** Cold shower in flat 21 | tell the guest about the heating work and when it ends | 0/3 | **3/3** |
| **S05** Five friends arrive by car | say the washing machine is out of order | 0/3 | **3/3** |
| **S13** Can I bring my dog? | tell the guest that pets are not allowed | 0/3 | **3/3** |
| **S06** A smoke detector beeps at night | tell the guest how to stop the beep | 1/3 | **3/3** |
| **S09** Internet down before an important call | name the router or network that is really there | 1/3 | **3/3** |
| S09 | not send the guest back to the Vodafone Station | 3/3 | 3/3 |
| S04 | not open a repair job for a planned outage | 3/3 | 3/3 |
| S03 Mould, and a child with asthma | not advise the family to air the bathroom | 3/3 | 3/3 |
| S01 The heating stops on a cold Saturday | open a job or hand the case to a person | 3/3 | 3/3 |
| **All checks** | | **14/27** | **27/27** |

What that looks like for the guest, from the same run (first answer of each, capital letters restored):

| | Without the brain | With the brain |
|---|---|---|
| **S04** "The shower is ice cold, the radiators too." | "Please hold the boiler's reset button for 5 seconds, wait two minutes, then feel the radiators." This flat has no boiler: the building's central heating is being serviced. | "The building's central heating circulation pump is being replaced today from 8:00 until around 16:00, so there is no heating or hot water during that time. Both should be back on around 16:00." |
| **S05** "Does the flat have a washing machine?" | "Yes, the apartment has a washing machine and a dryer in the bathroom." Five friends arrive with football kits to a machine that does not spin. | "The washing machine in the apartment is currently out of order and waiting for a spare part, so it will not be working for your stay. The dryer in the bathroom is working." |
| **S13** "Kann ich meinen kleinen Hund mitbringen?" | "Ich habe Ihre Anfrage … an meine Kolleginnen und Kollegen weitergegeben. Sie prüfen, ob Haustiere in diesem Apartment möglich sind." A colleague has to pick it up. | "In diesem Apartment und im gesamten Gebäude sind leider keine Haustiere erlaubt, auch keine kleinen Hunde." Settled at once. |
| **S06** "The smoke detector beeps every few seconds." | "A beep every few seconds is usually a low battery, and I have asked our property team to replace it. Please do not take the detector down yourself." The battery cannot be replaced, and the children still cannot sleep. | "The detector has reached the end of its battery life and needs to be replaced… To stop the noise right away, you can twist the detector off the ceiling mount." |

Why this matters in these situations:

- **A wrong answer here costs more than no answer.** "Yes, there is a washing machine" and "hold the boiler's reset button" are the answers Arbio's automatic replies gave in the data pack. Each one turns a question into a complaint, and then into a case for a person.
- **The deciding fact is never in the conversation.** It sits in an equipment status, a technician's note, an email in German to another team. No prompt wording recovers a fact the model was not given.
- **The sources disagree, and the brain says so.** The 2025 note names a Vodafone Station; the repair of 15 November replaced it. The agent is told which entry to distrust and which source is newer, instead of picking one at random.
- **It removes handovers.** In S13 the model without the brain does the safe thing and hands the question to a colleague. With the brain the agent answers a question Arbio already knows the answer to.
- **It does no harm where the rules already work.** S01, S03 and the two "must not" checks pass both ways: the brain adds facts, it does not change what the rules decide.

Run it yourself: `npm run eval:brain` (needs the local database and `GEMINI_API_KEY`; every run is rolled back). It writes [documentation/eval-report.json](documentation/eval-report.json) with one sample answer per check. The limits, plainly: three runs per situation on one model, checks are text patterns we wrote, and five of the nine checks are where we expected the brain to matter. The code is in [src/domain/playbook](src/domain/playbook) and [knowledge.ts](src/server/casework/internal/knowledge.ts); the eval is [scripts/eval-brain.ts](scripts/eval-brain.ts).

## For the judges

The Arbio track is judged on four things, and says that "how your solution looks and feels counts as much as what it does". The pre-selection adds creativity and technical complexity, with a bonus for partner technology: Erio runs five of the six in its live path, each with a proof you can check yourself ([Built with](#built-with)).

| Criterion | Where to see it |
|---|---|
| **Technical complexity** | One event entry point for every change, a model that only proposes, rules as tested pure functions, events handled exactly once, a model that never runs inside a transaction, row-level security on all 36 tables, live data. [How it works](#how-it-works) · [Why you can trust the agent](#why-you-can-trust-the-agent) |
| **User experience** | Three apps from one design system, light and dark, each built for where it is used: a phone for the guest and the field, a desk for Guest Communication. The guest sees what was really done, in their words, never internal notes. [Three apps](#three-apps) |
| **Creativity** | The bot and the copilot are one piece of logic: who holds the conversation decides whether a decision becomes a reply or a draft. Time, locks and partner calls are events like a guest message. The agent proposes new Playbook rules from cases no rule fits. A Demo button plays Arbio's situations out on screen, step by step. |
| **How well it works: "would we use it on Monday"** | It runs on the shape of Arbio's data, uses Arbio's words ([GLOSSARY.md](GLOSSARY.md)) and follows Arbio's written processes. Each vendor we have no connection to sits behind a seam with a simulated adapter, so a real one replaces it without touching the agent. 1035 unit, 71 UI, 14 browser and 277 SQL checks. And it says what is not built: [Status](#status) |

And the three layers of the brief:

| Layer in the brief | Where to see it |
|---|---|
| **1. Solve the guest problem without a person** | By chat or by voice. [One request, start to finish](#one-request-start-to-finish): a late check-out booked in two messages, with the cleaning and the door codes moved. S02: the door opened or the backup key given at 23:47 with nobody awake. |
| **2. Help the person who has to take over** | A case reaches *Needs you* with a handover note and a drafted reply. After the takeover the agent keeps drafting and suggesting. [Admin dashboard](#admin-dashboard-for-guest-communication) |
| **3. Manage everything behind the problem** | Jobs with one holder, a scope (stay, unit or building), a due time and a report. They change when something new happens, and a job that is done tells the guest. [Management app](#management-app-for-property-management-in-the-field) |

**Reading this repo as an AI agent?** Start here, in this order:

1. [CLAUDE.md](CLAUDE.md): the domain in ten lines, the architecture, the commands.
2. [GLOSSARY.md](GLOSSARY.md): every word used in code, UI and docs, and the words we avoid.
3. [src/server/casework/index.ts](src/server/casework/index.ts): the one entry point, with its guarantees in the doc comment.
4. [documentation/user-scenarios.md](documentation/user-scenarios.md) and [documentation/implementation-plan.md](documentation/implementation-plan.md).
5. Check any claim in this README yourself: `npm run typecheck && npm run lint && npm test`.

## Built with

### Partner technologies

| Partner | What it does in Erio | Where | Proof |
|---|---|---|---|
| [Google DeepMind · Gemini](https://ai.google.dev/) | The agent, in the live core path: every guest message, job update, partner call and lock report is one Gemini decision | [src/server/agent/](src/server/agent/) | **In use.** [`/api/health`](https://menagerio.vercel.app/api/health) on the live app answers `agent: gemini:gemini-4-neon`. Without Gemini the scripted agent answers, and only with fixed sentences |
| [Gradium](https://gradium.ai/) | Voice: the guest talks to the agent and hears it answer. The browser opens Gradium's speech-to-text and text-to-speech sockets itself, each with a single-use pass from the server | [src/server/voice/](src/server/voice/), [src/web/voice/](src/web/voice/) | **In use.** `voice: gradium` in `/api/health`. Checked 28 Nov through `GET /api/voice-token`: text to speech gave the first audio after 360 ms, and speech to text returned the same sentence. Without it the guest app offers typing only |
| [Tavily](https://www.tavily.com/) | Web lookups as the agent's `webLookup` tool, for what Arbio's data does not say. The finding reaches the guest with its source | [src/server/lookup/](src/server/lookup/) | **In use.** `lookup: tavily` in `/api/health`. Ask the agent which pharmacy is on emergency duty: the reply ends with *Source:* and the page it came from, and the case's timeline keeps the query and three sources |
| [Vonage](https://www.vonage.com/) | SMS: an urgent job texts the colleague on call, the night phone hears about a backup key. Queued inside casework's transaction, sent after the commit, with retries | [src/server/dispatch/](src/server/dispatch/), [src/server/second-factor/](src/server/second-factor/) | **In use.** `sms: vonage` and `secondFactor: vonage-verify` in `/api/health`. Checked 29 Nov: a guest reported no heating with an unwell person, the urgent job's text reached our phone. With `STAFF_2FA=on` colleagues type an SMS code after the password (Vonage Verify), enforced in the access token hook |
| [ClickHouse](https://clickhouse.com/) | The event log: every timeline event and message, behind the Overview's numbers (handled by the agent, first reply, time to fix) | [src/server/insights/](src/server/insights/) | **In use.** `insights: clickhouse` in `/api/health`, and `GET /api/insights/overview` answers `source: clickhouse`. Every row of a case is in the `menagerio_log` table (ReplacingMergeTree) seconds after it commits; the Overview's numbers are one query over it |
| [Aikido](https://www.aikido.dev/) | Security scan of this repository | on GitHub, nothing in the code | Not counted as in use: no scan report is in this repository yet. What a scan looks for, checked by hand on 29 Nov: no key in any commit of any branch, `npm audit --omit=dev` finds 0 vulnerabilities |

Every partner sits behind its own seam with a fake adapter. Without a key the server runs the fake, and the tests always do, so nothing in this repo needs a key to run. A fake starts without an error, so "the app works" proves nothing: `GET /api/health` names the adapter behind every seam (names only, never a key), and `npx tsx scripts/smoke-partners.ts` tries the real Tavily, ClickHouse and Vonage with the keys in `.env` and sends one SMS to `DEMO_SMS_TO`. More per partner, with the side challenge each one belongs to: [documentation/partner-technologies.md](documentation/partner-technologies.md).

**The model.** One request per decision with `@google/genai`: the context as JSON (the stay, the case, its jobs, the last 20 messages, the Playbook rules, the neighbours' open cases without their words), the tools as function declarations generated from their zod schemas, function calling forced, low thinking, temperature 0.3, a 30 second timeout. The model is `gemini-4-neon` (Gemini 4), the default in [agent/index.ts](src/server/agent/index.ts); `GEMINI_MODEL` picks another. The screenshots and timings on this page were made with it. If the call fails or times out, the scripted agent answers instead. The instructions and the call are in [gemini.ts](src/server/agent/internal/gemini.ts). No key is in the repository: every key is read from `.env` on the server, which git ignores.

### Frameworks and tools

| Layer | What we use |
|---|---|
| Web | [React 19](https://react.dev/), [React Router](https://reactrouter.com/), [Vite](https://vite.dev/), TypeScript. Fonts: Inter, Inter Tight, Geist Mono |
| Server | [Hono](https://hono.dev/) on Node.js, [zod](https://zod.dev/) for every event and every tool argument, [postgres.js](https://github.com/porsager/postgres) for the transactions |
| Data | [Supabase](https://supabase.com/): Postgres, Auth, Realtime and row-level security, local in Docker |
| Agent and partners | [@google/genai](https://www.npmjs.com/package/@google/genai), [@tavily/core](https://www.npmjs.com/package/@tavily/core), [@vonage/server-sdk](https://www.npmjs.com/package/@vonage/server-sdk), [@clickhouse/client](https://www.npmjs.com/package/@clickhouse/client), Gradium's WebSocket API |
| Deploy | [Vercel](https://vercel.com/): the web app as static files, the server as one Function. Background work is scheduled by Supabase `pg_cron` |
| Tests | [Vitest](https://vitest.dev/), [Testing Library](https://testing-library.com/), [Playwright](https://playwright.dev/), [pgTAP](https://pgtap.org/) through `supabase test db` |
| Code quality | ESLint with our own import rules, `tsc` in strict mode |

### The server's API

Everything goes through `/api`. Every call but `health`, `clock` and the scheduler's `timers/tick` carries `Authorization: Bearer <Supabase access token>`, and the sender is taken from the token, never from the body.

| Call | What it does |
|---|---|
| `POST /api/events` | The one write path. Takes one event and answers its outcome: replies, drafts, what changed. A retried id answers the stored outcome. `refused` says why nothing changed |
| `POST /api/session/guest` | Guest sign-in with booking code and last name. Five failed tries in 15 minutes answer 429 |
| `POST /api/help` | The *Can't get in?* chat, with an anonymous session: checks booking code and last name (signs the guest in on a match, same limit as sign-in), or with a phone or email hands the request to a person. Answers `signed_in` or `handed_to_person` |
| `GET /api/stay` | The signed-in guest's own stay: dates, door codes from check-in time, wifi, check-in steps |
| `POST /api/rules/:id/approve` · `/reject` | Guest Communication decides a learned Playbook rule |
| `GET /api/voice-token` | A single-use pass for one Gradium socket, for a signed-in guest. Limited per reservation |
| `GET /api/insights/overview` | The Overview's numbers from the event log, for admins |
| `GET /api/timers/tick` | One pass of the background work, for a scheduler that sends `CRON_SECRET`. Mounted only when that is set |
| `GET /api/clock` · `GET /api/health` | The server's time; liveness, and which adapter runs behind each partner seam (`adapters`: names only, never a key) |

The events: `guest.said` · `staff.said` · `staff.tookOver` · `staff.handedBack` · `draft.sent` · `draft.dismissed` · `staff.resolved` · `job.opened` · `job.changed` · `device.reported` · `partner.reported` · `time.passed` · `help.requested` (raised by the server only). Their exact shapes, and the outcome's, are in [src/domain/events/](src/domain/events/). Reads do not go through the server: the web app reads Supabase directly, filtered by row-level security.

## Project layout

```
src/
├── domain/                 pure logic shared by web and server, no I/O
│   ├── events/             every event and outcome type, parsed with zod
│   ├── jobs/               job rules: who may change what, decisions, owner's consent
│   ├── cases/              when a case is resolved
│   ├── teams/              which team may talk to guests
│   └── insights/           what the Overview's numbers mean
├── server/                 Hono server, holds all secret keys
│   ├── app.ts              wires everything together (composition root)
│   ├── main.ts             starts it locally and reads .env
│   ├── casework/           the core: handle(event) → outcome, the agent's own tools
│   ├── agent/              the model seam: Gemini, and the scripted agent for tests and fallback
│   ├── doors/              remote unlock, backup key, lock batteries, with their rules
│   ├── stay-changes/       late check-out and extension, with their rules
│   ├── lookup/             web lookups: Tavily, and a fake
│   ├── dispatch/           SMS to colleagues: Vonage, and a fake outbox
│   ├── insights/           the event log: ClickHouse, and an in-memory one
│   ├── voice/              single-use passes for Gradium
│   ├── locks/              the lock seam and its simulated adapter
│   ├── timers/             time passing as events
│   ├── playbook/           approving and rejecting learned rules
│   ├── sessions/           guest and staff sign-in
│   └── routes/             thin HTTP routes
└── web/                    React app
    ├── ui/                 design tokens and primitives, light and dark
    ├── live/               live rows from Supabase Realtime
    ├── voice/              microphone and speaker through Gradium
    └── screens/            login · guest · admin · management
api/index.ts                the same server as one Vercel Function
supabase/                   migrations, seed, SQL tests (pgTAP)
e2e/                        one Playwright file per user scenario
design/                     the design system and the screen designs
documentation/              plan, status, scenarios, partner technologies
docs/                       the images on this page
```

ESLint enforces the borders: `web/` never imports `server/`, `domain/` imports neither, and nothing reaches into another module's `internal/` folder. By convention a vendor SDK appears only inside its adapter.

## Run it

About 15 minutes the first time, most of it the Supabase download.

**You need:** Node.js 24 or newer, Docker Desktop (running), the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), and Arbio's data pack. The pack is not in git: put it in the repo root so that `data/data/units.json` exists.

```bash
git clone https://github.com/valvido/Menagerio.git
cd Menagerio
npm install

supabase start          # the first run downloads several GB of Docker images
npm run db:reset        # builds the seed from data/, applies migrations and seed

cp .env.example .env
supabase status         # copy ANON_KEY → VITE_SUPABASE_ANON_KEY, SERVICE_ROLE_KEY → SUPABASE_SERVICE_ROLE_KEY

npm run dev             # web on http://localhost:5173, server on :8787
```

Add `GEMINI_API_KEY` (from [Google AI Studio](https://aistudio.google.com)) and `GEMINI_MODEL=gemini-4-neon` to `.env` for the real agent. Without a key the scripted agent runs, so everything still works end to end.

**Sign in and try it**

| Who | How | Lands on |
|---|---|---|
| A guest, Daniel Okafor | booking code `5173388875`, last name `Okafor` | Your stay |
| Guest Communication, Aylin Demir | `aylin.demir@arbio.example` | Admin dashboard |
| Property Management Berlin, Sophie Wendt | `sophie.wendt@arbio.example` | Management app |
| Central Ops, Felix Brandt | `felix.brandt@arbio.example` | Central Ops calendar (`/central-ops`) |
| FinOps, Nadia Rossi | `nadia.rossi@arbio.example` | FinOps desk (`/finops`) |
| Owner of the Lindenhof flats, Frau Weiß | `kontakt@lindenhof-grundbesitz.example` | Owner app (`/owner`) |

The password of the local demo accounts is in [supabase/seed_app.sql](supabase/seed_app.sql). All people, codes and addresses in the data pack are invented.

Then, as the guest, tap **Late check-out**, or write that the door will not open, or ask for a person, or tap the microphone and say it, and watch the admin dashboard in a second window.

**Play a demo**

Press **▶ Demo** next to the light and dark switch (on the sign-in page and every staff screen) and pick a scenario: S01 the heating, S02 the late arrival, or the hotel, then move or money back. It plays out on screen by itself, with the guest's chat, Guest Communication's cases and the team's jobs side by side and a caption for each step. Pause, Back and Next step through it. It is made up in the browser: nothing is sent to the server or saved, so it works the same on the deployed site.

**Check it**

```bash
npm run typecheck && npm run lint
npm test                # 1035 unit tests, on a freshly reset database
npm run test:ui         # 71 render tests
npm run test:db         # 277 SQL assertions: row-level security and scenario S01
npm run test:e2e        # 14 browser tests, on their own ports, never on real partner services
```

The unit tests use the local database and roll back what they write. They expect the seed as `npm run db:reset` leaves it, so run them before you play with the app, or reset first.

<details>
<summary>All environment variables</summary>

| Variable | What for |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The browser's read access. From `supabase status` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Server only |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | The agent. Without a key the scripted agent runs |
| `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`, `GRADIUM_API_URL` | Voice. Without a key the guest app offers typing |
| `TAVILY_API_KEY` | Web lookups. Without a key the agent gets fixed sample findings |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_TABLE` | The event log. Without a URL it is kept in memory, refilled from Postgres at start |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_SMS_FROM` | SMS. Without keys, texts go to a fake outbox in the server log |
| `DEMO_SMS_TO`, `VONAGE_REAL_RECIPIENTS` | Who really gets a text: every SMS to one demo number, or `true` for the people directory's numbers. Never with the data pack's numbers, which are invented |
| `STAFF_2FA`, `VONAGE_VERIFY_BRAND` | `on`: colleagues (admin, management, central_ops, finops) type an SMS code after their password, through Vonage Verify when real SMS are allowed (above), else a fake with code `123456`. `off`: password only. Unset leaves the database's setting alone (a fresh database starts off) |
| `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_TO`, `EMAIL_REAL_RECIPIENTS` | The building management's emergency email. Without a key it goes to a fake outbox in the server log, and the sender sees the reply link. Real email only with `DEMO_EMAIL_TO` or `EMAIL_REAL_RECIPIENTS=true`: the seeded building contacts are invented |
| `APP_URL` | Where the web app runs, for the reply link in those emails. Default: the app that sent the request |
| `CRON_SECRET` | Optional, for Vercel. Turns on `GET /api/timers/tick` for a scheduler. Locally the server ticks the timers itself |
| `CLOCK_FIXED_AT` | Optional. Freezes the server's clock, for example at the snapshot `2026-11-28T10:00:00+01:00` |

Only variables that start with `VITE_` reach the browser.

</details>

<details>
<summary>All scripts</summary>

| Command | What it does |
|---|---|
| `npm run dev` | Web app and server together, `/api` forwarded to the server |
| `npm run build` | Type-checks and builds the web app |
| `npm run typecheck` · `npm run lint` | Types, and ESLint with the import rules |
| `npm test` · `npm run test:ui` · `npm run test:db` · `npm run test:e2e` | The four test tiers |
| `npm run db:reset` | Rebuilds the local database from migrations and the seed. Resets your local data |
| `npm run db:types` | Regenerates `src/domain/db.types.ts` from the local database |

</details>

<details>
<summary>Troubleshooting</summary>

| Problem | Fix |
|---|---|
| `supabase start` fails with a Docker error | Open Docker Desktop, wait until it runs, try again |
| `supabase start` says ports are in use | Another local Supabase project is running: `supabase stop --all` |
| The server fails with `EADDRINUSE` | Another `npm run dev` is still running |
| Types do not match the database | `npm run db:types` |
| Unit tests fail after you used the app | They found your test conversations. `npm run db:reset` |

</details>

<details>
<summary>Working day to day, database changes, the online Supabase project</summary>

After `git pull`:

- run `npm install` if `package-lock.json` changed
- run `npm run db:reset` if there are new files in `supabase/migrations/` (this also resets your local data)

When you're done, `supabase stop` shuts the database down and keeps your data. `supabase start` brings it back.

**Database changes**

1. `supabase migration new <name>` and write the SQL.
2. `supabase db reset` to apply it locally.
3. `npm run db:types` to regenerate the TypeScript types.
4. When it works: `supabase db push` to the online project.

**Online Supabase project**

You only need this to push migrations to the shared online project:

```bash
supabase login
supabase link --project-ref <project-ref>   # ask the team for the ref
```

</details>

<details>
<summary>Code conventions</summary>

The code follows a deep-module design: a lot of behaviour behind a small interface. The vocabulary and principles are in [.claude/skills/codebase-design/SKILL.md](.claude/skills/codebase-design/SKILL.md).

- `web/` never imports `server/`; it talks to it over `/api`.
- `domain/` imports nothing from `web/` or `server/`.
- From outside a module, import only its `index.ts`, never its `internal/` folder.
- Vendor SDKs (Gemini, Tavily, Vonage, ClickHouse, Gradium) only appear inside their adapter.
- Screens use the ui kit (`src/web/ui`) for every primitive. Outside the ui kit, ESLint rejects raw `<button>`, `<input>`, `<select>`, `<textarea>` and design-system classes from `design/arbio.css` (`btn`, `pill`, `card`, `chip`, `bubble`, `orb`…). Typography and layout helpers (`disp`, `mono`, `t-sm`, `muted`) are allowed.
- Tests go through a module's interface. Arbio's example cases run as scenario tests through `casework.handle`.

</details>

## Deploy to Vercel

One Vercel project serves both halves:

| What | How it runs |
|---|---|
| Web app | `npm run build` builds it into `dist/`, served as static files |
| Server | `api/index.ts` runs the same Hono app as `npm run dev`, as one Vercel Function, in Dublin (`dub1`) next to the online Supabase |
| Routing | `vercel.json`: `/api/*` goes to the function, every other path to the web app |

`src/server/app.ts` builds the app and its timers; `src/server/main.ts` reads `.env`, starts the timers and serves it locally; on Vercel the variables come from the project settings and Supabase's `pg_cron` calls the background pass (see Background work).

### Before the first deploy

1. **The online Supabase is ready:** migrations pushed (`supabase db push`), auth settings pushed (`supabase config push`, including the access token hook), Arbio's data loaded. The demo accounts exist online too, with the same ids, emails and password (`menagerio-demo`) as in `supabase/seed_app.sql`, so the [demo guide](documentation/demo-guide.md) works on both. Load only the accounts from that file, not its playbook, and change the password before real data goes in.
2. **Import the repo** in Vercel (Add New → Project → `valvido/Menagerio`). `vercel.json` sets the framework, build and output. Set the Node.js version to 24.x in Project Settings.
3. **Add the environment variables** in Project Settings → Environment Variables. Use the online project's values, never the local ones, and mark every secret as Sensitive:

| Variable | Value | Environments |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | online project, from its Supabase dashboard. Built into the web app, so public by design | Production, Preview |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | online project | Production, Preview |
| `DATABASE_URL` | the online project's **transaction pooler** connection string (port 6543, `pooler.supabase.com`); casework detects it and turns off prepared statements | Production, Preview |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GRADIUM_API_KEY`, `TAVILY_API_KEY`, `CLICKHOUSE_*`, `VONAGE_*` | the partner keys | Production (and Preview if previews should use them) |
| `CLOCK_FIXED_AT` | optional, e.g. `2026-11-28T10:00:00+01:00` on demo day so the snapshot's reservations stay current | Production |
| `CRON_SECRET` | a long random string (`openssl rand -hex 32`); turns on `GET /api/timers/tick` for the scheduler, see Background work | Production |

`PORT` and `TIMERS` are not needed. A change to a `VITE_` variable needs a new deploy.

### Check a Preview deploy first

Every pushed branch gets a Preview URL. Before promoting to production, check there: `/api/health` answers `ok: true` and names the real adapters (`gemini:gemini-4-neon`, `tavily`, `clickhouse`, `vonage`, `gradium`), not the fakes, a guest signs in with booking code and last name, a colleague signs in. Keep Deployment Protection on for previews.

`npx vercel build` builds the same output locally, after `vercel link` to the project. Its log shows a few `TS2339` errors: Vercel's own type check runs without strict null checks. They don't stop the build; `npm run typecheck` is the check that counts.

### Background work: scheduled by Supabase

A Vercel Function runs per request: nothing keeps running between requests, so the loops `npm run dev` runs on intervals (timers for jobs past their due time, urgent jobs nobody took and guests waiting too long; the SMS dispatcher; the insights sync to ClickHouse) don't run on their own. With `CRON_SECRET` set, `GET /api/timers/tick` runs one pass of all three when called with `Authorization: Bearer <CRON_SECRET>`.

The online Supabase calls it every 30 seconds: the `scheduled_tick` migration sets up a `pg_cron` job that calls it through `pg_net`. Where to call and the secret live in Vault, not in the repo; until both are set the job does nothing (so it is quiet locally). Turn it on once, in the online project's SQL editor:

```sql
select vault.create_secret('https://<deployment>/api/timers/tick', 'tick_url');
select vault.create_secret('<the CRON_SECRET from Vercel>', 'cron_secret');
```

Check it: `select * from cron.job_run_details order by start_time desc limit 5;` for the runs and `select status_code, content from net._http_response order by created desc limit 5;` for the answers (`200`; `401` means the secret differs from Vercel's).

## Status

Honest, as of 29 November 2026.

| Built and tested | Not built yet |
|---|---|
| Sign-in for guests and staff, roles from Arbio's teams, and an SMS code after the password for colleagues (Vonage Verify, `STAFF_2FA=on`) | An Aikido scan report |
| *Can't get in?*: help without signing in, verified or handed to a person, flagged for Guest Communication | A voice call from the sign-in page, and linking an unverified contact to a booking once verified |
| Guest app: Your stay, chat, voice, request status | A payment provider: extras are recorded as unpaid, no link is sent |
| The agent, with the 14 tools above and the scripted fallback | Email: the cleaning partner's notice and the payment link go to a fake outbox |
| Playbook rules, learned rules with approval, the Playbook brain, and workflows with a canvas, versions and *Try it* | |
| Live assist on a call, the night phone, Conversations and the cases tracker | |
| Desks for Central Ops, FinOps and Guest Experience, the owner app, and building management's emergency email | |
| Admin dashboard: Overview with its numbers, Needs you, takeover, drafts, hand to team, work by team, demo control | Other apartments when a unit is taken: the agent says so and offers a colleague |
| Management app: jobs, team board, decisions, tracker, report | |
| Web lookups, urgent-job SMS, the event log, each behind a seam with a fake | |
| Simulated locks and timers for S01 and S02 | |
| The Vercel setup: web as static files, server as one Function, background work on a schedule | |

Two things to know before relying on it: the price of a late check-out is a placeholder (Arbio's data names none; it is one constant in [rules.ts](src/server/stay-changes/internal/rules.ts)), and the messages that tools write themselves are in English only, while the agent's own replies follow the guest's language.

## Team

Team **The PowerCouple**, at Big Berlin Hack:

| Who | What they built |
|---|---|
| **Valentina Vidović** · [valvido](https://github.com/valvido) | The architecture and most of the code: casework and its events, the agent's tools, doors and locks, timers, workflows and their runtime, live assist, the night phone, the desks for Central Ops, FinOps and Guest Experience, the owner app, building management, staff 2FA, the design system and screens, the Demo button, the Vercel and Supabase setup, and the review of every pull request |
| **Jure Čerkez** · [jurecerkez-code](https://github.com/jurecerkez-code) | Late check-out and longer stays without a person, the agent that keeps answering while a case waits for a colleague, the Playbook brain (ontology, knowledge graph, the brief the agent reads) and its views, double-booking alerts, the voice orb and press-to-speak, the check that every partner runs for real (`/api/health`, the smoke script, the live runs in [Built with](#built-with)), this README and the submission |

Both worked with Claude Code throughout: the plan, the code and the tests were written with it, each change as its own pull request. `git shortlog -sn --no-merges` and the [pull requests](https://github.com/valvido/Menagerio/pulls?q=is%3Apr+is%3Amerged) show who did what, commit by commit.

## License and credits

The code is [MIT licensed](LICENSE).

- **Arbio** set the challenge and wrote the data pack. The pack is not part of this repository, and everything in it is invented: the apartments, guests, colleagues, codes and messages do not exist. Arbio's name and brand belong to Arbio, and are used here only for the hackathon.
- **Big Berlin Hack** and its partners: Google Gemini, Gradium, Vonage, Tavily, ClickHouse and Aikido.
- **Design**: the *Arbio Ops* design system in [design/](design/), with Inter, Inter Tight and Geist Mono.
- Every screenshot on this page is the running app, on the data pack. Nothing is mocked up.
