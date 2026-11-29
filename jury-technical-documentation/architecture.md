# Architecture

How Erio is put together, for a reader who wants to check the design against the code. The short version is in the [README](../README.md#how-it-works). Three ideas carry everything else:

1. **One write path.** Every change to a case, from any source, is an event into one module: `casework.handle(event)`.
2. **The model only proposes.** Gemini answers with tool calls; code checks each one against its rules and writes it, or refuses it on the record.
3. **Every partner sits behind a seam.** Each has a real adapter and a fake one, picked by the environment, so the whole app and every test run without a key.

What the agent itself does (its context, the workflow runtime, the Playbook brain) is in [ai-agent.md](ai-agent.md). The tables and row-level security are in [data-and-security.md](data-and-security.md), sign-in and the other protections in [data-and-security.md](data-and-security.md), every route and event in [api.md](api.md).

## System overview

```mermaid
flowchart LR
    subgraph browser["Browser: one React app, six role apps"]
      ui["Screens<br/>guest · admin · management<br/>central ops · finops · owner"]
      apic["src/web/api<br/>the only place that writes"]
      live["src/web/live<br/>reads + Realtime"]
      voice["src/web/voice<br/>Gradium sockets"]
    end
    subgraph vercel["Vercel"]
      static["dist/<br/>static web app"]
      fn["api/index.ts<br/>Hono app as one Function (dub1)"]
    end
    subgraph supa["Supabase"]
      auth["Auth<br/>access token hook: role in the token"]
      pg[("Postgres<br/>row-level security")]
      rt["Realtime"]
      cron["pg_cron + pg_net<br/>every 30 s"]
    end
    ui --> apic -->|"POST /api/events<br/>Bearer token"| fn
    ui --> live -->|"select, filtered by RLS"| pg
    rt -->|"row changes"| live
    fn -->|"postgres.js transactions"| pg
    fn --> gem["Gemini"] & tav["Tavily"] & von["Vonage SMS + Verify"] & ch["ClickHouse"] & res["Resend"]
    voice <-->|"single-use pass from<br/>GET /api/voice-token"| grad["Gradium"]
    cron -->|"GET /api/timers/tick"| fn
    ui -.-> auth
```

- **One codebase, three parts.** `src/domain` is pure logic used by both sides, `src/server` is the Hono server with every secret key, `src/web` is the React app. On Vercel the web app is static files and the server is one Function; locally `npm run dev` runs Vite and the same server on Node.
- **Writes go through the server, reads do not.** A screen changes something only by sending an event to `POST /api/events` ([src/web/api](../src/web/api/index.ts)). It reads rows straight from Supabase through [src/web/live](../src/web/live/index.ts), where row-level security decides what each person gets, and Realtime pushes changes. A handful of `GET` routes exist where a read needs the server (the guest's stay with its door codes, voice passes, live assist, health).
- **The server's composition root** is [src/server/app.ts](../src/server/app.ts). It builds every adapter from the environment, wires the modules and maps routes to them. It starts nothing and reads no `.env`: [main.ts](../src/server/main.ts) runs it locally and starts the background loops, [api/index.ts](../api/index.ts) runs it as a Vercel Function.

## The one write path: `casework.handle(event)`

[src/server/casework/index.ts](../src/server/casework/index.ts) is the interface: one function, with its guarantees in its doc comment. The work is in [internal/handle.ts](../src/server/casework/internal/handle.ts).

### From request to event

[routes/events.ts](../src/server/routes/events.ts) takes the Supabase access token, turns it into an **actor** (`sessions.actorFor` verifies the token's signature before trusting its claims), and calls `parseEvent` ([src/domain/events/parse.ts](../src/domain/events/parse.ts)):

1. The body is parsed with zod. A malformed body is `400 invalid`.
2. The server adds `at` from its clock and `actor` from the token. Neither is ever read from the body.
3. A table, `RAISED_BY`, says which kind of sender may raise which event type: `403 forbidden` otherwise. A guest may speak only for their own reservation.

Finer rules (only Guest Communication talks to the guest, only the job's holder reports on it, a guest only during the stay) are casework's: they come back as `refused` in the outcome.

### Two transactions, the model in between

```mermaid
sequenceDiagram
    participant R as POST /api/events
    participant H as handleEvent
    participant DB as Postgres
    participant M as Model (Gemini or scripted)
    R->>H: event (actor and time stamped)
    H->>DB: T1 · insert handled_events (actor, id) on conflict do nothing
    alt id seen before
        DB-->>H: stored outcome → answered with repeated: true
    else new
        H->>DB: T1 · the event's own changes (message, case, job, timeline), agent wakes stored with the outcome
    end
    loop at most 8 rounds, while wakes are pending
        H->>DB: short read · context and Agent control
        H->>M: decide, with no transaction open
        M-->>H: tool calls
        H->>DB: T2 · lock handled_events row, check the round is still pending, apply calls, store next wakes
    end
    H-->>R: CaseOutcome
```

- **Nothing is locked while the model thinks.** The first transaction records the event and what it changes by itself, then stores the agent's *wakes* (what should make the agent decide) inside the stored outcome. The model is called with no transaction open. Its calls are applied in a second transaction that reads the case again, so a colleague who took over during those seconds gets a draft, not a reply sent over their head.
- **Each event is handled once.** `handled_events` is keyed by sender and event id. A repeat gets the stored outcome with `repeated: true` and changes nothing; ids are per sender, so one sender cannot block or read another's event by reusing its id. A refusal is stored too, so a retry is refused the same way.
- **The model is asked once per event on one server.** `createCasework` keeps a map of events in flight: when the guest app times out and resends the same id, the second request waits for the first answer instead of calling the model again. A copy that reaches another server instance may call the model, but the apply transaction takes the `handled_events` row `for update` and checks `agentRound`: only one copy applies a round.
- **A crash between the two transactions is recoverable.** The pending wakes and the round counter are stored, so a retry of the same event finishes what the first attempt started.
- **A decision may take several rounds.** A workflow may reach a step the model works after a step code works. Each round persists its follow-up wakes; the loop stops after 8 rounds (`MAX_ROUNDS`).
- **Deadlocks are retried.** Both transactions run under `retryOnDeadlock` ([src/server/postgres](../src/server/postgres/index.ts)), which re-runs on Postgres codes `40P01` and `55P03` up to three times. The stored outcome makes a re-run safe. Locally each connection has `statement_timeout` 15 s, `lock_timeout` 10 s and `idle_in_transaction_session_timeout` 30 s: nothing slow runs inside a transaction, so one that waits that long is stuck.
- **Writes to the same thing are serialised.** Transaction-scoped advisory locks keep one guest's conversation (`reservation:<id>`), one lock's battery job (`lock-job:<id>`), one flat's move offers (`flat:<id>`) and one stay's offers (`stay-offers:<id>`) to one transaction at a time; rows that are decided once (a draft, a money item, a compensation request) are read `for update`.

### Who holds the conversation

The same decision becomes two different products depending on who holds the case's conversation at the moment of the second transaction ([agent.ts](../src/server/casework/internal/agent.ts) `apply`, [tools.ts](../src/server/casework/internal/tools.ts)):

| Holder | `reply` tool | Tools that change work |
|---|---|---|
| The agent (also while the case waits in *Needs you*) | Written to the guest | Run |
| A colleague who took over | Stored as an open draft for that colleague | Recorded as `agent_suggested`, not run. Each tool declares this itself (`whileColleagueHolds`); a few that change work still run, such as `offerDecision`, `askForCompensation`, `notifyOnCall` and `changeLockBatteries` |

This is why there is no separate copilot service: the bot and the copilot are one piece of logic.

### Refusals go on the record

`runCalls` in [tools.ts](../src/server/casework/internal/tools.ts) runs the model's calls in order. An unknown tool, a tool not offered for this decision, or arguments that do not parse against the tool's zod schema are written to the case's timeline as `agent_tool_refused`. Then Agent control: a tool switched off or over its limit per stay is refused, one set to *ask first* is held for a person (`agent_held_actions`). Each call that runs is recorded as `agent_called`, with what it left to undo. The model cannot write to the database any other way.

### Wrapping casework

Other modules add behaviour by wrapping `handle`, not by writing beside it. In [app.ts](../src/server/app.ts) the chain is:

```
night.handle → calls.handle → (insights shipping) → casework.handle
```

Live assist ([src/server/calls](../src/server/calls/index.ts)) makes a guest's voice turns ring a call and fill its transcript; the night phone ([src/server/night](../src/server/night/index.ts)) routes a call that rings between 23:00 and 07:00 to the night colleague; the middle layer ships new timeline rows to the event log once the transaction committed. Timers, the helpdesk and the building management's reply form all send their events into the outer `handle`.

## Events and outcomes

[src/domain/events](../src/domain/events/index.ts) is the whole write interface of the app: 29 event types, each a zod schema, and the outcome type. The full list with who may send each one is in [api.md](api.md#the-events).

| Sender (`actor.kind`) | Comes from | Example events |
|---|---|---|
| `guest` | A guest's access token, bound to one reservation | `guest.said`, `guest.answered` |
| `colleague` | A colleague's token, with role `admin`, `management`, `central_ops` or `finops` | `staff.tookOver`, `job.changed`, `money.done`, `tool.set` |
| `owner` | A flat owner's token | `owner.answered` |
| `partner` | An outside company | `partner.reported` |
| `system` | The server itself: `timer`, `lock`, `world`, `helpdesk`, `building` | `time.passed`, `device.reported`, `help.requested` |

No access token stands for `system` or `partner`, so those events never arrive through `POST /api/events`: the server raises them itself.

The outcome ([outcome.ts](../src/domain/events/outcome.ts)) says what happened: `replies` sent to the guest, `drafts` for the colleague, `changed` case and job ids (so screens know what to reload), `handedToPerson` with a reason, and `refused` with `not_found`, `not_allowed` or `conflict` when nothing changed. `outcomeForSender` trims it to what the sender may see: a guest never gets drafts or handover notes, an owner gets no guest's words.

## Seams and adapters

Every outside service is reached through one module with a small interface. [app.ts](../src/server/app.ts) picks the adapter from the environment; `GET /api/health` lists which one runs behind each seam (names only, never a key).

| Seam | Real adapter | Fake adapter | Real one runs when | Module |
|---|---|---|---|---|
| Agent model | Gemini, `gemini:<model>` (falls back to scripted on any error or timeout) | `scripted`: rule-based decisions | `GEMINI_API_KEY` | [agent/](../src/server/agent/index.ts) |
| Workflow builder chat | Gemini, `gemini:<model>` | `scripted` | `GEMINI_API_KEY` | [workflow-builder/](../src/server/workflow-builder/index.ts) |
| Language help (translate, rewrite, case brief) | Gemini, `gemini:<model>` | `phrasebook` | `GEMINI_API_KEY` | [language/](../src/server/language/index.ts) |
| Web lookup | `tavily` | `fixed`: sample findings | `TAVILY_API_KEY` | [lookup/](../src/server/lookup/index.ts) |
| SMS to colleagues | `vonage` | `fake-sms`: logged outbox | Vonage keys **and** `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true` | [dispatch/](../src/server/dispatch/index.ts) |
| Sign-in SMS code | `vonage-verify` | `fake-codes`: code `123456` | Same rule as SMS | [second-factor/](../src/server/second-factor/index.ts) |
| Building management email | `resend` | `fake-email`: logged outbox, reply link shown to the sender | `RESEND_API_KEY`, `EMAIL_FROM` **and** `DEMO_EMAIL_TO` or `EMAIL_REAL_RECIPIENTS=true` | [building/](../src/server/building/index.ts) |
| Event log | `clickhouse` | `memory`: refilled from Postgres at start | `CLICKHOUSE_URL` | [insights/](../src/server/insights/index.ts) |
| Voice passes | `gradium` | `off`: the guest app offers typing | `GRADIUM_API_KEY` | [voice/](../src/server/voice/index.ts) |
| Smart locks | none yet (no vendor connection) | simulated, mirrored into `smart_locks` | always simulated | [locks/](../src/server/locks/index.ts) |
| Clock | system clock | fixed clock | system unless `CLOCK_FIXED_AT` | [clock/](../src/server/clock/index.ts) |

Three rules hold for every seam:

- **The vendor SDK appears only inside its adapter.** Casework sees `Lookup`, `SmsSender`, `EventLog`, never `@tavily/core` or `@vonage/server-sdk`.
- **Real messages need two switches.** The data pack's phone numbers and addresses are invented and may belong to someone, so a key alone never sends an SMS or an email: a demo recipient or an explicit `…_REAL_RECIPIENTS=true` is needed too.
- **Time is a seam.** Every rule that depends on the hour (door codes, check-in, the office being closed, due times) reads the clock seam, so tests and demos can stand at Arbio's snapshot, Saturday 28 November 2026, 10:00 in Berlin.

Postgres has no seam on purpose: tests run against the local Supabase database and roll back ([testing.md](testing.md)).

## Background work

Some work happens without anyone sending an event:

| Work | What it does | Module |
|---|---|---|
| Timers | Finds jobs past due, urgent jobs nobody took, cases waiting on the guest too long, workflow runs whose wait ran out or that ran past their limit, offers past their answer time, garage holds that need a reminder or a release. Sends each one into casework as `time.passed`, once | [timers/](../src/server/timers/index.ts) |
| Dispatcher | Sends the SMS and emails casework queued in the `notifications` table **inside its own transaction**, after that transaction committed. Up to 5 attempts, waiting 30 s, 1 min, 2 min, 4 min between them, 10 s per send | [dispatch/](../src/server/dispatch/index.ts) |
| Insights sync | Ships new timeline rows and messages to the event log. Also runs after every `handle` | [insights/](../src/server/insights/index.ts) |

The outbox pattern means an SMS is never sent for a job that was rolled back, and a provider outage never fails the guest's request.

**Where it runs.** Locally, `startBackground()` in [app.ts](../src/server/app.ts) runs the dispatcher every 5 s and the timers and the insights sync every 30 s (`TIMERS=off` turns the timers off for the e2e run, which drives time itself). A Vercel Function only runs per request, so there the same three steps run as one pass, `tick()`, behind `GET /api/timers/tick`, mounted only when `CRON_SECRET` is set. The online Supabase calls it every 30 seconds: migration [`20261128170000_scheduled_tick.sql`](../supabase/migrations/20261128170000_scheduled_tick.sql) schedules a `pg_cron` job that calls it through `pg_net`, with the URL and the secret read from Supabase Vault. Details in [Deploying to Vercel](running.md#background-work-scheduled-by-supabase).

## Deployment topology

| Piece | Where | Config |
|---|---|---|
| Web app | Vercel, static files from `dist/` | [vercel.json](../vercel.json): framework `vite`, `npm run build` |
| Server | One Vercel Function in Dublin (`dub1`), next to the online Supabase project | [api/index.ts](../api/index.ts) wraps the Hono app with `hono/vercel`; `vercel.json` rewrites `/api/*` to it and every other path to `index.html` |
| Database, auth, realtime, schedule | Hosted Supabase | Migrations applied on every merge to `main` that touches `supabase/migrations/` ([migrate.yml](../.github/workflows/migrate.yml)) |
| Checks | GitHub Actions on every pull request | [checks.yml](../.github/workflows/checks.yml): types, lint, the tests that need no database, the render tests, the build |

Deploys are by hand (`git.deploymentEnabled: false`), so nothing builds on push. On Vercel the server talks to Postgres through Supabase's transaction pooler; [createPg](../src/server/postgres/index.ts) detects `pooler.supabase.com` and turns prepared statements off. Step by step: [Deploying to Vercel](running.md#deploying-to-vercel).

## Module design

The code follows a deep-module design: a lot of behaviour behind a small interface ([codebase-design skill](../.claude/skills/codebase-design/SKILL.md)). Concretely:

- **One folder per module, one `index.ts` as its interface.** Everything else is in `internal/`. `casework` exposes `createCasework` and `handle`; its 27 internal files (tools, workflow runtime, moves, parking, compensation…) are invisible to the rest of the server.
- **Rules live in `src/domain` as pure functions** where both sides need them (who may change a job, when a case is resolved, what Agent control allows, workflow validation), and in a module's `internal/rules.ts` where only the server does (doors, stay changes). Both are tested with tables of cases.
- **Adapters are values.** A module receives its adapters (`pg`, `clock`, `model`, `sms`…) from the composition root, so a test builds the same module with fakes and calls the same interface.
- **Tests go through the interface.** Arbio's situations S01 and S02 run as scenario tests through `casework.handle`, the same call the app makes.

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
│   ├── photos/             photos a guest attaches: types, size, where each is stored
│   ├── insights/           what the event log's numbers count (GET /api/insights/overview)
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
│   ├── building/           the building management's email (Resend, or the fake outbox) and reply form
│   ├── helpdesk/           Can't get in?: help without signing in
│   ├── lookup/             web lookups: Tavily, and a fake
│   ├── photos/             guest photos: Supabase Storage, and an in-memory one
│   ├── dispatch/           SMS and email to colleagues: Vonage for SMS, a fake outbox for email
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
    ├── line/               a direct call: the guest's and the colleague's browsers, voice to voice (WebRTC)
    ├── photos/             shrinking a photo to send, showing stored ones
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
scripts/                    seed builder, partner smoke check, brain eval, figures
design/                     the design system and the screen designs
jury-technical-documentation/  every technical document: architecture, API, data model, security, stack, tests, plan, scenarios, and the README's images
```

ESLint enforces the borders: `web/` never imports `server/`, `domain/` imports neither, and no import that starts with `../` reaches into another module's `internal/` folder. A file beside the modules, such as `src/server/app.ts`, could still import `./casework/internal/…` without ESLint noticing; none does, by convention. A vendor SDK appears only inside its adapter, also by convention.
