---
user-invocable: true
name: implement
description: 'Implement a work package from documentation/implementation-plan.md (or any feature) as a stack of small PRs: one git worktree and one branch per logical unit (database, server, web), each shipping its logic together with its own tests (written with the write-*-tests skills), plus separate e2e smoke-test PRs only when a scenario spans units, pushed to GitHub with a full PR description for human review. Use when the user asks to implement, build or ship a package, a phase or a feature from the plan. Never merges.'
---

# Implement

A package from the plan is too big to review as one PR. Split it into
**logical units**, build each one in its own git worktree, check it, push it and
open a PR that a person can review on GitHub without reading this chat.

The person merges. You never merge, never push to `main`, never force-push a
branch someone else has reviewed without saying so in the PR.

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
`documentation/implementation-plan.md` (the package's row, its **Needs**, and
the folders it owns), `documentation/user-scenarios.md` for the scenarios it
touches, and the screens in `design/screens/` it builds.

## 1. Split the package into units

A unit is the smallest change that is **reviewable on its own and leaves `main`
working** if merged alone. The default split, in this order:

| # | Unit | Logic | Its tests | Branch suffix |
|---|---|---|---|---|
| 1 | **Database** | New migration file(s) in `supabase/migrations/`, seed changes (`supabase/seed_app.sql`, `scripts/build-seed.ts`, `supabase/config.toml` `sql_paths`), regenerated `src/domain/db.types.ts`, RLS policies | Tests of the RLS policies, constraints and database functions against local Supabase (who can read what, what is rejected) | `1-db` |
| 2 | **Server** | `src/server/` routes, modules and adapters, shared types and pure logic in `src/domain/` | Unit tests of the logic and the routes, with fake adapters at the seams | `2-server` |
| 3 | **Web** | `src/web/` screens, layouts and UI kit pieces following `design/` | UI tests where they earn their place, and the e2e test for the scenario the unit completes | `3-web` |
| – | **E2E** (only when needed) | none | End-to-end smoke tests for a scenario no single unit completes | `e2e-<scenario>` |

**Every unit ships its logic and its tests together.** A PR that adds logic
without the tests that protect it is not ready. A reviewer should be able to see
in one PR both what changed and how it is proven. Which tests a unit gets is
decided by the test skills, not by habit (see step 3).

**A separate E2E unit** is the exception. Use one only when a scenario
can't be tested inside one unit:

- the scenario crosses several packages or roles (a guest reports in the guest app, an operator takes over in the admin dashboard), and those are built in different stacks
- the smoke test needs the whole stack merged before it can run at all
- a scenario test is being added for screens that are already on `main`

An E2E unit branches from `origin/main` once everything it tests is merged. If
it waits on open PRs, it stacks on the top of them. It is the last PR in its
stack. Say in the plan split which scenario from
`documentation/user-scenarios.md` it covers and why it couldn't go in a feature
unit.

Adjust to the package:

- Skip units the package doesn't need (the UI kit is web only; Core data may be database plus a small server unit).
- Split a unit further when its diff would be over roughly 600 changed lines of hand-written code (generated files and lockfiles don't count). Split along a seam, e.g. `2a-server-domain-types` then `2b-server-routes`.
- Shared pieces other packages wait for (the event and outcome types in `src/domain/events`, the core tables) go in their own small, early unit.

Write the split down as a short list (unit, what it delivers, files) and show it
to the person before starting **unless** they already said to go ahead. This is
the one moment the person can cheaply change the shape of the work.

## 2. Branches and worktrees

Naming: `p<package#>-<slug>/<unit suffix>`, e.g. `p1-sign-in/1-db`,
`p1-sign-in/2-server`, `p1-sign-in/3-web`. Worktrees live next to the repo, not
inside it:

```bash
REPO=$(git rev-parse --show-toplevel)
WT_ROOT="$REPO/../Menagerio-worktrees"
```

**PRs go into `main` by default.** A unit branches from `origin/main` and its PR
targets `main`. The person reviews it, then merges or closes it.

A unit is **stacked** on another unit's branch only when it can't build or pass
its checks without that unit's unmerged code (the server needs the new tables,
the web needs the new routes). Then it branches from that branch and its PR
targets it. When the lower PR is merged, the stacked PR moves to `main` (see
"Review fixes and stacked merges"). Don't stack for convenience. If the lower
PR is already merged, branch from `origin/main`.

