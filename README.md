<div align="center">

<img src="erio-hero.jpg" alt="Erio, built at Big Berlin Hack by {Tech: Europe}, Arbio track. An agent settles the guest's problem, a colleague takes over with the work already done, the jobs chase the fix. In front of Arbio's whitewashed terrace under a blue sky, one screen per layer of the brief. Layer 1, the guest: a late check-out booked in the chat in two messages. Layer 2, Guest Communication: the case No heating in Lindenhof Loft 31, needs you, with the conversation, the workflow steps already run and Take over. Layer 3, the field team: the job Heating technician for Lindenhof Loft 31, urgent, with the case it serves. And the SMS that same job sent to the colleague on call, on the lock screen of the phone it reached: (for the on-call colleague's number) Erio: URGENT J-5205 Heating technician for Lindenhof Loft 31 - Lindenhof Loft 31 - due 19:30. Open the management app. Powered by Google Gemini 4 Neon, Gradium, Tavily, Vonage and ClickHouse, on Supabase, React, Vite, Hono, TypeScript and Vercel, built with Claude Code" width="100%">

[![Checks](https://github.com/valvido/Menagerio/actions/workflows/checks.yml/badge.svg)](https://github.com/valvido/Menagerio/actions/workflows/checks.yml)
![Tests](https://img.shields.io/badge/tests-2113%20unit%20%C2%B7%2083%20UI%20%C2%B7%2014%20e2e%20%C2%B7%20292%20SQL-2ea44f)
[![License: MIT](https://img.shields.io/badge/license-MIT-ddf299)](LICENSE)

**Guest problems, fixed end to end. An agent settles them without a person, a colleague who takes over finds the work already done, and the jobs behind it keep themselves up to date.**

**[▶ Try it live: menagerio.vercel.app](https://menagerio.vercel.app)** · press **Demo**, pick a person, no account needed · **[▶ Watch the 2-minute demo](https://youtu.be/bK7oyqg7cXU)**

[Start here](#start-here-try-it-in-one-minute) · [For the judges](#for-the-judges) · [How it works](#how-it-works) · [The apps](#the-apps) · [Technical documentation](jury-technical-documentation/)

<sub>The live app's clock stands at the moment Arbio's data pack was taken, Saturday 28 November 2026, 10:00 in Berlin.</sub>

</div>

---

## Start here: try it in one minute

Erio is live on Vercel with Arbio's demo data. There is nothing to install, clone or set up.

1. **Open [menagerio.vercel.app](https://menagerio.vercel.app).**
2. **Press Demo** on the sign-in page.
3. **Pick a person.** One click and you are in: no password, no SMS code.

   | Pick | You are | You see |
   |---|---|---|
   | **Anna Zielińska** | a guest in Lindenhof Loft 31, Berlin | her stay, the chat with the agent, her requests, the voice call |
   | **Aylin Demir** | Guest Communication at Arbio | the admin desk: Agents live, Urgent, Inbox, cases, Playbook and the brain, Workflows |
   | **Jonas Albrecht** | Property Management Berlin | the field app: the team board, his jobs, decisions |

4. **Click around.** A few things to try:
   - As **Anna**, write *"The heating is off and it's cold, I have a small child"* or *"Could I check out later on Tuesday?"*, and watch the agent answer and act.
   - As **Aylin**, open **Agents** to see every case the agent is on, click one to see why it needs a person, then **Playbook → Brain** and **Workflows** to see what the agent knows and follows.
   - As **Jonas**, open the **Team board** and a job to see the work the agent sent to the field.

To switch person, **Sign out** (bottom left) and press **Demo** again. The app's clock stands at Saturday 28 November 2026, 10:00 in Berlin, the moment Arbio's data pack was taken. All people, bookings and addresses are Arbio's invented hackathon data.

<table>
  <tr>
    <th width="22%">1 · Demo on the sign-in page</th>
    <th width="22%">2 · Anna, the guest</th>
    <th width="56%">3 · Aylin, every case the agent is on</th>
  </tr>
  <tr>
    <td><img src="jury-technical-documentation/images/demo-picker.jpg" alt="The sign-in page after pressing Demo: Look around. Pick a person and you're in, no password needed: Aylin Demir, Operator in Guest Communication; Anna Zielińska, guest in Lindenhof Loft 31; Jonas Albrecht, Property Management Berlin"></td>
    <td><img src="jury-technical-documentation/images/guest-stay.jpg" alt="Anna's guest app: her stay in Lindenhof Loft 31, with the chat and her requests"></td>
    <td><img src="jury-technical-documentation/images/agents-circuit.jpg" alt="Aylin's Agents view: every case the agent is working on as a live circuit around the agent, with the one that needs a person in red"></td>
  </tr>
</table>

Prefer to watch first? **[The 2-minute demo](https://youtu.be/bK7oyqg7cXU)** walks through two real cases and all three layers.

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
    <td><img src="app-tour.gif" alt="A 24 second tour of the running app: Aylin from Guest Communication signs in, the Overview with the urgent heating case at the top, the case with its conversation and workflow, one case in Agents with every step the agent took, the cases board, the Playbook brain's 3D knowledge sectors around the Helios core, the workflows, and Central Ops' calendar with a double booking"></td>
    <td><img src="jury-technical-documentation/images/guest-late-checkout-top.jpg" alt="The guest chat: the agent offers a 13:00 check-out on Tuesday for 30 euros, Daniel says yes, the agent confirms that the cleaning and the door code moved with it, and the request is resolved"></td>
  </tr>
  <tr>
    <td>Aylin from Guest Communication signs in. The <b>Overview</b> puts the urgent heating case first, with a reply already drafted. The <b>case</b> shows the conversation and the workflow steps already run, <b>Agents</b> every step the agent took, then the <b>cases board</b>, the <b>Playbook brain</b> and the <b>workflows</b>. Last, <b>Central Ops</b> and the double booking it must solve. Recorded from the app in this repository, on the data of the evening below.</td>
    <td>A late check-out, booked in two messages, with Gemini deciding and nobody from Arbio involved. <a href="#one-evening-start-to-finish">One evening, start to finish</a> follows this guest through three more requests.</td>
  </tr>
</table>

## Contents

1. [Start here: try it in one minute](#start-here-try-it-in-one-minute)
2. [What it does](#what-it-does), and [what is real](#what-is-real-and-what-arbio-would-connect)
3. [For the judges](#for-the-judges)
4. [One evening, start to finish](#one-evening-start-to-finish)
5. [The apps](#the-apps)
6. [How it works](#how-it-works): the agents, their tools and workflows
7. [Why you can trust the agent](#why-you-can-trust-the-agent)
8. [Does the Playbook brain help?](#does-the-playbook-brain-help)
9. [Built with](#built-with)
10. [Run your own copy](#run-your-own-copy-optional) (optional, for developers)
11. [Status](#status)
12. [Team](#team) · [License and credits](#license-and-credits)

**Technical documentation for the jury: [jury-technical-documentation/](#technical-documentation)**, one folder, ten pages: [architecture](jury-technical-documentation/architecture.md) · [the AI agent and its tools](jury-technical-documentation/ai-agent.md) · [the API](jury-technical-documentation/api.md) · [data and security](jury-technical-documentation/data-and-security.md) · [every API, framework and tool](jury-technical-documentation/tech-stack.md) · [testing](jury-technical-documentation/testing.md) · [running and deploying](jury-technical-documentation/running.md) · [how we built it: Claude Code, Gemini and our skills](jury-technical-documentation/how-we-built-it.md) · [the visual overview](jury-technical-documentation/architecture-overview.html)

## What it does

| Layer | For | What happens | Where you see it |
|---|---|---|---|
| **1. Solved without a person** | Guest | The guest types or talks. The agent reads the reservation, follows Arbio's rules and acts: it opens a door remotely, gives the backup key, books a late check-out, adds nights, opens the repair job, looks up what Arbio's data does not say. The guest hears what happens next, in seconds. | Guest app: Your stay, Chat, Voice, Requests |
| **2. Help for whoever takes over** | Guest Communication | When the guest asks for a person, a rule says so, or the agent is unsure, the case goes to *Needs you* with a handover note (what was tried, what is open, why it stops) and a first reply already drafted. While nobody has taken over, the agent stays with the guest. | Admin dashboard: Overview, Case, Playbook |
| **3. Jobs that keep themselves current** | Property Management | Work for a team is a job with one clear holder, a due time, decision options and a report. When the office is closed, an urgent job texts the colleague on call. Every change to a job is an event, so the same code that knows the case tells the guest and closes it. Cleaning partners and technician companies have no sign-in: they get an email, and their answers come back as events. | Management app: My jobs, Team board, Decisions, Job tracker |

Arbio's brief names the hard part: the knowledge of what to do in a case, which steps, which team, when to hand over, what the guest gets told, "lives in people's heads". In Erio it lives in the **Playbook**: written rules (*when*, *agent does*, *tell the guest*, *hand to a person*) and **workflows**, step graphs the agent follows and people can read and edit. When no workflow fits, the agent works the case with its tools and hands to a person when it is unsure. Once that case is resolved, the agent drafts a workflow from what it did, and Guest Communication approves or rejects it.

### What is real, and what Arbio would connect

| Part | In this demo | On Monday |
|---|---|---|
| Decisions | Gemini, for every event | The same |
| Voice, web lookups | Gradium and Tavily, real | The same |
| SMS | Vonage, real; every text goes to our own phone | The colleague's own number (`VONAGE_REAL_RECIPIENTS=true`) |
| Event log | ClickHouse, real; its three numbers come from `GET /api/insights/overview`, no screen shows them since [#108](https://github.com/valvido/Menagerio/pull/108) | Back on the Overview |
| Bookings, door codes, cleaning plan | Our copy of Arbio's data pack in Postgres, changed in one transaction | Arbio's channel manager and cleaning plan |
| Locks | A simulated adapter behind the lock seam: it reports and opens | A vendor adapter; a new door code's validity is written to our copy only |
| Email | A fake outbox; the building management's email goes through Resend when a key is set | A mailbox |
| Payments | Recorded as unpaid, FinOps marks them done | A payment provider |
| Prices and limits | Our assumptions: the late check-out price, the hotel cap, the compensation limits | Arbio's numbers |


## For the judges

<a href="https://youtu.be/bK7oyqg7cXU"><img src="https://img.youtube.com/vi/bK7oyqg7cXU/maxresdefault.jpg" alt="The 2-minute demo on YouTube: Daniel's late check-out, booked by the agent alone; Anna's heating, from her first message through Guest Communication and the field team to fixed; then the rules, workflows and Playbook brain behind it, and the Agents view where admins see every case and can take over" width="640"></a>

**[▶ Watch the 2-minute demo on YouTube](https://youtu.be/bK7oyqg7cXU)**: the three layers on two real cases, how the agent is taught, and how admins stay in control.

The Arbio track is judged on how it works, how it looks and feels ("counts as much as what it does"), creativity and technical complexity, with a bonus for partner technology.

| Criterion | In one line | Where |
|---|---|---|
| **Technical complexity** | One write path for every change to a case, a model that only proposes, rules in code with tests, each event handled once, no transaction open while the model thinks, row-level security on all 37 tables. 2113 unit, 83 render, 14 browser and 292 SQL checks | [How it works](#how-it-works) · [Why you can trust the agent](#why-you-can-trust-the-agent) |
| **User experience** | Six apps from one design system, light and dark, each built for where it is used: a phone for the guest, the field and the owner, a desk for Guest Communication, Central Ops and FinOps. The guest sees what was done, never internal notes | [The apps](#the-apps) |
| **Creativity** | The bot and the copilot are one piece of logic: who holds the conversation decides whether a decision becomes a reply or a draft. A case solved without a workflow becomes a drafted workflow. The brain compares its own sources and lists where they disagree | [How it works](#how-it-works) |
| **Would Arbio use it on Monday** | It runs on Arbio's data, words and written processes, and says what is simulated. With the Playbook brain the agent passes all 27 check results against Arbio's situations (nine checks, three runs each), without it 14 | [What is real](#what-is-real-and-what-arbio-would-connect) · [The eval](#does-the-playbook-brain-help) · [Status](#status) |
| **Partner technology** | Gemini decides every event, Gradium is the voice, Tavily answers what the data does not, Vonage texts the colleague on call, ClickHouse keeps the event log. Aikido: no scan yet | [Built with](#built-with) |

### Technical documentation

Everything technical is in one folder, [jury-technical-documentation/](jury-technical-documentation/). Every number and rule in it was checked against the code.

**See the architecture as an interactive page.** [architecture-overview.html](jury-technical-documentation/architecture-overview.html) draws the whole system on one page: click any box for its interface, or follow a request through the system step by step, with what we built package by package below. GitHub shows an HTML file only as source, so open it from a clone of the repository:

```bash
open jury-technical-documentation/architecture-overview.html       # macOS
xdg-open jury-technical-documentation/architecture-overview.html   # Linux
start jury-technical-documentation\architecture-overview.html      # Windows
```

Or paste the file's full path into your browser's address bar, for example `file:///path/to/Menagerio/jury-technical-documentation/architecture-overview.html`. It is one self-contained file: no server, no build step and no internet connection needed.

| The submission asks for | Where it is |
|---|---|
| Public repository with the full source code | This repository, MIT licensed. Live app: [menagerio.vercel.app](https://menagerio.vercel.app) |
| README with setup and installation steps | [Run it](#run-it) below; every variable, script, fix and the Vercel deploy in [running.md](jury-technical-documentation/running.md) |
| Documentation of all APIs, frameworks and tools used | [tech-stack.md](jury-technical-documentation/tech-stack.md): every external API, every dependency with its version, every tool, and each hackathon partner. [api.md](jury-technical-documentation/api.md): every route and event of our own server |
| Technical docs for a thorough evaluation | The reading order below |

Suggested reading order:

1. [architecture.md](jury-technical-documentation/architecture.md): the one write path `casework.handle(event)`, the two transactions around the model call, seams and adapters, background work, deployment, every folder.
2. [ai-agent.md](jury-technical-documentation/ai-agent.md): one decision end to end, Agent control, workflows, the Playbook brain and its eval, voice and live assist, and the 27 tools with what each enforces in code.
3. [data-and-security.md](jury-technical-documentation/data-and-security.md): the tables and who reads what, sign-in and 2FA, row-level security, rate limits, secrets and privacy.
4. [api.md](jury-technical-documentation/api.md) and [tech-stack.md](jury-technical-documentation/tech-stack.md): our server's routes and events, and everything we build on.
5. [testing.md](jury-technical-documentation/testing.md): the four test tiers, Arbio's situations replayed as tests, CI.
6. [how-we-built-it.md](jury-technical-documentation/how-we-built-it.md): how we built it with Claude Code and Gemini 4 Neon, our workflow from plan to merge, the seven skills that steer the agents, and the build hour by hour.
7. [user-scenarios.md](jury-technical-documentation/user-scenarios.md) and [demo-guide.md](jury-technical-documentation/demo-guide.md): the scenarios everything was built against, and how to run the demo.

**Reading this repo as an AI agent?** Start here, in this order:

1. [CLAUDE.md](CLAUDE.md): the domain in ten lines, the architecture, the commands.
2. [GLOSSARY.md](GLOSSARY.md): the words for stays, teams, cases, jobs and the agent, and the words we avoid.
3. [src/server/casework/index.ts](src/server/casework/index.ts): the one entry point, with its guarantees in the doc comment.
4. [jury-technical-documentation/](jury-technical-documentation/): the technical documentation, starting with [architecture.md](jury-technical-documentation/architecture.md), [ai-agent.md](jury-technical-documentation/ai-agent.md) and [user-scenarios.md](jury-technical-documentation/user-scenarios.md); what was built, package by package, is in [architecture-overview.html](jury-technical-documentation/architecture-overview.html#built).
5. Check any claim in this README yourself: `npm run typecheck && npm run lint && npm test`.


## One evening, start to finish

One guest, four requests: Daniel Okafor in Lindenhof Studio 11. This is a real run of the code in this repository against Gemini, made on the night of 28 to 29 November, with the app's clock set to Saturday 19:30 for Daniel's part. It differs from the data on purpose: in Arbio's situation S02 Daniel lands late and reaches the studio at about 23:40; here he is already inside, and the app counts his stay as started because check-in time (15:00) has passed.

<table>
  <tr>
    <td width="25%"><img src="jury-technical-documentation/images/guest-stay.jpg" alt="Step 1, Your stay: the studio's photo, night 1 of 3, the door code, the wifi, the card of a request from later that evening, and the quick requests Extend stay, Late check-out and Report issue"></td>
    <td width="25%"><img src="jury-technical-documentation/images/guest-late-checkout.jpg" alt="Step 2, the chat: the agent offers a 13:00 check-out for 30 euros, Daniel says yes, the agent confirms and the request is resolved"></td>
    <td width="25%"><img src="jury-technical-documentation/images/guest-heating.jpg" alt="Step 3, the chat: Daniel says the heating is off, the agent asks him to hold the boiler's reset button, he asks for a person, and the agent passes the case on"></td>
    <td width="25%"><img src="jury-technical-documentation/images/guest-requests.jpg" alt="Step 4, Your requests: the late check-out marked done, and the open request with the line A colleague is on it"></td>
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
| **7.5 s** | *Yes, 13:00 on Tuesday 1 December works. It costs €30 (€15 per started hour), paid by payment link. Shall I book it?* | The rule ran in code, against the calendar: never later than the next guest's check-in that day, less the time the cleaner needs. Two started hours at the hourly price. A case is opened and the offer is recorded on it. Nothing in the booking is changed yet. |
| | *Yes please, book it.* | The agent calls the tool again with `accept: true`. |
| **+7.5 s** | *Done. Your check-out on Tuesday 1 December is now 13:00. The cleaning is moved and your door code works until then.* | The accept matches the recorded offer, same time and same price, so the change is written, in one transaction: the reservation's check-out and the extra, the door codes' validity, the departure cleaning, an email to the cleaning partner. The case is resolved at once. |

What could not happen: a booking the guest did not agree to (an accept needs an earlier offer with the same time and price), a check-out the cleaner cannot manage (with a guest arriving that day the limit is two hours), or a door code that stops working while the guest is still inside. Arbio's own process notes say what goes wrong here by hand: *"the cleaning time does not move with the check-out time, and the cleaner arrives while the guest is still there."* In Erio they cannot move apart, because they are written together.

**Then the heating, and a person**

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/admin-overview.jpg" alt="Guest Communication's Overview that evening: Urgent now shows the heating case in Lindenhof Loft 31 with Take over and a drafted reply; Needs you today shows Daniel's case, tagged Asked for a person, due in 2 hours, next to a double booking Central Ops must solve; below, the cases the agent is handling on its own"></td>
    <td width="50%"><img src="jury-technical-documentation/images/admin-case.jpg" alt="Daniel's case as Guest Communication sees it: the whole conversation, the internal timeline, the workflow steps already run (reset tried already: no; walk through the reset: worked), what the guest sees, and the buttons Call guest and Take over"></td>
  </tr>
  <tr>
    <td><b>Overview.</b> At the top, <i>Urgent now</i>: another guest's heating case with a two-year-old in the flat, the reply already drafted. Daniel's case is in <i>Needs you today</i>, tagged <i>Asked for a person</i>, with what he said and what the agent tried. Next to it, a double booking the system found by itself before the guest arrives.</td>
    <td><b>The case.</b> The colleague does not start from zero: the conversation, the workflow steps already run (<i>reset tried already? no</i>, <i>walk through the reset</i>), and what the guest has been told. <i>Take over</i> turns the agent's next replies into drafts.</td>
  </tr>
</table>

1. Daniel writes that the heating is off. The live workflow *No heating or hot water* checks first whether he has tried the reset already, then walks him through it. **For Studio 11 that step was wrong:** the flat is on the building's central heating and has no boiler. The agent's handover note says so, as the Overview shows, and that is why a colleague is the right next step. A workflow step that tells every guest the same thing is the kind of gap the Playbook brain is there to close.
2. He asks for a person. The agent hands the case over with a note and tells him: *a colleague will write to you here in this chat*. Arbio's rule is to say until when; the case is due in 2 hours, and the reply does not say so yet.
3. In between he asked which pharmacy has emergency duty. The agent looked it up on the web through Tavily and answered with its source. That answer was honest and not useful: the pages it found did not name a pharmacy near the street. Web answers are only as good as the web, which is why they are marked as found on the web and never become a rule.

**The same night, another flat.** A guest at Lindenhof Garden Flat 02 wrote that there was no heating at all, that she had already tried the reset and that her mother was unwell. With the reset tried, the workflow goes straight to the repair job, and an ill guest in the cold makes it urgent by the rule. So the agent opened an urgent job for Property Management, and because the office was closed, it texted the colleague on call (for the demo, every SMS goes to our own phone).

<table>
  <tr>
    <td width="25%"><img src="jury-technical-documentation/images/mgmt-team.jpg" alt="Property Management's team board on a phone: the urgent heating repair for Lindenhof Garden Flat 02, not taken yet, with Open job and Take; below, who holds what, and the partner company it was dispatched to"></td>
    <td width="25%"><img src="jury-technical-documentation/images/mgmt-job.jpg" alt="The job tracker: Heating repair, urgent, to do, what the guest reported, held by nobody yet, dispatched to Haustechnik Kowalczyk, the buttons Take this job and Checked: the work is done, and the case it serves"></td>
    <td width="50%">
      <b>Team board and job tracker</b>, on the phone of the colleague in the field. The job says what the guest reported, who holds it, which company it went to and which case it serves. A dispatched job is done only once Property Management has checked it, and that check is what tells the guest.<br><br>
      The text that reached our phone at 00:12 on 29 November, after a prefix that names the colleague it was meant for: <i>Erio: URGENT J-5169 Heating repair - Lindenhof Garden Flat 02 - Lindenhof Garden Flat 02 - due 00:11. Open the management app.</i> It names the job, the place and the due time; the code that writes it reads nothing about the guest. This case ran with the clock not set, so the job was due the moment it opened; the two pictures were taken afterwards with the clock back at 19:30.
    </td>
  </tr>
</table>

Arbio's situations S01 and S02 go further (a building job shared by two flats, a lock that dies before a late arrival): [Arbio's situations, replayed](#arbios-situations-replayed), and step by step in [user-scenarios.md](jury-technical-documentation/user-scenarios.md).

## The apps

One sign-in page sends each role to its own app. Everything updates live. Light and dark; the pictures here are dark.

### For the guest

<table>
  <tr>
    <td width="25%"><img src="jury-technical-documentation/images/login-phone.jpg" alt="The sign-in page on a phone: Welcome home, booking code and last name, a switch to the Arbio team sign-in, and the pill Can't get in? Talk to us now"></td>
    <td width="25%"><img src="jury-technical-documentation/images/guest-voice.jpg" alt="The voice call: Hi Daniel, I'm Arbio. What can I help you with? above the orb, with Press to start speaking, Type instead and Talk to a person"></td>
    <td width="25%"><img src="jury-technical-documentation/images/guest-help.jpg" alt="Can't get in?: the agent's chat without signing in"></td>
    <td width="25%">
      <b>Sign in</b> with booking code and last name. Colleagues use their work email and password, and with <code>STAFF_2FA=on</code> an SMS code after it.<br><br>
      <b>Voice.</b> Arbio greets first; the guest presses the orb to speak. The mic stays open between turns, and the guest's own words show small under the orb as they are heard. Arbio's words are heard, not shown: from the press that ends a turn the screen says <i>Waiting for Arbio…</i>, then <i>Thinking…</i> once the turn reached the agent and until the reply can be heard. A turn with nothing heard says so, and a reply that cannot be spoken is shown instead. <i>Talk to a person</i> appears once the guest asks for one or the conversation is not going well.<br><br>
      <b>Can't get in?</b> Help without signing in, typed or spoken. When last name and booking code check out, the guest is signed in with the agent already on the case. When they don't, a phone number goes to Guest Communication, flagged.
    </td>
  </tr>
</table>

Your stay, the chat and the requests are in [One evening, start to finish](#one-evening-start-to-finish).

### For Guest Communication

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/agents-circuit.jpg" alt="The Agents overview: the Helios orb at the centre of a dark circuit, each case the agents work on as a node on its own line, two working and one solved, and Anna Zielińska's heating case opened on the right with her unit, booking and channel, what the agent is doing now, the conversation and every tool call, and the buttons Pause and I will take over this issue"></td>
    <td width="50%"><img src="jury-technical-documentation/images/admin-tracker.jpg" alt="The cases tracker: a board with the columns Agent handling, Needs you, Waiting on a team, Waiting on the guest and Resolved today, with filters by team, building, apartment, urgency and conversation"></td>
  </tr>
  <tr>
    <td><b>Agents.</b> Every case the agents work on is a node on a circuit around the orb, filtered by <i>Needs takeover</i>, <i>Needs approval</i>, <i>Working</i> and <i>Solved</i>. A node opens the case: what the agent does now, the conversation and every tool call. <i>Switches</i> turns each agent on or off and each tool on, off or to <i>ask first</i>; <i>Pause all</i> in it pauses every agent.</td>
    <td><b>Cases.</b> Every guest problem by stage, grouped by building when one cause is behind several. The Overview and a single case are shown <a href="#one-evening-start-to-finish">above</a>.</td>
  </tr>
  <tr>
    <td><img src="jury-technical-documentation/images/admin-playbook.jpg" alt="The Playbook: 17 active rules, a learned rule waiting for approval with Approve rule and Reject, the rules by category, and the rule Baby cot or another item with its when, what the agent does, what the guest is told and the workflow it runs as"></td>
    <td><img src="jury-technical-documentation/images/admin-workflow-canvas.jpg" alt="The workflow No heating or hot water on its canvas: the trigger, a branch on whether the reset was tried, a step that walks the guest through it, waits, a repair job for a heating technician, and the builder chat on the right"></td>
  </tr>
  <tr>
    <td><b>Playbook.</b> The rules the agent follows, in words people can read. A learned rule waits here for <i>Approve</i> or <i>Reject</i>; the one in the picture comes with the demo data.</td>
    <td><b>Workflows.</b> The steps of a case as a graph: branch, ask, wait, act. A builder chat changes the canvas, versions can be rolled back, and <i>Try it</i> plays a draft against S01 or S02 in a sandbox that is rolled back. This is the workflow that asked Daniel about the reset.</td>
  </tr>
  <tr>
    <td colspan="2"><img src="brain-ontology.gif" alt="A 15 second recording of the Playbook brain and its ontology: 247 entries organized into six extruded 3D obsidian sectors around the central Helios core with drag-to-orbit navigation, crimson conflict links and Needs checking beside it, selecting Lindenhof Loft 31 to fire 3D beams to its linked records and open its Place AI brief, Ask the AI Brain illuminating 14 connected nodes in 3D, a fullscreen 3D overview, then the Ontology tab blueprint of six building blocks and their link rules" width="100%"></td>
  </tr>
  <tr>
    <td colspan="2"><b>The brain and its ontology.</b> What Arbio knows about each place, organized into six extruded 3D sectors around the central Helios core (<i>Places</i>, <i>Knowledge</i>, <i>People</i>, <i>Topics</i>, <i>Equipment</i>, <i>Rules</i>) with drag-to-orbit navigation. Picking a place fires 3D beams to its linked records and opens the <i>AI brief</i> the agent reads before deciding; <i>Ask Brain</i> queries company knowledge and illuminates matching sources in 3D; crimson links mark conflicts listed under <i>Needs checking</i> (here, a double booking and two key box codes for one studio). The <i>Ontology</i> tab is the blueprint every record fits: 6 building blocks, 21 types and 15 link rules. Two links are never written by hand, <i>is newer than</i> and <i>disagrees with</i>: the brain works them out, so a conflict shows before a guest gets the wrong code.</td>
  </tr>
  <tr>
    <td><img src="jury-technical-documentation/images/admin-agent-live.jpg" alt="One case in Agents, Anna Zielińska's heating case: what the agent did, step by step (openCase, followWorkflow, the Playbook brain entries it read, openJob, reply), why it is doing it, the limits used on this stay, the workflow's steps, and the buttons Pause, Undo cancel J-5205 and Stop, I take over"></td>
    <td><b>One case in Agents.</b> The case as the agent works it: each tool call with its result, the Playbook brain entries it read, why it does what it does, the limits it has used on this stay. <i>Undo</i> cancels the last job it opened while that job is still open; a sent message cannot be unsent. <i>Stop, I take over</i> hands the case to the colleague. On the case page, the <i>Agent live</i> tab shows the same steps with each brain entry as a link into the brain.<br><br><b>Resolve case.</b> A colleague can close a case the guest no longer needs, for example after a phone call. A reason is required, it goes on the timeline, and the guest sees that the request is closed.</td>
  </tr>
</table>

### For the teams

The management app for Property Management in the field is shown [above](#one-evening-start-to-finish): **My jobs**, the **Team board**, **Decisions** (pick an option, with cost and the owner's consent) and the **Job tracker** with its report.

### More desks, same case

The same events reach the people behind the problem. **Live assist** for a colleague on a call with the guest, and the **night phone** with its morning handover. **Central Ops** for a hotel, another flat or money back, and double bookings before anyone arrives. **FinOps** and **Guest Experience** for payments, refunds and compensation within written limits. **Owners** for written consent to a costly repair, and the **building management** for the German emergency email, answered through a form without a login. The agent also stands in for the desk at night: it emails partners, books technicians, gives the wifi, holds a garage space and sends its payment link.

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/central-ops-calendar.jpg" alt="Central Ops' calendar: every flat as a row and the days of the week as columns, a double booking at Kanalblick Work and Stay marked in red, and the card Find replacement for Mei Tanaka and Robert Kline"></td>
    <td width="50%"><img src="jury-technical-documentation/images/finops-desk.jpg" alt="The FinOps desk: Not charged yet, ten guests with their flat, what is open and when they arrive, each with a Mark charged button; tabs for Payments, Refunds, Deposits and Invoices, and the line 11 money things to close"></td>
  </tr>
  <tr>
    <td><b>Central Ops.</b> The calendar finds the double booking before anyone arrives and offers one replacement at a time.</td>
    <td><b>FinOps.</b> Payments, refunds, deposit claims and invoices, each closed with one click.</td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/owner-app.jpg" alt="The owner app on a phone: Guten Abend, Frau Weiß, the two jobs in her flats for her information, occupancy 74 percent across four flats, four repairs within budget, and her contact at Property Management"></td>
    <td width="50%"><img src="jury-technical-documentation/images/admin-phone.jpg" alt="The admin dashboard on a phone: Urgent now with the heating case in Lindenhof Loft 31, Take over and a drafted reply, then Needs you today, and tabs for Overview, Needs you, Chats, Calls and Menu"></td>
  </tr>
  <tr>
    <td><b>The owner</b> is greeted in German, sees the work in her flats and gives written consent from the same app.</td>
    <td><b>The admin dashboard on a phone</b>: tabs, a menu sheet, one pane at a time.</td>
  </tr>
</table>


## How it works

Every change to a case, from any source, is one event into one module.

```mermaid
flowchart LR
    guest["Guest app<br/>chat, and voice through Gradium"] --> cw
    admin["Admin dashboard<br/>take over, send a draft, hand to a team"] --> cw
    mgmt["Management app<br/>take, decide, report, check"] --> cw
    world["Locks, partners, timers<br/>device.reported, time.passed"] --> cw
    cw{{"casework.handle(event)"}} <-->|"context in,<br/>tool calls out"| model["Gemini<br/>or the scripted fallback"]
    cw --> tools["Tools<br/>each checks its rules in code"]
    tools -.-> tavily["Tavily<br/>web lookups"]
    tools --> pg[("Postgres<br/>cases, jobs, messages, events")]
    pg -.->|"after commit"| vonage["Vonage<br/>SMS to the colleague on call"]
    pg -.->|"every row"| ch["ClickHouse<br/>event log"]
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
- **Voice is the same path.** A spoken turn is a `guest.said` event with the channel `voice`, into the same `casework.handle`, decided by the Voice agent with its own switch.
- **Everything is internal or guest-visible.** Guests only ever read guest-visible rows.

### The agent's tools

The model never writes to the database. It proposes tool calls, and each of its 27 tools checks its own rules in code: a door opens only for the signed-in guest, during the stay, at most twice; a late check-out or extra nights are booked only after an offer the guest accepted with the same time and price; a web lookup leaves with names, codes and phone numbers removed. **[All 27 tools and what each one enforces →](jury-technical-documentation/ai-agent.md#11-the-agents-27-tools)**

### The agents and their workflows

There is one agent model, and four agents named for what wakes them. Each can be switched off on its own in **Agent control**, and each tool can be set to *on*, *ask* (held for a person) or *off*, with a limit per stay: `reply` and `handToPerson` cannot be switched off, and `handToPerson`, `followWorkflow` and `webLookup` cannot ask. Whatever wakes an agent goes through the same `casework.handle`, so a switched-off agent or a paused case means the case goes to a person, never to silence.

```mermaid
flowchart TD
    chat["Guest writes<br/>guest.said, chat"] --> ga["Guest agent"]
    voice["Guest talks<br/>guest.said, voice"] --> va["Voice agent"]
    world["Job update, lock or<br/>partner report"] --> ta["Ticket agent"]
    timer["A workflow's wait<br/>runs out"] --> wr["Workflow runner"]
    world -.->|"a running workflow<br/>waits for it"| wr
    ga & va & ta & wr --> control{"Agent control<br/>agent on? case paused?<br/>tool on, ask or off?"}
    control -- "off or paused" --> person(["Needs you:<br/>a person takes it"])
    control -- "a guest's new case<br/>fits a live workflow" --> wf["followWorkflow:<br/>the workflow's steps decide"]
    control -- "otherwise" --> tools["27 tools, each<br/>checks its own rules"]
    wf --> tools
    tools --> holder{"Who holds the<br/>conversation?"}
    holder -- "the agent" --> reply(["Reply to the guest"])
    holder -- "a colleague" --> copilot(["Draft and suggestions<br/>for the colleague"])
```

**How hard it thinks.** Every workflow has an agent level and a time budget per decision, and a step the model works can have its own level: *Fast*, *Balanced* or *Careful*. Picking a level on the canvas sets the budget to 10, 30 or 90 seconds, and it can be changed. A colleague can also set a level for one case: at *Careful* the agent's replies to that guest wait for a person. The server maps each level to how much Gemini thinks (minimal, low, high) and, when `GEMINI_MODEL_FAST` or `GEMINI_MODEL_CAREFUL` is set, to a model of its own ([gemini.ts](src/server/agent/internal/gemini.ts), [catalog.ts](src/domain/workflows/internal/catalog.ts), [agents](src/domain/agents/index.ts)).

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/agent-switches.jpg" alt="The Switches panel beside the agents circuit: Pause all, a switch each for the Guest agent, Voice agent, Ticket agent and Workflow runner, and for every tool On, Ask or Off with a limit per stay; reply has no Off, so no guest is left without an answer"></td>
    <td width="50%"><img src="jury-technical-documentation/images/workflow-agent-step.jpg" alt="The workflow No heating or hot water on its canvas with the step Repair job for a heating technician selected: an Agent decides step, its goal, the tools it may use ticked, openJob, offerDecision and reply, out of the 23 a step may use, and its outcomes"></td>
  </tr>
  <tr>
    <td><b>Agent control.</b> The <i>Switches</i> panel beside the circuit: every agent and every tool, switched live. <code>reply</code> and <code>handToPerson</code> cannot be switched off, so a guest is never left without an answer.</td>
    <td><b>An agent step.</b> Inside a workflow, the model gets a goal and only the tools ticked for that step: here a repair job, the technician's offers and a reply. Lower in the panel the step is set to <i>Careful</i>, above the workflow's <i>Balanced</i>.</td>
  </tr>
</table>

#### What a workflow is made of

A workflow is what Guest Communication writes so the agent knows what to do in a kind of case ([src/domain/workflows](src/domain/workflows/index.ts)). The Playbook starts with 17 active rules, one learned rule waiting for approval, and 16 live workflows, one per process in Arbio's *How we work* plus the situations it does not cover, from late check-out to a whole-building emergency ([seed_playbook.sql](supabase/seed_playbook.sql)).

| Part | What it holds |
|---|---|
| **Trigger** | A guest's message, with a topic and a condition in words that the agent matches. The canvas also lists *Lock report*, *Job update*, *Partner reports* and *Timer*: a running workflow can wait for those, but only a guest's message starts one today |
| **Steps** | 15 kinds. Talk: *ask the guest*, *tell the guest*. Act: *check the lock*, *unlock the door*, *give the key box code*, *open a job*, *update a job*, *notify whoever is on call*, *send an email*, *book a technician*. Flow: *wait*, *branch on a condition*, *agent decides*. End: *hand to a person*, *resolve the case* |
| **Outcomes** | Every step ends *worked*, *failed* or *timed out*, and each outcome points to the next step. A graph with a step that leads nowhere does not publish |
| **Who acts** | A step that acts on the world *runs*, *runs, asks at night* or always *asks a person*. When it asks, the step does not run: the workflow stops and the case goes to *Needs you* with what was tried |
| **Level and limits** | An agent level and a time budget per decision; per event the runtime takes at most 30 steps and asks the model at most 8 times |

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

On the canvas each outcome is an arrow. A builder chat edits it from a sentence (*when a guest is locked out, try a remote unlock, then the key box*), and every edit is checked before it is saved.

**Its life.** A draft is edited and checked, then published; the live version is what new cases follow, and an older one can be rolled back while running cases keep theirs. *Try it* plays a draft against S01 or S02 in a transaction that is rolled back. A case the agent solved without any workflow becomes a drafted one, off until Guest Communication approves it.

### Project layout

```
src/domain/    pure logic shared by web and server, no I/O: events, cases, jobs, workflows, the Playbook brain
src/server/    Hono server: casework.handle, the agent, one folder per module, every secret key
src/web/       React app: the ui kit, live data, one folder of screens per app
supabase/      migrations, seeds and SQL tests (pgTAP)
e2e/           Playwright tests in a real browser: sign-in, the user scenarios, takeover
```

ESLint enforces the borders: `web/` never imports `server/`, `domain/` imports neither, and nothing reaches into another module's `internal/` folder. Every folder, one line each: **[architecture.md](jury-technical-documentation/architecture.md)**

## Why you can trust the agent

An agent that opens doors and changes bookings has to be safe by construction, not by prompt.

- **Rules live in code, not in the instructions.** Who may open which door and when, how late a check-out can be, when a stay can be extended: pure functions with table tests ([doors](src/server/doors/__tests__/rules.test.ts), [stay changes](src/server/stay-changes/__tests__/rules.test.ts)). The model cannot talk its way past them.
- **The model proposes, casework checks.** Arguments are parsed, unknown tools are refused, and every refusal on a case is written to its timeline (`runCalls` in [tools.ts](src/server/casework/internal/tools.ts), tested in [agent.test.ts](src/server/casework/__tests__/agent.test.ts)).
- **Consent before money.** A late check-out or extra nights are booked only when an earlier message offered exactly that time and price. An offer and an accept in the same decision book nothing ([stay-changes.test.ts](src/server/stay-changes/__tests__/stay-changes.test.ts)).
- **Nothing is locked while the model thinks.** The model runs between two transactions. The second one reads the case again, so a colleague who took over meanwhile gets a draft instead of the guest getting a reply.
- **Every event is handled once.** Events are recorded by sender and id. A retry gets the stored outcome and changes nothing; a retry that reaches the same server while the agent still thinks waits for that answer, so the model is asked once; a copy on another server may ask again, but only one is applied ([handle.ts](src/server/casework/internal/handle.ts), tested in [conversation.test.ts](src/server/casework/__tests__/conversation.test.ts)).
- **One guest cannot reach another.** About neighbours' cases the agent only sees the unit, a short title and the kind of work open, never their words. Row-level security is on all 37 tables, and the access rules are checked by SQL tests ([access.test.sql](supabase/tests/access.test.sql)).
- **It never goes silent.** If Gemini fails or takes longer than its time budget (30 seconds outside a workflow), a scripted agent answers; a workflow step that runs out of time ends as timed out and follows that arrow. While a case waits for a person, the agent keeps answering the guest, unless a colleague paused the agent, switched it off or set the case to *Careful*.
- **Guest sign-in is limited.** Each anonymous session has five tries in 15 minutes, counted in the server's memory, and a wrong code never says which field was wrong.
- **The Demo button skips the SMS code on purpose.** Seeded `@arbio.example` colleagues sign in with one click and the public demo password, so judges get in without a phone. The server refuses the skip for any other account and with `DEMO_SIGN_IN=off`; production runs `DEMO_SIGN_IN=off` and `STAFF_2FA=on` ([why, and the guards](jury-technical-documentation/data-and-security.md#demo-sign-in-no-sms-code-on-purpose)).
- **Can't sign in is not a back door.** The *Can't get in?* chat checks booking code and last name exactly like the form, under the same limit. Someone who does not check out goes to a person as an unverified contact and never gets door codes; why their sign-in failed is shown only to Guest Communication, so the chat never tells whether a booking code exists.
- **Nothing personal leaves for the web.** A lookup's query is scrubbed in code, and a web finding is never treated as a Playbook rule.
- **No key in the browser, no text to a stranger.** Voice uses single-use passes, so the Gradium key stays on the server. SMS reach real phones only with `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true`: the data pack's numbers are invented.


### Arbio's situations, replayed

Arbio's data pack comes with timed situations. Erio replays them as tests through the same `casework.handle` the app uses, and *Try it* on a workflow plays S01 and S02 in a sandbox that is rolled back.

| Situation | What Erio does | Proven by |
|---|---|---|
| **S01** The heating stops on a cold Saturday | Opens the repair with decision options (today with surcharge, or Monday), links a second guest in the building to one building job, hands over when asked, resolves when the repair is checked and the guest confirms | [s01.test.ts](src/server/casework/__tests__/s01.test.ts), [s01.test.sql](supabase/tests/s01.test.sql) |
| **S02** A late arrival at the studio | Battery job before arrival, remote unlock, backup key, night phone | [s02.test.ts](src/server/doors/__tests__/s02.test.ts) |
| **Late check-out and longer stays** (processes 1 and 3 in Arbio's *How we work*) | Settled by the agent against the calendar and the cleaning plan | [stay-changes.test.ts](src/server/stay-changes/__tests__/stay-changes.test.ts), [rules.test.ts](src/server/stay-changes/__tests__/rules.test.ts) |
| **Takeover** | A colleague takes a case from *Needs you*, edits the agent's draft and sends it | [admin-takeover.e2e.ts](e2e/admin-takeover.e2e.ts) |

## Does the Playbook brain help?

The Playbook brain is what Arbio knows about each place, organized into six 3D knowledge sectors around the Helios core that the agent reads before it decides: unit notes, past jobs, emails the owner forwarded, equipment status, team notes, rules and workflows. To see whether it changes anything, `npm run eval:brain` replays seven of Arbio's situations through the real casework with Gemini, three runs each, once with the brain's knowledge taken out of what the model is given and once with it. Each answer is checked for the fact that decides the situation: nine checks, because two situations have two.

<table>
  <tr>
    <td width="50%"><img src="jury-technical-documentation/images/admin-brain.jpg" alt="The Playbook brain in 3D: 247 entries organized into six extruded obsidian sectors (Places, Equipment, Knowledge, People and teams, Rules and workflows, Topics) around the central Helios core, with monochrome sector controls, crimson conflict links across Knowledge and Equipment, and the Needs checking drawer listing eight findings beside it"></td>
    <td width="50%"><img src="jury-technical-documentation/images/admin-brain-brief.jpg" alt="Lindenhof Loft 31 selected in the Playbook brain: golden 3D beams arc from the unit node to its linked equipment and knowledge records across the 3D decks, and the AI brief drawer shows 14 facts, 1 ops mailbox email (the Vaillant ecoTEC gas boiler replacement quote), the boiler F.28 reset note, past repair jobs, and the electric heater"></td>
  </tr>
  <tr>
    <td><b>Six 3D sectors around Helios.</b> All 247 entries grouped by sector with drag-to-orbit navigation, crimson conflict links and the eight <i>Needs checking</i> findings beside them.</td>
    <td><b>The <i>AI brief</i> for one flat.</b> Picking <i>Lindenhof Loft 31</i> illuminates every connected record across sectors in 3D and opens the exact brief the agent reads before it decides.</td>
  </tr>
</table>

<img src="brain-eval.svg" alt="Bar chart of the Playbook brain eval: nine checks over seven of Arbio's situations, three runs each. Without the brain 14 of the 27 check results pass, with it 27 of 27. Without it the agent never mentions the planned heating work in flat 21, the broken washing machine or the no-pets rule, and names the right router or the smoke detector fix once in three runs" width="100%">

Without the brain the agent gives a sensible answer that is wrong for this flat: it does not know the building's heating pump is being replaced today, that the washing machine is broken, or that the Lindenhof takes no pets. With it, every run gets the deciding fact. S01 is the control: the written rules already cover it, so both columns pass. S03 passes in both columns too: the agent did not tell the family to air the bathroom, with or without the brain.

The numbers are from [eval-report.json](jury-technical-documentation/eval-report.json), with a sample answer for each column; [scripts/eval-brain.ts](scripts/eval-brain.ts) holds the situations and the checks, and `npm run figures` draws the chart from the report. Every run happens in a transaction that is rolled back. Three runs per situation is a small sample: it shows the direction, not a rate.


## Built with

### Partner technologies

| Partner | What it does in Erio | Where | Proof |
|---|---|---|---|
| [Google DeepMind · Gemini](https://ai.google.dev/) | The agent, in the live core path: every guest message, job update, partner call and lock report is one Gemini decision. Also the builder chat that edits a workflow from a sentence, and the translation of drafts and calls | [src/server/agent/](src/server/agent/) | **In use.** [`/api/health`](https://menagerio.vercel.app/api/health) on the live app answers `agent: gemini:gemini-4-neon`. Without Gemini the scripted agent answers, and only with fixed sentences |
| [Gradium](https://gradium.ai/) | Voice: the guest talks to the agent and hears it answer. The browser opens Gradium's speech-to-text and text-to-speech sockets itself, each with a single-use pass from the server | [src/server/voice/](src/server/voice/), [src/web/voice/](src/web/voice/) | **In use.** `voice: gradium` in `/api/health`. Checked 28 Nov through `GET /api/voice-token`: text to speech gave the first audio after 360 ms, and speech to text returned the same sentence. Without it the guest app offers typing only |
| [Tavily](https://www.tavily.com/) | Web lookups as the agent's `webLookup` tool, for what Arbio's data does not say. The finding reaches the guest with its source | [src/server/lookup/](src/server/lookup/) | **In use.** `lookup: tavily` in `/api/health`. Ask the agent which pharmacy is on emergency duty: the reply ends with *Source:* and the page it came from, and the case's timeline keeps the query and three sources |
| [Vonage](https://www.vonage.com/) | SMS: when the office is closed (nights and weekends), an urgent job texts the colleague on call, and the night phone hears about a backup key. Queued inside casework's transaction, sent after the commit, with retries | [src/server/dispatch/](src/server/dispatch/), [src/server/second-factor/](src/server/second-factor/) | **In use.** `sms: vonage` and `secondFactor: vonage-verify` in `/api/health`. Checked 29 Nov: a guest reported no heating with an unwell person, the urgent job's text reached our phone. With `STAFF_2FA=on` colleagues type an SMS code after the password (Vonage Verify), enforced in the access token hook |
| [ClickHouse](https://clickhouse.com/) | The event log: every timeline event and message, and one query over it for three numbers (handled by the agent, first reply, time to fix) | [src/server/insights/](src/server/insights/) | **In use.** `insights: clickhouse` in `/api/health`, and `GET /api/insights/overview` answers `source: clickhouse`. Every row of a case is in the `menagerio_log` table (ReplacingMergeTree) seconds after it commits. The cards that showed the numbers were taken off the Overview in [#108](https://github.com/valvido/Menagerio/pull/108) |
| [Aikido](https://www.aikido.dev/) | Security scan of this repository | on GitHub, nothing in the code | Not counted as in use: no scan report is in this repository yet. What a scan looks for, checked by hand on 29 Nov: no key in any commit of any branch, `npm audit --omit=dev` finds 0 vulnerabilities |

Every partner sits behind its own seam with a fake adapter. Without a key the server runs the fake, and the tests always do, so nothing in this repo needs a key to run. A fake starts without an error, so "the app works" proves nothing: `GET /api/health` names the adapter the server built behind every seam (names only, never a key; it shows which adapter runs, not that the partner answered), and `npx tsx scripts/smoke-partners.ts` tries the real Tavily, ClickHouse and Vonage with the keys in `.env` and sends one SMS to `DEMO_SMS_TO`. More per partner, with the side challenge each one belongs to: [the hackathon partners](jury-technical-documentation/tech-stack.md#the-hackathon-partners).

**The model.** One request per decision with `@google/genai`: the context as JSON (the stay, the case, its jobs, the last 20 messages, the Playbook rules, what the Playbook brain knows about the place, the neighbours' open cases without their words), the tools as function declarations generated from their zod schemas, function calling forced, temperature 0.3. Thinking follows the agent level: minimal for *Fast*, low for *Balanced* (the default), high for *Careful*. A decision may take 30 seconds; a workflow step gets its workflow's time budget instead. The model is `gemini-4-neon` (Gemini 4), the default in [agent/index.ts](src/server/agent/index.ts); `GEMINI_MODEL` picks another. The screenshots and timings on this page were made with it. If the call fails or times out, the scripted agent answers instead. The instructions and the call are in [gemini.ts](src/server/agent/internal/gemini.ts). No key is in the repository: every key is read from `.env` on the server, which git ignores.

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


## Run your own copy (optional)

You don't need this to try Erio: it is already running at **[menagerio.vercel.app](https://menagerio.vercel.app)** (see [Start here](#start-here-try-it-in-one-minute)). This section is for developers who want their own copy.

About 15 minutes the first time, most of it the Supabase download.

**You need:** Node.js 24 or newer, Docker Desktop (running), the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started), and Arbio's data pack. The pack is not in git: put it in the repo root so that `data/data/units.json` exists.

```bash
git clone https://github.com/valvido/Menagerio.git
cd Menagerio
npm install

supabase start          # the first run downloads several GB of Docker images
npm run db:reset        # builds the seed from data/, applies migrations and seed

cp .env.example .env
supabase status -o env  # copy ANON_KEY → VITE_SUPABASE_ANON_KEY, SERVICE_ROLE_KEY → SUPABASE_SERVICE_ROLE_KEY

CLOCK_FIXED_AT=2026-11-28T19:30:00+01:00 npm run dev   # web on http://localhost:5173, server on :8787
```

The data pack is a snapshot of Saturday 28 November 2026, so the clock is held there. On the real clock the stays run out: Daniel's ends on 1 December, and after that his booking code no longer signs in. At 19:30 his check-in time has passed and his door code shows.

Add `GEMINI_API_KEY` (from [Google AI Studio](https://aistudio.google.com)) to `.env` for the real agent; it runs on `gemini-4-neon` unless `GEMINI_MODEL` says otherwise. Without a key the scripted agent runs, so everything still works end to end. Voice needs `GRADIUM_API_KEY`; without it the guest app offers typing.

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

Then, as the guest, tap **Late check-out**, or write that the door will not open, or ask for a person, and watch the admin dashboard in a private window or a second browser: two windows of one browser share the sign-in.

**Check it**

```bash
npm run typecheck && npm run lint
npm test                # 2113 unit tests, on a freshly reset database
npm run test:ui         # 83 render tests
npm run test:db         # 292 SQL assertions: row-level security and scenario S01
npx playwright install chromium   # once: the browser for the e2e tests
npm run test:e2e        # 14 browser tests, on their own ports, never on real partner services
```

The unit tests use the local database and roll back what they write. They expect the seed as `npm run db:reset` leaves it, so run them before you play with the app, or reset first. On GitHub, every pull request runs the types, lint, the tests that need no database, the render tests and the build ([checks.yml](.github/workflows/checks.yml)); the rest needs Arbio's data pack, which is not in git.


Every environment variable, every script, troubleshooting, database changes and the code conventions: [running.md](jury-technical-documentation/running.md). Deploying, and the background work on a schedule: [Deploying to Vercel](jury-technical-documentation/running.md#deploying-to-vercel). The server's routes: [api.md](jury-technical-documentation/api.md).

## Status

Honest, as of 29 November 2026.

| Built and tested | Not built yet |
|---|---|
| Sign-in for guests and staff, roles from Arbio's teams, and an SMS code after the password for colleagues (Vonage Verify, `STAFF_2FA=on`) | An Aikido scan report |
| *Can't get in?*: help without signing in, typed or spoken, verified or handed to a person, flagged for Guest Communication | Linking an unverified contact to a booking once verified |
| Guest app: Your stay, chat, voice, request status | A payment provider: extras are recorded as unpaid, and the parking payment link goes to the fake email outbox until FinOps marks it paid |
| The agent, with the 27 tools above and the scripted fallback | Email: the cleaning partner's notice and the payment link go to a fake outbox |
| Playbook rules, the Playbook brain, workflows with a canvas, versions and *Try it*, and workflows the agent drafts from resolved cases, approved by Guest Communication | Learned rules: the Playbook still approves or rejects them, but nothing writes a new one since the agent drafts workflows instead |
| Live assist on a call, the night phone, Conversations and the cases tracker | |
| Desks for Central Ops, FinOps and Guest Experience, the owner app, and building management's emergency email | |
| Admin dashboard: Overview with *Urgent now*, Needs you, takeover, drafts, hand to team, *Resolve case* with a reason, work by team, Agent live, on a desk or a phone | The event log's three numbers on a screen: the API answers them, the Overview no longer shows them |
| Management app: jobs, team board, decisions, tracker, report | |
| Another apartment when the guest's own cannot be used: a free flat, a hotel or the nights refunded, chosen by Central Ops (`findAnotherPlace`), and extra nights in another free flat (`extendStay`) | |
| Web lookups, urgent-job SMS, the event log, each behind a seam with a fake | |
| Simulated locks and timers for S01 and S02 | |
| The Vercel setup: web as static files, server as one Function, background work on a schedule, deployed by hand ([Deploying to Vercel](jury-technical-documentation/running.md#deploying-to-vercel)) |  |

Two things to know before relying on it. Three amounts are our assumptions, because Arbio's data names none: the price of a late check-out (one constant in [rules.ts](src/server/stay-changes/internal/rules.ts)), the hotel cap of 150 € a night ([moves](src/domain/moves/index.ts)) and the compensation limits ([compensation](src/domain/compensation/index.ts)). And the messages that tools write themselves are in English only, while the agent's own replies follow the guest's language.


## Team

Team **The PowerCouple**, at Big Berlin Hack:

| Who | What they built |
|---|---|
| **Valentina Vidović** · [valvido](https://github.com/valvido) | The architecture and most of the code: casework and its events, the agent's tools, agent control and Agent live, sign-in and *Can't get in?*, the guest app and the voice call with Gradium, the Tavily, Vonage and ClickHouse seams and their smoke script, doors and locks, timers, workflows and their runtime, live assist, the night phone, Conversations and the cases tracker, another flat or a hotel when a unit cannot be used, parking, the agent's emails, the desks for Central Ops, FinOps and Guest Experience, the owner app, building management, staff 2FA, the design system and screens, the 3D architectural rework of the Playbook brain, the Overview's *Urgent now* and the dashboard on a phone, the Demo sign-in, the Vercel and Supabase setup, and the review of the pull requests |
| **Jure Čerkez** · [jurecerkez-code](https://github.com/jurecerkez-code) | Late check-out and longer stays without a person, the agent that keeps answering while a case waits for a colleague, the Playbook brain (ontology, knowledge graph, the brief the agent reads) and its views, double-booking alerts, the brain eval, the brain's citations on the case and in Agent live, *Resolve case* with a reason, the voice orb and press-to-speak, the check that every partner runs for real (the adapter names in `/api/health`, the live runs in [Built with](#built-with)), this README, its docs check and the Checks workflow, and the submission |

Both worked with Claude Code throughout: the plan, the code and the tests were written with it, each package as its own pull request. The interactive visualizations, such as the 3D Playbook brain and the Agents circuit, were built with Gemini 4 Neon, which we found very strong at that kind of interactive, animated work. The work was very agentic, but steered and checked: seven skills we wrote in [.claude/skills/](.claude/skills/) make every agent design, test, review and document the same way, GitHub runs the checks on every pull request, and we reviewed, ran and improved each change by hand: [how-we-built-it.md](jury-technical-documentation/how-we-built-it.md). The [pull requests](https://github.com/valvido/Menagerio/pulls?q=is%3Apr+is%3Amerged) and `git shortlog -sn --no-merges HEAD` show who did what; each of us commits under two names (valvido and Valentina, Jure Čerkez and jurecerkez-code).

### How it was built

Between Saturday 12:28 and Sunday morning, as one pull request per package, each on its own branch with its own tests. The agent answered its first guest message end to end at 16:02; all three layers of the brief were on screen by 17:03. **[The timeline, from `git log` →](jury-technical-documentation/how-we-built-it.md#the-build-hour-by-hour)**


## License and credits

The code is [MIT licensed](LICENSE).

- **Arbio** set the challenge and wrote the data pack. The pack is not part of this repository, and everything in it is invented: the apartments, guests, colleagues, codes and messages do not exist. Arbio's name and brand belong to Arbio, and are used here only for the hackathon.
- **Big Berlin Hack** and its partners: Google Gemini, Gradium, Vonage, Tavily, ClickHouse and Aikido.
- **Design**: the *Arbio Ops* design system in [design/](design/), with Inter, Inter Tight and Geist Mono.
- **Logos** in the header image: from [Simple Icons](https://simpleicons.org/) and [LobeHub Icons](https://lobehub.com/icons), Gradium's monogram from [gradium.ai](https://gradium.ai/), and the ring of stars of [{Tech: Europe}](https://techeurope.io/), who run Big Berlin Hack, from their site. Arbio's wordmark is from [arbio.com](https://arbio.com/) and marks the track, not the author. Google Gemini, Gradium, Tavily, Vonage, ClickHouse, Supabase, React, Vite, Hono, TypeScript, Vercel and Claude are trademarks of their owners, shown here only to say what Erio runs on.
- The lock screen in the header image is a real screenshot of Jure's phone at 01:02 on 29 November: the SMS on it is the one Erio sent through Vonage for job J-5205. Two unrelated notifications were removed; the SMS was not changed.
- Every screenshot on this page is the running app, on the data pack. Nothing is mocked up. The evening's pictures come from the run above. The others were recorded on 29 November from the app in this repository with the partners on their fakes (a screen shows what is in the database; no partner is called to draw it).
- The eval chart is drawn by [scripts/make-figures.ts](scripts/make-figures.ts) from [eval-report.json](jury-technical-documentation/eval-report.json); its two colours were checked for colour-blind separation and contrast on the dark surface.
