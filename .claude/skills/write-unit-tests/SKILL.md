---
name: write-unit-tests
description: 'Decide what deserves a unit test and write it the PandaOS way: logic and every bug fix get tests, layout and wiring do not. Use before adding, changing or proposing any test that does not render a component, when fixing a bug, or when the user asks to test something.'
---

# Write Unit Tests

Test logic heavily and every bug fix. Do not unit test layout, looks, or code
that only wires parts together. Looks are checked by hand. Wiring is covered by
render tests (the `write-ui-tests` skill) or a small set of end-to-end smoke
tests.

There is no coverage target and no rule that every file gets a test. A test has
to protect a rule someone could break without noticing.

## 1. Decide: does this deserve a test?

| The code... | Test it? |
|---|---|
| Makes decisions: rules, validation, parsing, state machines, ordering, limits | **Yes, thoroughly**, edge cases included |
| Was just fixed for a bug | **Yes, always.** One test that reproduces the bug |
| Can break silently: cleanup, locking, concurrency, time, Windows vs Mac paths | **Yes** |
| Stores or reads data (an adapter) | **Yes**, a few tests against the real thing (a temp SQLite file), not a fake |
| Lays out a screen, styles it, shows text or icons | **No.** Check it by hand, light and dark |
| Only connects parts: startup wiring, passing props, forwarding a call, re-exports | **No** |
| Is a thin pass-through to a library | **No** |

UI code is not automatically exempt. A hook or helper inside a UI package that
decides something (undo stack, save queue, which tab opens first) is logic:
move the decision into a plain function and test that function. Never render a
component just to reach the logic inside it.

## 2. Say what you added

Write the tests without asking first, small and deliberate. When reporting back,
say which rules they protect and what each group checks, in plain words.

## 3. Bug fixes: red first

1. Write the test that reproduces the reported symptom.
2. Run it and see it **fail** for the reason the user saw.
3. Fix the code.
4. Run it and see it pass.

Name the test after the symptom, not the code change:
`keeps the draft when a save arrives after the lock expired`, not
`checks expectedChecksum in saveDraft`.

If the bug lives in wiring, it gets a render test instead (the `write-ui-tests`
skill). If it lives in layout, say so and describe how it was checked by hand.

## 4. How to write one

