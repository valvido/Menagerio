# Running Erio in detail

The short version is in the [README](../README.md#run-it). This page has the rest.

<details>
<summary>All environment variables</summary>

| Variable | What for |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The browser's read access. From `supabase status` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Server only |
| `GEMINI_API_KEY` | The agent, the language help (translations, rewrites, call summaries) and the workflow builder chat. Without a key the scripted agent, a phrasebook and the scripted builder run |
| `GEMINI_MODEL` | Optional. The Gemini model for all three. Default: `gemini-4-neon` for the agent, `gemini-3.8-flash` for the language help and the builder chat |
| `GEMINI_MODEL_FAST`, `GEMINI_MODEL_CAREFUL` | Optional. The model for the agent's decisions at the agent level `fast` or `careful` (a workflow step's level, or the level a colleague set for a case). Unset: `GEMINI_MODEL`. The level `balanced` always runs on `GEMINI_MODEL` |
| `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`, `GRADIUM_API_URL` | Voice. Without a key the guest app offers typing |
| `TAVILY_API_KEY` | Web lookups. Without a key the agent gets fixed sample findings |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | Optional. A TURN relay for a direct voice call between the guest's and the colleague's browsers (WebRTC) on strict hotel or office networks. `TURN_URL` may list several, comma separated. Unset: only a public STUN server, enough on most networks |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_TABLE` | The event log. Without a URL it is kept in memory, refilled from Postgres at start |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_SMS_FROM` | SMS. Without keys, texts go to a fake outbox in the server log |
| `DEMO_SMS_TO`, `VONAGE_REAL_RECIPIENTS` | Who really gets a text: every SMS to one demo number, or `true` for the people directory's numbers. Never with the data pack's numbers, which are invented |
| `STAFF_2FA`, `VONAGE_VERIFY_BRAND` | `on`: colleagues (admin, management, central_ops, finops) type an SMS code after their password, through Vonage Verify when real SMS are allowed (above), else a fake with code `123456`. `off`: password only. Unset leaves the database's setting alone (a fresh database starts off) |
| `DEMO_SIGN_IN` | On unless `off`: the Demo button on the sign-in page signs the seeded `@arbio.example` colleagues in without their SMS code (their password is public in `seed_app.sql`). `off`: they type the code like anyone else |
| `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_TO`, `EMAIL_REAL_RECIPIENTS` | The building management's emergency email. Without a key it goes to a fake outbox in the server log, and the sender sees the reply link. Real email only with `DEMO_EMAIL_TO` or `EMAIL_REAL_RECIPIENTS=true`: the seeded building contacts are invented |
| `APP_URL` | Where the web app runs, for the reply link in those emails. Default: the app that sent the request |
| `CRON_SECRET` | Optional, for Vercel. Turns on `GET /api/timers/tick` for a scheduler. Locally the server ticks the timers itself |
| `TIMERS` | Optional, local server only. `off`: the server does not start the timers that send `time.passed` into casework (jobs past their due time, urgent jobs nobody took, cases waiting on the guest too long, workflow waits that ran out, offers past their answer time, garage holds that need a reminder or a release). The SMS dispatcher and the insights sync still run. Not read on Vercel |
| `CLOCK_FIXED_AT` | Optional. Freezes the server's clock, for example at the snapshot `2026-11-28T10:00:00+01:00` |
| `PORT` | The local server's port. Default `8787`. Vite forwards `/api` to the same port |
| `WEB_PORT` | The web app's port. Default `5173`. When it is set, Vite stops if the port is taken, instead of picking the next free one |
| `EVAL_RUNS`, `EVAL_ONLY` | Only for `npm run eval:brain`: the runs per situation (default 3), and the situations to run, for example `EVAL_ONLY=S03,S04` |
| `CI` | Set by a CI system. The e2e run then refuses a leftover `test.only` and retries a failed test twice |

Only variables that start with `VITE_` reach the browser.

The server and the scripts that need it read `.env` themselves, and a value already set in the shell wins over `.env`. Vite's config does not read `.env`: it takes `WEB_PORT` and `PORT` from the shell only. To move both ports, set them for the whole command, as the e2e run does: `WEB_PORT=5180 PORT=8790 npm run dev`.

</details>

<details>
<summary>All scripts</summary>

