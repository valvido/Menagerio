<div align="center">

<img src="docs/images/erio-hero.jpg" alt="Erio, built at Big Berlin Hack by {Tech: Europe}, Arbio track. An agent settles the guest's problem, a colleague takes over with the work already done, the jobs chase the fix. In front of Arbio's whitewashed terrace under a blue sky, one screen per layer of the brief. Layer 1, the guest: a late check-out booked in the chat in two messages. Layer 2, Guest Communication: the case No heating in Lindenhof Loft 31, needs you, with the conversation, the workflow steps already run and Take over. Layer 3, the field team: the job Heating technician for Lindenhof Loft 31, urgent, with the case it serves. And the SMS that same job sent to the colleague on call, on the lock screen of the phone it reached: Erio: URGENT J-5205 Heating technician for Lindenhof Loft 31, due 19:30. Open the management app. Powered by Google Gemini 4 Neon, Gradium, Tavily, Vonage and ClickHouse, on Supabase, React, Vite, Hono, TypeScript and Vercel, built with Claude Code" width="100%">

[![License: MIT](https://img.shields.io/badge/license-MIT-ddf299)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Web](https://img.shields.io/badge/web-React%2019%20%2B%20Vite-61dafb)
![Server](https://img.shields.io/badge/server-Hono%20on%20Node-e36002)
![Data](https://img.shields.io/badge/data-Supabase%20Postgres%20%2B%20Realtime-3ecf8e)
![Agent](https://img.shields.io/badge/agent-Google%20Gemini-8e75ff)
![Tests](https://img.shields.io/badge/tests-2107%20unit%20%C2%B7%2077%20UI%20%C2%B7%2014%20e2e%20%C2%B7%20292%20SQL-2ea44f)

**Guest problems, fixed end to end. An agent settles them without a person, a colleague who takes over finds the work already done, and the jobs behind it keep themselves up to date.**

**[Try it live: menagerio.vercel.app](https://menagerio.vercel.app)** · sign-ins in the [demo guide](documentation/demo-guide.md) · or watch the tour below

[What it does](#what-it-does) · [One evening, start to finish](#one-evening-start-to-finish) · [The apps](#the-apps) · [How it works](#how-it-works) · [The agents and their workflows](#the-agents-and-their-workflows) · [Why you can trust the agent](#why-you-can-trust-the-agent) · [Does the brain help?](#does-the-playbook-brain-help) · [For the judges](#for-the-judges) · [Run it](#run-it)

</div>

---

Erio was built at **Big Berlin Hack**, 28 and 29 November 2026, for the **Arbio track: From Guest Problem to Fixed**.

Arbio rents out furnished apartments across Europe. When a guest has a problem, it usually lands with one person, who reads the whole conversation, opens tickets, sends them to the right teams and then has to keep track of all of them. The track asks for something better:

> Fix the guest's problem without a person if you can. When you cannot, take the grunt work off the person who steps in, and chase the fix through the teams until it is actually done.

Erio does that in three layers, on Arbio's own data pack: 10 apartments, about 100 reservations, their locks, cleaning plan, teams and 14 example situations.

<table>
  <tr>
    <th width="62%">A tour of the running app</th>
    <th width="38%">The real thing, on a phone</th>
  </tr>
  <tr>
    <td><img src="docs/images/app-tour.gif" alt="A 35 second tour of the running app: Aylin from Guest Communication signs in, the Overview with the urgent heating case at the top, the case with its conversation and workflow, Agent live with every step the agent took, the cases board, the Playbook brain's graph, the workflows, and Central Ops' calendar with a double booking"></td>
    <td><img src="docs/images/guest-late-checkout.jpg" alt="The guest chat: Daniel asks to check out at 1 pm, the agent offers 13:00 for 30 euros, he says yes, and the agent confirms that the cleaning and the door code moved with it"></td>
  </tr>
  <tr>
    <td>Aylin from Guest Communication signs in. The <b>Overview</b> puts the urgent heating case first, with a reply already drafted. The <b>case</b> shows the conversation and the workflow steps already run, <b>Agent live</b> every step the agent took, then the <b>cases board</b>, the <b>Playbook brain</b> and the <b>workflows</b>. Last, <b>Central Ops</b> and the double booking it must solve. Recorded from the app in this repository, on the data of the evening below.</td>
    <td>A late check-out, booked in two messages, with Gemini deciding and nobody from Arbio involved. <a href="#one-evening-start-to-finish">One evening, start to finish</a> follows this guest through three more requests.</td>
  </tr>
</table>

## Contents

1. [What it does](#what-it-does)
2. [One evening, start to finish](#one-evening-start-to-finish)
3. [The apps](#the-apps)
4. [How it works](#how-it-works)
5. [The agents and their workflows](#the-agents-and-their-workflows)
6. [Why you can trust the agent](#why-you-can-trust-the-agent)
7. [Arbio's situations, replayed](#arbios-situations-replayed)
8. [Does the Playbook brain help?](#does-the-playbook-brain-help)
9. [How it was built](#how-it-was-built)
10. [For the judges](#for-the-judges)
11. [Built with](#built-with)
12. [Project layout](#project-layout)
13. [Run it](#run-it)
14. [Status](#status)
15. [Team](#team)
16. [License and credits](#license-and-credits)

More in [docs/](docs/): [running it in detail](docs/running.md) · [deploying to Vercel](docs/deploy.md) · [the server's API](docs/api.md) · [each partner](documentation/partner-technologies.md) · [the demo guide](documentation/demo-guide.md) · [the user scenarios](documentation/user-scenarios.md)

## What it does

| Layer | For | What happens | Where you see it |
|---|---|---|---|
| **1. Solved without a person** | Guest | The guest types or talks. The agent reads the reservation, follows Arbio's rules and acts: it opens a door remotely, gives the backup key, books a late check-out, adds nights, opens the repair job, looks up what Arbio's data does not say. The guest hears what happens next, in seconds. | Guest app: Your stay, Chat, Voice, Requests |
| **2. Help for whoever takes over** | Guest Communication | When the guest asks for a person, a rule says so, or the agent is unsure, the case goes to *Needs you* with a handover note (what was tried, what is open, why it stops) and a first reply already drafted. While nobody has taken over, the agent stays with the guest. | Admin dashboard: Overview, Case, Playbook |
| **3. Jobs that keep themselves current** | Property Management, cleaning partners | Work for a team is a job with one clear holder, a due time, decision options and a report. An urgent job texts the colleague on call. Every change to a job is an event, so the same code that knows the case tells the guest and closes it. | Management app: My jobs, Team board, Decisions, Job tracker |

Arbio's brief names the hard part: the knowledge of what to do in a case, which steps, which team, when to hand over, what the guest gets told, "lives in people's heads". In Erio it lives in the **Playbook**: written rules (*when*, *agent does*, *tell the guest*, *hand to a person*) and **workflows**, step graphs the agent follows and people can read and edit. When no workflow fits, the agent works the case with its tools and hands to a person when it is unsure. Once that case is resolved, the agent drafts a workflow from what it did, and Guest Communication approves or rejects it.


## One evening, start to finish

One guest, four requests. Daniel Okafor arrived that afternoon at Lindenhof Studio 11. This is a real run of the code in this repository against Gemini, made on the night of 28 to 29 November with the app's clock set to Saturday 19:30, and every screenshot is from it.

<table>
  <tr>
    <td width="25%"><img src="docs/images/guest-stay.jpg" alt="Step 1, Your stay: the studio's photo, night 1 of 3, the door code, the wifi, and the quick requests Extend stay, Late check-out and Report issue"></td>
    <td width="25%"><img src="docs/images/guest-late-checkout.jpg" alt="Step 2, the chat: the agent offers a 13:00 check-out for 30 euros, Daniel says yes, the agent confirms and the request is resolved"></td>
    <td width="25%"><img src="docs/images/guest-heating.jpg" alt="Step 3, the chat: Daniel says the heating is off, the agent asks him to hold the boiler's reset button, he asks for a person, and the agent passes the case on"></td>
    <td width="25%"><img src="docs/images/guest-requests.jpg" alt="Step 4, Your requests: the late check-out marked done, and the open request with the line A colleague is on it"></td>
  </tr>
  <tr>
    <td><b>1. He signs in</b> with booking code and last name. The door code is there because check-in time has passed.</td>
    <td><b>2. A late check-out</b>, settled by the agent in two messages.</td>
    <td><b>3. The heating</b>, where the agent follows the workflow, and then a person is asked for.</td>
    <td><b>4. What he is left with:</b> one request done, one with a colleague on it. Never internal notes.</td>
  </tr>
</table>

**The late check-out, message by message**

| | What Daniel sees | What the code did |
|---|---|---|
| **0 s** | *Could I check out a bit later on Tuesday, around 1 pm?* | The message becomes an event into `casework.handle`. The agent calls the `lateCheckOut` tool with the time he named. |
| **7.5 s** | *Yes, 13:00 on Tuesday 1 December works. It costs €30 (€15 per started hour), paid by payment link. Shall I book it?* | The rule ran in code, against the calendar and the cleaning plan. Two started hours at the hourly price. An offer is recorded. Nothing is changed yet. |
| | *Yes please, book it.* | The agent calls the tool again with `accept: true`. |
| **+7.5 s** | *Done. Your check-out on Tuesday 1 December is now 13:00. The cleaning is moved and your door code works until then.* | The accept matches the recorded offer, same time and same price, so the change is written, in one transaction: the reservation's check-out and the extra, the door codes' validity, the departure cleaning, an email to the cleaning partner. The case is opened and resolved at once. |

What could not happen: a booking the guest did not agree to (an accept needs an earlier offer with the same time and price), a check-out the cleaner cannot manage (with a guest arriving that day the limit is two hours), or a door code that stops working while the guest is still inside. Arbio's own process notes say what goes wrong here by hand: *"the cleaning time does not move with the check-out time, and the cleaner arrives while the guest is still there."* In Erio they cannot move apart, because they are written together.

**Then the heating, and a person**

<table>
  <tr>
    <td width="50%"><img src="docs/images/admin-overview.jpg" alt="Guest Communication's Overview that evening: Urgent now shows the heating case in Lindenhof Loft 31 with Take over and a drafted reply; Needs you today shows Daniel's case, tagged Asked for a person, due in 2 hours, next to a double booking Central Ops must solve; below, the cases the agent is handling on its own"></td>
    <td width="50%"><img src="docs/images/admin-case.jpg" alt="Daniel's case as Guest Communication sees it: the whole conversation, the internal timeline, the workflow steps already run (reset tried already: no; walk through the reset: worked), what the guest sees, and the buttons Call guest and Take over"></td>
  </tr>
  <tr>
    <td><b>Overview.</b> At the top, <i>Urgent now</i>: another guest's heating case with a two-year-old in the flat, the reply already drafted. Daniel's case is in <i>Needs you today</i>, tagged <i>Asked for a person</i>, with what he said and what the agent tried. Next to it, a double booking the system found by itself before the guest arrives.</td>
    <td><b>The case.</b> The colleague does not start from zero: the conversation, the workflow steps already run (<i>reset tried already? no</i>, <i>walk through the reset</i>), and what the guest has been told. <i>Take over</i> turns the agent's next replies into drafts.</td>
  </tr>
</table>

1. Daniel writes that the heating is off. The live workflow *No heating or hot water* asks first whether the reset was tried, then walks him through it. No job is opened for something a button may fix.
2. He asks for a person. The agent hands the case over with a note and says so plainly: *a colleague will write to you here in this chat*. It does not promise when.
3. In between he asked which pharmacy has emergency duty. The agent looked it up on the web through Tavily and answered with its source. That answer was honest and not useful: the pages it found did not name a pharmacy near the street. Web answers are only as good as the web, which is why they are marked as found on the web and never become a rule.

**The same evening, another flat.** A guest at Lindenhof Garden Flat 02 wrote that there was no heating at all and that her mother was unwell. That is urgent by the rule, so the agent opened a job for Property Management at once, and because the office was closed, it texted the colleague on call (for the demo, every SMS goes to our own phone).

<table>
  <tr>
    <td width="25%"><img src="docs/images/mgmt-team.jpg" alt="Property Management's team board on a phone: the urgent heating repair for Lindenhof Garden Flat 02, not taken yet, with Open job and Take; below, who holds what, and the partner company it was dispatched to"></td>
    <td width="25%"><img src="docs/images/mgmt-job.jpg" alt="The job tracker: Heating repair, urgent, to do, what the guest reported, held by nobody yet, dispatched to Haustechnik Kowalczyk, the buttons Take this job and Checked: the work is done, and the case it serves"></td>
    <td width="50%">
      <b>Team board and job tracker</b>, on the phone of the colleague in the field. The job says what the guest reported, who holds it, which company it went to and which case it serves. A dispatched job is done only once Property Management has checked it, and that check is what tells the guest.<br><br>
      The text that reached our phone at 00:12: <i>Erio: URGENT J-5169 Heating repair - Lindenhof Garden Flat 02 - Lindenhof Garden Flat 02 - due 00:11. Open the management app.</i> It names the job and the place, never the guest.
    </td>
  </tr>
</table>

Arbio's situations S01 and S02 go further (a building job shared by two flats, a lock that dies before a late arrival): [Arbio's situations, replayed](#arbios-situations-replayed), and step by step in [documentation/user-scenarios.md](documentation/user-scenarios.md).

## The apps

One sign-in page sends each role to its own app. Everything updates live. Light and dark; the pictures here are dark.

### For the guest

<table>
  <tr>
    <td width="25%"><img src="docs/images/login-phone.jpg" alt="The sign-in page on a phone: Welcome home, booking code and last name, a switch to the Arbio team sign-in, the Demo button, and the pill Can't get in? Talk to us now"></td>
    <td width="25%"><img src="docs/images/guest-voice.jpg" alt="The voice call: Hi Daniel, I'm Arbio. What can I help you with? above the orb, with Press to start speaking, Type instead and Talk to a person"></td>
    <td width="25%"><img src="docs/images/guest-help.jpg" alt="Can't get in?: the agent's chat without signing in"></td>
    <td width="25%">
      <b>Sign in</b> with booking code and last name. Colleagues use their work email, and an SMS code after the password.<br><br>
      <b>Voice.</b> Arbio greets first; the guest presses the orb to speak. Its words are heard, not shown, and it shows <i>Thinking…</i> until the reply can be heard. <i>Talk to a person</i> is always there.<br><br>
      <b>Can't get in?</b> Help without signing in. When last name and booking code check out, the guest is signed in with the agent already on the case. When they don't, a phone number goes to Guest Communication, flagged.
    </td>
  </tr>
</table>

Your stay, the chat and the requests are in [One evening, start to finish](#one-evening-start-to-finish).

### For Guest Communication

<table>
  <tr>
    <td width="50%"><img src="docs/images/agents-circuit.jpg" alt="The Agents overview: the Helios orb at the centre of a dark circuit, each case the agents work on as a node on its own line, filters for Needs takeover, Needs approval, Working and Solved, and one solved case opened on the right with its unit, booking, channel, the conversation and every tool call the agent made"></td>
    <td width="50%"><img src="docs/images/admin-tracker.jpg" alt="The cases tracker: a board with the columns Agent handling, Needs you, Waiting on a team, Waiting on the guest and Resolved, with filters by team, building, apartment and urgency"></td>
  </tr>
  <tr>
    <td><b>Agents.</b> Every case the agents work on is a node on a circuit around the orb, filtered by <i>Needs takeover</i>, <i>Needs approval</i>, <i>Working</i> and <i>Solved</i>. A node opens the case: the conversation and every tool call. <i>Switches</i> turns each agent and tool on, off or to <i>ask first</i>, and <i>Pause flow</i> stops them all.</td>
    <td><b>Cases.</b> Every guest problem by stage, grouped by building when one cause is behind several. The Overview and a single case are shown <a href="#one-evening-start-to-finish">above</a>.</td>
  </tr>
  <tr>
    <td><img src="docs/images/admin-playbook.jpg" alt="The Playbook: a learned rule waiting for approval with Approve rule and Reject, the active rules by category, and the Building emergency rule with its when and its numbered steps"></td>
    <td><img src="docs/images/admin-brain.jpg" alt="The Playbook brain in 3D: 247 entries and 520 links as a glowing network of places, knowledge, people and teams, topics, equipment and rules, with Live synapses and Fire wave, crimson rings on records that disagree, and beside it Needs checking with eight findings such as two key box codes for one studio"></td>
  </tr>
  <tr>
    <td><b>Playbook.</b> The rules the agent follows, in words people can read. A learned rule waits here for <i>Approve</i> or <i>Reject</i>; the one in the picture comes with the demo data.</td>
    <td><b>The brain.</b> What Arbio knows about each place, as a 3D graph the agent reads before it answers: pulses travel along connected knowledge, and crimson rings mark records whose sources disagree. Beside it, what needs checking: here, two key box codes for one studio.</td>
  </tr>
  <tr>
    <td><img src="docs/images/admin-ontology.jpg" alt="The Playbook ontology as a blueprint: six building blocks, Places, Knowledge, People and teams, Topics, Equipment, and Rules and workflows, on a dark circuit board with their link rules, counts of 6 building blocks, 21 types, 15 link rules and 8 automatic checks, and the side panel One shared model with the two links worked out automatically, is newer than and disagrees with"></td>
    <td><b>The ontology.</b> The blueprint the brain is built on: 6 building blocks, 21 types and 15 link rules, and every record fits one of them. Two links are never written by hand, <i>is newer than</i> and <i>disagrees with</i>: the brain works them out, so a conflict shows before a guest gets the wrong code.</td>
  </tr>
  <tr>
    <td><img src="docs/images/admin-workflow-canvas.jpg" alt="The workflow No heating or hot water on its canvas: a trigger, a branch on whether the reset was tried, a step that walks the guest through it, waits, a repair job, and a builder chat on the right"></td>
    <td><b>Workflows.</b> The steps of a case as a graph: branch, ask, wait, act. A builder chat changes the canvas, versions can be rolled back, and <i>Try it</i> plays a draft against S01 or S02 in a sandbox that is rolled back. A workflow the agent drafted from a resolved case waits here for approval. This is the workflow that asked Daniel about the reset.</td>
  </tr>
  <tr>
    <td><img src="docs/images/admin-agent-live.jpg" alt="Agent live for Anna Zielińska's heating case: what the agent did, step by step (openCase, followWorkflow, the Playbook brain entries it read, openJob, reply), why it is doing it, the limits used on this stay, the workflow's steps, and the buttons Pause, Undo cancel J-5205 and Stop, I take over"></td>
    <td><img src="docs/images/admin-resolve.jpg" alt="The case page with Resolve case open: a Reason for closing field with the hint that it is recorded on the case timeline and the guest sees their request is closed, and Cancel and Confirm resolve, which stays off until a reason is typed"></td>
  </tr>
  <tr>
    <td><b>Agent live.</b> One case as the agent works it: each tool call with its result, the Playbook brain entries it read (each a link into the brain), why it does what it does, the limits it has used on this stay. <i>Undo</i> takes back its last action, <i>Stop, I take over</i> hands the case to the colleague.</td>
    <td><b>Resolve case.</b> A colleague can close a case the guest no longer needs, for example after a phone call. A reason is required, it goes on the timeline, and the guest sees that the request is closed.</td>
  </tr>
</table>

### For the teams

The management app for Property Management in the field is shown [above](#one-evening-start-to-finish): **My jobs**, the **Team board**, **Decisions** (pick an option, with cost and the owner's consent) and the **Job tracker** with its report.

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
| Guests with a car | The agent holds the garage space, emails the payment link and books it once FinOps marks it paid; no space, and the guest hears where else to park | #134 |
| Guest Communication, at night | The agent stands in for the desk: it emails partners, books technicians, gives the wifi and compensation within the limits, and tells the guest at every stage of a job. An *Emails* page shows every email it sent | #125, #126 |
| Guest Communication, after midnight | *Urgent now* at the top of the Overview, the dashboard on a phone, the brain's citations on the case and in Agent live, and *Resolve case* with a reason | #106, #107, #108, #114 |

<table>
  <tr>
    <td width="50%"><img src="docs/images/central-ops-calendar.jpg" alt="Central Ops' calendar: every flat as a row and the days of the week as columns, a double booking at Kanalblick Work and Stay marked in red, and the card Find replacement for Mei Tanaka and Robert Kline"></td>
    <td width="50%"><img src="docs/images/finops-desk.jpg" alt="The FinOps desk: Not charged yet, eleven guests with their flat, what is open and when they arrive, each with a Mark charged button; tabs for Payments, Refunds, Deposits and Invoices"></td>
  </tr>
  <tr>
    <td><b>Central Ops.</b> The calendar finds the double booking before anyone arrives and offers one replacement at a time.</td>
    <td><b>FinOps.</b> Payments, refunds, deposit claims and invoices, each closed with one click.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%"><img src="docs/images/owner-app.jpg" alt="The owner app on a phone: Guten Abend, Frau Weiß, the two jobs in her flats for her information, occupancy 74 percent across four flats, four repairs within budget, and her contact at Property Management"></td>
    <td width="33%"><img src="docs/images/mgmt-decisions.jpg" alt="Decisions in the management app on a phone: the urgent job Heating technician for Lindenhof Loft 31, what the guest reported, and the first option, Monday 08:00 at the normal rate"></td>
    <td width="33%"><img src="docs/images/admin-phone.jpg" alt="The admin dashboard on a phone: Urgent now with the heating case in Lindenhof Loft 31, Take over and a drafted reply, then Needs you today, and tabs for Overview, Needs you, Chats, Calls and Menu"></td>
  </tr>
  <tr>
    <td><b>The owner</b> sees the work in her flats, in German, and gives consent from the same app.</td>
    <td><b>Decisions</b> for Property Management: the technician's offers as options, with cost.</td>
    <td><b>The admin dashboard on a phone</b>: tabs, a menu sheet, one pane at a time.</td>
  </tr>
</table>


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

The model never writes to the database. It proposes tool calls, and each tool enforces its own rules. It has 27. On top of those, **Agent control** can switch any tool off, give it a limit per stay or make it ask a colleague first, and while a colleague holds the conversation the tools that change work only suggest ([control.ts](src/server/casework/internal/control.ts)).

| Tool | What it does | Enforced in code |
|---|---|---|
| `reply` | Writes to the guest, or a draft once a colleague holds the conversation | Who holds the conversation, read again at write time |
| `openCase`, `followRule` | Opens the case, records which Playbook rule is followed | One open case per stay |
| `followWorkflow` | The case follows a live workflow, and its steps do the rest: branch, ask, wait, act | Only from a guest's message, never while a colleague holds the case or it waits in *Needs you*. One workflow per case, only a live published version, at most 30 steps per event |
| `openJob` | Work for a team: kind, scope (stay, unit, building), urgency, decision options | One open building job per kind of work, also when two guests report at once |
| `updateJob` | Hands a job to another team, changes its urgency or due time, cancels or closes it, links it to another case | Only a job that serves this case and is not closed. Not while a colleague holds it, an outside company works on it or it waits. Cancel needs a reason, close needs a report, and a job other open cases need is not cancelled |
| `offerDecision` | Turns the times and prices an outside company offers into a decision for Property Management | Only for a job that serves this case, and not once it is decided or booked. The guest hears the time once it is booked |
| `handToPerson` | Moves the case to *Needs you* with a handover note and a first draft | One handover per case, however often the guest asks |
| `guestConfirmed` | Records that the guest says it is fixed | Only the guest's own message can confirm |
| `resolveCase` | Resolves the case once every job serving it is done, with a last line to the guest | Needs a case. Only suggested while a colleague holds the conversation |
| `assistCall` | On a call, tags what the copilot notices and the rule step the case is on, for the colleague | Only while a colleague holds the conversation. At most 6 short tags, internal only |
| `findAnotherPlace` | A move job for Central Ops: a free flat in the building, a hotel, or the nights refunded | Only when the guest asks. Flats must be free on those nights, a hotel at most 150 € a night, a refund never more than was paid. One undecided move per stay |
| `askForCompensation` | Puts the case on the Guest Experience desk with the facts for a decision | One waiting request per case. The agent never names an amount |
| `giveCompensation` | Gives compensation itself, as Guest Communication does: the guest is told the amount, the refund goes to FinOps | Fix first: refused while the problem is not fixed. Code works out the amount within Guest Communication's limits for the whole stay; above them it goes to Guest Experience. Once per case |
| `sendEmail` | Emails an outside party or a team about the case: the cleaning partner, the technician, a desk | Addressed by role, the address found for the stay's city, never the owner. The guest does not see it |
| `bookTechnician` | Asks a technician company for its earliest time and price, for a job serving this case | Only an open job serving this case, a company of that trade in the stay's city, not one already booked elsewhere. The guest hears a company is asked, never a time or price before it is booked |
| `giveWifiDetails` | Sends the wifi name, password and where the router is | Only when the guest asks, only during the stay. Code writes the password, never the model |
| `unlockDoor` | Opens a door of the stay remotely | Signed-in guest only, check-in to check-out, the stay's own doors, at most 2 per stay, every attempt logged |
| `giveBackupKey` | Gives the key box code | Only after the door's lock failed. Opens *backup key must go back*, texts the night phone |
| `checkLock` | Reads whether a door's lock answers, and its battery. Nothing opens | Only the stay's own doors |
| `changeLockBatteries` | Urgent job when a lock reports battery critical | One job per lock. When the next guest arrives within 24 hours it is urgent and due at their arrival, on the on-call colleague's route |
| `notifyOnCall` | Texts the night phone or Property Management on call about the case | Fails when nobody is on call. The same alert twice sends one SMS |
| `lateCheckOut` | Moves check-out later on the last day | One per stay, before check-out. At most 2 hours when a guest arrives that day and the cleaner keeps 2 hours, else until 15:00 or 2 hours after check-out, whichever is later. Books only an offer the guest accepted |
| `extendStay` | Adds nights, in the same unit or, when the next guest is in the way, in another free apartment (the same building first) | Only nights that are free. Over 30 nights goes to a person. Books only an offer the guest accepted |
| `bookParking` | Books the guest's garage space: offers the nights and the price, holds the space on their yes and emails the payment link | Only a space of Arbio's own for the guest's apartment, free for the nights left of the stay, one car per space and night (held in the database). Booked, and the garage instructions sent, only once FinOps marks it paid; unpaid, one reminder, then the hold is released |
| `webLookup` | Looks up on the web what Arbio's data does not say: opening hours, the nearest pharmacy, a technician's company. The guest gets the finding with its source | Emails, phone numbers, booking codes, the guest's name, case and job ids and the stay's door codes are removed from the query in code |
| `emailBuildingManagement` | Drafts the German emergency email to the building management. Property Management sends it | Only for a building with a contact on file. One draft per building, also when two guests report at once. The tool sends nothing |

Rules: [agent control](src/domain/agents/index.ts) · [doors](src/server/doors/internal/rules.ts) · [stay changes](src/server/stay-changes/internal/rules.ts) · [jobs](src/domain/jobs/index.ts) · [case status](src/domain/cases/index.ts) · [moves](src/domain/moves/index.ts) · [compensation](src/domain/compensation/index.ts) · [what a web query may carry](src/server/lookup/internal/scrub.ts)

## The agents and their workflows

There is one agent model, and four agents named for what wakes them. Each can be switched off on its own in **Agent control**, and each tool can be set to *on*, *ask* (held for a person) or *off*, with a limit per stay. Whatever wakes an agent goes through the same `casework.handle`, so a switched-off agent or a paused case means the case goes to a person, never to silence.

```mermaid
flowchart TD
    chat["Guest writes<br/>guest.said, chat"] --> ga["Guest agent"]
    voice["Guest talks<br/>guest.said, voice"] --> va["Voice agent"]
    world["Job update, lock or<br/>partner report"] --> ta["Ticket agent"]
    timer["A workflow's wait<br/>runs out"] --> wr["Workflow runner"]
    world -.->|"a running workflow<br/>waits for it"| wr
    ga & va & ta & wr --> control{"Agent control<br/>agent on? case paused?<br/>tool on, ask or off?"}
    control -- "off or paused" --> person(["Needs you:<br/>a person takes it"])
    control -- "a live workflow fits" --> wf["followWorkflow:<br/>the workflow's steps decide"]
    control -- "no workflow fits" --> tools["27 tools, each<br/>checks its own rules"]
    wf --> tools
    tools --> holder{"Who holds the<br/>conversation?"}
    holder -- "the agent" --> reply(["Reply to the guest"])
    holder -- "a colleague" --> copilot(["Draft and suggestions<br/>for the colleague"])
```

**How hard it thinks.** Every workflow has an agent level, a step can have its own, and a colleague can set one for a case: *Fast* (up to 10 s a decision), *Balanced* (30 s) or *Careful* (90 s, and every message to the guest waits for a person). The server maps each level to a Gemini model and its thinking ([catalog.ts](src/domain/workflows/internal/catalog.ts), [agents](src/domain/agents/index.ts)).

<table>
  <tr>
    <td width="50%"><img src="docs/images/agent-switches.jpg" alt="The Switches panel beside the agents circuit: Pause all, a switch each for the Guest agent, Voice agent, Ticket agent and Workflow runner, and for every tool On, Ask or Off with a limit per stay; reply has no Off, so no guest is left without an answer"></td>
    <td width="50%"><img src="docs/images/workflow-agent-step.jpg" alt="The workflow No heating or hot water on its canvas with the step Repair job for a heating technician selected: an Agent decides step at level Careful, its goal, and the tools it may use ticked, openJob, offerDecision and reply, out of all the agent's tools"></td>
  </tr>
  <tr>
    <td><b>Agent control.</b> The <i>Switches</i> panel beside the circuit: every agent and every tool, switched live. <code>reply</code> and <code>handToPerson</code> cannot be switched off, so a guest is never left without an answer.</td>
    <td><b>An agent step.</b> Inside a workflow, the model gets a goal and only the tools ticked for that step: here a repair job, the technician's offers and a reply, at level <i>Careful</i>.</td>
  </tr>
</table>

### What a workflow is made of

A workflow is what Guest Communication writes so the agent knows what to do in a kind of case ([src/domain/workflows](src/domain/workflows/index.ts)). The Playbook starts with 18 rules and 16 live workflows, one per process in Arbio's *How we work* plus the situations it does not cover, from late check-out to a whole-building emergency ([seed_playbook.sql](supabase/seed_playbook.sql)).

| Part | What it holds |
|---|---|
| **Trigger** | The event that starts it (*Guest says*, *Lock report*, *Job update*, *Partner reports*, *Timer*), a topic and a condition in words, which the agent matches |
| **Steps** | 15 kinds. Talk: *ask the guest*, *tell the guest*. Act: *check the lock*, *unlock the door*, *give the key box code*, *open a job*, *update a job*, *notify whoever is on call*, *send an email*, *book a technician*. Flow: *wait*, *branch on a condition*, *agent decides*. End: *hand to a person*, *resolve the case* |
| **Outcomes** | Every step ends *worked*, *failed* or *timed out*, and each outcome points to the next step. A graph with a step that leads nowhere does not publish |
| **Who acts** | A step that acts on the world *runs*, *runs and asks at night* (the night phone approves) or always *asks a person* first |
| **Level and limits** | An agent level and a time budget per decision; the runtime takes at most 30 steps per event |

This is the live workflow for a guest who cannot get in, drawn from its graph in the database:

```mermaid
flowchart TD
    trigger(["Guest says: a code does not work<br/>or the lock does not react"]) --> unlock["Act: unlock the apartment door"]
    unlock -- worked --> inside["Wait: the guest says they are inside<br/>up to 10 min"]
    unlock -- failed --> keybox["Act: give the key box code"]
    keybox -- worked --> inside
    keybox -- failed --> job["Act: urgent job for Property Management<br/>the guest hears a colleague is on the way"]
    job -- worked --> night["Act: wake the night phone"]
    night -- "worked or failed" --> hand(["End: hand to a person<br/>what was tried, which job is open"])
    inside -- worked --> resolve(["End: resolve the case"])
    inside -- "timed out" --> hand
```

<table>
  <tr>
    <td width="50%"><img src="docs/images/workflow-access.jpg" alt="The workflow Guest can't get in on its canvas: the trigger, Unlock the door, Give the key box code, Urgent job for Property Management, Wake the night phone, Guest confirms they are in, Hand to a person and Resolve the case, connected by worked, failed and timed out, with the builder chat on the right"></td>
    <td width="50%"><b>The same workflow on the canvas.</b> Each outcome is an arrow. The builder chat on the right edits the canvas from a sentence (<i>when a guest is locked out, try a remote unlock, then the key box</i>), and every edit is checked before it is saved.<br><br>
    <b>Its life.</b> A draft is edited and checked, then published; the live version is what new cases follow, and an older one can be rolled back while running cases keep theirs. <i>Try it</i> plays a draft against S01 or S02 in a transaction that is rolled back. A case the agent solved without any workflow becomes a drafted one, off until Guest Communication approves it.</td>
  </tr>
</table>

## Why you can trust the agent

An agent that opens doors and changes bookings has to be safe by construction, not by prompt.

- **Rules live in code, not in the instructions.** Who may open which door and when, how late a check-out can be, when a stay can be extended: pure functions with table tests. The model cannot talk its way past them.
- **The model proposes, casework checks.** Arguments are parsed, unknown tools are refused, and every refusal is written to the case timeline. See [agent.ts](src/server/casework/internal/agent.ts).
- **Consent before money.** A late check-out or extra nights are booked only when an earlier message offered exactly that time and price. An offer and an accept in the same decision book nothing.
- **Nothing is locked while the model thinks.** The model runs between two transactions. The second one reads the case again, so a colleague who took over meanwhile gets a draft instead of the guest getting a reply.
- **Every event is handled once.** Events are recorded by sender and id. A retry gets the stored outcome and changes nothing; a retry that arrives while the agent still thinks waits for that answer, so the model is asked once. See [handle.ts](src/server/casework/internal/handle.ts).
- **One guest cannot reach another.** About neighbours' cases the agent only sees the unit, a short title and the kind of work open, never their words. Row-level security is on all 37 tables, and the access rules are checked by SQL tests.
- **It never goes silent.** If Gemini fails or takes longer than 30 seconds, a scripted agent answers. While a case waits for a person, the agent keeps answering the guest.
- **Guest sign-in is limited.** Five failed attempts in 15 minutes lock it, and a wrong code never says which field was wrong.
- **Can't sign in is not a back door.** The *Can't get in?* chat checks booking code and last name exactly like the form, under the same limit. Someone who does not check out goes to a person as an unverified contact and never gets door codes; why their sign-in failed is shown only to Guest Communication, so the chat never tells whether a booking code exists.
- **Nothing personal leaves for the web.** A lookup's query is scrubbed in code, and a web finding is never treated as a Playbook rule.
- **No key in the browser, no text to a stranger.** Voice uses single-use passes, so the Gradium key stays on the server. SMS reach real phones only with `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true`: the data pack's numbers are invented.


## Arbio's situations, replayed

Arbio's data pack comes with timed situations. Erio replays them as tests through the same `casework.handle` the app uses, and *Try it* on a workflow plays S01 and S02 in a sandbox that is rolled back.

| Situation | What Erio does | Proven by |
|---|---|---|
| **S01** The heating stops on a cold Saturday | Opens the repair with decision options (today with surcharge, or Monday), links a second guest in the building to one building job, hands over when asked, resolves when the repair is checked and the guest confirms | [s01.test.ts](src/server/casework/__tests__/s01.test.ts), [s01.test.sql](supabase/tests/s01.test.sql) |
| **S02** A late arrival at the studio | Battery job before arrival, remote unlock, backup key, night phone | [s02.test.ts](src/server/doors/__tests__/s02.test.ts) |
| **Late check-out and longer stays** (processes 1 and 3 in Arbio's *How we work*) | Settled by the agent against the calendar and the cleaning plan | [stay-changes.test.ts](src/server/stay-changes/__tests__/stay-changes.test.ts), [rules.test.ts](src/server/stay-changes/__tests__/rules.test.ts) |
| **Takeover** | A colleague takes a case from *Needs you*, edits the agent's draft and sends it | [admin-takeover.e2e.ts](e2e/admin-takeover.e2e.ts) |

## Does the Playbook brain help?

The Playbook brain is what Arbio knows about each place, as a graph the agent reads before it decides: unit notes, past jobs, emails the owner forwarded, equipment status, team notes. To see whether it changes anything, `npm run eval:brain` replays eight of Arbio's situations through the real casework with Gemini, three runs each, once with the brain's knowledge taken out of what the model is given and once with it. Each answer is checked for the one fact that decides the situation.

<img src="docs/images/brain-ontology.gif" alt="A 26 second recording of the Playbook brain and its ontology: the 3D graph of places, knowledge, people and teams, topics, equipment and rules pulses as Live synapses run and a Fire wave travels through connected knowledge, crimson rings mark records whose sources disagree, Needs checking lists the findings beside it, then the Ontology tab shows the blueprint: six building blocks on a circuit board with their link rules" width="100%">

<sub>The brain in the running app: pulses travel along connected knowledge, crimson rings mark sources that disagree, and the <i>Ontology</i> tab shows the blueprint every record fits.</sub>

<img src="docs/images/brain-eval.svg" alt="Bar chart of the Playbook brain eval: nine checks over eight of Arbio's situations, three runs each. Without the brain 14 of 27 runs pass, with it 27 of 27. Without it the agent never mentions the planned heating work in flat 21, the broken washing machine or the no-pets rule, and names the right router or the smoke detector fix once in three runs" width="100%">

Without the brain the agent gives a sensible answer that is wrong for this flat: it does not know the building's heating pump is being replaced today, that the washing machine is broken, or that the Lindenhof takes no pets. With it, every run gets the deciding fact. S01 is the control: the written rules already cover it, so both columns pass.

The numbers are from [documentation/eval-report.json](documentation/eval-report.json), with a sample answer for each column; [scripts/eval-brain.ts](scripts/eval-brain.ts) holds the situations and the checks, and `npm run figures` draws the chart from the report. Every run happens in a transaction that is rolled back. Three runs per situation is a small sample: it shows the direction, not a rate.


## How it was built

In order, from `git log`. Times are Berlin time on 28 and 29 November; one empty first commit is from the evening before.

| When | What landed | What it settled |
|---|---|---|
| Sat 12:28 | Vite and React, a Hono server, local Supabase | One repository, web and server sharing `src/domain` |
| 12:48 | Arbio's data pack as tables, and the design files | The app runs on the shape of Arbio's data from the first hour |
| 13:44 | The glossary and the partner plan | Words before code: *case*, *job*, *holder*, and which partner does what |
| 15:01 | Cases, jobs, messages, events, row-level security | Everything that happens is an event; guests can only ever read their own rows |
| 15:22 | Sign-in, the UI kit, the event types | From here, one pull request per package |
| 16:02 | **The agent**: Gemini and the scripted fallback, tools, S01 passes as a test | The first guest message answered end to end |
| 16:26, 17:03 | The management app and the admin dashboard | All three layers of the brief on screen by 17:03 |
| 17:18, 17:26 | S02's lock job, a technician's offer as a decision | Locks, time and partner calls are events like a message |
| 18:06 | The first README, with screenshots | The repo explains itself while it is still being built |
| 18:35 to 21:06 | Conversations, workflows, the Playbook brain, the cases tracker | The knowledge of *what to do* gets a home people can edit |
| 20:53, 21:01 | The guest app reworked around one pill; the Demo button | Fewer buttons for the guest, and a demo that needs no account |
| 21:42 | Migrations applied to the hosted project on merge | The live app follows `main` |
| 19:34 to 22:39 | Owners, Central Ops, FinOps, building management | The same case reaches the desks behind the problem |
| 22:31 | Staff 2FA through Vonage Verify | An SMS code after the password, enforced in the access token hook |
| Sun 00:03 | The voice call: heard, not shown | Arbio greets first, and shows *Thinking…* until its reply can be heard |
| 00:12 | Every partner checked with real keys, on the live app | [Built with](#built-with): a proof per partner, not a logo |
| 00:03 to 00:27 | *Urgent now* on the Overview, the brain's citations on every case, the dashboard on a phone | The most pressing case is the first thing a colleague sees, wherever they are |
| 01:11, 01:12 | The brain eval, and *Resolve case* with a reason | [Does the Playbook brain help?](#does-the-playbook-brain-help): 14 of 27 runs without it, 27 of 27 with it |
| 01:41 | The Demo button removed, deploys by hand | A demo that did not work reliably is worse than none; the tour at the top is the running app |

Three things changed on the way. The product was called Menagerio until Saturday evening and is Erio where people read it; the code keeps the old name. A separate demo page with a "world player" was built and then removed, because a button that played the case in the browser explained it better; that button was removed too, the last night, because it did not work reliably. And the README was rewritten more than once, each time for what the product had turned out to be.

## For the judges

The Arbio track is judged on four things, and says that "how your solution looks and feels counts as much as what it does". The pre-selection adds creativity and technical complexity, with a bonus for partner technology: Erio runs five of the six in its live path, each with a proof you can check yourself ([Built with](#built-with)).

| Criterion | Where to see it |
|---|---|
| **Technical complexity** | One event entry point for every change, a model that only proposes, rules as tested pure functions, events handled exactly once, a model that never runs inside a transaction, row-level security on all 37 tables, live data. [How it works](#how-it-works) · [Why you can trust the agent](#why-you-can-trust-the-agent) |
| **User experience** | Three apps from one design system, light and dark, each built for where it is used: a phone for the guest and the field, a desk for Guest Communication. The guest sees what was really done, in their words, never internal notes. [The apps](#the-apps) |
| **Creativity** | The bot and the copilot are one piece of logic: who holds the conversation decides whether a decision becomes a reply or a draft. Time, locks and partner calls are events like a guest message. A case the agent solved without a workflow becomes a drafted workflow for a person to approve. The Playbook brain compares its own sources and lists where they disagree. |
| **How well it works: "would we use it on Monday"** | It runs on the shape of Arbio's data, uses Arbio's words ([GLOSSARY.md](GLOSSARY.md)) and follows Arbio's written processes. Each vendor we have no connection to sits behind a seam with a simulated adapter, so a real one replaces it without touching the agent. 2107 unit, 77 render, 14 browser and 292 SQL checks, and an eval of the brain against Arbio's situations. And it says what is not built: [Status](#status) |

And the three layers of the brief:

| Layer in the brief | Where to see it |
|---|---|
| **1. Solve the guest problem without a person** | By chat or by voice. [One evening, start to finish](#one-evening-start-to-finish): a late check-out booked in two messages, with the cleaning and the door codes moved. S02: the door opened or the backup key given at 23:47 with nobody awake. |
| **2. Help the person who has to take over** | A case reaches *Needs you* with a handover note and a drafted reply. After the takeover the agent keeps drafting and suggesting. [Admin dashboard](#for-guest-communication) |
| **3. Manage everything behind the problem** | Jobs with one holder, a scope (stay, unit or building), a due time and a report. They change when something new happens, and a job that is done tells the guest. [Management app](#one-evening-start-to-finish) |

**Reading this repo as an AI agent?** Start here, in this order:

1. [CLAUDE.md](CLAUDE.md): the domain in ten lines, the architecture, the commands.
2. [GLOSSARY.md](GLOSSARY.md): every word used in code, UI and docs, and the words we avoid.
3. [src/server/casework/index.ts](src/server/casework/index.ts): the one entry point, with its guarantees in the doc comment.
4. [documentation/user-scenarios.md](documentation/user-scenarios.md) and [documentation/implementation-plan.md](documentation/implementation-plan.md).
5. Check any claim in this README yourself: `npm run typecheck && npm run lint && npm test`, and `npm run check:docs` checks this README against the code.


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


## Project layout

```
src/
├── domain/                 pure logic shared by web and server, no I/O
│   ├── events/             every event and outcome type, parsed with zod: the whole write interface
│   ├── cases/              where a case stands, and when it is resolved
│   ├── jobs/               job rules: who may change what, decisions, owner's consent
│   ├── workflows/          workflows: steps, outcomes, validation, edits and diffs
│   ├── playbook/           the Playbook brain: ontology, knowledge graph, findings, citations
│   ├── agents/             Agent control: what the agent may do, per tool and per case
│   ├── teams/              Arbio's teams and what each may do
│   ├── places/             where a job is, in words a person reads
│   ├── moves/              another place to stay, and the one offer the guest answers
│   ├── calendar/           Central Ops' calendar and its double bookings
│   ├── compensation/       what Guest Experience may give, within written limits
│   ├── money/              payments, refunds, deposits and invoices FinOps closes
│   ├── night/              the night phone's hours and handover
│   ├── building/           the building management's emergency email and its answer
│   ├── parking/            garage space holds, payment links and booking once paid
│   ├── insights/           what the Overview's numbers mean
│   └── time/               Berlin wall-clock time
├── server/                 Hono server, holds all secret keys
│   ├── app.ts              wires everything together (composition root)
│   ├── main.ts             starts it locally and reads .env
│   ├── casework/           the core: handle(event) → outcome, the agent's own tools, the workflow runtime
│   ├── agent/              the model seam: Gemini, and the scripted agent for tests and fallback
│   ├── workflows/          workflow versions: drafts, publish, roll back, approve
│   ├── workflow-builder/   the builder chat beside the canvas
│   ├── workflow-try/       Try it: a workflow against S01 or S02, rolled back
│   ├── playbook/           learned rules and the agent's voice
│   ├── doors/              remote unlock, backup key, lock batteries, with their rules
│   ├── locks/              the lock seam and its simulated adapter
│   ├── stay-changes/       late check-out and extension, with their rules
│   ├── stay/               a guest's stay, as the guest may see it
│   ├── calls/              live assist: a colleague on a call, the agent helping
│   ├── night/              the night phone and the morning handover
│   ├── language/           translating and rewriting for calls and drafts
│   ├── building/           the building management's email and reply form
│   ├── helpdesk/           Can't get in?: help without signing in
│   ├── lookup/             web lookups: Tavily, and a fake
│   ├── dispatch/           SMS and email to colleagues: Vonage and Resend, and fake outboxes
│   ├── insights/           the event log: ClickHouse, and an in-memory one
│   ├── voice/              single-use passes for Gradium
│   ├── timers/             time passing as events
│   ├── sessions/           guest and staff sign-in
│   ├── second-factor/      the SMS code after a colleague's password
│   ├── clock/              time as a seam, fixed in tests and demos
│   ├── postgres/           the direct connection for transactions
│   ├── supabase/           the service-role client, server only
│   └── routes/             thin HTTP routes
└── web/                    React app
    ├── ui/                 design tokens and primitives, light and dark
    ├── api/                the only place screens send events
    ├── live/               live rows from Supabase Realtime
    ├── session/            who is signed in, signing in and out
    ├── places/             every unit and building, for saying where a job is
    ├── voice/              microphone and speaker through Gradium
    └── screens/            one folder per app and desk
        ├── login/          the sign-in page
        ├── help/           Can't get in?
        ├── guest/          Your stay, chat, voice, requests
        ├── admin/          Guest Communication's dashboard
        ├── gx/             the Guest Experience desk
        ├── management/     Property Management's app
        ├── central-ops/    Central Ops' calendar
        ├── moves/          the move desk
        ├── finops/         the FinOps desk
        ├── owner/          the owner app
        └── building/       the reply form for the building management
api/index.ts                the same server as one Vercel Function
supabase/                   migrations, seed, SQL tests (pgTAP)
e2e/                        one Playwright file per user scenario
scripts/                    seed builder, partner smoke check, brain eval, figures, docs check
design/                     the design system and the screen designs
documentation/              plan, status, scenarios, partner technologies, eval report
docs/                       running, deploying, the API, and the images on this page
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

**Check it**

```bash
npm run typecheck && npm run lint
npm test                # 2107 unit tests, on a freshly reset database
npm run test:ui         # 77 render tests
npm run test:db         # 292 SQL assertions: row-level security and scenario S01
npm run test:e2e        # 14 browser tests, on their own ports, never on real partner services
npm run check:docs      # this README and docs/ against the code: links, pictures, numbers, layout, API, variables
```

The unit tests use the local database and roll back what they write. They expect the seed as `npm run db:reset` leaves it, so run them before you play with the app, or reset first. On GitHub, every pull request runs the types, lint, the tests that need no database, the build and the docs check ([checks.yml](.github/workflows/checks.yml)); the rest needs Arbio's data pack, which is not in git.


Every environment variable, every script, troubleshooting, database changes and the code conventions: [docs/running.md](docs/running.md). Deploying, and the background work on a schedule: [docs/deploy.md](docs/deploy.md). The server's routes: [docs/api.md](docs/api.md).

## Status

Honest, as of 29 November 2026.

| Built and tested | Not built yet |
|---|---|
| Sign-in for guests and staff, roles from Arbio's teams, and an SMS code after the password for colleagues (Vonage Verify, `STAFF_2FA=on`) | An Aikido scan report |
| *Can't get in?*: help without signing in, verified or handed to a person, flagged for Guest Communication | A voice call from the sign-in page, and linking an unverified contact to a booking once verified |
| Guest app: Your stay, chat, voice, request status | A payment provider: extras are recorded as unpaid, and the parking payment link goes to the fake email outbox until FinOps marks it paid |
| The agent, with the 27 tools above and the scripted fallback | Email: the cleaning partner's notice and the payment link go to a fake outbox |
| Playbook rules, the Playbook brain, workflows with a canvas, versions and *Try it*, and workflows the agent drafts from resolved cases, approved by Guest Communication | Learned rules: the Playbook still approves or rejects them, but nothing writes a new one since the agent drafts workflows instead |
| Live assist on a call, the night phone, Conversations and the cases tracker | |
| Desks for Central Ops, FinOps and Guest Experience, the owner app, and building management's emergency email | |
| Admin dashboard: Overview with *Urgent now* and its numbers, Needs you, takeover, drafts, hand to team, *Resolve case* with a reason, work by team, Agent live, on a desk or a phone | Other apartments when a unit is taken: the agent says so and offers a colleague |
| Management app: jobs, team board, decisions, tracker, report | |
| Web lookups, urgent-job SMS, the event log, each behind a seam with a fake | |
| Simulated locks and timers for S01 and S02 | |
| The Vercel setup: web as static files, server as one Function, background work on a schedule, deployed by hand ([docs/deploy.md](docs/deploy.md)) | A demo that plays a case without signing in: the ▶ Demo button was removed because it did not work reliably |

Two things to know before relying on it: the price of a late check-out is a placeholder (Arbio's data names none; it is one constant in [rules.ts](src/server/stay-changes/internal/rules.ts)), and the messages that tools write themselves are in English only, while the agent's own replies follow the guest's language.


## Team

Team **The PowerCouple**, at Big Berlin Hack:

| Who | What they built |
|---|---|
| **Valentina Vidović** · [valvido](https://github.com/valvido) | The architecture and most of the code: casework and its events, the agent's tools, doors and locks, timers, workflows and their runtime, live assist, the night phone, the desks for Central Ops, FinOps and Guest Experience, the owner app, building management, staff 2FA, the design system and screens, the Overview's *Urgent now* and the dashboard on a phone, the Demo button (since removed), the Vercel and Supabase setup, and the review of every pull request |
| **Jure Čerkez** · [jurecerkez-code](https://github.com/jurecerkez-code) | Late check-out and longer stays without a person, the agent that keeps answering while a case waits for a colleague, the Playbook brain (ontology, knowledge graph, the brief the agent reads) and its views, double-booking alerts, the brain eval, the brain's citations on the case and in Agent live, *Resolve case* with a reason, the voice orb and press-to-speak, the check that every partner runs for real (`/api/health`, the smoke script, the live runs in [Built with](#built-with)), this README, its docs check and the Checks workflow, and the submission |

Both worked with Claude Code throughout: the plan, the code and the tests were written with it, each change as its own pull request. `git shortlog -sn --no-merges` and the [pull requests](https://github.com/valvido/Menagerio/pulls?q=is%3Apr+is%3Amerged) show who did what, commit by commit.


## License and credits

The code is [MIT licensed](LICENSE).

- **Arbio** set the challenge and wrote the data pack. The pack is not part of this repository, and everything in it is invented: the apartments, guests, colleagues, codes and messages do not exist. Arbio's name and brand belong to Arbio, and are used here only for the hackathon.
- **Big Berlin Hack** and its partners: Google Gemini, Gradium, Vonage, Tavily, ClickHouse and Aikido.
- **Design**: the *Arbio Ops* design system in [design/](design/), with Inter, Inter Tight and Geist Mono.
- **Logos** in the header image: from [Simple Icons](https://simpleicons.org/) and [LobeHub Icons](https://lobehub.com/icons), Gradium's monogram from [gradium.ai](https://gradium.ai/), and the ring of stars of [{Tech: Europe}](https://techeurope.io/), who run Big Berlin Hack, from their site. Arbio's wordmark is from [arbio.com](https://arbio.com/) and marks the track, not the author. Google Gemini, Gradium, Tavily, Vonage, ClickHouse, Supabase, React, Vite, Hono, TypeScript, Vercel and Claude are trademarks of their owners, shown here only to say what Erio runs on.
- The lock screen in the header image is a real screenshot of Jure's phone at 01:02 on 29 November, with a photo of him as a child: the SMS on it is the one Erio sent through Vonage for job J-5205, the same job as on the screen beside it. Two unrelated notifications were removed and the SMS was moved lower on the screen; nothing in it was changed.
- Every screenshot on this page is the running app, on the data pack. Nothing is mocked up. The tour at the top, the brain and ontology recording, and the pictures of Agent live, Resolve case, the desks and the phone views were recorded on 29 November from the app in this repository, on the database of the evening above, with the server's clock at Saturday 19:30 and the partners switched to their fakes (a screen shows what is in the database; no partner is called to draw it).
- The eval chart is drawn by [scripts/make-figures.ts](scripts/make-figures.ts) from [documentation/eval-report.json](documentation/eval-report.json); its two colours were checked for colour-blind separation and contrast on the dark surface.
