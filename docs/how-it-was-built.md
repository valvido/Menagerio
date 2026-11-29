# How Erio was built

In order, from `git log --first-parent` on `main`. Times are Berlin time on 28 and 29 November; the first commit, a one-line README, is from the evening before. The core hackathon build ran from Saturday 12:28 to Sunday 04:41 (16 hours and 13 minutes, 135 pull requests merged), followed by Sunday morning polish on the Playbook brain and sign-in flow.

| When | What landed | What it settled |
|---|---|---|
| Sat 12:28 | Vite and React, a Hono server, local Supabase | One repository, web and server sharing `src/domain` |
| 12:48 | Arbio's data pack as tables, and the design files | The app runs on the shape of Arbio's data from the first hour |
| 13:44 | The glossary and the partner plan | Words before code: *case*, *job*, *holder*, and which partner does what |
| 15:01 | Cases, jobs, messages, events, row-level security | Everything that happens is an event; guests can only ever read their own rows |
| 15:22 | Sign-in, the UI kit, the event types | From here, one pull request per package |
| 16:02 | **The agent**: Gemini and the scripted fallback, tools, S01 passes as a test | The first guest message answered end to end |
| 16:26, 17:03 | The management app and the admin dashboard | All three layers of the brief on screen by 17:03 |
| 17:18, 17:26 | S02's lock job, a technician's offer as a decision | Locks, time and partner calls are events like a message |
| 18:06 | The first README, with screenshots | The repo explains itself while it is still being built |
| 18:35 to 21:06 | Conversations, workflows, the Playbook brain, the cases tracker | The knowledge of *what to do* gets a home people can edit |
| 20:53, 21:21 | The guest app reworked around one pill; the Demo button | Fewer buttons for the guest, and a demo that needs no account |
| 21:42 | Migrations applied to the hosted project on merge | The live app follows `main` |
| 19:34 to 22:39 | Owners, Central Ops, FinOps, building management | The same case reaches the desks behind the problem |
| 22:31 | Staff 2FA through Vonage Verify | An SMS code after the password, enforced in the access token hook |
| Sun 00:03 | The voice call: heard, not shown | Arbio greets first, and shows *Thinking…* until its reply can be heard |
| 00:19 | Five of the six partners checked with real keys, on the live app | [Built with](../README.md#built-with): a proof per partner, not a logo |
| 00:03 to 00:27 | *Urgent now* on the Overview, the brain's citations on every case, the dashboard on a phone | The most pressing case is the first thing a colleague sees, wherever they are |
| 01:11, 01:12 | The brain eval, and *Resolve case* with a reason | [Does the Playbook brain help?](../README.md#does-the-playbook-brain-help): seven situations, nine checks, three runs each; 14 of 27 check results pass without it, 27 of 27 with it |
| 01:41 | The Demo button removed, deploys by hand | A demo that did not work reliably is worse than none; the tour at the top is the running app |
| 02:03, 02:04 | The agent stands in for Guest Communication: emails, booked technicians, wifi, compensation; every email it sent readable on the case | The guest is told at every job stage, and a colleague can read what the agent wrote to whom |
| 02:16 | Tests and docs follow the code; a docs check on every pull request | The README and `docs/` are checked against the code before anything merges |
| 02:17 | The Playbook follows Arbio's *How we work*: 18 rules and 16 live workflows | A live workflow for each process Arbio wrote down, and for the situations it does not cover |
| 02:28 | The case brief: the agent sums up a case for the colleague who opens it | What happened, the facts and the next steps, at the top of the case |
| 02:32 | Stay longer in another apartment: `extendStay` offers it when the next guest is in the way | The guest gets another free apartment, the same building first, instead of a no |
| 02:35 | The Agents overview, drawn as a 3D circuit | The four agents on one screen, with Agent control's switches beside them |
| 03:02 | Parking: the agent holds the garage space, sends the payment link, books it once paid | A paid extra, settled without a person |
| 04:02 | The Playbook brain and its ontology in 3D | What the agent knows, and the blueprint every record fits, each on one screen |
| 03:49 to 04:41 | The README: the agents and their workflows, 26 tools, parking, the 3D brain; then a lean README with the details in `docs/` | The README loads in half the bytes; this page is one of those details |
| 10:55 | The Playbook brain reworked into 3D architectural sectors around the Helios core, and one-click demo sign-in | Six extruded knowledge decks with drag-to-orbit 3D view, place *AI briefs* with 3D beams, *Ask the AI Brain*, and *Needs checking* in one full-bleed workspace |

Three things changed on the way. The product was called Menagerio until Saturday evening and is Erio where people read it; the code keeps the old name. A separate demo page with a "world player" was built and then removed, because a button that played the case in the browser explained it better; that button was removed too, the last night, because it did not work reliably. And the README was rewritten more than once, each time for what the product had turned out to be.
