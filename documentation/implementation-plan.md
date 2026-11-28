# Implementation plan

How we build the whole app in the time we have (about 10 to 15 hours), with up to three agents working in parallel. The screens come from `design/` (the latest export from the design canvas). The words follow [GLOSSARY.md](../GLOSSARY.md).

## Screens in scope

| Role | Core | Later |
|---|---|---|
| **guest** (phone) | Login, Your stay, Chat, Request status | Voice (Gradium) |
| **admin** (desktop) | Overview, Case, Work by team, Playbook (workflow list, workflow canvas with builder chat, versions, runs) | Live call assist, Night phone (Night-Call, Night-Handover), Guest Experience desk (GX-Desk) |
| **management** (desktop and phone) | Decisions (PM-Desk), My jobs, Team board, Job tracker, Job report (PMApp-*) | |
| no account | | Building management, Central Ops, FinOps and owner screens, as emails |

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
| 12 | **Workflows** | Admin-editable, versioned workflows that the agent runs, built in a canvas or by describing them in a chat. See [Workflows](#workflows) | 4, 6, 8, 11 | To do |

## Phases

| Phase | Lane 1 | Lane 2 | Lane 3 | People |
|---|---|---|---|---|
| **A** (about 2 h) | 1 Sign-in | 3 UI kit | 2 Core data | Connect Aikido, add the Gemini key, link the online Supabase |
| **B** (about 4 h) | 4 Casework and agent | 5 Guest app | 6 Admin dashboard | Review and merge |
| **C** (about 3 h) | 8 Locks and the outside world, then 11 The agent manages tickets | 7 Management app | 9 Partners: Tavily, ClickHouse, Vonage | Run scenarios S01 and S02 end to end |
| **D** (about 4 h) | 12a Workflow engine and runtime | 12b Builder chat and canvas | 9 Gradium voice, then 10 Deploy | Write the S01 and S02 workflows in the canvas; rehearse |

Package 4 is the critical path: start it as soon as package 2 is merged. Package 12 is the centre of the demo, so it goes before the *Later* screens. Time left over goes to those, in this order: night phone, live call assist, Guest Experience desk.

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