```bash
# first unit
git worktree add -b p1-sign-in/1-db "$WT_ROOT/p1-sign-in-1-db" origin/main
# next unit, stacked on the previous branch
git worktree add -b p1-sign-in/2-server "$WT_ROOT/p1-sign-in-2-server" p1-sign-in/1-db
```

A unit that does not depend on another unit's unmerged code (e.g. a UI kit unit
next to a server unit) always branches from `origin/main`.

Set up each new worktree. Gitignored files the app needs are linked from the
main checkout, never copied or committed:

```bash
cd "$WT"
ln -s "$REPO/.env" .env
ln -s "$REPO/data" data
npm ci
```

Do all the unit's work, commands and file edits inside its worktree. Use
absolute paths under `$WT`. Before every commit, run `pwd` and
`git branch --show-current` to make sure you are in the right worktree.

## 3. Build the unit

Follow the project's own rules:

- Architecture, import rules and module design: `CLAUDE.md` and the `codebase-design` skill.
- Database units: a **new** timestamped migration (`supabase migration new <name>`), never edit an applied one. Enable RLS on every new table. Run `npm run db:types` after the migration and commit the result.
- Stay inside the folders the package owns (plan, "Each package owns its folders"). If you must touch another package's folder, keep it minimal and say why in the PR.

### Tests, in the same unit

Load the matching skill **before** writing or proposing a test, and follow its
rules on what deserves a test and where it goes:

| What the unit adds | Skill | Typical tests |
|---|---|---|
| Logic: rules, validation, parsing, state machines, `casework.handle`, route handlers, RLS policies, a bug fix | `write-unit-tests` | Vitest `*.test.ts` next to the code, edge cases included |
| A screen or component whose wiring or keyboard and screen reader access could break | `write-ui-tests` | Render tests in the slow tier |
| The last piece of a user scenario, so the whole flow now works | `write-e2e-tests` | Playwright `e2e/<scenario>.e2e.ts`, run against the real app, server and local Supabase |

- Write the tests while building the logic, not as an afterthought. A bug fix starts with a failing test.
- Don't write tests the skills say not to (layout, looks, pure wiring). Note in the PR what you deliberately left untested and why.
- If the scenario's e2e test can't run inside this unit, don't fake it with mocks. Plan an **E2E** unit for it (step 1) and name it under **Left open** in the PR.

