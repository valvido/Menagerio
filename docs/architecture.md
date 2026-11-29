# Architecture

The short version is in the [README](../README.md#how-it-works). Every change to a case goes through one module, `casework.handle(event)`; the model only proposes tool calls; every partner sits behind a seam with a fake adapter.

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
scripts/                    seed builder, partner smoke check, brain eval, figures, docs check
design/                     the design system and the screen designs
documentation/              plan, status, scenarios, partner technologies, eval report
docs/                       running, deploying, the API, this page, the agent's tools, how it was built, and the README's images
```

ESLint enforces the borders: `web/` never imports `server/`, `domain/` imports neither, and no import that starts with `../` reaches into another module's `internal/` folder. A file beside the modules, such as `src/server/app.ts`, could still import `./casework/internal/…` without ESLint noticing; none does, by convention. A vendor SDK appears only inside its adapter, also by convention.
