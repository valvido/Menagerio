# Menagerio :)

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

- **Guest:** sign in with booking code and last name; your stay (with a photo of the apartment), chat, voice, request status. The voice agent also works without signing in.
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
│  ├─ app.ts        wires everything together (composition root)
│  ├─ main.ts       starts it locally and reads .env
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
└─ seed.sql         generated from data/, not in git
scripts/
└─ build-seed.ts    turns data/ into supabase/seed.sql
api/
└─ index.ts         the server as a Vercel Function (see Deploy to Vercel)
vercel.json         Vercel build and routing
data/               Arbio's data pack, not in git (get it from the team)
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

### 3. Add the data and start the local database

Arbio's data pack isn't in git. Get the `data/` folder from the team and put it in the repo root, so that `data/data/units.json` exists.

Docker Desktop must be running.

```bash
supabase start      # the first run downloads several GB of Docker images
npm run db:reset    # builds supabase/seed.sql from data/, then applies migrations and seed
```

Without `data/`, the database still works but has empty tables.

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

## Deploy to Vercel

One Vercel project serves both halves:

| What | How it runs |
|---|---|
| Web app | `npm run build` builds it into `dist/`, served as static files |
| Server | `api/index.ts` runs the same Hono app as `npm run dev`, as one Vercel Function, in Dublin (`dub1`) next to the online Supabase |
| Routing | `vercel.json`: `/api/*` goes to the function, every other path to the web app |

`src/server/app.ts` builds the app and its timers; `src/server/main.ts` reads `.env`, starts the timers and serves it locally; on Vercel the variables come from the project settings and Supabase's `pg_cron` calls the background pass (see Background work).

### Before the first deploy

1. **The online Supabase is ready:** migrations pushed (`supabase db push`), auth settings pushed (`supabase config push`, including the access token hook), Arbio's data loaded. Never load `supabase/seed_app.sql` there: its demo accounts share a known password. Create the staff accounts online with their own passwords.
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

`PORT`, `TIMERS` and `WORLD` are not needed: leave `WORLD` off on Vercel, its clock lives in one instance only. A change to a `VITE_` variable needs a new deploy.

### Check a Preview deploy first

Every pushed branch gets a Preview URL. Before promoting to production, check there: `/api/health` answers `{"ok":true}`, a guest signs in with booking code and last name, a colleague signs in. Keep Deployment Protection on for previews.

`npx vercel build` builds the same output locally, after `vercel link` to the project. Its log shows a few `TS2339` errors: Vercel's own type check runs without strict null checks. They don't stop the build; `npm run typecheck` is the check that counts.

### Background work: scheduled by Supabase

A Vercel Function runs per request: nothing keeps running between requests, so the loops `npm run dev` runs on intervals (timers for jobs past their due time, urgent jobs nobody took and guests waiting too long; the SMS dispatcher; the insights sync to ClickHouse) don't run on their own. With `CRON_SECRET` set, `GET /api/timers/tick` runs one pass of all three when called with `Authorization: Bearer <CRON_SECRET>`.

The online Supabase calls it every 30 seconds: the `scheduled_tick` migration sets up a `pg_cron` job that calls it through `pg_net`. Where to call and the secret live in Vault, not in the repo; until both are set the job does nothing (so it is quiet locally). Turn it on once, in the online project's SQL editor:

```sql
select vault.create_secret('https://<deployment>/api/timers/tick', 'tick_url');
select vault.create_secret('<the CRON_SECRET from Vercel>', 'cron_secret');
```

Check it: `select * from cron.job_run_details order by start_time desc limit 5;` for the runs and `select status_code, content from net._http_response order by created desc limit 5;` for the answers (`200`; `401` means the secret differs from Vercel's).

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
| `CLOCK_FIXED_AT` | Optional. An ISO time that freezes the server's clock, e.g. `2026-11-28T10:00:00+01:00` (the snapshot) for a demo |
| `WORLD` | Optional. `on` mounts the world player (`POST /api/world/next`, `/play`, `/reset`, admin only), which plays the S01 and S02 events into the database and moves the clock. For a demo with `CLOCK_FIXED_AT`; off otherwise (404) |
| `CRON_SECRET` | Optional, for Vercel. Turns on `GET /api/timers/tick` for a scheduler that sends `Authorization: Bearer <CRON_SECRET>`; locally the server ticks the timers itself |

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
| `npm run db:seed` | Builds `supabase/seed.sql` from `data/` |
| `npm run db:reset` | Runs `db:seed`, then rebuilds the local database from migrations and `seed.sql` |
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
- Screens use the ui kit (`src/web/ui`) for every primitive. Outside the ui kit, ESLint rejects raw `<button>`, `<input>`, `<select>`, `<textarea>` and design-system classes from `design/arbio.css` (`btn`, `pill`, `card`, `chip`, `bubble`, `orb`…). Typography and layout helpers (`disp`, `mono`, `t-sm`, `muted`) are allowed.
- Tests go through a module's interface. Arbio's example cases run as scenario tests through `casework.handle`.

## Status

Early setup. Done: web app and server running together, import rules, `.env.example`, local Supabase, Arbio's data loaded into 10 tables. Next: our own tables (cases, tickets, workflows), then the screens from the design.
