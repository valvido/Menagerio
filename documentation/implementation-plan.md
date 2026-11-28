# Implementation plan

How we build the whole app in the time we have (about 10 to 15 hours), with up to three agents working in parallel. The screens come from `design/` (the latest export from the design canvas). The words follow [GLOSSARY.md](../GLOSSARY.md).

## Screens in scope

| Role | Screens | Design |
|---|---|---|
| **guest** (phone) | Login, Your stay, Chat, Request status, Voice (Gradium), door states in S02 | Login, Guest-*, Demo-Arrive, Demo-Chat, Demo-Inside |
| **admin** (desktop) | Overview, Needs you, Conversations, Cases, Live assist, Workflows (list, canvas with builder chat, versions, runs), Playbook, Work by team, Agent live view, Night phone, Guest Experience desk | Admin-*, Nav-Admin, Flow-*, Demo-Agent, Night-Call, Night-Handover, GX-Desk |
| **management** (desktop and phone) | Decisions, My jobs, Team board, Job tracker, Job report | PM-Desk, PMApp-* |
| **back office** (desktop) | Central Ops calendar, FinOps desk | COps-Calendar, Fin-Desk |
| **owner** (phone) | Owner home, written consent | Owner-Home, Owner-Consent |
| no account | Building management: emergency email and reply form | BM-Email, BM-Reply |

Every screen in `design/screens` has a package; `Main.dc.html` is only the canvas index. The admin sidebar follows the design's `Nav-Admin`: Overview · Needs you · Conversations · Cases · Live assist · Workflows · Playbook, then the teams.

## Work packages

Each package is one agent prompt. Where each one stands, PR by PR: [implementation-status.html](implementation-status.html).

