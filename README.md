# Menagerio

Guest problems handled end to end: a bot that solves them, a copilot for the person who takes over, and tickets that keep themselves up to date.

Built at Big Berlin Hack (Tech Europe) for the Arbio challenge. Arbio rents out hundreds of furnished apartments across Europe, and guests write in when something is wrong.

## What it does

| Layer | Who it's for | What happens |
|---|---|---|
| 1. Solve it without a person | Guest | Chat or voice agent that handles the case: checks the reservation, follows the playbook, opens tickets, tells the guest what happens next. |
| 2. Help the person who takes over | Operator | When the guest asks for a person or the agent is unsure, an operator takes over. A copilot follows the chat or live call and suggests what to say and what to do. |
| 3. Manage everything behind it | Operators and field staff | Tickets per team (cleaning, maintenance, local team) with one clear owner, which update themselves when something new happens. |

The know-how of what to do in a case lives in the **Playbook**: rules and editable **workflows** (step-by-step graphs). When no workflow fits, the agent handles the case itself and drafts a new workflow for an operator to approve.

## Roles and screens

- **Guest:** sign in with booking code and last name; your stay, chat, voice, request status. The voice agent also works without signing in.
- **Field staff:** cleaning tasks (my tasks, task detail) and maintenance jobs (my jobs, job tracker, finish job).
- **Operations:** overview, cases that need you, conversations, tickets by team, live call assist, workflow canvas, playbook.

## How it works

Every change to a case, from any source, goes through one module:

```
guest chat · voice · live call · field app · ops console · webhooks · timers
                                  │ events
                                  ▼
                    casework.handle(event) → outcome
        ┌──────────────┬──────────┴───────┬───────────────────┐
      model          lookup            Postgres          outbox → dispatch
     (Gemini)       (Tavily)          (Supabase)       (Vonage SMS, email)
                                  │
                   Supabase Realtime → every screen updates live
```

- Whether the output is a **reply to the guest** or a **suggestion to an operator** depends on who owns the conversation. The bot and the copilot are the same logic.
- A ticket marked done is just another event, so the module that knows the workflow is the one that tells the guest and closes the case.
- Guests only ever see content marked guest-visible.

## Tech

| | Used for |
|---|---|
| React + Vite + TypeScript | Web app for all three roles |
| Hono on Node.js | Server: agent logic, secret keys, webhooks, timers |
| Supabase | Postgres, auth, Realtime, storage; migrations in `supabase/` |
| Google Gemini | The agent: understands the case, drafts replies, suggestions and workflows |
| Gradium | Voice: speech-to-text and text-to-speech, straight from the browser |
| Tavily | Web lookups: appliance manuals, emergency vendors nearby, local info |
| ClickHouse | Event log and insights: repeat issues per unit, time to fix, how often the agent solves cases alone |
| Vonage | SMS to field teams, 2FA for staff sign-in |
| Aikido | Security scanning of this repo |
| React Flow | Workflow editor |

## Project structure

```
src/
├─ domain/          pure logic shared by web and server (no I/O)
│  ├─ tickets/      ticket rules: allowed changes, one owner, scope
│  ├─ workflows/    validate and run workflow graphs
│  └─ events/       event and outcome types
├─ server/          Hono server, holds all secret keys
│  ├─ main.ts       wires everything together
│  ├─ routes/       thin HTTP routes that turn requests into events
│  ├─ casework/     the core: handle(event) → outcome
│  ├─ model/        Gemini (+ scripted fake for tests)
│  ├─ lookup/       Tavily (+ fake)
│  ├─ dispatch/     SMS and email to teams (+ fake)
│  └─ insights/     ClickHouse (+ in-memory)
└─ web/             React app
   ├─ ui/           design tokens and primitives
   ├─ session/      guest and team sign-in
   ├─ live/         live data from Supabase Realtime
   ├─ voice/        mic and speaker via Gradium
   └─ screens/      login · guest · field · ops
supabase/
├─ migrations/
└─ seed.sql         Arbio mock data and demo accounts
```

## Getting started

Everything below is a one-time setup after cloning. It takes about 15 minutes, most of it the first Supabase download.

### 1. Install the tools

