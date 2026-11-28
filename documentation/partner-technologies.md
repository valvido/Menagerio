# Partner technologies

The Big Berlin Hack partner technologies Menagerio uses, what each one does for guests and Arbio's teams, and where it sits in the code. The words follow [GLOSSARY.md](../GLOSSARY.md).

| Partner | What it does in Menagerio | Code | Status |
|---|---|---|---|
| [Google Gemini](#google-gemini) | The agent's brain: understands the guest, follows the playbook, opens cases and jobs, writes replies | `src/server/model/` | Core |
| [Gradium](#gradium) | The agent's voice: guests talk to it out loud and hear it answer | `src/web/voice/` | First after the main path |
| [Vonage](#vonage) | 2FA for staff sign-in; texts urgent jobs to Property Management on call | `src/server/dispatch/` | Core |
| [Tavily](#tavily) | Looks things up on the web: appliance manuals, emergency services nearby | `src/server/lookup/` | Core |
| [ClickHouse](#clickhouse) | Keeps every event for the numbers on the admin dashboard | `src/server/insights/` | Core |
| [Aikido](#aikido) | Scans the repo for security problems | GitHub | Set up once |

Every partner sits behind its own module, so the rest of the code never calls a vendor SDK directly. Each module has a fake for tests and for a demo without network.

## Google Gemini

**The agent.** Everything the agent decides goes through Gemini:

- **Understand the guest.** What the problem is, how urgent it is, whether the guest wants a person.
- **Follow the playbook.** Pick the matching rule and do its steps, for example walking the guest through the thermostat reset before opening a repair job.
- **Open cases and jobs.** Decide which job is needed, how urgent it is and which team it is handed to.
- **Talk to the guest.** Short, warm replies in the guest's language. Guests only hear what they need.
- **Hand over to a person.** Write the handover note and an agent draft for Guest Communication.
- **Learn.** Propose a new rule from cases that keep coming back, for Guest Communication to approve.

Uses function calling (the agent's actions are tools) and structured output (cases, jobs and rules come back as typed JSON).

- Package: `@google/genai`
- Key: `GEMINI_API_KEY`, from [Google AI Studio](https://aistudio.google.com)
- Side challenge: Best use of Gemini

## Gradium

**The agent's voice.** Guests can talk to the agent instead of typing, and hear it answer with a natural voice:

- **Speech to text.** The guest's words are transcribed live. Gradium detects when the guest has finished speaking, so the agent answers at the right moment.
- **Text to speech.** The agent's reply is spoken back, with the first audio in under 300 ms.
- **Languages.** English, German, French, Spanish and Portuguese.
- **Where.** A microphone button on the guest chat, and the voice screen from the sign-in page ("Can't get in? Talk to us now").
- **Later.** Live assist: transcribing a call between a guest and Guest Communication, one stream per speaker, so the agent can suggest what to say. A phone number guests can call would connect through Vonage.

The browser talks to Gradium directly with a single-use token from our server, so the API key never reaches the browser.

- No JavaScript SDK: a small WebSocket client in `src/web/voice/`
- Key: `GRADIUM_API_KEY`
- Side challenge: Best use of voice with Gradium

## Vonage

**Securing staff sign-in, and reaching the person on call.**

- **2FA for staff.** Guest Communication and Property Management see door codes, guest details and owners' decisions. After the password, Vonage Verify sends a code by SMS.
- **Urgent alerts.** When an urgent job lands with Property Management at night or at the weekend, Vonage texts the colleague on call, so nobody has to watch the screen.
- **Later: phone calls.** A number guests can call, with the audio passed to Gradium.

- Package: `@vonage/server-sdk`
- Keys: `VONAGE_API_KEY`, `VONAGE_API_SECRET`
- Side challenge: Lock It Down with 2FA

## Tavily

**Looking things up**, when the answer isn't in Arbio's data:

- **Appliance manuals.** The unit's data names its boiler or washing machine; Tavily finds the reset steps, so the agent can guide the guest without sending anyone.
- **Help nearby.** An emergency locksmith or pharmacy close to the apartment, at night or at weekends.
- **Local information** for guests: transport, opening hours, events.

The agent cites where a fact came from, and never treats a web result as a playbook rule.

- Package: `@tavily/core`
- Key: `TAVILY_API_KEY` (credits after hackathon check-in)
- Side challenge: Best use of Tavily

## ClickHouse

**Every event, kept for insight.** Each event in a case or job (guest message, job taken, technician booked, case resolved) is also written to ClickHouse. That feeds:

- **The admin dashboard numbers.** Cases solved by the agent today, open cases per team, first reply time.
- **Patterns.** Units with the same problem again and again, time to fix per team, which rules the agent uses most.
- **Learned rules.** Cases that keep coming back are where the agent proposes new rules.

Postgres (Supabase) stays the record of what is true now; ClickHouse holds the history for analysis.

- Package: `@clickhouse/client`
- Keys: `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, from a ClickHouse Cloud service
- Side challenge: Best Build on ClickHouse

## Aikido

**Security scanning.** Aikido is connected to the GitHub repo and checks every push for leaked secrets, vulnerable dependencies and risky code. We fix what it finds before submitting.

It backs up what the code already does:

- Secret keys only on the server; only `VITE_` variables reach the browser.
- Row-level security on every table; guests only ever see their own guest-visible rows.
- Staff sign in with 2FA; Property Management only sees its own city's jobs.

- Setup: sign in at [aikido.dev](https://www.aikido.dev) with GitHub and connect the repo
- Side challenge: Most Secure Build

## Not a partner, but part of the stack

Supabase (database, sign-in, live updates), React and Vite (web app), Hono on Node.js (server), React Flow (workflow canvas). See [README.md](../README.md).
