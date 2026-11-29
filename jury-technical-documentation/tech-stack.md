# Tech stack: every API, framework and tool

Everything Erio runs on, with the exact package and version, the file that uses it, and what happens when it is missing. Versions are the ones installed from [package-lock.json](../package-lock.json). What each hackathon partner does for guests and Arbio's teams, and its status, is in [The hackathon partners](#the-hackathon-partners) below.

Two rules hold for all of it:

- **A vendor SDK appears only inside its adapter.** Each external service sits behind a seam (a small interface in the module's `index.ts`) with a real adapter and a fake. [src/server/app.ts](../src/server/app.ts) is the composition root: it reads the environment once and picks the adapter for each seam.
- **Without a key the fake runs.** Nothing in this repository needs a key to run or to test. `GET /api/health` names the adapter behind every seam (names only, never a key), because a fake starts without an error.

## External APIs and services

### At a glance

| Service | What it does in Erio | Package or protocol | Adapter | Fake (no key, tests) |
|---|---|---|---|---|
| Google Gemini | The agent's decisions, the workflow builder chat, translations, rewrites and the case brief | `@google/genai` 3.6.1 | [agent/internal/gemini.ts](../src/server/agent/internal/gemini.ts), [workflow-builder/internal/gemini.ts](../src/server/workflow-builder/internal/gemini.ts), [language/internal/gemini.ts](../src/server/language/internal/gemini.ts) | The scripted agent, the scripted builder, a phrasebook |
| Gradium | Speech to text and text to speech for the guest's voice and live assist | REST for the token, WebSockets from the browser | [voice/internal/gradium.ts](../src/server/voice/internal/gradium.ts), [web/voice/internal/gradium.ts](../src/web/voice/internal/gradium.ts) | `voiceOff`: the guest app offers typing |
| Tavily | The agent's `webLookup` tool | `@tavily/core` 1.1.0 | [lookup/internal/tavily.ts](../src/server/lookup/internal/tavily.ts) | Fixed sample findings ([fixed.ts](../src/server/lookup/internal/fixed.ts)) |
| Vonage SMS API | Texts to the colleague on call and the night phone | `@vonage/server-sdk` 3.31.1 | [dispatch/internal/vonage.ts](../src/server/dispatch/internal/vonage.ts) | A fake outbox in the server log |
| Vonage Verify v2 | The SMS code after a colleague's password | `@vonage/server-sdk` 3.31.1 | [second-factor/internal/vonage.ts](../src/server/second-factor/internal/vonage.ts) | `fake-codes`: the code is `123456` |
| ClickHouse | The event log, and the Overview numbers queried from it | `@clickhouse/client` 1.25.0 | [insights/internal/clickhouse.ts](../src/server/insights/internal/clickhouse.ts) | An in-memory log, refilled from Postgres at start ([memory.ts](../src/server/insights/internal/memory.ts)) |
| Resend | The emergency email to the building management | HTTPS `POST https://api.resend.com/emails` with `fetch` | [building/internal/email.ts](../src/server/building/internal/email.ts) | A fake outbox; the sender sees the reply link |
| Supabase | Postgres, Auth, Realtime, row-level security, `pg_cron`, `pg_net`, Vault | `@supabase/supabase-js` 2.119.2, `postgres` 4.1.1, Supabase CLI | [server/supabase/](../src/server/supabase/), [server/postgres/](../src/server/postgres/), [web/session/](../src/web/session/), [web/live/](../src/web/live/) | No seam: tests run against the local Supabase in Docker |
| Smart locks | Reading and opening doors | none yet | [locks/internal/simulation.ts](../src/server/locks/internal/simulation.ts) | Only a simulated adapter exists, over the `smart_locks` table |
| STUN / TURN | The direct voice line between a guest's and a colleague's browser (WebRTC) | WebRTC in the browser | [web/line/](../src/web/line/), `GET /api/calls/ice` | Google's public STUN server; TURN only with `TURN_URL` |
| Vercel | Hosts the web app and runs the server as one Function | `hono/vercel`, [vercel.json](../vercel.json) | [api/index.ts](../api/index.ts) | Locally, `npm run dev` |
| GitHub Actions | Checks on every pull request, migrations on merge | [.github/workflows/](../.github/workflows/) | | |

Every environment variable below is explained once more in [running.md](running.md).

### Google Gemini

Three modules call Gemini, each through `ai.models.generateContent` with its own adapter and its own fallback.

| Caller | What it asks | Settings in code | Model | Fallback |
|---|---|---|---|---|
| The agent ([gemini.ts](../src/server/agent/internal/gemini.ts)) | One decision per event: which tool calls to make | Function calling forced (`FunctionCallingConfigMode.ANY`); every tool is a function declaration whose JSON schema is generated from its zod schema (`z.toJSONSchema`); temperature 0.3; thinking level by agent level: `MINIMAL` for *Fast*, `LOW` for *Balanced*, `HIGH` for *Careful*; aborted after 30 s, or the workflow's time budget | `GEMINI_MODEL`, default `gemini-4-neon`; `GEMINI_MODEL_FAST` and `GEMINI_MODEL_CAREFUL` per level | The scripted agent ([scripted.ts](../src/server/agent/internal/scripted.ts)) on any error, timeout or an answer without tool calls |
| The workflow builder ([gemini.ts](../src/server/workflow-builder/internal/gemini.ts)) | Edits to a workflow from a sentence, a question or an explanation | JSON answer (`responseMimeType: application/json`), thinking `LOW`, temperature 0.2, aborted after 45 s. The answer is parsed and every edit validated before the canvas sees it | `GEMINI_MODEL`, default `gemini-3.8-flash` | The scripted builder |
| Language help ([gemini.ts](../src/server/language/internal/gemini.ts)) | Translations for calls and chats, *shorter* and *warmer* rewrites, the case brief | Thinking `LOW`, temperature 0.2, JSON where the answer has structure, aborted after 8 s | `GEMINI_MODEL`, default `gemini-3.8-flash` | A phrasebook ([phrasebook.ts](../src/server/language/internal/phrasebook.ts)) |

- Key: `GEMINI_API_KEY`. `GET /api/health` answers `agent: gemini:<model>` or `scripted`.
- What the agent sends with each decision, and how a decision is applied, is in [architecture.md](architecture.md) and [the agent's 27 tools](ai-agent.md#11-the-agents-27-tools).

### Gradium

The browser talks to Gradium directly; the API key never leaves the server.

1. The browser asks our server for a pass: `GET /api/voice-token` (a guest, an admin on a call, or the anonymous *Can't get in?* session; rate limits in [api.md](api.md)).
2. The server exchanges the key for a short-lived, single-use token: `GET https://api.gradium.ai/api/api-keys/token` with the header `x-api-key`, 5 s timeout ([gradium.ts](../src/server/voice/internal/gradium.ts)). The pass carries the token, the two socket URLs and the voice id.
3. The browser opens the sockets with `?token=…` ([web/voice/internal/gradium.ts](../src/web/voice/internal/gradium.ts)):
   - Speech to text: `wss://api.gradium.ai/api/speech/asr`. Messages: `setup` (`input_format: pcm`), then `audio` chunks as base64, `flush`, `end_of_stream`. The microphone is resampled to 24 kHz mono PCM and sent in frames of 1920 samples (80 ms) ([pcm.ts](../src/web/voice/pcm.ts)).
   - Text to speech: `wss://api.gradium.ai/api/speech/tts`. Messages: `setup` (`voice_id`, `output_format: pcm`), `text`, `end_of_stream`; the answer is PCM at 48 kHz, played through the Web Audio API.

- Keys: `GRADIUM_API_KEY`; optional `GRADIUM_VOICE_ID` and `GRADIUM_API_URL` (another region).
- No JavaScript SDK: the WebSocket client is ours. Without a key the server answers 503 `voice_off` and the guest app offers typing.

### Tavily

The agent's `webLookup` tool, for what Arbio's data does not say.

- Call: `client.search(query, { searchDepth: 'basic', maxResults: 5, includeAnswer: true, timeout: 6 })`. The agent gets Tavily's short answer and up to five pages (title, URL, the first 500 characters).
- Before the query leaves, [scrub.ts](../src/server/lookup/internal/scrub.ts) removes emails, phone numbers, booking codes, the guest's name, case and job ids and the stay's door codes. The finding reaches the guest with its source.
- Key: `TAVILY_API_KEY`. Without it, fixed sample findings answer.

### Vonage

Two Vonage APIs, the same key and secret.

| API | Used for | Call | Rules in our code |
|---|---|---|---|
| SMS API | An urgent job when the office is closed, the night phone, a backup key that must go back | `vonage.sms.send({ to, from, text })`, 10 s timeout; a part with a status other than `0` is an error | The SMS is queued in the same transaction as the job and sent after commit by a dispatch worker, with retries ([dispatch/](../src/server/dispatch/)) |
| Verify v2 | The SMS code after a colleague's password (`STAFF_2FA=on`) | `verify2.newRequest` with a 6-digit code over SMS, `checkCode`, `cancel`; Basic auth with key and secret | Five minutes per code, five tries, three codes per colleague in 15 minutes, 30 s apart ([second-factor/](../src/server/second-factor/)) |

- Keys: `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `VONAGE_SMS_FROM`, `VONAGE_VERIFY_BRAND`.
- Real texts go out only with `DEMO_SMS_TO` (every SMS to one number) or `VONAGE_REAL_RECIPIENTS=true`: the data pack's numbers are invented. Otherwise the fake outbox writes them to the server log.

### ClickHouse

The event log for history and numbers; Postgres stays the record of what is true now.

- Table: `menagerio_log` by default (`CLICKHOUSE_TABLE`), created on first use. Engine `ReplacingMergeTree ORDER BY (db, source, id)`, so shipping a row twice is harmless.
- Columns: `db`, `source` (`event` or `message`), `id`, `event_id`, `case_id`, `job_id`, `kind`, `actor_kind`, `visibility`, `at` (`DateTime64(3, 'UTC')`).
- Insert: `client.insert(..., format: 'JSONEachRow')`, after every `casework.handle` commits and every 30 s ([sync.ts](../src/server/insights/internal/sync.ts)).
- Query: one SQL statement over `FINAL` answers `GET /api/insights/overview`: cases opened and resolved today, with and without a person, cases in *Needs you* now, the median first reply and the median time to fix. The same rules are computed in TypeScript for the in-memory log ([overview.ts](../src/server/insights/internal/overview.ts)), and `scripts/smoke-partners.ts` checks that both agree.
- Keys: `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`.

### Resend

The German emergency email to a building's management, drafted by the agent and sent by Property Management.

- Call: `POST https://api.resend.com/emails` with a bearer key, through `fetch` (no SDK).
- Keys: `RESEND_API_KEY`, `EMAIL_FROM`. Real email only with `DEMO_EMAIL_TO` (every email to one address, the real recipient in the subject) or `EMAIL_REAL_RECIPIENTS=true`. Otherwise the fake outbox logs it and the sender sees the reply link. `APP_URL` sets where the reply link points.

### Supabase

The database, sign-in and live updates. Local in Docker for development and tests, a hosted project in production. Postgres 17 ([config.toml](../supabase/config.toml)).

| Part | How Erio uses it |
|---|---|
| Postgres | 28 migrations in [supabase/migrations/](../supabase/migrations/). The server writes through `postgres` (postgres.js) in its own transactions ([server/postgres/](../src/server/postgres/)); prepared statements are turned off when `DATABASE_URL` points at Supabase's transaction pooler |
| Auth | Email and password for colleagues and owners. **Anonymous sign-in** (`enable_anonymous_sign_ins = true`) for guests: the anonymous session becomes a guest of a reservation once booking code and last name match on the server. A **custom access token hook** (`private.custom_access_token_hook`) puts the role, team and the second-factor state into the token |
| Row-level security | On every table. The web app reads Supabase directly with the anon key, filtered by the role in the token; it never writes. See [data-and-security.md](data-and-security.md) and [data-and-security.md](data-and-security.md) |
| Realtime | `postgres_changes` subscriptions keep every screen live ([web/live/internal/realtime.ts](../src/web/live/internal/realtime.ts)). Realtime channels are also the meeting room for the direct WebRTC voice line |
| `pg_cron`, `pg_net`, Vault | Online, a `pg_cron` job calls `GET /api/timers/tick` every 30 seconds through `pg_net`; the URL and the secret live in Vault ([scheduled_tick migration](../supabase/migrations/20261128170000_scheduled_tick.sql), [Deploying to Vercel](running.md#deploying-to-vercel)) |
| Service role | Server only ([server/supabase/](../src/server/supabase/)), for reads that must ignore row-level security |
| pgTAP | The SQL tests in [supabase/tests/](../supabase/tests/), run with `supabase test db` |

- Keys: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (public by design, built into the web app), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL` (server only).

### Vercel

- [vercel.json](../vercel.json): framework `vite`, `npm ci`, `npm run build`, output `dist/`, region `dub1` (Dublin, next to the hosted Supabase). `/api/*` is rewritten to the Function, everything else to `index.html`. Git deployments are off: deploys are made by hand.
- [api/index.ts](../api/index.ts) wraps the same Hono app as `npm run dev` with `hono/vercel` and exports it for every HTTP method. Timers do not run between requests there; the scheduler above calls the tick route instead.
- Details: [Deploying to Vercel](running.md#deploying-to-vercel).

### GitHub Actions

| Workflow | When | Steps |
|---|---|---|
| [checks.yml](../.github/workflows/checks.yml) | Every pull request and every push to `main` | `npm ci`, types, lint, the unit tests that need no database, the render tests, the production build, the docs check. Node from [.nvmrc](../.nvmrc) (24) |
| [migrate.yml](../.github/workflows/migrate.yml) | A push to `main` that changes `supabase/migrations/` | Supabase CLI 2.109.1: link the hosted project, list pending migrations, `supabase db push` |

## The hackathon partners

The Big Berlin Hack partner technologies Erio uses, told from the product side, what each one does for guests and Arbio's teams, and where it sits in the code. The words follow [GLOSSARY.md](../GLOSSARY.md).

| Partner | What it does in Erio | Code | Status |
|---|---|---|---|
| [Google Gemini](#partner-google-gemini) | The agent's brain: understands the guest, follows the playbook, opens cases and jobs, writes replies | `src/server/agent/` | Built (#13, #18, #26, #31) |
| [Gradium](#partner-gradium) | The agent's voice: guests talk to it out loud and hear it answer | `src/server/voice/`, `src/web/voice/` | Built (#29, #34) |
| [Vonage](#partner-vonage) | 2FA for staff sign-in; texts urgent jobs to Property Management on call | `src/server/dispatch/`, `src/server/second-factor/` | Built: SMS (#21), 2FA |
| [Tavily](#partner-tavily) | Looks things up on the web: appliance manuals, emergency services nearby | `src/server/lookup/` | Built (#21) |
| [ClickHouse](#partner-clickhouse) | Keeps every event as a log, and counts the case numbers from it (`GET /api/insights/overview`) | `src/server/insights/` | Built (#21) |
| [Aikido](#partner-aikido) | Scans the repo for security problems | GitHub | No scan report in the repo yet |

Every partner sits behind its own module, so the rest of the code never calls a vendor SDK directly. Each module has a fake for tests and for a demo without network: without a key the server uses the fake, and the e2e tests always do. `scripts/smoke-partners.ts`, run by hand, tries the real Tavily, Vonage and ClickHouse with the keys from `.env` and never prints them.

### Partner: Google Gemini

**The agent.** Everything the agent decides goes through Gemini:

- **Understand the guest.** What the problem is, how urgent it is, whether the guest wants a person.
- **Follow the playbook.** Pick the matching rule and do its steps, for example walking the guest through the thermostat reset before opening a repair job.
- **Open cases and jobs.** Decide which job is needed, how urgent it is and which team it is handed to.
- **Talk to the guest.** Short, warm replies in the guest's language. Guests only hear what they need.
- **Hand over to a person.** Write the handover note and an agent draft for Guest Communication.

The agent no longer proposes rules. When no workflow fitted a case, a workflow is drafted from what the agent did once the case is resolved, for Guest Communication to approve. Code builds that draft from the case's timeline, with no model call.

Uses function calling: every action of the agent is a tool, and its arguments are checked against the tool's zod schema before it runs. One request per decision. Thinking follows the agent level (minimal for Fast, low for Balanced, high for Careful), with 30 s per decision, or a workflow's own time budget. The workflow builder chat and the language help (translations, rewrites, the case brief) use the same key and ask for JSON where they need structure. Without a key, or on any Gemini error, a scripted agent decides instead, so a guest message is never lost. Before the app's first message, the agent also reads the last 10 messages on the booking channel, the guest's and Arbio's, without Arbio's check-in templates and with any door or key box code in Arbio's messages hidden.

- Package: `@google/genai`
- Key: `GEMINI_API_KEY`, from [Google AI Studio](https://aistudio.google.com)
- Model: `gemini-4-neon` by default; `GEMINI_MODEL` picks another. `GET /api/health` names the model that runs
- Side challenge: Best use of Gemini

### Partner: Gradium

**The agent's voice.** Guests can talk to the agent instead of typing, and hear it answer with a natural voice:

- **Speech to text.** The guest's words are transcribed live. Gradium detects when the guest has finished speaking, so the agent answers at the right moment.
- **Text to speech.** The agent's reply is spoken back. When we measured it on 28 Nov, the first audio came after 360 ms.
- **Languages.** English, German, French, Spanish and Portuguese.
- **Where.** A "Talk to Arbio" mic on Your stay, "Talk instead" in the chat, the voice screen at `/stay/voice`, and *Can't get in?* from the sign-in page ("Can't get in? Talk to us now"), where someone without a booking code can talk too.
- **Live assist** (built). When a guest talking to Arbio by voice asks for a person, the call rings for Guest Communication. The guest's voice turns fill the call's transcript, the agent suggests what the colleague says next, and the colleague talks through their own mic or types.
- **Later.** A phone number guests can call would connect through Vonage.

The browser talks to Gradium directly with a single-use token from our server (`GET /api/voice-token`: a guest, an admin for a call, or the *Can't get in?* chat; at most 60 passes per booking or colleague in 10 minutes, 20 per anonymous session), so the API key never reaches the browser. The token lives about 4 s, so it is fetched right before each connection. Speech to text takes 24 kHz 16-bit mono audio in 80 ms chunks; text to speech returns 48 kHz. Long replies are cut after the last sentence that fits before they are spoken.

If there is no mic, no key or the connection drops, the guest types instead; after a dropped connection they can talk again.

- No JavaScript SDK: a small WebSocket client in `src/web/voice/`
- Key: `GRADIUM_API_KEY`
- Side challenge: Best use of voice with Gradium

### Partner: Vonage

**Securing staff sign-in, and reaching the person on call.**

- **2FA for staff** (built, off unless `STAFF_2FA=on`). Guest Communication, Property Management, Central Ops and FinOps see door codes, guest details and money. After the password, Vonage Verify sends a code by SMS (to `DEMO_SMS_TO` in the demo). Until our server has checked it, the access token hook gives the session no role, so row-level security shows it nothing. A code lives 5 minutes and takes 5 tries; at most 3 codes per colleague in 15 minutes, 30 s apart. Without real SMS, a fake accepts `123456`. Owners and guests sign in without it.
- **Urgent alerts** (built). When an urgent job lands with Property Management at night or at the weekend, casework queues an SMS to the colleague on call in the same transaction as the job, and a dispatch worker sends it through Vonage, with retries. For the demo, `DEMO_SMS_TO` sends every SMS to our own phone; the data's numbers get texts only with `VONAGE_REAL_RECIPIENTS` set.
- **Later: phone calls.** A number guests can call, with the audio passed to Gradium.

- Package: `@vonage/server-sdk`
- Keys: `VONAGE_API_KEY`, `VONAGE_API_SECRET`
- Side challenge: Lock It Down with 2FA

### Partner: Tavily

**Looking things up**, when the answer isn't in Arbio's data:

- **Appliance manuals.** The unit's data names its boiler or washing machine; Tavily finds the reset steps, so the agent can guide the guest without sending anyone.
- **Help nearby.** An emergency locksmith or pharmacy close to the apartment, at night or at weekends.
- **Local information** for guests: transport, opening hours, events.

The agent cites where a fact came from, and never treats a web result as a playbook rule. It is the agent's `webLookup` tool: the guest's personal data is taken out of the query, and each lookup is written on the case's timeline.

- Package: `@tavily/core`
- Key: `TAVILY_API_KEY` (credits after hackathon check-in)
- Side challenge: Best use of Tavily

### Partner: ClickHouse

**Every event, kept for insight.** Each event in a case or job (guest message, job taken, technician booked, case resolved) is also written to ClickHouse. What it feeds:

- **Numbers per case.** `GET /api/insights/overview` answers them from one query over the log: cases opened and resolved today, with and without a person, cases in *Needs you* now, the median first reply and time to fix. No screen shows them now: the cards were taken off the Overview when it was redesigned (#108).
- **Later: patterns.** Units with the same problem again and again, time to fix per team, which rules the agent uses most.

Postgres (Supabase) stays the record of what is true now; ClickHouse holds the history for analysis. The server ships new events after every change to a case and every 30 s. Without keys, an in-memory log stands in, refilled from Postgres at start.

- Package: `@clickhouse/client`
- Keys: `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, from a ClickHouse Cloud service
- Side challenge: Best Build on ClickHouse

### Partner: Aikido

**Security scanning.** Aikido checks a connected GitHub repo on every push for leaked secrets, vulnerable dependencies and risky code. No scan report is in this repository yet, so we do not count it as in use. Checked by hand on 29 Nov: no key in any commit of any branch, and `npm audit --omit=dev` finds 0 vulnerabilities.

It backs up what the code already does:

- Secret keys only on the server; only `VITE_` variables reach the browser.
- Row-level security on every table; guests only ever see their own guest-visible rows.
- Colleagues type an SMS code after the password (`STAFF_2FA=on`); Property Management only sees its own city's jobs.

- Setup: sign in at [aikido.dev](https://www.aikido.dev) with GitHub and connect the repo
- Side challenge: Most Secure Build


## Frameworks and libraries

Every dependency in [package.json](../package.json), by layer.

### Web app (`src/web/`)

| Package | Version | Where and why |
|---|---|---|
| `react`, `react-dom` | 19.3.1 | The UI. Entry point [main.tsx](../src/web/main.tsx) |
| `react-router` | 8.5.3 | Routes per role and app ([App.tsx](../src/web/App.tsx)), links in the ui kit |
| `@supabase/supabase-js` | 2.119.2 | Sign-in and the session ([web/session/](../src/web/session/)), reads filtered by row-level security, Realtime ([web/live/](../src/web/live/)) |
| `@fontsource/inter`, `@fontsource/inter-tight`, `@fontsource/geist-mono` | 5.3.0 | The design system's fonts, bundled instead of loaded from a CDN ([ui/index.ts](../src/web/ui/index.ts)) |
| `@xyflow/react` | 13.0.3 | **Not used.** No file imports it; the workflow canvas and the 3D views are drawn by our own components. It can be removed |

Browser APIs used without a library: WebSockets and the Web Audio API (`AudioWorklet`) for voice, WebRTC for the direct line, `<canvas>` for the Agents circuit and the Playbook brain.

### Server (`src/server/`, `api/`)

| Package | Version | Where and why |
|---|---|---|
| `hono` | 4.13.23 | The HTTP server: routes under `/api` ([server/routes/](../src/server/routes/)), `hono/vercel` for the Function |
| `@hono/node-server` | 2.1.11 | Runs the Hono app on Node locally ([main.ts](../src/server/main.ts)) |
| `postgres` | 4.1.1 | postgres.js: casework's transactions, the direct connection ([server/postgres/](../src/server/postgres/)) |
| `@supabase/supabase-js` | 2.119.2 | The service-role client, and reading the access token's claims |
| `@google/genai` | 3.6.1 | Gemini (above) |
| `@tavily/core` | 1.1.0 | Tavily (above) |
| `@vonage/server-sdk` | 3.31.1 | Vonage SMS and Verify (above) |
| `@clickhouse/client` | 1.25.0 | ClickHouse (above) |

### Shared (`src/domain/`)

| Package | Version | Where and why |
|---|---|---|
| `zod` | 4.6.7 | Every event, every outcome and every tool argument is a zod schema ([domain/events/](../src/domain/events/)). The same schemas generate the JSON schemas Gemini receives as function declarations |

`src/domain/` is otherwise plain TypeScript with no I/O, imported by both the web app and the server.

### Testing

| Package | Version | Where and why |
|---|---|---|
| `vitest` | 5.1.2 | Unit and server tests ([vitest.config.ts](../vitest.config.ts)), render tests ([vitest.config.ui.ts](../vitest.config.ui.ts)) |
| `jsdom` | 31.0.1 | The browser environment for render tests |
| `@testing-library/react` | 16.3.3 | Renders a component and queries it the way a person would |
| `@testing-library/user-event` | 14.6.13 | Clicks and typing in render tests |
| `@testing-library/jest-dom` | 8.0.0 | DOM matchers, loaded in [ui-setup.ts](../src/web/test/ui-setup.ts) |
| `@playwright/test` | 1.65.1 | End-to-end tests in Chromium ([playwright.config.ts](../playwright.config.ts)) |

How the tiers fit together: [testing.md](testing.md).

### Build and tooling

| Package | Version | Where and why |
|---|---|---|
| `typescript` | 6.0.3 | Types everywhere; `tsc -b` over three projects: web and domain ([tsconfig.app.json](../tsconfig.app.json)), server, domain and `api/` ([tsconfig.server.json](../tsconfig.server.json)), configs, scripts and e2e ([tsconfig.node.json](../tsconfig.node.json)) |
| `vite` | 8.4.0 | Dev server and production build of the web app; forwards `/api` to the local server ([vite.config.ts](../vite.config.ts)) |
| `@vitejs/plugin-react` | 6.3.0 | React for Vite and for the render tests |
| `tsx` | 4.23.15 | Runs the TypeScript server and scripts without a build step (`tsx watch src/server/main.ts`) |
| `concurrently` | 10.0.7 | `npm run dev`: web and server in one terminal |
| `eslint` | 10.16.0 | Lint, including our import borders ([eslint.config.js](../eslint.config.js)) |
| `@eslint/js`, `typescript-eslint` | 10.0.1, 8.74.0 | Recommended rule sets for JavaScript and TypeScript |
| `eslint-plugin-react-hooks`, `eslint-plugin-react-refresh` | 7.1.1, 0.5.8 | React rules for `src/web/` |
| `globals` | 17.14.0 | Browser and Node globals for ESLint |
| `@types/node`, `@types/react`, `@types/react-dom` | 26.6.11, 19.3.3, 19.3.0 | Type definitions |

## Developer tools

| Tool | How it is used |
|---|---|
| **TypeScript, strict** | Every `tsconfig` sets `strict`, `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly` and `noFallthroughCasesInSwitch`. `strict` is spelled out because Vercel's Function compiler does not take TypeScript 6's default |
| **ESLint import borders** | `src/web/` may not import `server/`; `src/domain/` may not import `web/` or `server/`; no import from `../…/internal/`, so a module is used only through its `index.ts`. Outside the ui kit, screens may not use raw `<button>`, `<input>`, `<select>`, `<textarea>` or the design system's classes |
| **Node.js 24** | `engines` in package.json and [.nvmrc](../.nvmrc). The server reads `.env` with Node's own `process.loadEnvFile` |
| **Supabase CLI and Docker** | `supabase start` runs the whole stack locally (Postgres, Auth, Realtime, Studio); `supabase db reset` applies migrations and seeds; `supabase gen types` writes [db.types.ts](../src/domain/db.types.ts) (`npm run db:types`); `supabase test db` runs pgTAP |
| **Playwright** | Drives Chromium against a real web app, server and the local database; starts its own servers on ports 5180 and 8790 |
| **pgTAP** | SQL assertions for row-level security, the access token hook and the S01 scenario in the database |
| **Claude Code** | Both team members built with it throughout. The repository's [CLAUDE.md](../CLAUDE.md) holds the domain, architecture and commands, and project skills in [.claude/skills/](../.claude/skills/) set how work is done: `implement` (one package per pull request, in its own worktree, with its tests), `codebase-design` (deep modules and seams), `write-unit-tests`, `write-ui-tests`, `write-e2e-tests`, `code-review` and `build-showcase` (keep the README and its screenshots true to the code). What each skill makes the agent do: [how-we-built-it.md](how-we-built-it.md) |
| **Gemini 4 Neon, as a coding model** | Besides running the agent in the product, `gemini-4-neon` built the interactive visualizations, such as the 3D Playbook brain and the Agents circuit ([how-we-built-it.md](how-we-built-it.md)) |

### Our own scripts ([scripts/](../scripts/))

| Script | Command | What it does |
|---|---|---|
| [build-seed.ts](../scripts/build-seed.ts) | `npm run db:seed` (part of `db:reset`) | Builds `supabase/seed.sql` from Arbio's data pack in `data/data/` |
| [check-docs.ts](../scripts/check-docs.ts) | `npm run check:docs` | Checks the documentation against the repository: links, pictures, test counts, the project layout, every route and event in [api.md](api.md), every variable and script in [running.md](running.md) |
| [eval-brain.ts](../scripts/eval-brain.ts) | `npm run eval:brain` | Replays seven of Arbio's situations through casework with Gemini, with and without the Playbook brain, and writes [eval-report.json](eval-report.json) |
| [make-figures.ts](../scripts/make-figures.ts) | `npm run figures` | Draws [brain-eval.svg](../brain-eval.svg) from the eval report |
| [smoke-partners.ts](../scripts/smoke-partners.ts) | `npx tsx scripts/smoke-partners.ts` | Tries the real Tavily, ClickHouse and Vonage with the keys in `.env`, never prints them, and sends one SMS only to `DEMO_SMS_TO` |
