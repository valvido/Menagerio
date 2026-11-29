# Testing

How Erio is tested: four tiers of tests, a separate eval of the agent's answers, a check that the documentation matches the code, and what runs on every pull request.

The rule behind it is in the project's test skills ([write-unit-tests](../.claude/skills/write-unit-tests/SKILL.md), [write-ui-tests](../.claude/skills/write-ui-tests/SKILL.md), [write-e2e-tests](../.claude/skills/write-e2e-tests/SKILL.md)): logic and rules get thorough tests, every bug fix gets a test that reproduces it, and layout and wiring get none. There is no coverage target. A test has to protect a rule someone could break without noticing, and it goes through a module's interface, not its internals.

## The four tiers

| Tier | Command | Runs in | Test files | Covers |
|---|---|---|---|---|
| Unit and server | `npm test` | Vitest, Node | 79 without a database (`src/domain`, `src/web`), 65 against the local database (`src/server`) | Rules, parsing, state machines, and every module of the server through its interface, including whole scenarios through `casework.handle` |
| Render | `npm run test:ui` | Vitest, jsdom | 17 (`*.ui.test.tsx`) | A screen wired to its module, used by keyboard and as a screen reader sees it |
| SQL | `npm run test:db` | pgTAP, `supabase test db` | 13 in [supabase/tests/](../supabase/tests/) | Row-level security per role, the access token hook, database invariants, S01 in the tables |
| End to end | `npm run test:e2e` | Playwright, Chromium | 7 in [e2e/](../e2e/), one per user scenario plus sign-in and a smoke test | Whole flows across people and apps, in a real browser against the real web app, server and local database |

The README counts the tests inside those files: 2113 unit, 83 render, 14 browser and 292 SQL checks. `npm run check:docs` keeps those numbers in step with the files it can count.

### Unit and server tests

[vitest.config.ts](../vitest.config.ts) splits `npm test` into two Vitest projects:

- **`unit`**: everything outside `src/server/`. Pure logic from `src/domain/` (job rules, workflow validation and diffs, case status, compensation limits, moves, parking, calendar conflicts) and decisions inside the web app moved into plain functions, for example [timeline.test.ts](../src/web/screens/admin/logic/__tests__/timeline.test.ts). No database; this project runs in CI.
- **`db`**: `src/server/**/*.test.ts`, against the local Supabase. Each test opens a transaction and rolls it back ([postgres/testing.ts](../src/server/postgres/testing.ts), `rolledBack`), so nothing stays behind. Because a test holds its transaction open, two files touching the same seeded rows would block each other: this project runs one file at a time (`fileParallelism: false`).

Rules in code are tested as tables of cases, for example who may open which door and when ([doors/rules.test.ts](../src/server/doors/__tests__/rules.test.ts)) and how late a check-out can be ([stay-changes/rules.test.ts](../src/server/stay-changes/__tests__/rules.test.ts)). The guarantees of `casework.handle` itself are tested in [conversation.test.ts](../src/server/casework/__tests__/conversation.test.ts) (an event handled once, a retry answered from the stored outcome, a colleague who took over while the model was thinking gets a draft) and [agent.test.ts](../src/server/casework/__tests__/agent.test.ts) (unknown tools and bad arguments refused, every refusal on the timeline).

### Arbio's situations, replayed as tests

Arbio's data pack comes with timed situations. The server tests replay them through the same `casework.handle` the app uses, with the scripted agent, a fixed clock and the local database, rolled back at the end:

| Situation | Test | What it proves |
|---|---|---|
| S01, the heating stops on a cold Saturday | [s01.test.ts](../src/server/casework/__tests__/s01.test.ts), and in SQL [s01.test.sql](../supabase/tests/s01.test.sql) | Repair job with decision options, a second guest linked to one building job, handover when the guest asks, resolved once the repair is checked and the guest confirms |
| S02, a late arrival at the studio | [s02.test.ts](../src/server/doors/__tests__/s02.test.ts) | Battery job before arrival, remote unlock, the backup key, the night phone. The locks are simulated in memory and the timers play the situation's times |
| Late check-out and longer stays | [stay-changes.test.ts](../src/server/stay-changes/__tests__/stay-changes.test.ts) | Booked only after an offer the guest accepted with the same time and price; an offer and an accept in one decision book nothing |

The people and places of the scenarios are shared fixtures ([fixtures.ts](../src/server/casework/__tests__/fixtures.ts)). *Try it* on a workflow plays S01 and S02 the same way from the admin dashboard, in a transaction that is rolled back.

### Render tests

[vitest.config.ui.ts](../vitest.config.ui.ts) runs `src/**/*.ui.test.tsx` in jsdom with Testing Library ([ui-setup.ts](../src/web/test/ui-setup.ts)). A render test proves that a screen reaches its module and stays usable: found by role and name, operated with `user-event`. Examples: the ui kit's controls and layouts ([controls.ui.test.tsx](../src/web/ui/__tests__/controls.ui.test.tsx)), the case page ([case-view.ui.test.tsx](../src/web/screens/admin/__tests__/case-view.ui.test.tsx)), the FinOps desk ([money-desk.ui.test.tsx](../src/web/screens/finops/__tests__/money-desk.ui.test.tsx)). Looks, spacing and light and dark are checked by hand, not tested.

