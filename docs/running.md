# Running Erio in detail

The short version is in the [README](../README.md#run-it). This page has the rest.

<details>
<summary>All environment variables</summary>

| Variable | What for |
|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | The browser's read access. From `supabase status` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` | Server only |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | The agent. Without a key the scripted agent runs |
| `GRADIUM_API_KEY`, `GRADIUM_VOICE_ID`, `GRADIUM_API_URL` | Voice. Without a key the guest app offers typing |
| `TAVILY_API_KEY` | Web lookups. Without a key the agent gets fixed sample findings |
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CLICKHOUSE_TABLE` | The event log. Without a URL it is kept in memory, refilled from Postgres at start |
| `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_SMS_FROM` | SMS. Without keys, texts go to a fake outbox in the server log |
| `DEMO_SMS_TO`, `VONAGE_REAL_RECIPIENTS` | Who really gets a text: every SMS to one demo number, or `true` for the people directory's numbers. Never with the data pack's numbers, which are invented |
| `STAFF_2FA`, `VONAGE_VERIFY_BRAND` | `on`: colleagues (admin, management, central_ops, finops) type an SMS code after their password, through Vonage Verify when real SMS are allowed (above), else a fake with code `123456`. `off`: password only. Unset leaves the database's setting alone (a fresh database starts off) |
| `RESEND_API_KEY`, `EMAIL_FROM`, `DEMO_EMAIL_TO`, `EMAIL_REAL_RECIPIENTS` | The building management's emergency email. Without a key it goes to a fake outbox in the server log, and the sender sees the reply link. Real email only with `DEMO_EMAIL_TO` or `EMAIL_REAL_RECIPIENTS=true`: the seeded building contacts are invented |
| `APP_URL` | Where the web app runs, for the reply link in those emails. Default: the app that sent the request |
| `CRON_SECRET` | Optional, for Vercel. Turns on `GET /api/timers/tick` for a scheduler. Locally the server ticks the timers itself |
| `CLOCK_FIXED_AT` | Optional. Freezes the server's clock, for example at the snapshot `2026-11-28T10:00:00+01:00` |

Only variables that start with `VITE_` reach the browser.

</details>

<details>
<summary>All scripts</summary>

| Command | What it does |
|---|---|
| `npm run dev` | Web app and server together, `/api` forwarded to the server |
| `npm run build` | Type-checks and builds the web app |
| `npm run typecheck` · `npm run lint` | Types, and ESLint with the import rules |
| `npm test` · `npm run test:ui` · `npm run test:db` · `npm run test:e2e` | The four test tiers |
| `npm run db:reset` | Rebuilds the local database from migrations and the seed. Resets your local data |
| `npm run db:types` | Regenerates `src/domain/db.types.ts` from the local database |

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
4. When it works: `supabase db push` to the online project.

**Online Supabase project**

You only need this to push migrations to the shared online project:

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

