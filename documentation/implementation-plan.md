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
| 5 | **Guest app** | Your stay, Chat, Request status, redesigned phone nav (menu on top, Arbio pill at bottom, voice-first) wired to live data and the agent | 2, 3, 4 | Done (#12, #79) |
| 6 | **Admin dashboard** | Overview, Case (take over, send agent draft, jobs), Work by team, Playbook (approve learned rules) | 2, 3, 4 | Done |
| 7 | **Management app** | Decisions (choose an option, owner consent), My jobs, Team board (take, hand over), Job tracker, Job report | 2, 3, 4 | Done |
| 8 | **Locks and the outside world** | The `locks` module with a simulated adapter and the unlock rules; timers and timed situation events | 4 | Done |
| 9 | **Partners** | Tavily lookups as an agent tool; ClickHouse events and the Overview numbers; Vonage SMS to whoever is on call, later 2FA; Gradium voice for guests | 4, 5, 6 | Done, except Vonage 2FA |
| 10 | **Deploy** | Migrations (auto-applied via `.github/workflows/migrate.yml`) and config on the online Supabase, server and web hosted on Vercel, keys set | 2, then after every merge | Done (Vercel, Supabase `pg_cron`, CI migrate) |
| 11 | **The agent manages jobs** | An `updateJob` agent tool on top of the existing job events: hand to another team, raise or lower urgency, move the due time, cancel (new `cancelled` job status, with a reason), close a job the agent finished itself, link a job to another case. Timers wake the agent for jobs nobody took or past due | 4, 8 (timers) | Done (#48; review fixes #73) |
| 12 | **Workflows** | Admin-editable, versioned workflows that the agent runs, built in a canvas or by describing them in a chat, plus *Try it* rollback sandbox. Its own **Workflows** entry in the admin sidebar (`Flow-Home`, `Flow-Build`, `Flow-Step`, `Flow-Run`). See [Workflows](#workflows) | 4, 6, 8, 11 | Done (#44, #51, #54, #58, #59; review fixes #70, #73) |
| 13 | **Conversations** | Every guest conversation in one inbox, not only the ones that need a person: who holds it (agent or which colleague), last message, language, channel (chat or call). Opens the case's chat with Take over. See [Conversations](#13--conversations) | 4, 6 | Done (#49) |
| 14 | **Cases tracker** | Every case and where it stands: a board by stage (agent handling, needs you, waiting on a team, waiting on the guest, resolved) and a list with filters, each case with its progress and its jobs. Opens the existing Case page. See [Cases tracker](#14--cases-tracker) | 6 | Done (#53, #78) |
| 15 | **Live assist** | A colleague is on the phone with the guest, and the AI agent listens and helps them: live transcript (translated), "say next" suggestion, playbook steps, jobs to hand to teams pre-filled, looked-up facts and limits. See [Live assist](#15--live-assist) | 4, 9 (Gradium voice), 13 | Done (#52, #57) |
| 16 | **Night phone** | The night colleague's call screen (`Night-Call`: what happened at the door, "do this now" steps, other open cases) and the morning handover (`Night-Handover`: each case solved, contained or open, the night log, hand to the day shift). See [Night phone](#16--night-phone) | 4, 8, 15 | Done (#68) |
| 17 | **Agent live view** | Watch the agent work on a case step by step (`Demo-Agent`: message, booking check, lock data, rule check, unlock, waiting, follow-up job), and the guest's door states in S02 (`Demo-Arrive`, `Demo-Chat`, `Demo-Inside`). See [Agent live view](#17--agent-live-view) | 4, 8 | In review (#76, draft; needs `db:reset` working on `main` again) |
| 18 | **Guest Experience desk** | Compensation decisions (`GX-Desk`): the queue, how bad / how long / our miss, options with limits, the decision sent to the guest and to FinOps. See [Guest Experience desk](#18--guest-experience-desk) | 6, 20 | To do (Moves refund handoff done in #50) |
| 19 | **Central Ops calendar** | Calendar of every flat and booking, double bookings and moves (`COps-Calendar`). See [Central Ops](#19--central-ops-calendar) | 1, 2 | Done (#83, #85; role #55, Moves #50, one offer per stay #81) |
| 20 | **FinOps desk** | Payments, refunds, deposit claims and company invoices (`Fin-Desk`). See [FinOps](#20--finops-desk) | 1, 2 | Partial (role #55 done; desk stub left) |
| 21 | **Owner app** | The owner's home and written consent for costly repairs (`Owner-Home`, `Owner-Consent`). See [Owner app](#21--owner-app) | 1, 7 | Done (#55, #60) |
| 22 | **Building management** | Emergency email to the building management and a reply form without login (`BM-Email`, `BM-Reply`); the answer goes straight to the case. See [Building management](#22--building-management) | 4, 9 | In review (#67, draft; its migration must move past `20261129020000`) |
| 23 | **Design details & Agent control** | Agent control for Guest Communication (switches, tool limits, pause, held actions, Undo, Stop all, sidebar agent card), plus sidebar Teams list, Call guest on the case page, and Shorter / Warmer / translate on drafts. See [Design details](#23--design-details) | 6 | Agent control and agent switch done (#79); Teams list, Call guest, Shorter / Warmer / translate and translated messages in review (#89) |
| 24 | **Playbook: company knowledge** | The Playbook becomes Arbio's whole company context: rules, workflows, agent voice and **knowledge** (places, equipment, notes, repair history, teams, mailbox notices) as one graph and ontology, read live by the agent via `knowledgeFor()`. See [Playbook: company knowledge](#24--playbook-company-knowledge) | 4, 6 | Done (#63, #65, #66, #69) |
| 25 | **Browser demo player (`▶ Demo`)** | One-click `▶ Demo` button next to the theme switch that replays scenarios right in the browser, mocked cleanly for judges, plus `documentation/demo-guide.md` | 3, 6 | Done (#72, #74, #80) |
| 26 | **Remove old demo tools** | Drops the local-only autopilot, `/admin/demo` world player page, and `reset_demo_day()` replaced by package 25 | 25 | Done (#75) |
| 27 | **Core backend fixes** | Fix 4 verified backend bugs still live on `main` (`f642d50`): `moves.ts:170` flat-availability check, manual `ownerConsent: 'given'` booking/guest line, case-timer idempotency deadlock between offers and workflow runs, and multi-round `agentPending` persistence in `handle.ts`. See [27 · Core backend fixes](#27--core-backend-fixes) | 4, 12, 21 | To do |
| 28 | **Resolve case in Admin** | Wire the existing `staff.resolved` event to a **Resolve case** action (with required reason) on the Admin case page so Guest Communication can close cases manually — especially unverified *Can't get in?* cases that have no guest chat. See [28 · Resolve case in Admin](#28--resolve-case-in-admin) | 4, 6 | To do |
| 29 | **What the agent used (Playbook citations)** | Extend `knowledgeFor()` (`#66`) to include `checkFirst` node ids, store the Playbook Brain entries each agent decision relied on as internal timeline metadata, and render clickable source chips on Case and Live assist linking straight into the Playbook Brain. See [29 · What the agent used](#29--what-the-agent-used-playbook-citations) | 24 (#66), 6, 15 | To do |
| 30 | **Proactive double-booking alerts (S08)** | Bridge the Central Ops clash detector (`src/domain/calendar`, on `main` since #83) into Playbook Brain *Needs checking* (`double_booking` finding) and Admin Overview so Kanalblick 1.2 (Kline vs. Tanaka) surfaces proactively for Guest Communication before Dec 2's check-in guide. See [30 · Proactive double-booking alerts](#30--proactive-double-booking-alerts-s08) | 19 (#83), 24 | To do |
| 31 | **Guest photo upload & Gemini Vision** | Private Supabase Storage bucket (`case-photos`, migration after `20261129020000`), photo attachments on `guest.said`, multimodal image inspection in `gemini.ts` (S03 mould, S05 dirty flat / *defekt* washer, S01 boiler `F.28`, S11 bites), and thumbnails in the redesigned Guest chat (#79), Admin case, and Management jobs. See [31 · Guest photo upload & Gemini Vision](#31--guest-photo-upload--gemini-vision) | 4, 5 (#79), 6, 7 | To do |
| 32 | **Playbook Brain eval table** | Repeatable script (`npm run eval:brain`) comparing a baseline agent (without `knowledgeFor()`) against Erio + Playbook Brain (#66) across Arbio's situations (S01–S14) in rolled-back transactions, emitting measurable pass rates, latencies, and per-situation diffs for README and `/architecture`. See [32 · Playbook Brain eval table](#32--playbook-brain-eval-table) | 24 (#66) | To do |
| 33 | **Live `/architecture` judge page** | Public, read-only `/architecture` route in the deployed app (unlinked in guest/staff nav, linked from README) showing the interactive system graph, flow walker, RLS data map, live `/api/health` adapters, and the Eval Table from package 32. See [33 · Live /architecture judge page](#33--live-architecture-judge-page) | 3, 32 | To do |

## Phases

| Phase | Lane 1 | Lane 2 | Lane 3 | People |
|---|---|---|---|---|
| **A** (about 2 h) | 1 Sign-in | 3 UI kit | 2 Core data | Connect Aikido, add the Gemini key, link the online Supabase |
| **B** (about 4 h) | 4 Casework and agent | 5 Guest app | 6 Admin dashboard | Review and merge |
| **C** (about 3 h) | 8 Locks and the outside world, then 11 The agent manages jobs | 7 Management app | 9 Partners: Tavily, ClickHouse, Vonage | Run scenarios S01 and S02 end to end |
| **D** (about 4 h) | 12a Workflow engine and runtime | 12b Builder chat and canvas | 24 Playbook: company knowledge | Write the S01 and S02 workflows in the canvas; fix the entries in Needs checking; rehearse |
| **E** (about 4 h) | 11 The agent manages jobs (if not done in C) | 13 Conversations, then 14 Cases | 15 Live assist | Run S01 with Marek taking Anna's call in Live assist; rehearse |
| **F** (about 4 h) | 16 Night phone | 17 Agent live view, then 23 Design details | 22 Building management | Run S02 end to end on the night phone, including the morning handover |
| **G** (about 4 h) | 21 Owner app | 18 Guest Experience desk | 19 Central Ops calendar, then 20 FinOps desk | Run the S01 follow-up: owner consent for the boiler, compensation for Anna, the refund in FinOps |
| **H** (about 2 h, unblocked now) | 27 Core backend fixes, then 29 What the agent used (citations) | 28 Resolve case in Admin, then 32 Playbook Brain eval table | 31 Guest photo upload & Gemini Vision | Remove the duplicate `central_ops_calendar` migration first (see below), then merge #89 (design details), #76 (agent live view) and #67 (building management, migration renamed past `20261129020000`). Already merged: `p19-central-ops` (#83, #85), `p11-p12-review-fixes` (#73), `fix-double-refund` (#81), migration versions (#88) |
| **I** (about 1.5 h) | 30 Proactive double-booking alerts (S08) | 33 Live `/architecture` judge page | — | Run `npm run eval:brain` against Gemini, sync README & status docs, verify hosted Vercel deploy & `▶ Demo` |

Package 4 is the critical path: start it as soon as package 2 is merged. Packages 12 and 24 are the centre of the demo: together they make the Playbook, the one place the agent learns what to do (workflows) and what is true (knowledge). Package 24 runs beside 12 in phase D, and 15, 16 and 17 read their facts from it. Phase E can run beside phase D: packages 13 and 14 only touch the admin screens and read existing tables, and 15 builds on the voice module from package 9. Phase F finishes the night story (S02) and the agent's visible reasoning; phase G adds the people outside Guest Communication. Packages 19, 20 and 21 need new roles in sign-in (Central Ops, FinOps, owner): add them with the first of these packages, with demo accounts in the seed (Felix Brandt for Central Ops, Nadia Rossi for FinOps, Frau Weiß for Lindenhof Grundbesitz GmbH, as in the design). Phases H and I close the pre-judging audit on top of PR #66 (agent reads Brain) and PR #79 (Guest redesign + Agent control): Phase H runs immediately across 3 parallel lanes off `main`; Phase I bridges the Central Ops double-booking detector (#83) into Brain & Admin Overview and publishes the Eval Table on `/architecture`.

**Migrations on `main` (checked at `f642d50`, after #88).** #85 moved `central_ops_calendar` to `20261129020000`; #88 then also added it as `20261129010100` (it was not rebased on #85) and moved `workflow_access` to `20261129010200`. Main now holds the same calendar migration twice, so `npm run db:reset` and the hosted `migrate` job stop at the second copy (`function "date_or_null" already exists`). Fix first: delete one of the two identical files. Keep the one the hosted project already recorded in `supabase_migrations.schema_migrations`; if it has neither, keep `20261129010100`. Every new migration takes a version after `20261129020000`.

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

## 27 · Core backend fixes

Four verified functional bugs, still live on `main` at `f642d50` (checked after #88); each gets a regression test (`write-unit-tests`) before merging.
- **Free-flat check in `findAnotherPlace` (`src/server/casework/internal/moves.ts:170`):** `prepareMoveOptions` generates option ids `move-<unitId>` (`moveOptionId`), never `'move'`. Replace `options.some((o) => o.id === 'move')` with `options.some((o) => o.offer?.kind === 'move')` so Erio tells the guest honestly when a free Arbio apartment is available instead of always claiming only a hotel is possible.
- **Manual owner consent books the technician (`src/domain/jobs/index.ts:285-293`):** When Property Management records `ownerConsent: 'given'` on a decided job (`job.decision !== null`), call `goAhead(job, option, at, ...)` just like `answerByOwner` does, so `bookedFor` is set and the guest receives the arrival guest-visible line.
- **Case timer idempotency separation (`src/server/casework/internal/world.ts`, `src/server/timers/internal/due.ts`):** Stop `expireOffers` from returning early and consuming a workflow timer's `handled_events` key (`timer:run:<id>:limit` or `timer:run:<id>:<step>:<ts>`). Dispatch case `time.passed` by timer kind or run both `expireOffers` and `runDue` cleanly without short-circuiting the other.
- **Persist multi-round workflow wakes (`src/server/casework/internal/handle.ts:163-185`):** When round `r` produces `next: ctx.wakes` (e.g. `followWorkflow` parking on a model step), store `agentPending: ctx.wakes` inside `handled_events.outcome` before committing round `r`, and clear `agentPending` only when `ctx.wakes` is empty. A restart or serverless timeout between rounds then safely resumes on retry instead of stranding the run.

Done when unit and casework tests cover all four regressions (a free flat in `findAnotherPlace`, manual `ownerConsent: 'given'` setting `bookedFor`, simultaneous offer expiry + workflow deadline, and a simulated mid-round crash replay).

## 28 · Resolve case in Admin

Closes the gap where `staff.resolved` exists in `src/domain/events` and `casework` (`conversation.ts`), yet the Admin UI offers no button to resolve a case manually — leaving unverified *Can't get in?* cases impossible to close.
- **Pure logic (`src/web/screens/admin/logic/caseActions.ts`):** Expose `canResolveCase(kase, desk)` — true for Guest Communication on any open case (`status !== 'resolved'`), **including unverified contacts** (`reservation_resource_id === null`).
- **UI (`src/web/screens/admin/CaseView.tsx`, `CaseScreen.tsx`):** Add a **Resolve case** button in the case action bar opening a compact inline confirmation with a required short reason (e.g. *"Spoke by phone, guest is inside"*, *"No further action needed"*), sending `staff.resolved` via `api.send`.
- **Realtime:** Resolved cases disappear from *Needs you*, move to *Resolved today* on the Cases tracker, and show *"Your request is resolved"* on verified guests' Request status.

Done when Guest Communication can resolve both a verified case and an unverified *Can't get in?* case from the Case page with a recorded reason, covered by a logic test (`write-unit-tests`) and a render test (`write-ui-tests`).

## 29 · What the agent used (Playbook citations)

Makes PR #66 (`knowledgeFor`) verifiable in one second on every case: colleagues and judges see exactly which Arbio records drove Erio's decision.
- **Server (`src/server/casework/internal/knowledge.ts`, `agent.ts`, `tools.ts`):** Add `nodeIds` to `AgentContext['knowledge']['checkFirst']` (so conflict findings also link into the Brain; `facts[]` and `announcements[]` already carry `id`). Keep the loaded brief citations in `AgentSession` and store compact `usedFacts` (`{ id, kind, title, from, needsChecking }[]`) in `data.usedFacts` on internal agent events (`visibility = 'internal'`; keep guest conversation words off timeline lines Property Management reads, per #79).
- **Case page (`src/web/screens/admin/CaseView.tsx`, `logic/timeline.ts`):** Under each agent step on the internal timeline, render **"What the agent used"** as subtle chips (e.g., `Repair 15 Nov · FRITZ!Box 5590`, `Email · HV Brandl heating work`, `⚠ Conflict: 2025 Vodafone note`). Clicking a chip navigates to `/admin/playbook?view=brain&node=<id>` and highlights that node in the Brain graph.
- **Live assist (`src/web/screens/admin/LiveAssistView.tsx`):** Reuse the same citation chips in the *Looked up* panel during live calls.

Done when S09 (FRITZ!Box conflict) and S04 (HV Brandl heating email) show clickable Playbook citation chips under Erio's replies on the Case timeline, and clicking a chip focuses that node in the Playbook Brain.

## 30 · Proactive double-booking alerts (S08)

Extends package 19 (merged in #83 and #85: `src/domain/calendar/index.ts`, Central Ops calendar clash detection, and `move.held` relocations) so silent double bookings like **S08 (Kanalblick 1.2: Robert Kline 3–6 Dec vs. Mei Tanaka 4–7 Dec)** surface proactively across the Playbook and Admin before Dec 2's automatic check-in guide goes out.
- **Playbook Brain (`src/domain/playbook/internal/findings.ts`):** Reuse `src/domain/calendar`'s paid-overlap clash rules to emit a `double_booking` finding in *Needs checking* linked to the unit, naming the overlapping stays and warning before automatic check-in instructions are sent.
- **Admin Overview (`src/web/screens/admin/OverviewScreen.tsx`):** Show a compact warning banner for Guest Communication and Guest Experience whenever an unresolved double booking exists, linking directly to Central Ops (`/central-ops`) to hold a replacement flat.
- **Unit tests:** Verify directly against Arbio's `reservations.json` that Kanalblick 1.2 (Kline + Tanaka) is surfaced in Brain *Needs checking* with zero false positives on back-to-back same-day turnovers or cancelled stays.

Done when loading the seeded snapshot flags Kanalblick 1.2's double booking automatically in Playbook *Needs checking* and Admin Overview (in addition to the Central Ops calendar), with a direct jump to relocate before Dec 2.

## 31 · Guest photo upload & Gemini Vision

Lets guests send photos of apartment problems (S03 black mould, S05 dirty flat & *"defekt"* washing machine sign, S01 boiler `F.28` display, S11 bites/bugs) so Gemini inspects the visual evidence directly and attaches it to the job for Property Management or the cleaning partner.
- **Storage & schema (new migration after `20261129020000_central_ops_calendar.sql`, the newest on `main`):** Create a private Supabase Storage bucket `case-photos` (max 5 MB per file, `image/jpeg`, `image/png`, `image/webp` only) with RLS: signed-in guests upload under `<reservation_id>/...` and read their own; `admin` reads all; `management` reads photos on their team's cases/jobs. Add `attachments jsonb not null default '[]'` on `messages`.
- **Event & server (`src/domain/events`, `src/server/casework`, `src/server/agent/internal/gemini.ts`):** Allow optional `attachments: { path, mimeType }[]` (max 3) on `guest.said` (verified to match `<reservationId>/...`). Fetch image bytes via service-role Storage out of transaction (during `decide`) and pass them as `@google/genai` `inlineData` parts alongside the JSON context; `scriptedModel` ignores image bytes cleanly. Update `gemini.ts` instructions to inspect attached photos (read error codes, assess mould/cleanliness severity, avoid re-asking what the photo shows) and note visual evidence in `openJob` details.
- **Screens (`src/web/screens/guest/ChatScreen.tsx` redesigned in #79, `CaseView.tsx`, `JobScreen.tsx`):** Add a photo attach button + thumbnail preview in the redesigned Guest Chat composer; render signed-URL photo thumbnails in Guest Chat, Admin Case thread, and Management Job tracker (never exposing storage internals to other stays).

Done when a guest uploads a photo in Chat, Gemini receives the image part and references what is in it in its reply/job, and both Guest Communication and Property Management see the photo on the case and job; unit tests verify path-prefix ownership checks and MIME/size rejection.

## 32 · Playbook Brain eval table

Produces hard, repeatable numbers proving that PR #66's Playbook Brain changes Erio's decisions on Arbio's messy data.
- **Eval runner (`scripts/eval-brain.ts`, script `npm run eval:brain`):** Replays a fixed suite of Arbio situations (**S01, S02, S03, S04, S05, S06, S09, S11, S13, S14**) against `casework.handle` inside rolled-back Postgres transactions twice:
  1. **Baseline (no Brain):** `knowledge` disabled (`brain: 'off'`) — the agent sees only the stay, rules, and chat history.
  2. **Erio + Playbook Brain:** `knowledgeFor()` enabled (`brain: 'on'`) — the agent receives the unit's brief, announcements (emails), equipment status, repair history, and `checkFirst` conflict findings. *(Also notes multi-topic edge cases like S05/S14 where `knowledgeFor` currently selects only `topicsIn('', text)[0]`.)*
- **Deterministic checks per situation:** Each case scores concrete assertions (e.g., S04 cites HV Brandl heating outage and does *not* ask to reset a nonexistent boiler; S05 knows the washing machine is `out_of_order`; S09 gives `FRITZ!Box 5590` and avoids the obsolete 2025 Vodafone note; S03 cites recurring mould history; S13 enforces building no-pets rule; S11 notes Herr Lechner's *"nobody enters without me"* rule), plus per-case latency and tool-call safety checks.
- **Outputs:** Prints a clean terminal table and writes `documentation/eval-report.json` + a Markdown summary table ready for `README.md` and package 33's `/architecture` page. Runs on `scriptedModel` cleanly in CI and on real Gemini when `GEMINI_API_KEY` is set.

Done when `npm run eval:brain` runs end to end in one command, produces `documentation/eval-report.json` with clear Baseline vs. Erio + Brain pass rates, and leaves the database untouched.

## 33 · Live `/architecture` judge page

Gives judges who dig past the 2-minute demo a live, hosted deep-dive page directly inside the deployed app (without cluttering the guest or staff navigation).
- **Route (`src/web/App.tsx`, `src/web/screens/architecture/`):** Public, read-only `/architecture` route (no sign-in required; not listed in Guest, Admin, or Management navbars; linked from `README.md` and a subtle *"Architecture"* link on `/login`).
- **Content:** Built with the app's own `src/web/ui` primitives and light/dark theme:
  1. **System overview & interactive flow walker** (ported from `documentation/implementation-plan.html`, updated to include all 6 roles, Workflows, Live assist, Night phone, Agent control, Building management, and Playbook Brain).
  2. **Safety & access matrix** (Postgres constraints, RLS across all tables, out-of-transaction model execution, idempotency, Agent control limits).
  3. **Live Eval Table** rendered directly from `documentation/eval-report.json` (package 32) showing Baseline vs. Erio + Playbook Brain side by side.
  4. **Live adapter health strip** calling `GET /api/health` so judges see which real partner adapters (`gemini`, `gradium`, `tavily`, `vonage`, `clickhouse`) are active right now.
- **Keep offline HTML synced:** Keep `documentation/implementation-plan.html` and `documentation/implementation-status.html` aligned with the same architecture and package counts.

Done when opening `/architecture` on both `npm run dev` and the Vercel deploy renders the interactive architecture, live `/api/health` adapter status, and the Baseline vs. Erio Eval Table with no sign-in required and passes a UI render test (`write-ui-tests`).

## Working in parallel

- **One branch per agent,** each in its own git worktree. Merge a package into `main` when it passes its checks, then update the other branches from `main`.
- **Shared pieces first.** Package 4's first deliverable is the event and outcome types in `src/domain/events`, merged early so the screen packages build against them. Package 2's tables are the other shared piece.
- **Each package owns its folders:**

  | Package | Folders |
  |---|---|
  | UI kit | `src/web/ui/`, the layouts |
  | Guest, admin, management, back-office, owner apps | `src/web/screens/<role>/` |
  | Live `/architecture` judge page (33) | `src/web/screens/architecture/`, `src/web/App.tsx` |
  | Casework, agent, core fixes, citations (4, 27, 29) | `src/server/casework/`, `src/server/agent/`, `src/server/timers/`, `src/domain/` |
  | Proactive double-booking alerts (30) | `src/domain/playbook/`, `src/web/screens/admin/OverviewScreen.tsx` |
  | Guest photo upload (31) | own migration (`> 20261129020000`), `src/domain/events/`, `src/server/agent/`, `src/web/screens/guest/` |
  | Brain eval table (32) | `scripts/eval-brain.ts`, `documentation/eval-report.json` |
  | Core data | its own migration file; it adds its seed to `supabase/config.toml` at merge time |

## Done means

- `npm run db:reset`, `npm run typecheck`, `npm run lint` and `npm test` pass.
- The package works in the running app (`npm run dev`).
- The agent reports what it built, the decisions it made and anything left open.