**Test through the published surface.** Call what the module exports (its
interface from `@pandaos/contracts`, or a pure package's exported functions).
Never import a private file, and never assert on internal calls or call counts.
A test that knows the internals breaks on every refactor and protects nothing.

**One exception: a pure decision function in a UI package.** Section 1 moves a
UI decision into a plain function, and a UI package publishes screens, not
those functions. Its test may import that function's file directly, as long as
the file imports no React and the test checks only the function's inputs and
outputs. Hooks, components and anything else private stay off limits, and this
does not apply to non-UI packages, which export what their tests need.

**Check the decision, not the wording.** Assert the status, stage or action a
function decides, or compare against the constant the code itself uses. Check
exact text only where the text is the logic, such as a count, an ordinal or a
name it fills in. Rewording a label should not fail a test.

**Inject, never patch.** Hand the code a fake `Clock`, `IdSource` or store
through the same parameters the app uses. Fakes are written once and shared
(see section 7), never copied into each test file. Do not use
`vi.mock` on modules, do not stub globals. If the code reaches for something it
was not handed, make it injectable first.

**One whole-result check per test.** Prefer a single
`expect(result).toEqual({ ... })` on the full answer over several small checks.
A failure then shows the whole difference, and the test reads as "this input
gives this answer".

**Many cases in table form.** When a rule has many inputs, use `it.each` or a
small local helper so each case is one readable line:

```ts
it.each([
  ['a trigger must come first', addNode(DELIVER, null), refused('invalid-edit')],
  ['only one trigger', addNode(MANUAL, TRIGGER_ID), refused('invalid-edit')],
  ['nothing after Deliver', addNode(DELIVER, DELIVER_ID), refused('invalid-edit')],
])('%s', (_, edit, expected) => {
  expect(applyEdit(draftWithTriggerAndDeliver(), edit)).toEqual(expected)
})
```

**Names are sentences about behaviour**, in the words of the glossary
(`GLOSSARY.md`): "a second window opens the draft read only". No model or
harness names. Commas, never em or en dashes.

**Every test stands alone.** Build fresh state in the test or in `beforeEach`.
No shared mutable objects, no dependence on test order.

**Time is fake.** Advance a fake clock, never wait. A lock that expires after
60 seconds is tested by moving the clock 61 seconds.

**No flakiness sources.** No network, no real timers, no randomness without a
fixed `IdSource`, no reliance on file system ordering. Temp files go in a fresh
directory removed after each test.

**Snapshots only for large outputs** (generated text, a long serialized
structure), never as a shortcut for a small object.

## 5. Every process a test starts is gone when it ends

A test that spawns a process (a helper, a stand-in server, a CLI) owns it and
everything it starts in turn. Nothing it started may still be running when the
test ends, whether the test passed, failed or timed out.

A leak here is silent and adds up. A signal reaches only the process it is sent
to, so killing a parent leaves its children running. They are adopted by
launchd (PID 1), and one with a `setInterval` or an open server never exits.
Every run of the suite adds more, on every machine that runs it. One test file
once left 162 such processes holding 1.9 GB on a laptop.

- **Wait for the exit, do not just send the signal.** In `afterEach`, stop the
  child and await its `exit` event, then set the handle back to `null`.
  `child.kill()` alone returns before anything has stopped.

  ```ts
  /** Stops `child` and waits until it has exited. */
  const stopped = (child: ChildProcess) => new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve()
    child.once('exit', () => resolve())
    child.kill()
  })
  ```

- **A process that starts children passes signals on.** When the code under
  test is itself a wrapper (a helper script, a launcher, a bridge), the fix
  belongs in that code, not in the test: it forwards `SIGTERM`, `SIGINT` and
  `SIGHUP` to its children, and exits when they do. Do not rely on a sandbox,
  a job object or the app's shutdown to clean up after it, because a test runs
  without them.
- **Test that the child dies with its parent.** Have the stand-in child print
  its `process.pid`, stop the parent, wait for it to exit, then check
  `expect(() => process.kill(pid, 0)).toThrow(/ESRCH/)`.
- **Code you cannot change** (a third party binary that ignores signals): spawn
  it with `detached: true` and stop the whole group with
  `process.kill(-child.pid!, 'SIGTERM')`, on Mac and Linux only.
- **Stand-in children that stay up** (`setInterval(() => {}, 1000)`) are fine,
  as long as the rules above stop them.
- **Check the count once.** After writing a test that spawns processes, count
  matching processes with `pgrep -f '<its command>' | wc -l`, run the file,
  and count again. The number must not grow.

## 6. Prove the test can fail

A test that cannot go red is noise. After writing a new test, break the rule it
protects for a moment (flip a condition, remove the check), run it, see it fail,
then restore the code. Do this once per test group, not per case.

## 7. Where tests live and how to run them

- Next to the code, in a `__tests__/` folder: `packages/automations/engine/src/__tests__/edit.test.ts`.
  Lint treats `**/__tests__/**` and `*.test.*` as test files.
- Shared fakes:
  - fakes of a port (`fakeClock`, `sequentialIds`) sit beside the port, in
    `@pandaos/ports/testing`
  - fakes of a domain's slots and data (the in-memory `DefinitionStore`, a
    small node catalog) sit in that domain's `testing` package, for example
    `@pandaos/automations-testing`. Lint lets only test files import it.
  - a stand-in used by one test file only stays in that file.
- A package with tests declares `vitest` and any testing package it uses under
  `devDependencies`, or lint refuses the import.
- Run only what changed while iterating:
  `npx vitest run --config vitest.config.packages.ts <file>`.
  `npm run test:packages` runs them all, and the push check and CI run it too.
  Tests in today's `src/` use that area's existing config instead.

## 8. Report

Say what is now protected and how it was checked ("a stale save is refused,
seen failing with the check removed"), not test counts.

## Never

- A test for a layout, a style, a label or an icon
- A test that only proves a function was called
- `vi.mock` of a module or a stubbed global
- `.only` or `.skip` left in a file
- Tests written to raise coverage
- Characterization tests over old code that is being replaced
- A spawned process, or anything it started, still running after the test ends
- `child.kill()` in cleanup without waiting for the child to exit