| Command | What it does |
|---|---|
| `npm run dev` | Web app and server together, `/api` forwarded to the server |
| `npm run dev:web` · `npm run dev:server` | Only the web app (Vite), or only the server, which restarts when a file changes |
| `npm run build` | Type-checks and builds the web app into `dist/` |
| `npm run preview` | Serves the built web app from `dist/` with Vite. Run `npm run build` first |
| `npm run typecheck` · `npm run lint` | Types, and ESLint with the import rules |
| `npm run check:docs` | Checks that the documentation still matches the repository: links and pictures, the README's test counts, the project layout in [architecture.md](architecture.md), the routes and events in [api.md](api.md), the variables and scripts on this page. Reads files only. Runs on every pull request with types, lint, the tests that need no database and the build (`.github/workflows/checks.yml`) |
| `npm test` · `npm run test:ui` · `npm run test:db` · `npm run test:e2e` | The four test tiers: unit tests plus the server's tests against the local database, components rendered in jsdom, the SQL tests in `supabase/tests/`, and Playwright in a real browser |
| `npm run test:watch` | The tests of `npm test` in Vitest's watch mode |
| `npm run test:e2e:ui` | The end-to-end tests in Playwright's UI mode |
| `npm run db:reset` | Builds the seed (`db:seed`), then rebuilds the local database from migrations and the seed. Resets your local data |
| `npm run db:seed` | Builds `supabase/seed.sql` from Arbio's data pack in `data/data/`. Without that folder it leaves the seed as it is |
| `npm run db:mock` | Loads mock cases and jobs (`supabase/mock/admin-mock.sql`) into the running local database, so the admin dashboard and the management app are not empty. Safe to run twice. Not part of `db:reset`: `test:db` and `test:e2e` count what each person sees, so leave it out before those |
| `npm run db:types` | Regenerates `src/domain/db.types.ts` from the local database |
| `npm run eval:brain` | Replays situations from Arbio's data pack through casework, without and with the Playbook brain's knowledge, and checks each answer. Needs the local database and `GEMINI_API_KEY`. Every run is rolled back. Writes `jury-technical-documentation/eval-report.json` and prints a Markdown table. `EVAL_RUNS` and `EVAL_ONLY` are in the variables above |
| `npm run figures` | Draws the README's figures from the data in the repository: `brain-eval.svg` from `jury-technical-documentation/eval-report.json`. Run it after `npm run eval:brain` |

The e2e run starts its own web app and server on ports `5180` and `8790`, so it never tests a dev server you have running. It empties the Gemini, Tavily, Vonage, Gradium, ClickHouse and Resend keys, so the scripted agent and the fakes run, no real SMS or email is sent and voice is off. It also turns 2FA off and fixes the clock at the snapshot.

</details>

<details>
<summary>Troubleshooting</summary>

| Problem | Fix |
|---|---|
| `supabase start` fails with a Docker error | Open Docker Desktop, wait until it runs, try again |
| `supabase start` says ports are in use | Another local Supabase project is running: `supabase stop --all` |
| The server fails with `EADDRINUSE` | Another `npm run dev` is still running |
| Types do not match the database | `npm run db:types` |
| Unit tests fail after you used the app | They found your test conversations. `npm run db:reset` |

</details>

<details>
<summary>Working day to day, database changes, the online Supabase project</summary>

After `git pull`:

- run `npm install` if `package-lock.json` changed
- run `npm run db:reset` if there are new files in `supabase/migrations/` (this also resets your local data)

When you're done, `supabase stop` shuts the database down and keeps your data. `supabase start` brings it back.

**Database changes**

1. `supabase migration new <name>` and write the SQL.
2. `supabase db reset` to apply it locally.
3. `npm run db:types` to regenerate the TypeScript types.
4. Open a pull request. When it merges to `main`, `.github/workflows/migrate.yml` applies the new migrations to the online project. Do not push them by hand from a branch.

**Online Supabase project**

You only need this to look at the online project, or to push a migration by hand when the workflow cannot run:

```bash
supabase login
supabase link --project-ref <project-ref>   # ask the team for the ref
```

</details>

<details>
<summary>Code conventions</summary>

The code follows a deep-module design: a lot of behaviour behind a small interface. The vocabulary and principles are in [.claude/skills/codebase-design/SKILL.md](../.claude/skills/codebase-design/SKILL.md).

- `web/` never imports `server/`; it talks to it over `/api`.
- `domain/` imports nothing from `web/` or `server/`.
- From outside a module, import only its `index.ts`, never its `internal/` folder.
- Vendor SDKs (Gemini, Tavily, Vonage, ClickHouse, Gradium) only appear inside their adapter.
- Screens use the ui kit (`src/web/ui`) for every primitive. Outside the ui kit, ESLint rejects raw `<button>`, `<input>`, `<select>`, `<textarea>` and design-system classes from `design/arbio.css` (`btn`, `pill`, `card`, `chip`, `bubble`, `orb`…). Typography and layout helpers (`disp`, `mono`, `t-sm`, `muted`) are allowed.
- Tests go through a module's interface. Arbio's example cases run as scenario tests through `casework.handle`.

</details>

## Deploying to Vercel

One Vercel project serves both halves:

| What | How it runs |
|---|---|
| Web app | `npm run build` builds it into `dist/`, served as static files |
| Server | `api/index.ts` runs the same Hono app as `npm run dev`, as one Vercel Function, in Dublin (`dub1`) next to the online Supabase |
| Routing | `vercel.json`: `/api/*` goes to the function, every other path to the web app |