| Tool | Install (macOS) | Check |
|---|---|---|
| Node.js 24 or newer | `brew install node` | `node -v` |
| Docker Desktop | [docker.com/products/docker-desktop](https://www.docker.com/products/docker-desktop/), then open it | `docker ps` |
| Supabase CLI | `brew install supabase/tap/supabase` | `supabase --version` |

If Homebrew complains about folder permissions, run `sudo chown -R $(whoami) /opt/homebrew` once and try again.

### 2. Clone and install

```bash
git clone https://github.com/valvido/Menagerio.git
cd Menagerio
npm install
```

npm may warn that it skipped install scripts for esbuild, fsevents and protobufjs. That's expected, and everything works without them.

### 3. Start the local database

Docker Desktop must be running.

```bash
supabase start      # the first run downloads several GB of Docker images
npm run db:reset    # applies the migrations and seed data
```

### 4. Create your `.env`

```bash
cp .env.example .env
supabase status
```

From the `supabase status` output, copy into `.env`:

- `ANON_KEY` → `VITE_SUPABASE_ANON_KEY`
- `SERVICE_ROLE_KEY` → `SUPABASE_SERVICE_ROLE_KEY`

The Supabase URLs in `.env.example` are already right for local development.

For the partner keys (Gemini, Gradium, Tavily, ClickHouse, Vonage), ask the team through a private channel or create your own (see the table below). The app starts without them, so you can add each one when you work on the feature that needs it. `.env` is git-ignored; never commit it.

### 5. Run it

```bash
npm run dev
```

Open http://localhost:5173. The page should say **Server: up**. To browse the local database, open Supabase Studio at http://127.0.0.1:54323.

### 6. Check that everything passes

```bash
npm run typecheck && npm run lint && npm test
```

### Online Supabase project

You only need this to push migrations to the shared online project:

```bash
supabase login
supabase link --project-ref <project-ref>   # ask the team for the ref
```

## Working day to day

After `git pull`:

- run `npm install` if `package-lock.json` changed
- run `npm run db:reset` if there are new files in `supabase/migrations/` (this also resets your local data)

When you're done, `supabase stop` shuts the database down and keeps your data. `supabase start` brings it back.

### Environment variables

| Variable | Where to get it |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | `supabase status` (local) or the Supabase dashboard |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | same; server only |
| `GEMINI_API_KEY` | Google AI Studio |
| `GRADIUM_API_KEY` | Gradium |
| `TAVILY_API_KEY` | Tavily |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | ClickHouse Cloud service |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET` | Vonage dashboard |

Only variables starting with `VITE_` reach the browser. Every other key stays on the server.

### Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Starts the web app and the server, with `/api` forwarded to the server |
| `npm run dev:web` / `npm run dev:server` | Starts only one of them |
| `npm run build` | Type-checks and builds the web app into `dist/` |
| `npm run typecheck` | Type-checks web, server and config |
| `npm run lint` | Runs ESLint, including the import rules below |
| `npm test` | Runs the tests once (Vitest); `npm run test:watch` keeps running |
| `npm run db:reset` | Rebuilds the local database from migrations and `seed.sql` |
| `npm run db:types` | Regenerates `src/domain/db.types.ts` from the local database |

### Database changes

1. `supabase migration new <name>` and write the SQL.
2. `supabase db reset` to apply it locally.
3. `npm run db:types` to regenerate the TypeScript types.
4. When it works: `supabase db push` to the online project.

### Troubleshooting

| Problem | Fix |
|---|---|
| `supabase start` fails with a Docker error | Open Docker Desktop, wait until it's running, try again |
| `supabase start` says ports are already in use | Another local Supabase project is running: `supabase stop --all` |
| The page says **Server: down** | Read the `[server]` lines in the terminal running `npm run dev`. A typo in `.env` is the usual cause |
| The server fails with `EADDRINUSE` | Another `npm run dev` is still running. Stop it with Ctrl+C |
| Types don't match the database | `npm run db:types` |

## Code conventions

The code follows a deep-module design: a lot of behaviour behind a small interface. The vocabulary and principles are in [.claude/skills/codebase-design/SKILL.md](.claude/skills/codebase-design/SKILL.md).

- `web/` never imports `server/`; it talks to it over `/api`.
- `domain/` imports nothing from `web/` or `server/`.
- From outside a module, import only its `index.ts`, never its `internal/` folder.
- Vendor SDKs (Gemini, Tavily, Vonage, ClickHouse, Gradium) only appear inside their adapter.
- Tests go through a module's interface. Arbio's example cases run as scenario tests through `casework.handle`.

## Status

Early setup. Done: web app and server running together, import rules, `.env.example`, local Supabase. Next: the first migration and seed data, then the screens from the design.
