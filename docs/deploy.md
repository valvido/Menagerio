# Deploying Erio to Vercel

One Vercel project serves both halves:

| What | How it runs |
|---|---|
| Web app | `npm run build` builds it into `dist/`, served as static files |
| Server | `api/index.ts` runs the same Hono app as `npm run dev`, as one Vercel Function, in Dublin (`dub1`) next to the online Supabase |
| Routing | `vercel.json`: `/api/*` goes to the function, every other path to the web app |

`src/server/app.ts` builds the app and its timers; `src/server/main.ts` reads `.env`, starts the timers and serves it locally; on Vercel the variables come from the project settings and Supabase's `pg_cron` calls the background pass (see Background work).

## Before the first deploy

1. **The online Supabase is ready:** migrations pushed (`supabase db push` the first time; after that `.github/workflows/migrate.yml` applies them on every merge to `main`, see Deploy by hand), auth settings pushed (`supabase config push`, including the access token hook), Arbio's data loaded. The demo accounts exist online too, with the same ids, emails and password (`menagerio-demo`) as in `supabase/seed_app.sql`, so the [demo guide](../documentation/demo-guide.md) works on both. Load only the accounts from that file, and change the password before real data goes in. The Playbook (rules and workflows) is in `supabase/seed_playbook.sql`: it can be run again against the online database to bring its rules and workflows up to date.
2. **Import the repo** in Vercel (Add New → Project → `valvido/Menagerio`). `vercel.json` sets the framework, build and output. Set the Node.js version to 24.x in Project Settings.
3. **Add the environment variables** in Project Settings → Environment Variables. Use the online project's values, never the local ones, and mark every secret as Sensitive:

| Variable | Value | Environments |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | online project, from its Supabase dashboard. Built into the web app, so public by design | Production, Preview |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | online project | Production, Preview |
| `DATABASE_URL` | the online project's **transaction pooler** connection string (port 6543, `pooler.supabase.com`); casework detects it and turns off prepared statements | Production, Preview |
| `GEMINI_API_KEY` (optional `GEMINI_MODEL`, `GEMINI_MODEL_FAST`, `GEMINI_MODEL_CAREFUL`), `GRADIUM_API_KEY`, `TAVILY_API_KEY`, `CLICKHOUSE_*`, `VONAGE_API_KEY`, `VONAGE_API_SECRET` | the partner keys | Production (and Preview if previews should use them) |
| `DEMO_SMS_TO` or `VONAGE_REAL_RECIPIENTS=true` | who really gets a text. Without one of them the Vonage keys are not used, and `/api/health` says `fake-sms` and `fake-codes` | Production |
| `STAFF_2FA`, `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_TO`, `EMAIL_REAL_RECIPIENTS`, `APP_URL` | optional: the SMS code at sign-in, and the building management's email and its reply link, as in [running.md](running.md) | Production |
| `CLOCK_FIXED_AT` | optional, e.g. `2026-11-28T10:00:00+01:00` on demo day so the snapshot's reservations stay current | Production |
| `CRON_SECRET` | a long random string (`openssl rand -hex 32`); turns on `GET /api/timers/tick` for the scheduler, see Background work | Production |

`PORT` and `TIMERS` are not needed. A change to a `VITE_` variable needs a new deploy.

## Deploy by hand

Pushing to GitHub builds nothing on Vercel: `vercel.json` sets `"git": { "deploymentEnabled": false }`, so no branch, including `main`, builds on push. The database is different: when a change under `supabase/migrations/` lands on `main`, `.github/workflows/migrate.yml` applies the new migrations to the online Supabase project (it needs the repository secrets `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD` and `SUPABASE_PROJECT_REF`). So deploy the server soon after merging a migration: until then the online database is ahead of the deployed code.

Deploy from your machine after `vercel link`:

```sh
npx vercel           # Preview deploy of the current folder
npx vercel --prod    # Production deploy
```

## Check a Preview deploy first

Run `npx vercel` for a Preview URL. Before promoting to production, check there: `/api/health` answers `ok: true` and names the real adapters (`gemini:gemini-4-neon`, `tavily`, `clickhouse`, `vonage`, `gradium`), not the fakes, a guest signs in with booking code and last name, a colleague signs in. Keep Deployment Protection on for previews.

`npx vercel build` builds the same output locally, after `vercel link` to the project. Its log shows a few `TS2339` errors: Vercel's own type check runs without strict null checks. They don't stop the build; `npm run typecheck` is the check that counts.

## Background work: scheduled by Supabase

A Vercel Function runs per request: nothing keeps running between requests, so the loops `npm run dev` runs on intervals (timers for jobs past their due time, urgent jobs nobody took and guests waiting too long; the SMS dispatcher; the insights sync to ClickHouse) don't run on their own. With `CRON_SECRET` set, `GET /api/timers/tick` runs one pass of all three when called with `Authorization: Bearer <CRON_SECRET>`.

The online Supabase calls it every 30 seconds: the `scheduled_tick` migration sets up a `pg_cron` job that calls it through `pg_net`. Where to call and the secret live in Vault, not in the repo; until both are set the job does nothing (so it is quiet locally). Turn it on once, in the online project's SQL editor:

```sql
select vault.create_secret('https://<deployment>/api/timers/tick', 'tick_url');
select vault.create_secret('<the CRON_SECRET from Vercel>', 'cron_secret');
```

Check it: `select * from cron.job_run_details order by start_time desc limit 5;` for the runs and `select status_code, content from net._http_response order by created desc limit 5;` for the answers (`200`; `401` means the secret differs from Vercel's).