`src/server/app.ts` builds the app and its timers; `src/server/main.ts` reads `.env`, starts the timers and serves it locally; on Vercel the variables come from the project settings and Supabase's `pg_cron` calls the background pass (see Background work).

### Before the first deploy

1. **The online Supabase is ready:** migrations pushed (`supabase db push` the first time; after that `.github/workflows/migrate.yml` applies them on every merge to `main`, see Deploy by hand), auth settings pushed (`supabase config push`, including the access token hook), Arbio's data loaded. The demo accounts exist online too, with the same ids, emails and password (`menagerio-demo`) as in `supabase/seed_app.sql`, so the [demo guide](demo-guide.md) works on both. Load only the accounts from that file, and change the password before real data goes in. The Playbook (rules and workflows) is in `supabase/seed_playbook.sql`: it can be run again against the online database to bring its rules and workflows up to date.
2. **Import the repo** in Vercel (Add New → Project → `valvido/Menagerio`). `vercel.json` sets the framework, build and output. Set the Node.js version to 24.x in Project Settings.
3. **Add the environment variables** in Project Settings → Environment Variables. Use the online project's values, never the local ones, and mark every secret as Sensitive:

| Variable | Value | Environments |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | online project, from its Supabase dashboard. Built into the web app, so public by design | Production, Preview |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | online project | Production, Preview |
| `DATABASE_URL` | the online project's **transaction pooler** connection string (port 6543, `pooler.supabase.com`); casework detects it and turns off prepared statements | Production, Preview |
| `GEMINI_API_KEY` (optional `GEMINI_MODEL`, `GEMINI_MODEL_FAST`, `GEMINI_MODEL_CAREFUL`), `GRADIUM_API_KEY`, `TAVILY_API_KEY`, `CLICKHOUSE_*`, `VONAGE_API_KEY`, `VONAGE_API_SECRET` | the partner keys | Production (and Preview if previews should use them) |
| `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true` | who really gets a text. Without one of them the Vonage keys are not used, and `/api/health` says `fake-sms` and `fake-codes` | Production |
| `STAFF_2FA`, `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_TO`, `EMAIL_REAL_RECIPIENTS`, `APP_URL` | optional: the SMS code at sign-in, and the building management's email and its reply link, as in the variables above | Production |
| `CLOCK_FIXED_AT` | optional, e.g. `2026-11-28T10:00:00+01:00` on demo day so the snapshot's reservations stay current | Production |
| `CRON_SECRET` | a long random string (`openssl rand -hex 32`); turns on `GET /api/timers/tick` for the scheduler, see Background work | Production |

`PORT` and `TIMERS` are not needed. A change to a `VITE_` variable needs a new deploy.

### Deploy by hand

Pushing to GitHub builds nothing on Vercel: `vercel.json` sets `"git": { "deploymentEnabled": false }`, so no branch, including `main`, builds on push. The database is different: when a change under `supabase/migrations/` lands on `main`, `.github/workflows/migrate.yml` applies the new migrations to the online Supabase project (it needs the repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF`). So deploy the server soon after merging a migration: until then the online database is ahead of the deployed code.

Deploy from your machine after `vercel link`:

```sh
npx vercel           # Preview deploy of the current folder
npx vercel --prod    # Production deploy
```

### Check a Preview deploy first

Run `npx vercel` for a Preview URL. Before promoting to production, check there: `/api/health` answers `ok: true` and names the real adapters (`gemini:gemini-4-neon`, `tavily`, `clickhouse`, `vonage`, `gradium`), not the fakes, a guest signs in with booking code and last name, a colleague signs in. Keep Deployment Protection on for previews.

`npx vercel build` builds the same output locally, after `vercel link` to the project. Its log shows a few `TS2339` errors: Vercel's own type check runs without strict null checks. They don't stop the build; `npm run typecheck` is the check that counts.

### Background work: scheduled by Supabase

A Vercel Function runs per request: nothing keeps running between requests, so the loops `npm run dev` runs on intervals (timers for jobs past their due time, urgent jobs nobody took and guests waiting too long; the SMS dispatcher; the insights sync to ClickHouse) don't run on their own. With `CRON_SECRET` set, `GET /api/timers/tick` runs one pass of all three when called with `Authorization: Bearer <CRON_SECRET>`.

The online Supabase calls it every 30 seconds: the `scheduled_tick` migration sets up a `pg_cron` job that calls it through `pg_net`. Where to call and the secret live in Vault, not in the repo; until both are set the job does nothing (so it is quiet locally). Turn it on once, in the online project's SQL editor:

```sql
select vault.create_secret('https://<deployment>/api/timers/tick', 'tick_url');
select vault.create_secret('<the CRON_SECRET from Vercel>', 'cron_secret');
```

Check it: `select * from cron.job_run_details order by start_time desc limit 5;` for the runs and `select status_code, content from net._http_response order by created desc limit 5;` for the answers (`200`; `401` means the secret differs from Vercel's).