| # | Package | Delivers | Needs | Status |
|---|---|---|---|---|
| 1 | **Sign-in** | Accounts, roles from Arbio's teams, login screen, routing to each role's home | | Done |
| 2 | **Core data** | Tables for cases, jobs, case↔job links, messages, events and rules; row-level security per role and team; Realtime | Role claims from 1 | Done |
| 3 | **UI kit** | React versions of the design primitives (buttons, pills, cards, chat bubbles, the orb), the phone layout, the admin layout with sidebar, dark mode | `design/` | Done |
| 4 | **Casework and agent** | Event and outcome types in `src/domain`, `casework.handle(event)`, job rules, the Gemini agent and its tools (reply, open case, open job, hand to a person, handover note, agent draft), a scripted fake for tests, server routes | 2 | Done |
| 5 | **Guest app** | Your stay, Chat, Request status, wired to live data and the agent | 2, 3, 4 | Done |
| 6 | **Admin dashboard** | Overview, Case (take over, send agent draft, jobs), Work by team, Playbook (approve learned rules) | 2, 3, 4 | Done |
| 7 | **Management app** | Decisions (choose an option, owner consent), My jobs, Team board (take, hand over), Job tracker, Job report | 2, 3, 4 | Done |
| 8 | **Locks and the outside world** | The `locks` module with a simulated adapter and the unlock rules; a player that feeds the situations' timed events (lock alerts, technician calls, building management) into casework | 4 | Done |
| 9 | **Partners** | Tavily lookups as an agent tool; ClickHouse events and the Overview numbers; Vonage SMS to whoever is on call, later 2FA; Gradium voice for guests | 4, 5, 6 | Done, except Vonage 2FA |
| 10 | **Deploy** | Migrations and config on the online Supabase, server and web hosted, keys set | 2, then after every merge | Done (Vercel, Supabase `pg_cron`) |
| 11 | **The agent manages tickets** | An `updateJob` agent tool on top of the existing job events: hand to another team, raise or lower urgency, move the due time, cancel (new `cancelled` job status, with a reason), close a job the agent finished itself, link a job to another case. Timers that escalate: a job nobody took, or one past its due time, wakes the agent. Every change is an event on the case timeline and notifies the team that now owns the job | 4, 8 (timers) | To do |
| 12 | **Workflows** | Admin-editable, versioned workflows that the agent runs, built in a canvas or by describing them in a chat. Its own **Workflows** entry in the admin sidebar (`Flow-Home`, `Flow-Build`, `Flow-Step`, `Flow-Run`). See [Workflows](#workflows) | 4, 6, 8, 11 | To do |
| 13 | **Conversations** | Every guest conversation in one inbox, not only the ones that need a person: who owns it (agent or which colleague), last message, language, channel (chat or call). Opens the case's chat with Take over. See [Conversations](#13--conversations) | 4, 6 | To do |
| 14 | **Cases tracker** | Every case and where it stands: a board by stage (agent handling, needs you, waiting on a team, waiting on the guest, resolved) and a list with filters, each case with its progress and its tickets. Opens the existing Case page. See [Cases tracker](#14--cases-tracker) | 6 | To do |
| 15 | **Live assist** | A colleague is on the phone with the guest, and the AI agent listens and helps them: live transcript (translated), "say next" suggestion, playbook steps, tickets to hand to teams pre-filled, looked-up facts and limits. See [Live assist](#15--live-assist) | 4, 9 (Gradium voice), 13 | To do |
| 16 | **Night phone** | The night colleague's call screen (`Night-Call`: what happened at the door, "do this now" steps, other open cases) and the morning handover (`Night-Handover`: each case solved, contained or open, the night log, hand to the day shift). See [Night phone](#16--night-phone) | 4, 8, 15 | To do |
| 17 | **Agent live view** | Watch the agent work on a case step by step (`Demo-Agent`: message, booking check, lock data, rule check, unlock, waiting, follow-up job), and the guest's door states in S02 (`Demo-Arrive`, `Demo-Chat`, `Demo-Inside`). See [Agent live view](#17--agent-live-view) | 4, 8 | To do |
| 18 | **Guest Experience desk** | Compensation decisions (`GX-Desk`): the queue, how bad / how long / our miss, options with limits, the decision sent to the guest and to FinOps. See [Guest Experience desk](#18--guest-experience-desk) | 6, 20 | To do |
| 19 | **Central Ops calendar** | Calendar of every flat and booking, double bookings and relocations (`COps-Calendar`). See [Central Ops](#19--central-ops-calendar) | 1, 2 | To do |
| 20 | **FinOps desk** | Payments, refunds, deposit claims and company invoices (`Fin-Desk`). See [FinOps](#20--finops-desk) | 1, 2 | To do |
| 21 | **Owner app** | The owner's home and written consent for costly repairs (`Owner-Home`, `Owner-Consent`). See [Owner app](#21--owner-app) | 1, 7 | To do |
| 22 | **Building management** | Emergency email to the building management and a reply form without login (`BM-Email`, `BM-Reply`); the answer goes straight to the case. See [Building management](#22--building-management) | 4, 9 | To do |
| 23 | **Design details** | What the design shows on screens that already exist: the Teams list and the agent switch in the admin sidebar, Call guest on the case page, Shorter / Warmer / translate on the agent's draft. See [Design details](#23--design-details) | 6 | To do |
| 24 | **Playbook: company knowledge** | The Playbook becomes Arbio's whole company context: rules, workflows and **knowledge** (places, equipment, notes, repair history, teams, facts from the ops mailbox), all of it shown and edited in the Playbook screen. The agent gets everything it knows from the Playbook, cites the entries it used, and flags entries that are wrong or out of date. See [Playbook: company knowledge](#24--playbook-company-knowledge) | 4, 6 | To do |

## Phases

| Phase | Lane 1 | Lane 2 | Lane 3 | People |
|---|---|---|---|---|
| **A** (about 2 h) | 1 Sign-in | 3 UI kit | 2 Core data | Connect Aikido, add the Gemini key, link the online Supabase |
| **B** (about 4 h) | 4 Casework and agent | 5 Guest app | 6 Admin dashboard | Review and merge |
| **C** (about 3 h) | 8 Locks and the outside world, then 11 The agent manages tickets | 7 Management app | 9 Partners: Tavily, ClickHouse, Vonage | Run scenarios S01 and S02 end to end |
| **D** (about 4 h) | 12a Workflow engine and runtime | 12b Builder chat and canvas | 24 Playbook: company knowledge | Write the S01 and S02 workflows in the canvas; fix the entries in Needs checking; rehearse |
| **E** (about 4 h) | 11 The agent manages tickets (if not done in C) | 13 Conversations, then 14 Cases | 15 Live assist | Run S01 with Marek taking Anna's call in Live assist; rehearse |
| **F** (about 4 h) | 16 Night phone | 17 Agent live view, then 23 Design details | 22 Building management | Run S02 end to end on the night phone, including the morning handover |
| **G** (about 4 h) | 21 Owner app | 18 Guest Experience desk | 19 Central Ops calendar, then 20 FinOps desk | Run the S01 follow-up: owner consent for the boiler, compensation for Anna, the refund in FinOps |

Package 4 is the critical path: start it as soon as package 2 is merged. Packages 12 and 24 are the centre of the demo: together they make the Playbook, the one place the agent learns what to do (workflows) and what is true (knowledge). Package 24 runs beside 12 in phase D, and 15, 16 and 17 read their facts from it. Phase E can run beside phase D: packages 13 and 14 only touch the admin screens and read existing tables, and 15 builds on the voice module from package 9. Phase F finishes the night story (S02) and the agent's visible reasoning; phase G adds the people outside Guest Communication. Packages 19, 20 and 21 need new roles in sign-in (Central Ops, FinOps, owner): add them with the first of these packages, with demo accounts in the seed (Felix Brandt for Central Ops, Nadia Rossi for FinOps, Frau Weiß for Lindenhof Grundbesitz GmbH, as in the design).

## 13 · Conversations

Design: `Nav-Admin` (Conversations, count of live ones) and the queue on the left of `Admin-Ticket` (tabs "Needs you" and "All").
- **Route** `/admin/conversations`, a sidebar entry with the number of conversations active in the last hour.
- **List:** one row per conversation: guest, apartment, last message and when, channel (chat or call), language, and who owns it (the agent, or a colleague's initials). Rows that need a person come first. Updates through Realtime.
- **Filters:** "Needs you" and "All" (as in the design), plus "Yours" and "With the agent".
- **Opens** the case page with the chat (the existing `CaseScreen`): reading is always allowed for staff, writing only after Take over, as today.
- **Data:** the existing `messages` and `cases` tables, no new tables. The list logic (sorting, which conversation counts as live, filters) is a pure function in `src/web/screens/admin/logic`, unit-tested.

Done when Marek sees Anna's and Camille's conversations in S01 as they happen, with the agent as owner, and Anna's moves to the top when she asks for a person.

## 14 · Cases tracker

Design: `Nav-Admin` (Cases, count of open cases) links to a board in the style of `Admin-Board`; the case page is `Admin-Ticket` (already built).
- **Route** `/admin/cases/all`, a sidebar entry "Cases" next to Needs you, which stays the "cases that need a person" view.
- **Board (default view):** one column per stage: *Agent handling* · *Needs you* · *Waiting on a team* · *Waiting on the guest* · *Resolved today*. A case moves between columns on its own as events arrive (Realtime), so the board is the live tracker of every guest problem.
- **Case card:** guest, apartment, topic, urgency, how long it has been open, who owns the conversation (agent or a colleague), and its tickets as small chips (team, status, due time, overdue in red).
- **Progress:** each case shows the same steps the guest sees in Requests (reported → team booked → on the way → fixed → guest confirmed), so the operator sees what the guest was told.
- **List view:** every case: guest, apartment, topic, stage, urgency, its tickets and their teams, who owns the conversation, opened and last change.
- **Filters and search:** status, team, building, apartment, urgency, owner; search by guest name or booking code. Resolved cases from today stay visible.
- **Grouping by building:** cases in the same building that share a ticket (S01: Anna and Camille, one building check) are shown together.
- **Data:** existing tables; the stage of a case, filtering and grouping are a pure, unit-tested function.

Done when, during S01, Anna's case moves on the board from *Agent handling* to *Waiting on a team* (technician booked), to *Needs you* (she asks for a person) and finally to *Resolved today*, grouped under Lindenhof with Camille's case and the building check.

## 15 · Live assist

Design: `Admin-Assist`. A colleague from Guest Communication is **on the phone with the guest**, and the **AI agent listens to the call and helps them**: it never speaks to the guest itself, it tells the colleague what to say and do. This is the second layer of Menagerio (the operator copilot) for calls.
- **Call in:** the guest taps **Talk to Arbio** (Guest-Voice, already built with Gradium). When the guest asks for a person, or the agent hands over, the call goes to a free colleague in Guest Communication (at night: the night phone). The sidebar shows a dot while a call is live.
- **Live transcript:** Gradium speech-to-text for both sides, translated to English when the guest speaks another language (Gemini), shown line by line. The guest hears the colleague's voice; when the guest's language differs, the colleague's words are spoken back translated.
- **Copilot panel**, updated after every guest turn through `casework.handle(event)` with the conversation owned by a person (mode `draft`, as for chat):
  - **Say next:** one suggested sentence, with Copy to chat and Shorter.
  - **From the playbook:** the steps of the workflow that applies (package 12), or the house rules, with the current one marked.
  - **Hand to teams:** tickets the copilot proposes, pre-filled (team, urgency, due time); one click opens them.
  - **Looked up:** facts from the data and Tavily (appliance, who is on call and how far away, the colleague's compensation limit vs. the agent's).
  - **Tags:** what the copilot noticed (heating failure, infant on site, repeat issue, frustrated).
- **End call:** writes a summary to the case timeline and hands the conversation back to the agent or keeps it with the colleague.
- **Seams:** speech-to-text and text-to-speech stay behind the existing `voice` module (real Gradium adapter and a fake that plays a scripted call for tests and the demo). The copilot reuses the agent behind its seam.
- **Demo without a phone:** the world player can play a scripted call (Anna's call in S01) into Live assist, so the screen can be shown without speaking.

Done when, in S01, Anna asks for a person in a call, Marek's Live assist shows her words translated, suggests what to say, and one click opens the ticket it proposes; ending the call puts the summary on her case.

## 16 · Night phone

Design: `Night-Call`, `Night-Handover`. The night colleague (Marek in the demo) takes calls when the agent hands over at night.
- **Call screen:** the guest calling and the call time; **what happened** as a timeline from the lock and world events (gate opened 23:41, house door 23:44, apartment lock not reachable 23:46); a warning the agent worked out ("battery was critical since 18:30, nobody changed it", "guest phone at 8%: keep it short, send the code by SMS too"); End call, Mute.
- **Agent · do this now:** numbered steps from the workflow (package 12) or the agent, each with its action button (send the key box code by SMS and chat, call Sophie, what to tell the guest now) and what happens after (a job stays open until the key is back).
- **Also open tonight:** the other open cases, each marked contained or watch.
- **Morning handover:** at the end of the shift, the agent drafts one line per case marked **solved, contained or open**, plus the night log (calls taken, calls to building management, updates sent to guests). The night colleague edits and hands it to the day shift (Marek → Lena at 07:00); the day team confirms it owns each case.
- Uses Live assist (package 15) for the call itself and Vonage for the SMS.

Done when, in S02, Marek takes Daniel's call at 23:52, sends the key box code from the "do this now" steps, and the 06:50 handover lists Daniel's case as open with the battery job for Sophie.

## 17 · Agent live view

Design: `Demo-Agent` (admin) and `Demo-Arrive`, `Demo-Chat`, `Demo-Inside` (guest phone).
- **Live view of a case** while the agent owns it: every step the agent takes as a timeline, as it happens: the guest's message, who it identified (booking, channel, check-in), lock data, the rule check ("remote unlock allowed: active booking, check-in window, first unlock this stay"), the action and its confirmation, what it is waiting for ("guest to confirm 'I'm in' · escalate to the night phone after 3 min"), and the follow-up job. Take over and Call guest at the top; the conversation beside it.
- **Data:** the events casework already writes (tool calls, lock commands, rule checks); this package records the missing ones (rule check results, what the agent waits for) as events and shows them. A tab on the existing case page, not a new page.
- **Guest door states:** Your stay shows where the guest is at arrival (at the gate, at the door, door opened, inside) from the lock events, and the chat shows the agent opening the door.

Done when, in the S02 version where the unlock works, Lena watches each step appear live on Daniel's case, ending with "Unlocked · confirmed by lock" and the battery job.

## 18 · Guest Experience desk

Design: `GX-Desk`. Priya's desk for compensation (Monday to Friday; at weekends Guest Communication decides within its limits).
- **Queue** with tabs Compensation, Refunds, Reviews: each guest with the reason (promise not kept, left the flat, asks something back, decide after the fix), the flat and what they ask.
- **One case:** how bad (core function?), how long (nights affected, fixed when), our miss (no follow-up), the booking channel and its review deadline.
- **Options** the agent proposes (refund the night, the percentage asked, a voucher), each marked within or above the limits. Priya picks one and writes the message; the guest gets it in the chat, and a refund goes to FinOps (package 20).
- The limits are house rules in the Playbook, enforced in code.

Done when Priya decides Anna's compensation after the heating fix in S01, Anna sees it in Requests, and the refund appears in FinOps.

## 19 · Central Ops calendar

Design: `COps-Calendar`. Felix Brandt (Central Ops) sees every flat and booking.
- **Calendar:** rows are flats (Berlin, Vienna), columns are days; bookings as bars with the guest's name. Marks: booked, clash, asked but not booked, move requested, new today.
- **Needs you:** double bookings (both guests paid) with "hold a replacement before telling anyone", extension requests, relocations asked by other teams (S01: a family moved because of mould).
- **Relocate:** pick a free flat, the agent drafts the message to the guest, the reservations update.
- New role `central_ops`, demo account Felix Brandt.

Done when Felix sees the Kanalblick double booking, holds a replacement flat and the guest who moves is told in their chat.

## 20 · FinOps desk

Design: `Fin-Desk`. Nadia Rossi (FinOps, Monday to Friday) closes the money things from the weekend.
- **Tabs:** Payments (not charged yet, partially paid), Refunds to pay (approved by Guest Experience), Deposit claims (damage with photos and a quote, from cleaning reports), Company invoices.
- **Each row:** guest, flat, state, when, open or done; one click marks it done.
- Refunds and deposit claims arrive from other packages (18, the cleaning report in 7).
- New role `finops`, demo account Nadia Rossi.

Done when the refund Priya approved in package 18 shows in Refunds to pay and Nadia can mark it paid.

## 21 · Owner app

Design: `Owner-Home`, `Owner-Consent`. The flat's owner (Frau Weiß, Lindenhof Grundbesitz GmbH) on the phone.
- **Home:** what needs their written OK, what is for their information (with the report), occupancy and repairs this month, their contact in Property Management with a Call button.
- **Consent:** one request (the gas boiler in Loft 31: fault, technician, earlier failures, guests now), options (repair within budget, replace above budget, call me first), name and "I agree in writing". The answer lands in Decisions (package 7) for Jonas.
- New role `owner`, linked to the flats they own; RLS shows only their flats.

Done when Jonas asks for the boiler consent, Frau Weiß chooses "Repair Monday" on her phone, and Jonas's decision is unblocked.

## 22 · Building management

Design: `BM-Email`, `BM-Reply`. The building management has no login.
- **Emergency email:** when a problem is the building's (S01: no heating in the front building), the agent drafts the email (in German: what, since when, flats affected, what we found, guests at risk, our call to their emergency line) and Property Management sends it, through an email adapter behind a seam (real and fake).
- **Reply form:** a link with a one-time token, no login: status (on it today, planned, not the building, back on), expected time, company, name, note. The answer is an event on the case, the agent updates the guests, and the case shows "building management answered".

Done when, in S01, the email goes out, the reply form answers "planned · back on Monday", and Anna and Camille are told.

## 23 · Design details

Small things the design shows on screens that already exist.
- **Admin sidebar:** the **Teams** list with each team's open jobs (Property Management, Haustechnik Kowalczyk, Cleaning partner, Guest Experience), each linking to Work by team filtered; the **agent switch** ("Agent on · 7 live · auto-resolve") showing how many conversations the agent handles. Turning it off sends new conversations to a person.
- **Case page:** **Call guest** (starts a call in Live assist), and **Shorter / Warmer / translate to the guest's language** on the agent's draft (the agent rewrites the draft).
- **Language:** the guest's language and "translated" on messages, as in `Admin-Ticket`.

Done when each of these works in the running app; the sidebar counts follow Realtime.

## 24 · Playbook: company knowledge

The Playbook is Arbio's company context. Everything the agent knows about how Arbio works and about its places comes from the Playbook, and everything in the Playbook is shown in the app. It has three parts: **rules** (package 6), **workflows** (package 12) and **knowledge** (this package).

Today the agent sees the stay, the channel history and the rules. The data pack's knowledge entries, equipment, repair history, building facts and ops emails are in the database, but nothing reads them. Yet they decide the situations: the mould in Garden Flat 02 came back three times (S03), the washing machine the auto-reply promised is out of order (S05), the router note from 2025 names a Vodafone Station that was replaced by a FRITZ!Box on 15 Nov (S09), and an email says the front building has no heating on Saturday until 16:00 (S04).

**What becomes knowledge**

| Kind | From the data pack | Examples |
|---|---|---|
| Places | `properties.json`, `units.json` | City → property → building → unit. Each field is inherited from the layer above, and the lower layer wins: house rules, check-out instructions, facilities, nearby, notes, FAQs, pets allowed, check-in steps |
| Equipment | `units[].equipmentAndAmenities` | Status per item: washing machine `out_of_order` in Kanalblick Loft (S05), router replaced on 15 Nov (S09) |
| Notes | `knowledge.json` | The team's entries with revision, author, language and `aiEligible`: Garden Flat 02 mould history (S03), Vaillant reset and error codes (S01) |
| History | `cleaning_and_repairs.json`, and every job our app finishes | What was done, with the technician's notes: "boiler from 2009, we recommend replacing it" (S01), anti mould paint on 16 Oct (S03) |
| Teams and contacts | `people.json` | Who does what, languages, availability, who is on call, technicians per city |
| From the mailbox | `emails.json` | Facts an email announces, proposed by the agent and approved by a colleague: new Kanalblick door code from 1 Dec (S05), heating work in the Lindenhof front building on Sat 08:00 to 16:00 (S04), the boiler quote (S01) |
| How we work | `HOW_WE_WORK.md` | Rules, and later workflows (package 12). Seed the processes that are not rules yet |

Not knowledge: reservations, conversations, lock state and access codes per reservation. They say who stays where and what happens now. They stay with the stay and the case.

**One entry.** Tables `playbook_entries` and `playbook_revisions`: kind, where it applies (city, property, building or unit, by resource id), title, body, structured fields for equipment (item, status), source (a data pack record, an email, a job, a colleague), author, valid from and until, language, `ai_eligible`, visibility (`internal` or `guest`), status (`published`, `waiting_for_approval`, `archived`), revision. `db:seed` builds them from the mirror tables. After that the mirror tables are only the raw import: nothing reads knowledge from them. Every edit writes a new revision, and the old one stays readable. RLS: staff read, writes go through the server.

**Secrets.** Door and key box codes are entries too, so a colleague sees where a code comes from and when it changes. They are marked secret. The agent's context gets `[code]`, only the door tools read the value, and the screen shows it masked with a reveal for staff, as `hideCodes` does today.

**Module** `src/server/playbook`, made deeper (today it only approves rules):

```
contextFor({ reservationId }) → { rules, workflows, facts, conflicts }
search(query, { scope })      → facts
propose(entry, source) · decide(by, id, decision) · edit(by, id, patch) · flag(id, why, newerSource)
```

The pure logic lives in `src/domain/playbook`, unit tested on S05, S09 and S13: inheritance across the layers, which fact is current (a newer source wins when two sources say different things about the same item), conflicts, and what a guest may see.

**The agent uses it**
- `prepare()` loads `playbook.contextFor(stay)` instead of only the rules: the unit's facts with what they inherit, equipment that is not operational, the last 90 days of history, notices for the building, and the teams and who is on call in the city. Every fact carries its id.
- New tools:
  - `searchPlaybook`: facts outside the stay, for example free flats for a move (S03) or luggage storage in Vienna (S11).
  - `flagEntry`: this entry is wrong or out of date, with the newer source.
  - `proposeEntry`: a fact learned from an email, a job report or a conversation. It waits for approval, like `proposeRule`.
- Every decision cites the entries it relied on (`usedEntryIds` on reply, openJob and handToPerson). Casework stores them on the timeline event and counts how often each entry was used.
- Order of trust in the prompt: the Playbook first, then `webLookup`. The Playbook wins over what an automatic reply told the guest earlier.
- Jobs write back. A finished job adds a history entry. A job that finds equipment broken, or repairs it, changes the equipment's status.

**Shown in the app**
- **Playbook screen** (`/admin/playbook`), with the tabs Rules (exists today), Workflows (package 12), Knowledge, Places, Teams and Needs checking.
  - **Knowledge:** search, and filter by place, kind, language and author. An entry's page shows its revisions, its source, where it applies and the cases that used it.
  - **Places:** the tree of cities, properties, buildings and units. A unit shows every field and where it comes from (its own value, or inherited from the building), its equipment with status, and its history.
  - **Teams:** people with availability, and who is on call now.
  - **Needs checking:** conflicts, flags and proposals, each to approve, edit or archive. Examples: Vodafone Station or FRITZ!Box, the washing machine, the Kanalblick November code against the email, "pets on request" on Booking.com against the house rules.
- **Case page:** "What the agent used" under each agent step, as chips that link to the entries, for example "Repair 12 Nov: boiler from 2009" or "⚠ Note from 2025 disagrees with the repair of 15 Nov". Live assist (15) and Agent live view (17) show the same.
- **Management app:** the job page shows the unit's facts and history that matter for the job.
- **Guest app:** Your stay reads its guest-visible place facts through the Playbook, so a colleague's edit reaches the guest at once.
- **World player:** rows for S03 and S09 (guest messages, the owner's email, the provider's outage notice), so the demo shows the knowledge at work.

Done when:
- S09: the agent gives Henrik the FRITZ!Box steps, cites the repair of 15 Nov and flags the 2025 note. A colleague fixes the note in Needs checking, and the next answer uses the fixed entry.
- S03: the agent does not tell the Moreaus to air the bathroom. It cites the mould history and hands the move to a person.
- S05: the agent never says the washing machine works.
- The Playbook screen shows every file of the data pack except reservations, conversations and locks.

## Workflows

What Arbio's team writes so the agent knows what to do. Like n8n, but every step is something Menagerio does for a case (unlock a door, open a ticket for a team, tell the guest), not general-purpose integrations or code. The pandaos automations packages (`definitions`, `engine`, `node-types`, `assist`, `runs`) are the model to borrow from: a pure graph engine, a catalog of step types, a builder chat that changes the graph only through the same edits a person makes, drafts and published versions, and a record of every run.

**A workflow** has:
- **When it applies:** a trigger (a guest message about a topic, a lock report, a job update, a timer) and a plain-language condition the agent checks ("the guest cannot get into the apartment").
- **Steps,** connected by **outcomes**: each step ends `worked`, `failed` or `timed out`, and each outcome leads to the next step. "Try unlock → if it failed give the key box code → if that failed open an urgent ticket for Property Management and hand to the night phone" is three steps and their `failed` edges.
- **Agent level:** which model and how much reasoning the agent uses in this workflow (`fast`, `balanced`, `careful`, mapped to the Gemini model and thinking level), plus a time budget per decision.
- **Limits** that code enforces, whatever the model says: how many unlocks per stay, the most compensation it may offer, when it must hand over.
- **Versions:** a draft the admin edits, and published versions. A case keeps the version it started with.

**Step types** (the catalog, one place in `src/domain/workflows`): ask or tell the guest, check a lock, unlock a door, give the key box code, open a ticket for a team, update a ticket (package 11), notify whoever is on call, wait for an event or a time, branch on a condition, let the agent decide (a goal and the tools it may use, at the workflow's level), hand to a person with a handover note, resolve the case. Each type declares its fields, its outcomes and which agent tools it needs.

**12a · Engine and runtime**
- `src/domain/workflows`, pure and shared by web and server: the step catalog, `validate` (every outcome leads somewhere, no step unreachable, the fields are filled), `applyEdit` (add, remove, connect, set a field, set the level), `diff` between versions, `summary` in plain words, and `next(step, outcome)`.
- Tables: `workflows` and `workflow_versions` (graph as JSON, level, limits, status `draft | published | waiting_for_approval`, who published it), and `workflow_runs` (case, version, current step, the outcome of each step). RLS: staff reads, admins write through the server.
- In `casework`: when a case opens, the agent picks the workflow that applies (or none). From then on casework holds the current step. Steps that need no judgement (open a ticket, notify, wait) run without the model. Agent steps call the model at the workflow's level and get only that step's tools. Each result is an event, so the run moves on through `casework.handle`, exactly as today.
- No workflow fits: the agent handles the case freely, as now, and afterwards drafts a workflow from what it did (replaces `proposeRule`). It waits for an admin's approval.
- The existing `rules` stay as house rules that apply to every case (what guests may hear, when compensation needs a person).
- Steps read their facts from Playbook knowledge (package 24), for example a lockout path's key box and lock entries, or a heating path's boiler history. A condition can test a fact ("the washing machine is out of order").

**12b · Builder chat and canvas** (Playbook screen)
- **Canvas:** the steps as nodes and outcomes as edges, the step's fields in a side panel, level and limits in the workflow settings. Every change is one `applyEdit`, so the canvas cannot make an invalid graph.
- **Builder chat beside the canvas:** the admin describes what they want ("when a guest is locked out, try a remote unlock, then the key box, then call maintenance"). A server module (`workflow-builder`, Gemini behind the model seam, scripted fake in tests) answers with edits, which the canvas shows as a highlighted diff to accept or undo. It can ask a question back and explain a workflow.
- **Try it:** run a draft against a scenario (S01, S02) with the scripted world and simulated locks, and see which path it took before publishing.
- **Versions and runs:** publish, roll back, approve a workflow the agent drafted. Each case links to the run it followed, step by step.

Done when S02's lockout path runs end to end from a workflow an admin built in the chat and changed in the canvas, and changing a step changes what the agent does in the next case.

## Working in parallel

- **One branch per agent,** each in its own git worktree. Merge a package into `main` when it passes its checks, then update the other branches from `main`.
- **Shared pieces first.** Package 4's first deliverable is the event and outcome types in `src/domain/events`, merged early so the screen packages build against them. Package 2's tables are the other shared piece.
- **Each package owns its folders:**

  | Package | Folders |
  |---|---|
  | UI kit | `src/web/ui/`, the layouts |
  | Guest, admin, management apps | `src/web/screens/<role>/` |
  | Casework and agent | `src/server/casework/`, the adapters, `src/domain/` |
  | Core data | its own migration file; it adds its seed to `supabase/config.toml` at merge time |

## Done means

- `npm run db:reset`, `npm run typecheck`, `npm run lint` and `npm test` pass.
- The package works in the running app (`npm run dev`).
- The agent reports what it built, the decisions it made and anything left open.
