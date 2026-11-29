---
user-invocable: true
name: implement
description: 'Implement a work package or a feature as one PR per package: one git worktree and one branch, logic shipped together with its own tests (written with the write-*-tests skills), pushed to GitHub with a full PR description, merged once the unit tests related to its changes pass and a code review found nothing serious. Never runs the whole test suite on a PR; e2e only for a big feature. Use when the user asks to implement, build or ship a package, a phase or a feature from the plan.'
---

# Implement

Build a package from the plan in its own git worktree, check it, push it and
open **one PR** that a person can review on GitHub without reading this chat.
Speed matters (hackathon): every PR gets typecheck, lint, **only the unit tests
related to what it changed** (never the whole suite) and a code review before it
merges. **End-to-end tests only for a big feature** (see step 3); small and
medium PRs skip them and run unit tests only.

## 0. Before anything

Stop and tell the person if any of these fail. Do not work around them.

```bash
gh auth status                 # must be logged in to github.com
git fetch origin
git status --short             # note uncommitted work on main: worktrees will NOT see it
git log origin/main..main      # unpushed commits on main: worktrees from origin/main will NOT see them
```

If the work depends on uncommitted or unpushed changes in the main checkout,
ask the person to commit and push them first (or ask whether to base on local
`main` instead).

Read, in this order: `CLAUDE.md`, `GLOSSARY.md`,
what the person asked for (the package, what it needs, the folders it owns;
what was built so far is in section 10 of
`jury-technical-documentation/architecture-overview.html`), `jury-technical-documentation/user-scenarios.md` for the scenarios it
touches, and the screens in `design/screens/` it builds.

## 1. One PR per package

A package is **one branch and one PR** into `main`: its migration, server and
web changes together, each with its tests. Keep the history readable with one
commit (or a few) per layer: database, then server, then web.

Two exceptions get their own small, early PR:

