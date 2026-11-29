# How Erio was built

In order, from `git log`. Times are Berlin time on 28 and 29 November; one empty first commit is from the evening before.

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
| 20:53, 21:01 | The guest app reworked around one pill; the Demo button | Fewer buttons for the guest, and a demo that needs no account |
| 21:42 | Migrations applied to the hosted project on merge | The live app follows `main` |
| 19:34 to 22:39 | Owners, Central Ops, FinOps, building management | The same case reaches the desks behind the problem |
| 22:31 | Staff 2FA through Vonage Verify | An SMS code after the password, enforced in the access token hook |
| Sun 00:03 | The voice call: heard, not shown | Arbio greets first, and shows *Thinking…* until its reply can be heard |
| 00:12 | Every partner checked with real keys, on the live app | [Built with](../README.md#built-with): a proof per partner, not a logo |
| 00:03 to 00:27 | *Urgent now* on the Overview, the brain's citations on every case, the dashboard on a phone | The most pressing case is the first thing a colleague sees, wherever they are |
| 01:11, 01:12 | The brain eval, and *Resolve case* with a reason | [Does the Playbook brain help?](../README.md#does-the-playbook-brain-help): 14 of 27 runs without it, 27 of 27 with it |
| 01:41 | The Demo button removed, deploys by hand | A demo that did not work reliably is worse than none; the tour at the top is the running app |

Three things changed on the way. The product was called Menagerio until Saturday evening and is Erio where people read it; the code keeps the old name. A separate demo page with a "world player" was built and then removed, because a button that played the case in the browser explained it better; that button was removed too, the last night, because it did not work reliably. And the README was rewritten more than once, each time for what the product had turned out to be.
