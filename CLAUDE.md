# Menagerio


We are building a hackathon project (Big Berlin Hack, Arbio challenge). Arbio rents furnished apartments across Europe, and guests report problems during their stay. Menagerio handles those cases in three layers:

1. **Guest agent** (chat + voice) solves the case end to end without a person.
2. **Operator copilot**: when a person takes over, it follows the chat or live call and suggests what to say and do.
3. **Tickets**: work for cleaning, maintenance and the local team, with one clear owner, updated as the case changes.

Roles: guest, field staff (cleaning, maintenance), operator. UI design: Claude Design canvas "Arbio Ops", https://claude.ai/artifact/XB7heBPPXz5QgyeV2suZRY. Judged on technical depth, UX, creativity, and whether Arbio would use it on Monday.

The hard part is knowing what to do in a case. That knowledge lives in the **Playbook**: rules plus editable, versioned **workflows** (step graphs). When no workflow fits, the agent handles the case itself and drafts a workflow for an operator to approve.

## Domain terms
- **Case**: one guest problem, from report to resolution; what the guest is kept informed about.
- **Ticket**: work for one team. Covers one reservation, one unit, or several. A case can have many tickets; a ticket can serve many cases.
- **Owner**: who acts next. The bot or an operator owns a conversation; a team or person owns a ticket.
- **Visibility**: everything is internal or guest-visible. Guests hear only what they need.

## Architecture
Deep modules: a lot of behaviour behind a small interface. Vocabulary and principles: `.claude/skills/codebase-design/`.

- Every change to a case (guest message, ticket update, takeover, webhook, timer) is an event into `casework.handle(event)`. Who owns the conversation decides whether the outcome is a reply to the guest or suggestions for the operator.
- External services (Gemini, Tavily, Vonage, ClickHouse) sit behind seams with a real and a fake adapter. Postgres has no seam; tests use local Supabase.
- The web app reads Supabase directly (row-level security + Realtime); writes go through the server.

## Layout
- `src/domain/`: pure logic shared by web and server
- `src/server/`: Hono server, holds all secret keys
- `src/web/`: React + Vite app
- `supabase/`: migrations and seed

ESLint enforces the import rules: `web` never imports `server`, `domain` imports neither, and nothing reaches into another module's `internal/`.

## Stack
React + Vite, Hono on Node, Supabase (local in Docker), Gemini (agent), Gradium (voice), Tavily (web lookups), ClickHouse (event log, insights), Vonage (SMS, 2FA), Aikido (security scanning).

## Commands
`npm run dev` (web + server) · `npm run typecheck` · `npm run lint` · `npm test` · `npm run test:ui` · `npm run test:db` · `npm run test:e2e` · `npm run check:docs` · `npm run db:reset` · `npm run db:types`

Before a pull request: `npm run typecheck && npm run lint && npm run check:docs`. GitHub runs the same on every pull request, with the tests that need no database and the build (`.github/workflows/checks.yml`). A red check on `main` also means Vercel did not deploy it.

## Skills
Project skills live in `.claude/skills/`. Load the matching skill before doing the work it covers.

| Skill | Use it when |
|---|---|
| `codebase-design` | Designing or restructuring code: a module's interface, where a seam goes, making code deeper, more testable or easier to navigate. Gives the shared words (module, interface, seam, adapter, depth). |
| `code-review` | The user asks to review the diff, the branch or their changes. Reports real problems only (bugs, security, data loss, access control, races) and never edits code. |
| `write-unit-tests` | Adding or proposing any test that does not render a component, and for every bug fix. Logic and rules get thorough tests; layout and wiring get none. |
| `write-ui-tests` | Adding or proposing a test that renders a component: proving a screen reaches its module and stays usable by keyboard and screen reader. |
| `write-e2e-tests` | Adding or proposing a Playwright test, or when a scenario in `documentation/user-scenarios.md` is added or changed. One test file per user scenario (`e2e/*.e2e.ts`), run in a real browser against the real app, server and local database. |
| `implement` | The user asks to implement, build or ship a package, a phase or a feature from `documentation/implementation-plan.md`. One pull request per package, logic shipped with its own tests. |
| `build-showcase` | A pull request is opened, or the README is behind the code: the README, its screenshots in `docs/images/` and the Team table are brought up to what the code does, and `npm run check:docs` passes. |

Which test skill:
- A rule or decision (who may unlock, which hours, a limit): `write-unit-tests`
- One screen wired to its module: `write-ui-tests`
- A whole user scenario, across people and apps: `write-e2e-tests`
- Looks (spacing, colour, light and dark): no test, check by hand

