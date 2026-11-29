# Partner technologies

The Big Berlin Hack partner technologies Menagerio uses, what each one does for guests and Arbio's teams, and where it sits in the code. The words follow [GLOSSARY.md](../GLOSSARY.md).

| Partner | What it does in Menagerio | Code | Status |
|---|---|---|---|
| [Google Gemini](#google-gemini) | The agent's brain: understands the guest, follows the playbook, opens cases and jobs, writes replies | `src/server/agent/` | Built (#13, #18, #26, #31) |
| [Gradium](#gradium) | The agent's voice: guests talk to it out loud and hear it answer | `src/server/voice/`, `src/web/voice/` | Built (#29, #34) |
| [Vonage](#vonage) | 2FA for staff sign-in; texts urgent jobs to Property Management on call | `src/server/dispatch/`, `src/server/second-factor/` | Built: SMS (#21), 2FA |
| [Tavily](#tavily) | Looks things up on the web: appliance manuals, emergency services nearby | `src/server/lookup/` | Built (#21) |
| [ClickHouse](#clickhouse) | Keeps every event as a log, and counts the case numbers from it (`GET /api/insights/overview`) | `src/server/insights/` | Built (#21) |
| [Aikido](#aikido) | Scans the repo for security problems | GitHub | No scan report in the repo yet |

Every partner sits behind its own module, so the rest of the code never calls a vendor SDK directly. Each module has a fake for tests and for a demo without network: without a key the server uses the fake, and the e2e tests always do. `scripts/smoke-partners.ts`, run by hand, tries the real Tavily, Vonage and ClickHouse with the keys from `.env` and never prints them.

## Google Gemini

**The agent.** Everything the agent decides goes through Gemini:

- **Understand the guest.** What the problem is, how urgent it is, whether the guest wants a person.
- **Follow the playbook.** Pick the matching rule and do its steps, for example walking the guest through the thermostat reset before opening a repair job.
- **Open cases and jobs.** Decide which job is needed, how urgent it is and which team it is handed to.
- **Talk to the guest.** Short, warm replies in the guest's language. Guests only hear what they need.
- **Hand over to a person.** Write the handover note and an agent draft for Guest Communication.

The agent no longer proposes rules. When no workflow fitted a case, a workflow is drafted from what the agent did once the case is resolved, for Guest Communication to approve. Code builds that draft from the case's timeline, with no model call.

Uses function calling: every action of the agent is a tool, and its arguments are checked against the tool's zod schema before it runs. One request per decision. Thinking follows the agent level (minimal for Fast, low for Balanced, high for Careful), with 30 s per decision, or a workflow's own time budget. The workflow builder chat and the language help (translations, rewrites, the case brief) use the same key and ask for JSON where they need structure. Without a key, or on any Gemini error, a scripted agent decides instead, so a guest message is never lost. Before the app's first message, the agent also reads the last 10 messages the guest wrote on the booking channel.

- Package: `@google/genai`
- Key: `GEMINI_API_KEY`, from [Google AI Studio](https://aistudio.google.com)
- Model: `gemini-4-neon` by default; `GEMINI_MODEL` picks another. `GET /api/health` names the model that runs
- Side challenge: Best use of Gemini

## Gradium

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

## Vonage

**Securing staff sign-in, and reaching the person on call.**

- **2FA for staff** (built, off unless `STAFF_2FA=on`). Guest Communication, Property Management, Central Ops and FinOps see door codes, guest details and money. After the password, Vonage Verify sends a code by SMS (to `DEMO_SMS_TO` in the demo). Until our server has checked it, the access token hook gives the session no role, so row-level security shows it nothing. A code lives 5 minutes and takes 5 tries; at most 3 codes per colleague in 15 minutes, 30 s apart. Without real SMS, a fake accepts `123456`. Owners and guests sign in without it.
- **Urgent alerts** (built). When an urgent job lands with Property Management at night or at the weekend, casework queues an SMS to the colleague on call in the same transaction as the job, and a dispatch worker sends it through Vonage, with retries. For the demo, `DEMO_SMS_TO` sends every SMS to our own phone; the data's numbers get texts only with `VONAGE_REAL_RECIPIENTS` set.
- **Later: phone calls.** A number guests can call, with the audio passed to Gradium.

- Package: `@vonage/server-sdk`
- Keys: `VONAGE_API_KEY`, `VONAGE_API_SECRET`
- Side challenge: Lock It Down with 2FA

## Tavily

**Looking things up**, when the answer isn't in Arbio's data:

- **Appliance manuals.** The unit's data names its boiler or washing machine; Tavily finds the reset steps, so the agent can guide the guest without sending anyone.
- **Help nearby.** An emergency locksmith or pharmacy close to the apartment, at night or at weekends.
- **Local information** for guests: transport, opening hours, events.

The agent cites where a fact came from, and never treats a web result as a playbook rule. It is the agent's `webLookup` tool: the guest's personal data is taken out of the query, and each lookup is written on the case's timeline.

- Package: `@tavily/core`
- Key: `TAVILY_API_KEY` (credits after hackathon check-in)
- Side challenge: Best use of Tavily

## ClickHouse

**Every event, kept for insight.** Each event in a case or job (guest message, job taken, technician booked, case resolved) is also written to ClickHouse. What it feeds:

- **Numbers per case.** `GET /api/insights/overview` answers them from one query over the log: cases opened and resolved today, with and without a person, cases in *Needs you* now, the median first reply and time to fix. No screen shows them now: the cards were taken off the Overview when it was redesigned (#108).
- **Later: patterns.** Units with the same problem again and again, time to fix per team, which rules the agent uses most.

Postgres (Supabase) stays the record of what is true now; ClickHouse holds the history for analysis. The server ships new events after every change to a case and every 30 s. Without keys, an in-memory log stands in, refilled from Postgres at start.

- Package: `@clickhouse/client`
- Keys: `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, from a ClickHouse Cloud service
- Side challenge: Best Build on ClickHouse

## Aikido

**Security scanning.** Aikido checks a connected GitHub repo on every push for leaked secrets, vulnerable dependencies and risky code. No scan report is in this repository yet, so we do not count it as in use. Checked by hand on 29 Nov: no key in any commit of any branch, and `npm audit --omit=dev` finds 0 vulnerabilities.

It backs up what the code already does:

- Secret keys only on the server; only `VITE_` variables reach the browser.
- Row-level security on every table; guests only ever see their own guest-visible rows.
- Colleagues type an SMS code after the password (`STAFF_2FA=on`); Property Management only sees its own city's jobs.

- Setup: sign in at [aikido.dev](https://www.aikido.dev) with GitHub and connect the repo
- Side challenge: Most Secure Build

## Not a partner, but part of the stack

Supabase (database, sign-in, live updates, and `pg_cron` for the background pass online), React and Vite (web app), Hono on Node.js (server), Vercel (hosts the web app and runs the server as one Function). See [README.md](../README.md).
