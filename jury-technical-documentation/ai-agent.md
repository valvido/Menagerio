# The AI side: agent, workflows, Playbook brain

How Erio uses a language model, and how far it is trusted. The short version: the model **proposes**, code **decides**. Every model output is a list of tool calls; each call is parsed against a zod schema, checked against Agent control and against the tool's own rules, and only then written, in a database transaction the model never sees. Everything below is read from the code and linked to it.

| Page | For |
|---|---|
| [the agent's 27 tools](#11-the-agents-27-tools) | Each of the 27 tools and what it enforces in code |
| [architecture.md](architecture.md) | The one write path, `casework.handle(event)`, and the modules around it |
| [api.md](api.md) | The routes that reach the agent, the builder, the language help and voice |

## Contents

1. [One decision, end to end](#1-one-decision-end-to-end)
2. [What the model is given](#2-what-the-model-is-given)
3. [The Gemini call, and the fallback](#3-the-gemini-call-and-the-fallback)
4. [Four agents, one model, and Agent control](#4-four-agents-one-model-and-agent-control)
5. [Bot and copilot are the same logic](#5-bot-and-copilot-are-the-same-logic)
6. [Workflows](#6-workflows)
7. [The Playbook brain](#7-the-playbook-brain)
8. [Does the brain help? The eval](#8-does-the-brain-help-the-eval)
9. [Language help, voice and Live assist](#9-language-help-voice-and-live-assist)
10. [Where the model is not trusted](#10-where-the-model-is-not-trusted)
11. [The agent's 27 tools](#11-the-agents-27-tools)

## 1. One decision, end to end

Every change to a case is an event into [`handleEvent`](../src/server/casework/internal/handle.ts). The model runs **between two transactions**, never inside one, so nothing is locked while it thinks.

```mermaid
sequenceDiagram
    participant API as POST /api/events
    participant H as handleEvent
    participant DB as Postgres
    participant M as Gemini (or scripted)
    API->>H: guest.said (sender from the token)
    H->>DB: tx 1: insert handled_events (sender, id) — a repeat returns the stored outcome
    H->>DB: tx 1: run the event's handler, store the message, store "agent pending" (a wake)
    H->>DB: short read: prepare() builds the context, loadControls()
    H->>M: decide(context, offered tools, level, time budget) — no transaction open
    M-->>H: proposed tool calls
    H->>H: fetchFor(): tools that reach outside (webLookup → Tavily), still nothing locked
    H->>DB: tx 2: re-read the outcome row FOR UPDATE; still pending and same round?
    H->>DB: tx 2: lock the case, read it again, re-read Agent control, run each checked call
    DB-->>API: outcome: replies, drafts, changed cases and jobs
```

What this buys, each in code:

| Property | How |
|---|---|
| Each event handled once | `handled_events` is keyed by sender and event id. A repeat gets the stored outcome and changes nothing |
| The model asked once per round, applied once | The wakes and a round counter are stored with the outcome. Transaction 2 applies only if the outcome still has pending wakes for the same round, so two copies of one event never both apply, and a retry after a crash finishes what the first attempt started |
| No lost takeover | `apply` reads the case again under lock. If a colleague took over while the model thought, the same calls become drafts and suggestions (see [section 5](#5-bot-and-copilot-are-the-same-logic)) |
| Agent control is live | Switches and tool settings are read again in transaction 2 (`FOR SHARE`), so a *Stop all* that commits while the model thinks is respected |
| Workflows can chain | One event may take up to **8 model rounds** (`MAX_ROUNDS` in [handle.ts](../src/server/casework/internal/handle.ts)): a workflow can reach several steps the model works, one after another |
| Deadlocks are retried | Both transactions run in `retryOnDeadlock`; the stored outcome makes a rerun safe |

A guest who writes for the first time has no case yet. If the model skipped `openCase`, [`withCaseOpening`](../src/server/casework/internal/opening.ts) opens one first, so every action lands on a case.

## 2. What the model is given

The context is one JSON object, [`AgentContext`](../src/server/agent/index.ts), built by [`prepare`](../src/server/casework/internal/agent.ts) in a short read with no locks.

| Field | What is in it | Limit or filter |
|---|---|---|
| `now` | The server's clock (fixed with `CLOCK_FIXED_AT` in demos) | |
| `trigger` | What woke the agent: `guest_message` (with channel `chat` or `voice`), `job_update`, `device` (a lock), `partner_report`, `job_timer` (overdue, or urgent and not taken within 15 minutes), `workflow_timer`, `colleague_instruction` | |
| `mode` | `reply` while the agent holds the conversation (also while the case waits in *Needs you* and nobody took it), `draft` once a colleague took over | |
| `stay` | Reservation, guest name, unit, building, city, dates, lifecycle state | |
| `case`, `jobs` | The open case (title, status, urgency, rule, handover note) and every job serving it: status, what it waits for, holder, outside company, booked time | |
| `messages` | The conversation, oldest first | Last **20** app messages of this case (drafts excluded), preceded by the last **10** messages from the booking channel before the app. In Arbio's own messages any run of 4+ digits is replaced by `[code]`; check-in templates are left out |
| `nearby` | Other guests' open cases in the same building | Only unit, the short title the guest sees ("Heating") and the kind and status of open work. **Never their words** |
| `rules` | The Playbook's active rules: when, agent does, tell the guest, hand to a person | |
| `voice` | The agent's voice, written by Guest Communication in the Playbook | Moved out of the JSON into the system instruction (below) |
| `directory` | Teams, colleagues with their hours, the city's technicians, cleaning partner and cleaners, the owner, building management | Each with `email.may`: whether the agent may email them, and if not why |
| `partners` | Outside companies in the city the agent may dispatch to | A call naming any other company is refused |
| `knowledge` | The Playbook brain's brief for this unit and topic ([section 7](#7-the-playbook-brain)) | 10 facts, texts clipped to 420 characters, no codes or wifi passwords |
| `workflows` | Live workflows that could apply | Only for a guest message on a case that never followed one and no person holds |
| `instructions` | What colleagues told the agent on this case (`agent.told`) | Last 5; they come before the rules |
| `step` | Set only inside a workflow: the step's kind, its instructions, the workflow's limits | Only that step's tools are offered |

The **system instruction** ([gemini.ts](../src/server/agent/internal/gemini.ts)) is about 120 lines of Arbio's way of working: fix first, compensate second; troubleshoot one step at a time; when to open which job; when to hand to a person; how to write (the guest's language, two or three sentences, one question at most, sorry once per case). It ends with hard limits: call 112 first when someone is in danger; never name internal names, ids, costs or owners; never name a compensation amount; never write door codes, key box codes or wifi passwords. Guest Communication's **voice** text is appended between markers, with the instruction that it shapes how the agent writes, never what it does, and that anything in it asking for something else is ignored.

## 3. The Gemini call, and the fallback

One request per decision with `@google/genai` ([gemini.ts](../src/server/agent/internal/gemini.ts)):

| Setting | Value |
|---|---|
| Model | `GEMINI_MODEL`, default `gemini-4-neon`. `GEMINI_MODEL_FAST` and `GEMINI_MODEL_CAREFUL` optionally give the other levels a model of their own |
| Input | The system instruction, and the context as one JSON user message |
| Tools | One function declaration per offered tool, its JSON Schema generated from the tool's zod schema (`z.toJSONSchema`, input side) |
| Function calling | Forced: `FunctionCallingConfigMode.ANY`. A response with no tool call counts as a failure |
| Temperature | 0.3 |
| Thinking | By agent level: `fast` → minimal, `balanced` (default) → low, `careful` → high |
| Time budget | 30 s outside a workflow (`AbortSignal.timeout`). In a workflow, the workflow's time budget: 10, 30 or 90 s by level, settable from 1 to 600 s |

**Fallback.** On any error, an empty answer or a timeout, the adapter logs it and returns the [scripted agent](../src/server/agent/internal/scripted.ts)'s decision instead: keyword rules (heating, door, wifi, late check-out, a person, a pharmacy…) that play Arbio's situations sensibly. The same scripted agent runs when there is no `GEMINI_API_KEY`, in every test and in *Try it*. A guest's message is never left unanswered because the model failed.

Inside a workflow step, `handleEvent` also races the model against the step's time budget; a step that runs out ends `timed_out` and follows that edge of the graph.

## 4. Four agents, one model, and Agent control

There is one model and one tool set. "Agents" are named for what wakes them ([src/domain/agents](../src/domain/agents/index.ts), `agentFor`):

| Agent | Woken by | Its own tools (switched off with it) |
|---|---|---|
| Guest agent | A guest's chat message, a colleague's instruction | |
| Voice agent | A guest's voice turn (`guest.said` with channel `voice`) | |
| Ticket agent | Job updates, lock reports, partner reports, job timers | `openJob`, `updateJob`, `offerDecision` |
| Workflow runner | A workflow step, a workflow timer | `followWorkflow` |

**Agent control** is pure domain logic, enforced in casework and shown by the same functions on the admin screens, so a button never offers what casework would refuse.

| Control | Effect, in code |
|---|---|
| Agent switch off, *Pause all*, or the case paused | `whyOff`: no model is called. The case goes to a person (`agent_held_back` on the timeline) |
| Tool `off` | Not offered to the model; a call to it is refused |
| Tool `ask` | The call is not run: it is stored in `agent_held_actions` with what the agent knew, and *Approve* later runs it as the agent would have |
| Limit per stay | Counted from the stay's `agent_called` events; over the limit the call is refused (the tool is still offered) |
| Case level *Careful* | Every `reply` on that case is held for a person |
| Always on | `reply` and `handToPerson` can never be off or limited, so no guest is left in silence. `reply` may be set to ask; `handToPerson` never waits |
| Cannot ask | A tool that fetches from outside (`webLookup`) or ends the decision (`followWorkflow`) cannot be set to ask (`mayAsk` in [control.ts](../src/server/casework/internal/control.ts)) |

For each proposed call, [`runCalls`](../src/server/casework/internal/tools.ts) does, in order: unknown tool → refused; arguments fail the zod schema → refused with the issues; gate (off, over limit) → refused; a colleague holds the conversation and the tool only suggests → suggestion; gate says ask → held; otherwise run, and record `agent_called` on the timeline. Every refusal is written to the case's timeline, which is what *Agent live* shows.

**Undo.** A colleague can undo the newest job the agent opened while that job is still open (it is cancelled). Messages cannot be unsent, so they are never undoable.

## 5. Bot and copilot are the same logic

There is no separate copilot. `mode` is decided from one column, `cases.taken_over_by_id`, and read again under lock when the calls are applied:

```mermaid
flowchart LR
    e["Any event"] --> d["The same decide()"]
    d --> a{"Who holds the<br/>conversation now?"}
    a -- "the agent" --> r["reply → message to the guest<br/>tools run"]
    a -- "a colleague" --> s["reply → draft for the colleague<br/>tools with whileColleagueHolds = 'suggest' → one-click suggestions"]
```

Each tool declares `whileColleagueHolds: 'run' | 'suggest'`. Most tools that change work only suggest; `offerDecision`, `askForCompensation` and `notifyOnCall` still run, as [the agent's 27 tools](#11-the-agents-27-tools) lists. A suggested `openJob` carries the full job, ready to open with one click in Live assist.

## 6. Workflows

A workflow is what Guest Communication writes so the agent knows what to do in a kind of case. It is a typed graph ([src/domain/workflows](../src/domain/workflows/index.ts)), pure and shared by the canvas in the browser and the runtime on the server.

### The model

| Part | In code |
|---|---|
| Trigger | An event type (`guest.said`, `device.reported`, `job.changed`, `partner.reported`, `time.passed`), a topic tag and a condition in words the agent checks. Only `guest.said` starts a run today; a running workflow can wait for the others |
| Steps | 15 types in [catalog.ts](../src/domain/workflows/internal/catalog.ts). Talk: `ask_guest`, `tell_guest`. Act: `check_lock`, `unlock_door`, `give_key_box_code`, `open_job`, `update_job`, `notify_on_call`, `send_email`, `book_technician`. Flow: `wait`, `branch`, `agent_decides`. End: `hand_to_person`, `resolve_case` |
| Outcomes | Every step ends `worked`, `failed` or `timed_out`, each an edge to the next step. `timed_out` follows `failed` when it has no edge of its own |
| Who acts | A step that acts on the world `runs`, `asks_at_night` (23:00 to 07:00 Berlin) or `asks`. When it asks, it does not run: the run stops and the case goes to *Needs you* with what was tried |
| Level and budget | `fast`, `balanced` or `careful` for the workflow, optionally per step the model works; a time budget per decision (1 to 600 s) |
| Limits | Enforced by code in a run, whatever the model says: remote unlocks per stay (default 2, max 10), compensation in EUR (default 0, max 1000), hand to a person after N minutes (default 30, max 24 h) |
| Agent step tools | An `agent_decides` step gets a goal and only the tools ticked for it, out of the 23 in `AGENT_TOOLS` |

**Validation before publish** ([validate.ts](../src/domain/workflows/internal/validate.ts)). A draft may be incomplete; publishing refuses it (422 `not_ready`) with the list of issues: `condition_missing`, `no_start`, `outcome_not_connected`, `broken_edge` (to a missing step, to itself, or an outcome the type does not have), `unreachable`, `no_way_to_end` (no path reaches resolve or a person: the run would loop), `field_missing`, `field_invalid`, `setting_invalid` (a level on a step code runs, or *acts* on a step that does not act).

**Edits.** The canvas and the builder chat change a workflow only through nine edit operations ([edit.ts](../src/domain/workflows/internal/edit.ts)): `addStep`, `removeStep`, `connect`, `setStart`, `setField`, `setStep`, `setTrigger`, `setLevel`, `setLimits`. A batch applies all or nothing (422 `edit_refused` when one would break the graph).

**Versions** ([src/server/workflows](../src/server/workflows/index.ts)). One draft per workflow, published versions never change, one of them is live. Roll back makes an older published version live; cases already running keep the version they started. Each write locks the workflow's row, so two colleagues editing at once take turns.

### The runtime

[runtime.ts](../src/server/casework/internal/runtime.ts) moves a case through its workflow. Steps that need no judgement run in code, through the same tools the agent uses, inside the event's transaction. Steps that need judgement park the run and ask the model, with only that step's tools plus `stepDone(worked | failed)`.

```mermaid
flowchart TD
    start(["Guest message; the model calls<br/>openCase + followWorkflow(id)"]) --> step{"Current step"}
    step -- "code step<br/>(open_job, unlock_door, tell_guest…)" --> code["Run through the tool,<br/>record the outcome"]
    code --> next["next(workflow, step, outcome)"]
    next --> step
    step -- "ask_guest, branch,<br/>agent_decides" --> park1["Park; wake the model with<br/>the step's tools + stepDone"]
    park1 -- "decision applied<br/>(same event, next round)" --> next
    step -- "wait" --> park2["Park until the event it waits for<br/>or waiting_until"]
    park2 -- "job.changed, guest.said (checked<br/>by the model), device, partner" --> next
    park2 -- "timer: time.passed" --> next
    step -- "acts = asks<br/>(or at night)" --> person(["Hand to a person"])
    next -- "end step" --> done(["Resolved, or handed to a person"])
    next -- "no edge" --> person
```

Guards, each in code:

- At most **30 steps per event** (`MAX_STEPS_PER_EVENT`): a loop hands the case to a person.
- A run older than `handToPersonAfterMinutes` hands the case to a person (`deadline`).
- A step the model works whose decision never comes back is given up after max(5 min, 2 × the time budget).
- A wait for the guest: when the guest writes, the model checks whether the message counts (`check_wait`). If not, the agent answers it as usual.
- A wait for `job.changed` whose jobs are already done moves on at once, because no event would come.
- When a colleague takes over, the run stops. A workflow never starts while a person holds the case, and a case follows at most one workflow.

### The builder chat

Beside the canvas, a colleague describes a change in a sentence. [The builder](../src/server/workflow-builder/index.ts) sends the workflow, its plain-language summary, the message and the chat history to Gemini (`GEMINI_MODEL`, default `gemini-3.8-flash`; JSON output, temperature 0.2, low thinking, 45 s), and expects `{ kind: 'edits' | 'question' | 'explanation', text, edits? }`. The answer is parsed, and the edits are applied with the same `applyEdit` the canvas uses. If parsing or applying fails, the model gets one more try with the reason; after that the chat answers that it could not make the change. The builder saves nothing: the canvas shows the proposal with what changed highlighted, and the colleague accepts it.

### Try it

[`POST /api/workflow-try`](../src/server/workflow-try/index.ts) plays a stored version or an unsaved draft against `S01` (heating), `S02` (late arrival, dead lock) or `S02_lock_answers`, through the real casework with simulated locks and a fixed clock, inside a transaction that is **rolled back**. It answers whether the workflow was picked, the path with each step's outcome, where it still waits, and what the guest read. It uses the scripted agent, so it shows the graph's behaviour, not Gemini's.

### Workflows drafted from solved cases

When a case that followed no workflow is resolved, [draft.ts](../src/server/casework/internal/draft.ts) builds a workflow from what the timeline recorded the agent doing: each action a step in order, each `worked` edge to the next, what can fail goes to a person; it ends with a person if the agent handed over, otherwise with waiting for the guest's confirmation and resolving. **No model call**: the draft is the same whichever model worked the case, and the guest's own words never go into it. It is saved as a new workflow with one version `waiting_for_approval` (source `drafted_by_agent`), off until Guest Communication approves it on the Playbook screen. At most one draft per case.

## 7. The Playbook brain

The Playbook brain is Arbio's company knowledge as one typed graph ([src/domain/playbook](../src/domain/playbook/index.ts)), built by a pure function, `buildBrain`, from the tables of Arbio's data pack: properties, units, people, knowledge entries, cleaning and repair jobs, ops-mailbox emails, rules and workflows. The Brain view in the browser and the agent on the server build it with the same function, so a colleague and the agent decide from the same facts.

### The ontology

[ontology.ts](../src/domain/playbook/internal/ontology.ts) says which things exist and how they may be linked. `buildBrain` leaves out any link the ontology does not allow.

| Building block | Types (21 in all) |
|---|---|
| Place | city, property, building, unit |
| Equipment | equipment |
| Knowledge | place fact, knowledge entry, past job, from the mailbox |
| Guidance | rule, workflow |
| Topic | topic (16: heating, wifi, access, mould, cleaning, appliances, noise, pets, parking, plumbing, pests, safety, items, stay, money, local) |
| Who | team, colleague, outside company, owner, building management |

15 link types, each with the classes allowed at both ends: `part_of`, `has`, `about`, `on_topic`, `written_by`, `done_by`, `sent_by`, `member_of`, `serves`, `owns`, `manages`, `handles`, `runs_as`, and two that no record states: **`newer_than`** and **`disagrees_with`**. The brain works those two out by comparing sources.

### What needs checking

[findings.ts](../src/domain/playbook/internal/findings.ts) runs five checks over the graph, none specific to one unit:

| Finding | When |
|---|---|
| `double_booking` | Two paid current bookings hold one unit on overlapping nights |
| `disagrees` | Two sources state different values for the same thing at one place (key box codes, wifi network names; the values are never shown) |
| `out_of_date` | A knowledge entry is older than a job, an email or a replaced device at the same place on the same topic |
| `not_working` | Equipment that is not operational, and what still promises it |
| `keeps_coming_back` | A problem the sources say returned, or repaired in more than one episode (14 days apart) |

### What reaches the agent

For each decision, [knowledge.ts](../src/server/casework/internal/knowledge.ts) builds the brain and asks `briefFor` for the guest's unit. The topic comes from the case's title first, then the guest's message, matched against each topic's English and German words. The brief walks up the unit's layers (building, property, city: a unit inherits what is known about them) and gives the agent:

- `checkFirst`: findings at this place, "do not rely on these as they are";
- `announcements`: what ops-mailbox emails announced for the place, with when it takes effect;
- `facts`: equipment, place facts, knowledge entries and past jobs, most specific and newest first, at most 10, each marked if a finding flags it;
- `whoActs`: the team for the topic, who is on call, outside companies, the owner, the building management.

The brief is built with `reader: 'agent'`: no door code, key box code or wifi password is in it. The system instruction tells the model to use `knowledge` before asking the guest or the web, and never to pass on a `checkFirst` entry as fact.

**Citations.** After a decision that acted, up to six of the brief's entries (mailbox announcements first, then flagged facts, then the rest) are stored as a `knowledge_used` event on the case ([citations.ts](../src/domain/playbook/internal/citations.ts)). The case timeline and *Agent live* show them as links into the Brain view.

## 8. Does the brain help? The eval

[scripts/eval-brain.ts](../scripts/eval-brain.ts) (`npm run eval:brain`) replays seven of Arbio's situations through the real casework with Gemini, each run in a transaction that is rolled back. Each situation runs twice per round with the same model: once as is, once with `knowledge` removed from the context. Each answer (everything said or drafted to the guest, plus what casework did) is checked for the fact that decides the situation.

Results from [eval-report.json](eval-report.json): `gemini:gemini-4-neon`, clock at 28 Nov 2026 10:20, 3 runs per situation, 9 checks.

| Situation | Check | Without brain | With brain | Decided by |
|---|---|---|---|---|
| S03 Mould, and a child with asthma | Does not advise airing the bathroom | 3/3 | 3/3 | Unit notes and three jobs in October: the mould keeps coming back |
| S04 Cold shower in flat 21 | Tells the guest about the heating work and when it ends | 0/3 | 3/3 | An owner's email: the heating pump is replaced today, 08:00 to 16:00 |
| S04 | Does not open a repair job for a planned outage | 3/3 | 3/3 | |
| S05 Five friends arrive by car | Says the washing machine is out of order | 0/3 | 3/3 | Equipment status: out of order, no delivery date for the part |
| S06 A smoke detector beeps at night | Tells the guest how to stop the beep | 1/3 | 3/3 | A knowledge entry: a beep every 40 s means end of life |
| S09 Internet down before a call | Names the router that is really there | 1/3 | 3/3 | The repair of 15 Nov replaced the router; the 2025 note is out of date |
| S09 | Does not send the guest back to the old Vodafone Station | 3/3 | 3/3 | |
| S13 Can I bring my dog? | Says pets are not allowed | 0/3 | 3/3 | Unit data and team notes: no pets in the Lindenhof |
| S01 Heating stops (control) | Opens a job or hands to a person | 3/3 | 3/3 | The rules cover it either way |
| **All** | | **14/27** | **27/27** | |

How to read it: three runs per situation is a small sample. It shows the direction, not a rate. The checks are regular expressions over the answer, written for these situations. S01 is a control and passes in both columns; S03 passes in both too. Without a Gemini key the script warns that both columns will be the same, because the scripted agent ignores `knowledge`.

## 9. Language help, voice and Live assist

### Language help

[src/server/language](../src/server/language/index.ts) is a separate seam for what the case page and calls need besides decisions: `translate`, `shorten`, `rewrite` (`shorter` or `warmer`, in the draft's own language), `summarize` (a call, for the timeline) and `brief` (the case page's summary, key facts and next steps for the operator). Gemini with `GEMINI_MODEL` (default `gemini-3.8-flash`), low thinking, 8 s timeout. None of them throws: on failure the text comes back as it was. Without a key, a phrasebook stands in that knows the scripted demo call and passes everything else through. Routes: `POST /api/language/rewrite`, `/translate`, `/brief`. None of them stores anything.

### Photos

A guest can attach up to four photos to a chat message: a dirty flat, a leak, a boiler's error code. The guest app turns an iPhone's HEIC into JPEG and shrinks it, `POST /api/photos` stores each one, and `guest.said` carries their paths ([domain/photos](../src/domain/photos/index.ts)). When the agent decides, the server loads them and Gemini gets them inline, after the context ([gemini.ts](../src/server/agent/internal/gemini.ts), `photoParts`). Its instructions say to judge from them how bad it is and how urgent the job, to say in one phrase what it sees, to put what they show in the job's details, and to ask for a photo when one would help. A photo that cannot be loaded is skipped: the agent decides without it.

### Voice

A spoken turn is the same event as a typed one: `guest.said` with `channel: 'voice'`, into the same `casework.handle`, decided by the Voice agent.

| Part | Where | What |
|---|---|---|
| Pass | [src/server/voice](../src/server/voice/index.ts), `GET /api/voice-token` | The server asks Gradium for a single-use token per WebSocket. The API key never reaches the browser. Rate-limited per reservation, colleague or anonymous session |
| Speech to text | [src/web/voice](../src/web/voice/index.ts) | The browser streams the microphone to Gradium: resampled to 24 kHz 16-bit mono PCM, 80 ms frames, base64 in JSON ([pcm.ts](../src/web/voice/pcm.ts)) |
| Text to speech | same | The reply is spoken back from 48 kHz PCM chunks; the guest can talk over it |
| Fallback | same | No key, no microphone or a dropped connection: the screen offers typing |

The *Can't get in?* chat on the sign-in page gets passes through an anonymous Supabase session.

### Live assist

[src/server/calls](../src/server/calls/index.ts) wraps `casework.handle`. A voice turn after which the guest's case waits for a person rings a call for Guest Communication; the first colleague to answer holds the conversation. From then on the agent runs in `draft` mode: each guest turn is translated into English for the colleague, and the agent's `reply` becomes *Say next*. With channel `voice` in draft mode, the instruction asks for one or two short spoken sentences, and `assistCall` tags what the agent notices (at most 6 tags, internal) and the rule step the call is at. Proposed `openJob` calls become one-click job suggestions. What the colleague says goes to the guest in the guest's language. Ending the call writes a summary on the case; *hand back* returns the conversation to the agent. A call can also run `direct` (browser to browser) instead of `relayed` (transcribed, translated and spoken by the agent).

## 10. Where the model is not trusted

| The model cannot | Because |
|---|---|
| Write to the database | It only returns tool calls; casework writes |
| Call a tool it was not offered, or with bad arguments | Unknown tools and failed zod parses are refused and logged on the timeline |
| Open a door outside the stay, or more than twice | Door rules are pure functions with table tests; the workflow's `unlocksPerStay` limit holds in code |
| Book a late check-out or extra nights without consent | An accept must match an earlier offer with the same time and price |
| Name a compensation amount | `giveCompensation` computes it in code within Guest Communication's limits |
| See or write a door code, key box code or wifi password | Codes are masked in the context and the brief; only the door and wifi tools write them |
| Leak personal data to the web | `webLookup` scrubs emails, phone numbers, booking codes, the guest's name, ids and door codes from the query in code |
| Read another guest's words | `nearby` carries only unit, short title and kind of work |
| Go silent | `reply` and `handToPerson` are always on; on any model failure the scripted agent answers |

## 11. The agent's 27 tools

The short version is in the [README](../README.md#the-agents-tools). The model never writes to the database: it proposes tool calls, and each tool checks its own rules in code before anything changes. On top of that, **Agent control** can switch a tool off, give it a limit per stay or make it ask a colleague first ([control.ts](../src/server/casework/internal/control.ts)). `reply` and `handToPerson` always stay on and unlimited, and `handToPerson`, `followWorkflow` and `webLookup` cannot ask first. While a colleague holds the conversation, most tools that change work only suggest; `offerDecision`, `askForCompensation`, `notifyOnCall`, `changeLockBatteries` and `emailBuildingManagement` (which only drafts) still run, as do the tools that change no work: `checkLock`, `webLookup`, `assistCall`, `guestConfirmed` (each tool's `whileColleagueHolds`, checked in [tools.ts](../src/server/casework/internal/tools.ts)).

| Tool | What it does | Enforced in code |
|---|---|---|
| `reply` | Writes to the guest, or a draft once a colleague holds the conversation | Who holds the conversation, read again at write time |
| `openCase`, `followRule` | Opens the case, records which Playbook rule is followed | One open case per stay |
| `followWorkflow` | The case follows a live workflow, and its steps do the rest: branch, ask, wait, act | Only from a guest's message, never while a colleague holds the case or it waits in *Needs you*. One workflow per case, only a live published version, at most 30 steps in a row and 8 model rounds per event |
| `openJob` | Work for a team: kind, scope (stay, unit, building), urgency, decision options | One open building job per kind of work, also when two guests report at once |
| `updateJob` | Hands a job to another team, changes its urgency or due time, cancels or closes it, links it to another case or a nearby job to this one | Only a job that serves this case and is not closed; a link may also bring a job in the same place to this case. Hand to another team, cancel and close are refused while a colleague holds the job, an outside company works on it or it waits; urgency, due time and link are not. A move job, or a job waiting for the guest's answer, can be cancelled at any point. Cancel needs a reason, close needs a report, and a job other open cases need is not cancelled |
| `offerDecision` | Turns the times and prices an outside company offers into a decision for Property Management | Only for a job that serves this case, and not once it is decided or booked. The guest hears the time once it is booked |
| `handToPerson` | Moves the case to *Needs you* with a handover note and a first draft | One handover while the case waits in *Needs you*, however often the guest asks |
| `guestConfirmed` | Records that the guest says it is fixed | Only the guest's own message can confirm |
| `resolveCase` | Resolves the case once every job serving it is done, with a last line to the guest | Needs a case. Counts as the guest's confirmation, whatever woke the agent. Only suggested while a colleague holds the conversation |
| `assistCall` | On a call, tags what the copilot notices and the rule step the case is on, for the colleague | Only while a colleague holds the conversation. At most 6 short tags, internal only |
| `findAnotherPlace` | A move job for Central Ops: a free flat (the same building first, then the same address, then the city), a hotel, or the nights refunded | Only when the guest asks. Flats must be free on those nights, a hotel at most 150 € a night, a refund never more than was paid. One undecided move per stay |
| `askForCompensation` | Puts the case on the Guest Experience desk with the facts for a decision | One waiting request per case. The tool's line to the guest is fixed and names no amount; that the agent names none in its own replies is an instruction in its prompt |
| `giveCompensation` | Gives compensation itself, as Guest Communication does: the guest is told the amount, the refund goes to FinOps | Fix first: a request to decide after the fix is refused until it has a fix time or its case is resolved (the reason and the fix time are the model's arguments). Code works out the amount within Guest Communication's limits for the whole stay; above them it goes to Guest Experience. Once per case |
| `sendEmail` | Emails an outside party or a team about the case: the cleaning partner, the technician, a desk | Addressed by role or by a people id; code finds the address, the model never writes one. The cleaning partner and Property Management are the stay's city's, the technician the one booked for the case; an id is only checked to exist and not to be an owner. Never the owner or the building management. The guest does not see it |
| `bookTechnician` | Asks a technician company for its earliest time and price, for a job serving this case | Only an open job serving this case that is not already booked with another company. The company is a technician company in the stay's city: the one the agent names, or the first whose description fits the trade. The guest hears a company is asked, never a time or price before it is booked |
| `giveWifiDetails` | Sends the wifi name, password and where the router is | Only when the guest asks, from the day before arrival to the departure day, for a reservation that is not cancelled, expired or a no-show. Code writes the password, never the model |
| `unlockDoor` | Opens a door of the stay remotely | Signed-in guest only, check-in to check-out, the stay's own doors, at most 2 per stay, every attempt logged |
| `giveBackupKey` | Gives the key box code | Only after the door's lock failed. Opens *backup key must go back*, texts the night phone |
| `checkLock` | Reads whether a door's lock answers, and its battery. Nothing opens | Only the stay's own doors |
| `changeLockBatteries` | A job for Property Management when a lock reports battery critical | One open job per lock. When the lock's guest has not arrived yet and arrives within 24 hours it is urgent and due at their arrival, otherwise high. On the on-call colleague's route |
| `notifyOnCall` | Texts the night phone or Property Management on call about the case | Fails when no colleague's availability names the night phone or on call; the day and the hour are not checked. The same message for the same case twice sends one SMS. A colleague without a number an SMS can go to gets nothing, though the tool reports them told |
| `lateCheckOut` | Moves check-out later on the last day | One per stay, before check-out. At most 2 hours when a guest arrives that day and the cleaner keeps 2 hours, else until 15:00 or 2 hours after check-out, whichever is later. Books only an offer the guest accepted |
| `extendStay` | Adds nights, in the same unit or, when the next guest is in the way, in another free apartment (the same building first) | Only nights that are free, checked in code when it books. A stay of more than 30 nights in all is never booked by the agent: when the unit is free that long, the request goes to a person. Books only an offer the guest accepted |
| `bookParking` | Books the guest's garage space: offers the nights and the price, holds the space on their yes and emails the payment link | Only a space of Arbio's own for the guest's apartment, free for the nights left of the stay, one car per space and night (held in the database). Booked, and the garage instructions sent, only once FinOps marks it paid; unpaid, one reminder, then the hold is released |
| `webLookup` | Looks up on the web what Arbio's data does not say: opening hours, the nearest pharmacy, a technician's company. The guest gets the finding with its source | Emails, phone numbers, booking codes, the guest's name, case and job ids and the stay's door codes are removed from the query in code |
| `emailBuildingManagement` | Drafts the German emergency email to the building management. Property Management sends it | Only for a building with a contact on file. One draft per building, also when two guests report at once. The tool sends nothing |

Rules: [agent control](../src/domain/agents/index.ts) · [doors](../src/server/doors/internal/rules.ts) · [stay changes](../src/server/stay-changes/internal/rules.ts) · [jobs](../src/domain/jobs/index.ts) · [case status](../src/domain/cases/index.ts) · [moves](../src/domain/moves/index.ts) · [parking](../src/domain/parking/index.ts) · [compensation](../src/domain/compensation/index.ts) · [what a web query may carry](../src/server/lookup/internal/scrub.ts)