Commit in small, meaningful steps with imperative messages ("Add cases table
with guest RLS"). End every commit message with the attribution line from the
system instructions, if one is given.

## 4. Check the unit

All worktrees share **one** local Supabase (same `project_id`, port 54321), and
Playwright reuses whatever dev server is already on port 5173. Two agents
resetting the database or running e2e at the same time will break each other's
results. Take the shared-stack lock for those steps:

```bash
LOCK="$(git rev-parse --git-common-dir)/menagerio-stack.lock"
until mkdir "$LOCK" 2>/dev/null; do echo "stack busy: $(cat "$LOCK/owner" 2>/dev/null)"; sleep 20; done
echo "$(git branch --show-current) $(date)" > "$LOCK/owner"
# ... shared-stack steps ...
rm -rf "$LOCK"
```

Always release the lock, also when a step fails. If a lock is older than 30
minutes and its owner's worktree has no running process, it is stale: tell the
person and remove it.

Run, from the worktree:

| Check | Lock? | When |
|---|---|---|
| `npm run typecheck` | no | always |
| `npm run lint` | no | always |
| `npm test` | no | always |
| `npm run db:reset` | **yes** | always (it also proves the migrations apply from scratch) |
| `npm run test:e2e` | **yes**, and nothing else on ports 5173/8787 | web units, and any unit that changes a user flow |
| `npm run dev`, open the screen | **yes** | web units: look at it next to the design screen |

`db:reset` applies **this worktree's** migrations to the shared database, so
reset again right before e2e, inside the same lock.

Then run the `code-review` skill on the unit's diff
(`git diff <base branch>...HEAD`). Fix every CRITICAL and IMPORTANT finding,
re-run the checks, and list anything you deliberately did not fix in the PR.

A unit is ready only when every check passes. If one fails for reasons outside
the unit (a flaky test, a missing key, Docker not running), do not hide it: say
so in the PR under **Checks** and open the PR as a **draft**.

## 5. Push and open the PR

```bash
git push -u origin p1-sign-in/1-db
gh pr create --base <base branch> --head p1-sign-in/1-db \
  --title "Sign-in 1/3: accounts and roles tables" --body-file "$SCRATCH/pr-body.md"
```

- `--base` is `main`. Use another unit's branch only for a stacked unit (step 2), so the PR shows only this unit's diff. In that case, start the PR body with: "Stacked on #<n>. Retargets to `main` once #<n> is merged."
- Add `--draft` if a check failed or the unit can't stand alone yet.
- Title: `<Package> <n>/<total>: <what it delivers>`.
- Write the body to a file in the scratchpad, never to the repo.

### PR description

Written for a person reviewing on GitHub who did not see your session. Plain
words from `GLOSSARY.md`. No filler. Use this shape:

```markdown
## What this does
Two to four sentences: what a guest, operator or field worker can now do (or
what the next unit can now build on), and which plan package and scenario it
belongs to.

## Stack
1. #12 Database: accounts and roles  ← this PR
2. #13 Server: login routes
3. #14 Web: login screen and routing
Merge in order. Each PR shows only its own changes.

## What changed
Grouped by area, one line each, with the file:
- **Tables:** `profiles` with role from Arbio's team (`supabase/migrations/2026…_accounts.sql`)
- **Access:** guests read only their own reservation (RLS policy `profiles_guest_read`)
- ...

## Tests
Which tests this PR adds, by tier, and what rule each protects:
- **Unit:** `src/domain/roles.test.ts`: maps each Arbio team to the right role; unknown team is rejected
- **E2E:** `e2e/sign-in.e2e.ts`: scenario S01, guest signs in and lands on Your stay
- **Not tested:** layout of the login screen (checked by hand against `design/screens/Login.dc.html`)

## Decisions
Each choice a reviewer might question, and why. Alternatives you rejected.

## How to review
Where to start reading, what matters most, what is generated and can be skimmed
(`db.types.ts`, lockfile).

## How to try it
Exact commands and clicks, e.g. `npm run db:reset && npm run dev`, sign in as
`guest@…` from the seed, open `/stay`.

## Checks
Actual results, not intentions:
- [x] typecheck · lint · unit tests (N passed)
- [x] db:reset from scratch
- [x] e2e: `e2e/sign-in.e2e.ts` (1 passed)
- [ ] skipped: … because …
- Code review: no critical findings; 1 important fixed (…); left open: …

## Left open
What this PR deliberately does not do, follow-ups, open questions for the reviewer.
```

End the body with the attribution line from the system instructions, if one is
given. Add screenshots for web units when you could take them (`npm run dev` with
the lock held). Upload them as PR comments or with `gh`, and never commit them.

After opening every PR in the stack, edit each body so the **Stack** list has all
the PR numbers (`gh pr edit <n> --body-file …`).

## 6. Hand back to the person

Report in the chat, briefly:

- the PR links, in merge order, and which are drafts and why
- decisions the person should look at first
- what is left open, and anything that blocks the next package in the plan

Leave the worktrees in place: review fixes go there. Remove a worktree only after
its PR is merged or closed:

```bash
git worktree remove "$WT_ROOT/p1-sign-in-1-db"
```

## Review fixes and stacked merges

- **Review comments:** fix them in that unit's worktree, commit, push. Then update the branches stacked above it: `git rebase <fixed branch>` in each worktree, re-run the checks, and `git push --force-with-lease`. Note the rebase in a PR comment.
- **After the person merges the bottom PR:** in the next unit's worktree run `git fetch origin && git rebase --onto origin/main <merged branch>`, then `gh pr edit <n> --base main` and `git push --force-with-lease`. Repeat up the stack.
- **Main moved under you** (another package merged): rebase the bottom unit onto `origin/main`, then the rest of the stack, and re-run `db:reset` and the checks. A migration whose timestamp is now older than one already on `main` must be renamed to a newer timestamp.

## Rules

- Never merge or close a PR, never push to `main`, never delete a remote branch. The person reviews, merges and closes.
- PRs target `main` unless the unit is stacked because it truly needs another unit's unmerged code.
- Never commit `.env`, `data/`, `supabase/seed.sql`, screenshots or other scratch files. Check `git status` before every commit.
- One unit, one worktree, one branch, one PR. Don't let unit 3's work leak into unit 1 to save time.
- Logic and its tests ship in the same PR. The only test-only PRs are E2E units, created for the reasons in step 1.
- A PR says what really happened. A skipped or failing check is reported, never left out.