- **Shared contracts** other packages wait for (the event and outcome types in `src/domain/events`, core tables). Ship them first so the others can build on them.
- **A package too big to review**: over roughly 1500 changed lines of hand-written code (generated files and lockfiles don't count). Split it along a seam into two PRs.

If the person already said to go ahead, don't stop to show a plan. Otherwise
list in a few lines what the PR will deliver and which files, and start.

## 2. Branch and worktree

Naming: `p<package#>-<slug>`, e.g. `p1-sign-in`; an early contract PR gets a
suffix, e.g. `p4-casework-events`. Worktrees live next to the repo, not inside it:

```bash
REPO=$(git rev-parse --show-toplevel)
WT_ROOT="$REPO/../Menagerio-worktrees"
git worktree add -b p1-sign-in "$WT_ROOT/p1-sign-in" origin/main
```

Branch from `origin/main` and target `main`. Stack on another open PR's branch
only when the package can't build or pass its checks without that PR's unmerged
code. Then start the PR body with "Stacked on #<n>. Retargets to `main` once #<n>
is merged."

Set up the worktree. Gitignored files the app needs are linked from the main
checkout, never copied or committed:

```bash
cd "$WT"
ln -s "$REPO/.env" .env
ln -s "$REPO/data" data
npm ci
```

Do all the work, commands and file edits inside the worktree. Use absolute
paths under `$WT`. Before every commit, run `pwd` and `git branch --show-current`.

## 3. Build it

Follow the project's own rules:

- Architecture, import rules and module design: `CLAUDE.md` and the `codebase-design` skill.
- Database changes: a **new** timestamped migration (`supabase migration new <name>`), never edit an applied one. Enable RLS on every new table. Run `npm run db:types` after the migration and commit the result.
- Stay inside the folders the package owns (plan, "Each package owns its folders"). If you must touch another package's folder, keep it minimal and say why in the PR.

### Tests, in the same PR

Load the matching skill **before** writing or proposing a test, and follow its
rules on what deserves a test and where it goes:

| What the package adds | Skill | Typical tests |
|---|---|---|
| Logic: rules, validation, parsing, state machines, `casework.handle`, route handlers, RLS policies, a bug fix | `write-unit-tests` | Vitest `*.test.ts` next to the code, edge cases included |
| A screen or component whose wiring or keyboard and screen reader access could break | `write-ui-tests` | Render tests in the slow tier |

End-to-end tests (`write-e2e-tests`, `e2e/<scenario>.e2e.ts`) only for a **big
feature**: one that completes a user scenario or changes a flow across several
people or apps. Then write or update that scenario's file and run only that
file. Everything else (a fix, a screen, a module, a refactor) skips e2e and
relies on unit tests. Also run e2e when the person asks.

- Write the tests while building the logic, not as an afterthought. A bug fix starts with a failing test.
- Don't write tests the skills say not to (layout, looks, pure wiring). Note in the PR what you deliberately left untested and why.

Commit with imperative messages ("Add cases table with guest RLS"). No
attribution or Co-Authored-By lines in commits or PR descriptions.

## 4. Check it

All worktrees share **one** local Supabase (port 54321). Take the shared-stack
lock for `db:reset`, `test:db` and `npm run dev`:

```bash
LOCK="$(git rev-parse --git-common-dir)/menagerio-stack.lock"
until mkdir "$LOCK" 2>/dev/null; do echo "stack busy: $(cat "$LOCK/owner" 2>/dev/null)"; sleep 20; done
echo "$(git branch --show-current) $(date)" > "$LOCK/owner"
# ... shared-stack steps ...
rm -rf "$LOCK"
```

Always release the lock, also when a step fails. A lock older than 30 minutes
whose owner has no running process is stale: say so and remove it.

Every PR, from the worktree:

| Check | Lock? | When |
|---|---|---|
| `npm run typecheck` | no | always |
| `npm run lint` | no | always |
| Related unit tests only: `npx vitest related --run $(git diff --name-only origin/main...HEAD -- 'src/**')` | no | always. **Never the full `npm test`** on a PR |
| That scenario's e2e file only: `npx playwright test e2e/<scenario>.e2e.ts` | **yes** | only for a big feature (step 3) |
| `npm run db:reset` and `npm run test:db` | **yes** | when the package touches `supabase/` or tests need the database |
| `code-review` skill on the branch's diff (`git diff origin/main...HEAD`) | no | always, before merging |

`vitest related` runs the test files that import a changed file, directly or
through other files, so tests of untouched modules are skipped. Run it again
after each fix, not the whole suite. Never run the full `npm run test:e2e`. A quick look in `npm run dev` (with the lock) is
welcome for web packages, not required.

**Code review.** Run the `code-review` skill on the PR's changes. It only
reports; you fix every CRITICAL and IMPORTANT finding in the same branch,
re-run typecheck, lint and the related unit tests, and list in the PR what was found, what
you fixed and what you left open (with why).

A PR is ready when every check above passes and the review has no unfixed
CRITICAL or IMPORTANT finding. If one fails for reasons outside
the package (a missing key, Docker not running), say so in the PR under
**Checks** and open it as a **draft**.

## 5. Push, open the PR, merge

```bash
git push -u origin p1-sign-in
gh pr create --base main --head p1-sign-in \
  --title "Sign-in: guest and staff login, routing to each role's home" --body-file "$SCRATCH/pr-body.md"
```

Write the body to a file in the scratchpad, never to the repo. Written for a
person reviewing on GitHub who did not see your session. Plain words from
`GLOSSARY.md`. No filler:

```markdown
## What this does
Two to four sentences: what a guest, operator or field worker can now do (or
what the next package can now build on), and which plan package and scenario it
belongs to.

## What changed
Grouped by area, one line each, with the file:
- **Tables:** ...
- **Server:** ...
- **Web:** ...

## Tests
Which tests this PR adds, by tier, and what rule each protects:
- **Unit:** `src/domain/roles.test.ts`: maps each Arbio team to the right role; unknown team is rejected
- **Not tested:** layout of the login screen (checked against `design/screens/Login.dc.html`)

## Decisions
Each choice a reviewer might question, and why.

## How to try it
Exact commands and clicks, e.g. `npm run db:reset && npm run dev`, sign in as ..., open `/stay`.

## Checks
Actual results, not intentions:
- [x] typecheck · lint · related unit tests (N passed)
- [x] db:reset + test:db
- [x] code review: N findings, N fixed (list any left open and why)
- e2e: `e2e/<scenario>.e2e.ts` passed, or "skipped, not a big feature"

## Left open
What this PR deliberately does not do, follow-ups, open questions.
```

**Merging.** A PR whose unit tests (plus typecheck and lint) pass and whose
code review findings are fixed may be merged without waiting for a person:
`gh pr merge <n> --squash`. When a coordinator runs the phase (several package
agents in parallel), the coordinator merges and package agents only open PRs.
Never merge a draft or a PR with a failing check. Never push to `main` directly.

After a merge, the next PR in line rebases on `origin/main` (step 7) if it
conflicts or was stacked.

## 6. End of phase: a quick sanity run

When every package PR of a phase is merged, whoever coordinates the phase runs
on up-to-date `main`, holding the lock:
`npm ci && npm run db:reset && npm run typecheck && npm run lint && npm test && npm run test:db`.
No e2e. Fix any failure in one **phase fix PR** (`phase-<A|B|C|D>-fixes`),
reviewed and checked like any other PR, then merge it.

Report the results to the person: PRs merged, review findings fixed and left
open, anything that failed.

## 7. Rebases and fixes

- **Review comments or phase fixes for an open PR:** fix in that worktree, commit, push.
- **Main moved under you:** `git fetch origin && git rebase origin/main`, re-run the checks, `git push --force-with-lease`. A migration whose timestamp is now older than one already on `main` must be renamed to a newer timestamp.
- **The PR you stacked on was merged:** `git rebase --onto origin/main <merged branch>`, `gh pr edit <n> --base main`, `git push --force-with-lease`.

Remove a worktree once its PR is merged or closed: `git worktree remove "$WT_ROOT/p1-sign-in"`.

## Rules

- Never push to `main` directly, never delete a remote branch other than a merged PR's, never merge a draft or a PR with failing checks.
- Never commit `.env`, `data/`, `supabase/seed.sql`, screenshots or other scratch files. Check `git status` before every commit.
- One package, one worktree, one branch, one PR (plus early contract PRs).
- Logic and its tests ship in the same PR.
- Before merging: the related unit tests pass and the `code-review` skill has run, with its serious findings fixed. Never the whole test suite on a PR. End-to-end only for a big feature, and only its scenario's file.
- A PR says what really happened. A skipped or failing check is reported, never left out.
- No attribution or Co-Authored-By lines in commits or PR descriptions.
