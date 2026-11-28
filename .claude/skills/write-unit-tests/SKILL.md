---
name: write-unit-tests
description: 'Decide what deserves a unit test and write as few as protect it: the important rules and every bug fix get tests, layout, wiring and everything else do not. Use before adding, changing or proposing any test that does not render a component, when fixing a bug, or when the user asks to test something.'
---

# Write Unit Tests

This is a hackathon. Tests exist so we can change code without breaking the
rules that matter, not to prove every line works. Too many tests slow every
push and every change, so **write few tests, and only where a break would hurt
and go unnoticed.** When in doubt, leave it out.

There is no coverage target and no rule that every file gets a test.

## 1. Decide: does this deserve a test?

Ask: "If someone broke this, would a guest, operator or field worker be hurt,
and would nobody notice until the demo?" Only a clear yes earns a test.

| The code... | Test it? |
|---|---|
| Makes an important decision: who may do something, which case/ticket owner, state transitions, limits, money, door access | **Yes**, the main path and the one or two edges that matter |
| Was just fixed for a bug | **Yes.** One test that reproduces the bug |
| Can break silently: time, concurrency, cleanup | **Yes, one test** for the risky part |
| A route handler or adapter | **Usually no.** At most one test per module for the riskiest path, not one per route |
| Simple mapping, formatting, sorting, filtering, defaults | **No** |
| Lays out a screen, styles it, shows text or icons | **No.** Check it by hand |
| Only connects parts: wiring, passing props, forwarding a call, re-exports | **No** |
| Fakes, seed data, types, constants, prompts, config | **No** |
| A thin pass-through to a library or service | **No** |

## 2. The budget

- **A new module gets 1 to 5 tests**, not one per function or branch. A large
  module with many real rules may need more; say why in the report.
- **One test per rule**, not one per input. Use `it.each` only when a rule
  genuinely has several inputs that each matter, and keep the table short
  (3 to 5 rows).
- **Don't repeat coverage.** If another test already crosses this path, don't
  add a second one through a different layer.
- **Don't edit tests you don't have to.** A refactor that keeps behaviour
  should keep the tests unchanged. If many tests break on a harmless change,
  they test internals: delete or simplify them instead of patching each one.
- **Delete tests that no longer pay.** If you find a test for something in the
  "No" rows above while working nearby, removing it is welcome.

## 3. Bug fixes: red first

1. Write one test that reproduces the reported symptom.
2. Run it and see it **fail** for the reason the user saw.
3. Fix the code, run it, see it pass.

Name it after the symptom: `keeps the draft when a save arrives late`, not
`checks expectedChecksum in saveDraft`.

## 4. How to write one

- **Test through the module's interface.** Call what it exports. Never import
  its `internal/`, never assert on internal calls or call counts.
- **Check the decision, not the wording.** Assert the status, owner or action
  decided, not the exact text of a message.
- **Inject, never patch.** Hand in a fake clock, id source or adapter the way
  the app does. Reuse existing fakes (`src/server/postgres/testing.ts`,
  `src/web/voice/testing.ts`, the fake adapter beside each seam). No `vi.mock`
  of modules, no stubbed globals.
- **One whole-result check per test**: `expect(result).toEqual({ ... })`.
- **Names are sentences about behaviour** in domain words (case, ticket, owner,
  visibility). Commas, never em or en dashes.
- **Every test stands alone.** Fresh state per test, no order dependence.
- **Time is fake**, never wait. **No network, no real timers, no randomness.**
- **No snapshots** except for large generated output.
- **A test that starts a process stops it** and awaits its `exit` in
  `afterEach`; `child.kill()` alone is not enough.

## 5. Where tests live and how to run them

- Next to the code, in `__tests__/`: `src/domain/jobs/__tests__/jobs.test.ts`.
- **While iterating, run only the file you touched:** `npx vitest run <file>`.
  Run the full `npm test` once, before pushing.

## 6. Report

Say in one or two lines which rules are now protected and what you left
untested on purpose. No test counts.

## Never

- Tests for layout, styles, labels, icons, wiring, fakes, seeds or constants
- Several tests for the same rule through different layers
- A test that only proves a function was called
- `vi.mock` of a module or a stubbed global
- `.only` or `.skip` left in a file
- Tests written to raise coverage or "to be thorough"
- Characterization tests over code that is being replaced
