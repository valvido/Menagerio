# Implementation plan

How we build the whole app in the time we have (about 10 to 15 hours), with up to three agents working in parallel. The screens come from `design/` (the latest export from the design canvas). The words follow [GLOSSARY.md](../GLOSSARY.md).

## Screens in scope

| Role | Core | Later |
|---|---|---|
| **guest** (phone) | Login, Your stay, Chat, Request status | Voice (Gradium) |
| **admin** (desktop) | Overview, Case, Work by team, Playbook | Live call assist, Workflow canvas, Night phone (Night-Call, Night-Handover), Guest Experience desk (GX-Desk) |
| **management** (desktop and phone) | Decisions (PM-Desk), My jobs, Team board, Job tracker, Job report (PMApp-*) | |
| no account | | Building management, Central Ops, FinOps and owner screens, as emails |

## Work packages

Each package is one agent prompt.

| # | Package | Delivers | Needs | Status |
|---|---|---|---|---|
| 1 | **Sign-in** | Accounts, roles from Arbio's teams, login screen, routing to each role's home | | In progress |
| 2 | **Core data** | Tables for cases, jobs, case↔job links, messages, events and rules; row-level security per role and team; Realtime | Role claims from 1 | To do |
| 3 | **UI kit** | React versions of the design primitives (buttons, pills, cards, chat bubbles, the orb), the phone layout, the admin layout with sidebar, dark mode | `design/` | To do |
| 4 | **Casework and agent** | Event and outcome types in `src/domain`, `casework.handle(event)`, job rules, the Gemini agent and its tools (reply, open case, open job, hand to a person, handover note, agent draft), a scripted fake for tests, server routes | 2 | To do |
| 5 | **Guest app** | Your stay, Chat, Request status, wired to live data and the agent | 2, 3, 4 | To do |
| 6 | **Admin dashboard** | Overview, Case (take over, send agent draft, jobs), Work by team, Playbook (approve learned rules) | 2, 3, 4 | To do |
| 7 | **Management app** | Decisions (choose an option, owner consent), My jobs, Team board (take, hand over), Job tracker, Job report | 2, 3, 4 | To do |
| 8 | **Locks and the outside world** | The `locks` module with a simulated adapter and the unlock rules; a player that feeds the situations' timed events (lock alerts, technician calls, building management) into casework | 4 | To do |
| 9 | **Partners** | Tavily lookups as an agent tool; ClickHouse events and the Overview numbers; Vonage SMS to whoever is on call, later 2FA; Gradium voice for guests | 4, 5, 6 | To do |
| 10 | **Deploy** | Migrations and config on the online Supabase, server and web hosted, keys set | 2, then after every merge | To do |

## Phases

| Phase | Lane 1 | Lane 2 | Lane 3 | People |
|---|---|---|---|---|
| **A** (about 2 h) | 1 Sign-in | 3 UI kit | 2 Core data | Connect Aikido, add the Gemini key, link the online Supabase |
| **B** (about 4 h) | 4 Casework and agent | 5 Guest app | 6 Admin dashboard | Review and merge |
| **C** (about 3 h) | 8 Locks and the outside world | 7 Management app | 9 Partners: Tavily, ClickHouse, Vonage | Run scenarios S01 and S02 end to end |
| **D** (about 2 h) | 9 Gradium voice | 10 Deploy | Fixes from the run-through | Rehearse |

Package 4 is the critical path: start it as soon as package 2 is merged. Time left over goes to the *Later* screens, in this order: night phone, live call assist, Guest Experience desk, workflow canvas.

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
