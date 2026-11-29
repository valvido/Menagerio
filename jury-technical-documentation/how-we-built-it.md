# How we built Erio

Two people built Erio in a weekend: 135 pull requests in the core build (see [The build, hour by hour](#the-build-hour-by-hour)). That pace came from working with AI coding agents. We did not just prompt them; we wrote down how we want code designed, tested, reviewed and documented, and put that into the repository as **skills** the agents load before they work. This page describes the tools we used, our workflow from plan to merge (agentic, but steered by the skills and checked by us), and the skills we wrote.

## Two models, two jobs

| Tool | What we used it for |
|---|---|
| **Claude Code** | Most of the implementation, by both of us, throughout. The plan, the server, the database, the screens, the tests and these docs were written with it, one work package per pull request. Every pull request was reviewed with our `code-review` skill before it merged |
| **Google Gemini 4 Neon** (`gemini-4-neon`) | The interactive visualizations, such as the 3D Playbook brain and the Agents circuit. We found it very strong at building and rendering this kind of interactive, animated visual work, so we gave those screens to it |

Gemini 4 Neon is also the model inside the product: the guest agent runs on `gemini-4-neon` by default ([ai-agent.md](ai-agent.md)). So Gemini both helped build Erio and runs it.

## Our workflow: very agentic, steered and checked by us

Most of the code was written by agents, often several at once. We did not hand the project to them and hope. We steered them through the plan and the skills, and we checked and improved what they made, on every pull request.

```mermaid
flowchart LR
    plan["Plan and scenarios<br/>written by us first"] --> agent["An agent builds one package<br/>in its own worktree<br/>(implement skill)"]
    agent --> tests["Tests with the code<br/>(write-*-tests skills)"]
    tests --> local["Local checks<br/>typecheck, lint, related tests"]
    local --> pr["Pull request on GitHub<br/>with a full description"]
    pr --> ci["GitHub Actions: Checks"]
    pr --> review["Review: code-review skill,<br/>then us, by hand"]
    ci & review --> fix["Fix what was found"]
    fix --> merge["Merge to main"]
    merge --> migrate["Migrations applied<br/>to the hosted database"]
```

1. **We wrote the plan first.** [user-scenarios.md](user-scenarios.md) says what must work out for each person, and an implementation plan cut the app into work packages with what each one needs ([what we built, package by package](architecture-overview.html#built)). An agent builds against those documents, not against a loose prompt.
2. **An agent builds one package.** Following the `implement` skill it works in its own git worktree and branch, so up to three agents built at once without touching each other's files.
3. **Tests come with the code.** The test skills decide what gets a test and where. A rule gets a unit test, every bug fix starts with a test that reproduces it, a screen's wiring gets a render test, and a whole user scenario gets one browser test. Arbio's own situations S01 and S02 run as tests through the same `casework.handle` the app uses. The four tiers and their counts are in [testing.md](testing.md).
4. **Checks before the pull request.** Typecheck, lint and the tests related to the change, run by the agent. A skipped or failing check is reported in the pull request, never left out.
5. **One pull request per package on GitHub,** with a description a person can review without reading the chat: what changed, the tests, the decisions, how to try it, the checks, what is left open.
6. **GitHub Actions on every pull request** ([checks.yml](../.github/workflows/checks.yml)): types, lint, the unit tests that need no database, the render tests, and the build as Vercel runs it. When a pull request that changes the database merges, [migrate.yml](../.github/workflows/migrate.yml) applies its migrations to the hosted Supabase project.
7. **Review, by the skill and by us.** The `code-review` skill reviews every diff for real problems: access control, row-level security, races, data loss. Then we reviewed by hand: we read the diffs, ran the app and played the scenarios as guest and colleague, checked the screens in light and dark and on a phone, and sent findings back to be fixed. Some reviews turned into pull requests of their own, for example [#70](https://github.com/valvido/Menagerio/pull/70) (a flood cap on *Can't get in?*, the builder chat's history) and [#73](https://github.com/valvido/Menagerio/pull/73) (workflow access, held cases, waits, job guards, *Try it*, timers).
8. **Improve, then merge.** A pull request merged once its checks passed and the review found nothing serious. What we learned went back into the skills and CLAUDE.md, so the next agent started from it. The note on the [demo sign-in](data-and-security.md#demo-sign-in-no-sms-code-on-purpose) in the `code-review` skill is one example.

What stays with people: what to build and in which order, the user scenarios, how the screens look and feel, and checking by hand that the result really works for the guest and the team.

## The skills

A skill is a Markdown file in [.claude/skills/](../.claude/skills/) with a name, a one-line description of when to use it, and the instructions an agent follows. The agent loads the matching skill before it starts the work the skill covers, so every agent works the same way, whoever started it. [CLAUDE.md](../CLAUDE.md) lists the skills with when to use each one, and says which test skill fits which question.

We wrote seven:

| Skill | When it is used | What it makes the agent do |
|---|---|---|
| [implement](../.claude/skills/implement/SKILL.md) | Building a work package or a feature | One git worktree, one branch and one pull request per package, so several agents can build in parallel without touching each other's files. Checks first that the worktree sees the latest `main`. Ships logic together with its tests, runs typecheck, lint and only the tests related to the change, runs `code-review` and fixes what it finds, then writes a pull request a person can review without reading the chat: what changed, tests, decisions, how to try it, checks, what is left open. A skipped or failing check is reported, never left out |
| [codebase-design](../.claude/skills/codebase-design/SKILL.md) | Designing or restructuring code: a module's interface, where a seam goes | A shared vocabulary (module, interface, seam, adapter, depth, leverage, locality) and the deep-module principle: a lot of behaviour behind a small interface. This is why every partner sits behind a seam with a fake, and why every change to a case goes through one call, `casework.handle(event)` ([architecture.md](architecture.md)) |
| [write-unit-tests](../.claude/skills/write-unit-tests/SKILL.md) | Any test that does not render a component, and every bug fix | Decides what deserves a test: rules, validation, limits, state, concurrency and every bug fix get tests, edge cases included; layout and wiring do not. A bug fix starts with a red test that reproduces it. Every new test is proven able to fail by briefly breaking the rule it protects. No mocked modules, no `.only`, no tests written for coverage |
| [write-ui-tests](../.claude/skills/write-ui-tests/SKILL.md) | A test that renders a component | Only for what a unit test cannot answer: that using a screen reaches its module, and that the main controls can be found by keyboard and screen reader. Logic moves out of the component into a plain function with a unit test first |
| [write-e2e-tests](../.claude/skills/write-e2e-tests/SKILL.md) | A Playwright test, or a change to [user-scenarios.md](user-scenarios.md) | One test file per user scenario, in a real browser against the real app, server and database. One test for the main path and one per branch where a mistake hurts a person (locked out, a job lost, a door opened for the wrong person). The scenario is written first; the test follows the document |
| [code-review](../.claude/skills/code-review/SKILL.md) | Reviewing a diff, a branch or a pull request | A scored review that knows this project: the access model, row-level security, the service-role client, the import borders, the partner services. It reports real problems only (bugs, security holes, data loss, broken access control, races), classified as critical, important or nice-to-have, with file and line. It never edits code, and it lists what it must not report, such as style, naming, and the [deliberate demo sign-in](data-and-security.md#demo-sign-in-no-sms-code-on-purpose) |
| [build-showcase](../.claude/skills/build-showcase/SKILL.md) | Every pull request, before review | Keeps the README and these docs in step with the code while it is built, not at the end: updates the sections the change touches, and replaces screenshots in [images/](images/) |

The test skills split the work so each question is answered in the cheapest place: a rule in a fast unit test, a screen's wiring in a render test, a whole scenario once in the browser, and looks by hand. [testing.md](testing.md) describes the tiers that came out of it.

## Why the skills improve the agents' output

- **The same standard on every pull request.** Seven skills, loaded by whichever agent does the work, meant 135 pull requests designed, tested and reviewed the same way, by two people and many agent sessions.
- **Parallel work without collisions.** `implement` puts each package in its own worktree and branch, so up to three agents built at once ([the three lanes](architecture-overview.html#built)).
- **Tests that protect something.** The test skills ask what a test protects before writing it, and make the agent prove a new test can fail. The result is many tests on the rules that matter (doors, money, stay changes, access) and none on layout.
- **Reviews that find real problems.** `code-review` knows the access model, so it looks where this codebase can actually break, and its "do not report" list keeps it from burying real findings under style notes and known, deliberate choices.
- **Docs that follow the code.** `build-showcase` updates the README and these docs in the same pull request as the change. During the build a docs check also ran on every pull request; it was removed afterwards because it blocked pull requests over wording, and the docs are now kept current by hand.

## Other context the agents read

- [CLAUDE.md](../CLAUDE.md): the domain in ten lines, the architecture, the layout, the commands and the skills table. Every agent session starts with it.
- [GLOSSARY.md](../GLOSSARY.md): the words for stays, teams, cases, jobs and the agent, and the words we avoid, so code, screens and docs use one language.
- The implementation plan and [user-scenarios.md](user-scenarios.md): what to build, in which package, and the scenarios it must satisfy. The packages as built are in [architecture-overview.html](architecture-overview.html#built).
- ESLint's import rules and `tsc` in strict mode: the borders between `web`, `server` and `domain`, enforced in code rather than left to an agent's memory ([architecture.md](architecture.md)).

## The build, hour by hour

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
| 02:16 | Tests and docs follow the code; a docs check on every pull request | The README and `jury-technical-documentation/` are checked against the code before anything merges |
| 02:17 | The Playbook follows Arbio's *How we work*: 18 rules and 16 live workflows | A live workflow for each process Arbio wrote down, and for the situations it does not cover |
| 02:28 | The case brief: the agent sums up a case for the colleague who opens it | What happened, the facts and the next steps, at the top of the case |
| 02:32 | Stay longer in another apartment: `extendStay` offers it when the next guest is in the way | The guest gets another free apartment, the same building first, instead of a no |
| 02:35 | The Agents overview, drawn as a 3D circuit | The four agents on one screen, with Agent control's switches beside them |
| 03:02 | Parking: the agent holds the garage space, sends the payment link, books it once paid | A paid extra, settled without a person |
| 04:02 | The Playbook brain and its ontology in 3D | What the agent knows, and the blueprint every record fits, each on one screen |
| 03:49 to 04:41 | The README: the agents and their workflows, 26 tools, parking, the 3D brain; then a lean README with the details in `jury-technical-documentation/` | The README loads in half the bytes; this page is one of those details |
| 10:55 | The Playbook brain reworked into 3D architectural sectors around the Helios core, and one-click demo sign-in | Six extruded knowledge decks with drag-to-orbit 3D view, place *AI briefs* with 3D beams, *Ask the AI Brain*, and *Needs checking* in one full-bleed workspace |

Three things changed on the way. The product was called Menagerio until Saturday evening and is Erio where people read it; the code keeps the old name. A separate demo page with a "world player" was built and then removed, because a button that played the case in the browser explained it better; that button was removed too, the last night, because it did not work reliably. And the README was rewritten more than once, each time for what the product had turned out to be.
