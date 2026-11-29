---
name: build-showcase
description: Build a project so it demos and documents itself. Run it every time a pull request is opened, so the README is updated with what the PR ships before it merges.
version: 1.0.0
metadata:
  hermes:
    tags: [build, readme, screenshots, hackathon, demo, submission]
    related_skills: [repo-presentation, skill-repo, hackathon-prep]
---
# Build Showcase
How to build a project stage by stage so that every stage leaves a screenshot and a commit behind, and the repository ends up explaining itself: idea, process, tech, reproduction.
The reference is Little Big Questions (github.com/victordiaz/little-big-questions): 36 commits, 18 to 19 October 2026, one hackathon, judge-facing repo. This skill encodes what actually happened there, in order. In this repository its checker is `npm run check:docs` (`scripts/check-docs.ts`): links, pictures, the README's numbers and project layout, the API and the environment variables, each against the code.
## When to Use
- **Every time a pull request is opened.** Before the PR is ready for review, run the README pass below so the README describes what the PR ships. No PR merges with the README behind the code.
- Building anything that will be judged, reviewed, demoed or sent to someone: hackathons, portfolio repos, client demos, portfolio-grade side projects.
- A repo exists and the README is behind the code, or there is no README at all.
- Someone asks to replicate how Little Big Questions was built and presented.
- Not for throwaway spikes, private scripts or forks with no original work.
## The One Thing To Understand First
A repo does not get documented at the end. It gets documented while it is being built, because at the end you no longer remember which approach failed or why, and the UI you would screenshot has already changed.
But there are two passes, not one. During the build, docs are written per feature. After the pitch or demo, there is a short second pass where the README gets refocused on what the product turned out to be, and the UX gets fixed from what people actually did in front of it. Both passes are in the real LBQ log and both matter.
## On Every Pull Request
Run this pass on the PR branch, after the code is pushed and before review:
1. Read the PR diff and its description. Name what a user, operator or judge can now see or do that they could not before.
2. Update the README sections the change touches: what it is, the feature list, the tech table (Stage 4), running it (Stage 6). Remove anything the PR made untrue.
3. If the PR changes something visible, capture or replace its screenshot in `jury-technical-documentation/images/` (Stage 5 recipe), in the state the README text describes.
4. Run `npm run check:docs` and fix what it names: a broken link, a picture nothing shows, a test count or a module folder the README has behind, a route or a variable the docs leave out.
5. Commit the README and images to the same PR branch, in the same voice as the feature commit (see Commit Rhythm), e.g. `Show the operator copilot suggestions in the README`.
6. If the PR changes nothing a reader of the README would notice (refactor, tests, CI), say so in the PR description and change nothing.
Gate: after merge, the README on `main` matches what `main` does.
## The Real Timeline (what this skill reproduces)
```
Oct 18 12:24  skeleton: scene, generated assets, 3D viewer        <- looked like the product before it worked
Oct 18 14:18  first end to end: story pipeline plays on the TV   <- one real input, one real output
Oct 18 14:23  project renamed                                    <- idea crystallised
Oct 18 15:34  news pipeline, narrated stories, poster opening
Oct 18 15:43  repo layout tidied
Oct 18 16:23  partner evidence: LoRA, training images, film
Oct 18 16:37  README: intro tightened, tech listed
Oct 18 16:49  animated tour next to the film in the README       <- the GIF
Oct 18 16:53  generated news committed so the deploy shows it    <- real artifacts in the repo
Oct 18 16:55  live URL linked
Oct 19 06:54  README refocused on the newsroom agent, tech got its own table
Oct 19 07:48  link previews and favicon
Oct 19 08:00  welcome card reworked so it is not a wall of text
Oct 19 09:22  iOS: video on canvas, loading screen, TV power button
Oct 19 14:30  final visual polish
```
Two shapes stand out and are the whole point. Everything until the rename was building; between 16:23 and 16:55 the repo became presentable; the next morning the README was rewritten for what the thing actually was, and the UI was fixed from demo feedback.
## Stage 0: The Idea, In Four Lines
Write these before opening an editor. They go into the README later almost unchanged.
1. **What it is:** `[thing] for [who], so that [what changes]`. One sentence, no adjectives.
2. **The 10 second test:** what does a 10 second GIF of it show? If you cannot answer, the idea is not visual enough for a hackathon.
3. **The partner test:** which tool is load bearing? Name the call, not the logo. If removing it changes nothing visible, it is decoration.
4. **The honesty test:** what is actually hard here, and what will still be fake at submission? Write it down now, it becomes the caveat section.
If line 1 needs two sentences, cut scope until it fits in one.
## Stage 1: Collect The Visual Reference Before Building
Before code, gather what the thing should look like.
```
images/refs/            brand assets, product photos, reference shots (not shipped in the README)
jury-technical-documentation/images/reference.jpg  the one image that sets the look
```
LBQ committed brand wordmarks, reference product photos and a lighting series before it had a working pipeline. Every later screenshot was measured against them.
Gate: you can point at one image and say "it should feel like that".
## Stage 2: Skeleton With Real Assets, Never Gray Boxes
First working version renders the real look with fake or partial data. Not a wireframe, not lorem ipsum, not a placeholder card.
Captures to make in this stage:
- one still of the skeleton that already looks like the product
- for 3D or generated work, a progress series: `blender-progress.jpg`, `lighting-iterations.jpg`
Gate: a screenshot exists that a stranger would believe is the finished product.
## Stage 3: One End To End Flow, One Real Artifact
Pick the single path that produces an output a judge can look at without running anything: a story, a deck, a report, an image, a filled form.
Rules:
- Real input, real output, both committed.
- The generated artifact lives in the repo (LBQ committed the generated news so the deployed app actually showed it).
- If the output needs a paid API, commit one produced result so the demo works without a key.
Captures: before and after of the same flow, same crop.
Gate: the README could already tell one honest end to end story with real files.
## Stage 4: Every Partner Gets A Row And A Proof
Add this table as you integrate, not at the end.
| Part | Tool | What it does | Proof |
|---|---|---|---|
| concept art | FLUX | generates style frames | `jury-technical-documentation/images/refs` plus the LoRA card |
| film | BFL LoRA | renders the Balthazar look | `bfl-challenge/film.mp4` and training images |
For each partner, the evidence is: the exact call or component, the artifact it produced, what visibly breaks without it, and a command or link that proves it ran. A logo and an import statement are not evidence.
Gate: four partners, four artifacts, four rows.
## Stage 5: Capture Media Per Stage, Not At The End
This is the part everyone skips. Every stage in this skill ends with a screenshot committed to `jury-technical-documentation/images/`, named for the step, not the date.
Series LBQ shipped, and the pattern to copy:
- `story-step-1.jpg` ... `story-step-4.jpg` for a four step process
- `lighting-iterations.jpg`, `blender-progress.jpg` for visual convergence
- `crt-sequence.jpg` for an animation sequence
- `app-overview.jpg` the single hero still, 1600 px wide
- `app-demo.gif` the working product, 900 px wide, under 2 MB
Capture recipe:
- Set the app to the state the section describes: fixed seed, fixed data file, animations paused on a good frame, no cursor, no devtools.
- Stills through `browser_exec` `capture_screenshot()` at 1440x900, device scale 2, then crop to the interesting region.
- Motion: record mp4, trim 6 to 12 seconds, palette-convert:
```sh
ffmpeg -i raw.mp4 -vf "fps=15,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse" -loop 0 jury-technical-documentation/images/app-demo.gif
```
Gate: every claim in the README has an image, a table or a number next to it, and the image was captured in the state the text describes.
## Stage 6: Reproduce
A reviewer must reach the output without a call with you.
- `README` Running it: exact commands in the order you typed them, env var names only, ports, local URLs, the flags that matter.
- `Dockerfile` when it deploys somewhere (LBQ added one at 16:42, before the README polish, because deploy blockers found late cost the demo).
- Committed generated artifacts so the deployed build shows real content.
- A clean clone test: new directory, follow only the README, hit the output.
- Numbers re-read from a real run, never from memory. A test count is the one the run prints (`Tests  2001 passed`), not the number of tests written: a table test runs once per row.
Gate: `git clone` into a temp dir, README only, output reached. Timestamp it.
## Stage 7: After The Pitch, Refocus And Polish
The second pass, done the same night or next morning. This is where the repo becomes convincing.
Docs side:
- Rewrite the intro around the mechanism that people actually asked about. LBQ's README was refocused on the newsroom agent because that is what judges responded to.
- Move the tech list into its own section as a table with a "what it does" column.
- Rewrite any intro that is a wall of text into a card, a sentence and a button.
- Add link previews and a favicon.
UX side, from watching real people use it:
- Fix the first 10 seconds: loading screen, what to press, what happens on tap.
- Fix the platform that broke on stage: for LBQ it was iOS video, canvas painting and the TV power button.
- Remove hints and shots that only exist to explain the demo to yourself.
Gate: a stranger opens the repo and, without scrolling twice, knows what it is, sees it working and sees one real result.
## Who Did What
A judge or a reviewer wants to know who built which part, and a team forgets it faster than it forgets the code. Write it down while it is still true, and let git carry the proof.
While building:
- Each person commits and opens pull requests under their own name and GitHub handle. One name per person: fix `git config user.name` and `user.email` on day one, so `git shortlog` does not split one person into three.
- The pull request says who built it and who reviewed it. A pairing session names both. Work done with an AI assistant is still that person's pull request: say which assistant, once, in the README, not in every commit.
- Work that leaves no commit (the pitch, the video, partner accounts, the deploy, user tests) goes into the pull request description or the README as it happens. Git will never show it.
In the README, the Team section is a table, not a list of names:
| Who | What they built |
|---|---|
| Name · handle | The parts they own, named as a reader sees them (the voice call, the event log), not as file paths |
Rules for that table:
- Every cell can be checked. Before writing it, read `git shortlog -sn --no-merges` and `git log --no-merges --author=<name> --format=%s`, and name only what those show, plus the no-commit work the person confirms.
- Name areas, never percentages or commit counts. Squash merges, generated files and seed data make the numbers lie.
- Shared work is named as shared. Nobody is left with "helped" or "support".
- Link the merged pull requests and give the `git shortlog` command, so the reader can check it without asking.
- Each person reads their own row before it merges. It is their name on it.
On every pull request: if the PR adds an area nobody is credited for yet, add it to its author's row in the same PR.
Gate: a stranger can name what each person built, and each row holds up against `git log --author`.
## Commit Rhythm
One commit carries the feature, its docs and its image together. The message names the thing built, never the activity.
```
Add the news pipeline, narrated stories and the poster opening
Commit the generated news so the deployed app shows it
Show an animated tour of the app next to the film in the README
Rework the welcome card so it isn't a wall of text
```
Not: `update docs`, `fixes`, `final`, `wip`, `polish readme`.
## Ready To Submit Checklist
1. Repo public, and `git log --all` searched for keys and data.
2. `npm run typecheck && npm run lint && npm run check:docs` passes, and the Checks workflow is green on the pull request.
3. Demo video under the event limit, linked in the README and in the submission form.
4. Every partner technology has a row, an artifact and a proof.
5. The caveat and the known limits are written down, not hidden.
6. Handles and licenses credited: people, data sources, generated assets, trademarks.
7. The Team table says who built what, each person has read their own row, and it matches `git log --author` (see Who Did What).
## Pitfalls
1. **Documentation at the end.** Produces a README describing an older UI, with the reasoning gone. Write per feature.
2. **Gray boxes and lorem ipsum.** It reads as unfinished and it is the first thing a judge sees.
3. **Screenshots taken once, at the end.** You lose the iteration story, and the iteration story is the credibility.
4. **Tech table written last.** You forget what each tool actually did, so the table fills with logos.
5. **GIF over 2 MB.** Mobile gives up. Cut seconds, not quality.
6. **Secrets in a public repo.** One leaked key and every key in the project is revoked, usually mid demo.
7. **The pitch teaches you the product.** If people misread it on stage, the README intro is wrong too. Fix both the same night.
8. **A perfect repo with no working demo.** The demo is the product. The repo proves it.