### SQL tests

The access rules live in the database as row-level security, so they are tested there. [access.test.sql](../supabase/tests/access.test.sql) signs in as each role and checks what it reads, the job invariants and the access token hook; [roles.test.sql](../supabase/tests/roles.test.sql) the roles from Arbio's teams; the others one area each: calls, the night phone, money, offers, the owner, parking, workflows, the lock log, the building management, Central Ops' calendar. They need the seed from Arbio's data pack.

### End-to-end tests

One Playwright file per user scenario in [user-scenarios.md](user-scenarios.md), driving the apps the way the people in it would:

| File | Scenario |
|---|---|
| [guest-stay.e2e.ts](../e2e/guest-stay.e2e.ts) | Scenario 1: what Daniel sees in the guest app |
| [management-field.e2e.ts](../e2e/management-field.e2e.ts) | Scenario 1: the field colleague's side |
| [owner-consent.e2e.ts](../e2e/owner-consent.e2e.ts) | Scenario 2, follow-up: the owner's written OK |
| [s03-cant-sign-in.e2e.ts](../e2e/s03-cant-sign-in.e2e.ts) | Scenario 3: can't sign in, and still gets help |
| [admin-takeover.e2e.ts](../e2e/admin-takeover.e2e.ts) | A colleague takes a case from *Needs you*, edits the agent's draft and sends it |
| [sign-in.e2e.ts](../e2e/sign-in.e2e.ts) | Each role lands on its own app |
| [smoke.e2e.ts](../e2e/smoke.e2e.ts) | The app loads |

[playwright.config.ts](../playwright.config.ts) starts its own web app and server on ports 5180 and 8790, so a dev server you have running is never tested by mistake. It sets the partner keys to empty values (`GEMINI_API_KEY`, `TAVILY_API_KEY`, `VONAGE_API_KEY`, `VONAGE_API_SECRET`, `GRADIUM_API_KEY`, `CLICKHOUSE_*`, `RESEND_API_KEY`), which win over `.env`: the scripted agent and the fakes run, no real SMS or email is sent and voice is off. It turns `STAFF_2FA` off and fixes the clock at the snapshot, `CLOCK_FIXED_AT=2026-11-28T10:00:00+01:00`. With `CI` set it refuses a leftover `test.only` and retries a failed test twice. Run `npx playwright install chromium` once first.

## Fakes behind every seam

Every external service has a fake adapter beside the real one ([tech-stack.md](tech-stack.md)), and tests always use the fakes: the scripted agent instead of Gemini, fixed findings instead of Tavily, a fake outbox instead of Vonage and Resend, an in-memory event log instead of ClickHouse, simulated locks, and a fixed clock ([clock/](../src/server/clock/)). Postgres has no seam: tests run against the local Supabase, so the SQL and the row-level security under test are the real ones.

## The Playbook brain eval

Tests check that rules hold; the eval checks whether the agent's answers are right. `npm run eval:brain` ([eval-brain.ts](../scripts/eval-brain.ts)) replays seven of Arbio's situations (S01, S03, S04, S05, S06, S09, S13) through the real casework with Gemini, three runs each, once without the Playbook brain's knowledge in the model's context and once with it, and checks each answer for the fact that decides the situation: nine checks. Every run is rolled back. The result is in [eval-report.json](eval-report.json): 14 of 27 check results pass without the brain, 27 of 27 with it. Three runs per situation shows the direction, not a rate. It needs `GEMINI_API_KEY` and is not part of CI; `npm run figures` draws the chart from the report.

## The documentation check

`npm run check:docs` ([check-docs.ts](../scripts/check-docs.ts)) reads files only (no database, key or network) and fails when the documentation no longer matches the repository:

1. Every relative link, picture and `#anchor` in a tracked Markdown file leads to a file git tracks.
2. Every picture in [images/](images/) is shown somewhere, has alt text and stays under its size budget.
3. The README's test counts agree wherever they appear, and match what can be counted from files (browser, SQL, render).
4. Every path in the project layout of [architecture.md](architecture.md) exists, and every module folder is named in it.
5. Every route and every event type in the code is in [api.md](api.md).
6. Every environment variable the code reads and every npm script is in [running.md](running.md), and the server's variables are in `.env.example`.

## On every pull request

[checks.yml](../.github/workflows/checks.yml) runs on every pull request and every push to `main`, in this order:

1. `npm ci`
2. Types: `npm run typecheck`
3. Lint: `npm run lint`, including the import borders
4. Unit tests that need no database: `npx vitest run --project unit`
5. Render tests: `npm run test:ui`
6. The production build, as Vercel runs it: `npm run build`
7. The documentation check: `npm run check:docs`

The server tests, the SQL tests and the end-to-end tests are not in CI: they need the local database seeded from Arbio's data pack, which is not in git. Run them locally; the commands are in [running.md](running.md).
