---
user-invocable: true
name: write-ui-tests
description: 'Decide when a screen deserves a render test and write it in the slow tier: a component rendered in a fake browser to prove the parts fit together and stay reachable by keyboard and screen reader. Use before adding or proposing any test that renders a component.'
---

# Write UI Tests

A UI test renders a component in a fake browser (jsdom with React Testing
Library) and uses it the way a person would. It answers what a unit test
cannot: does clicking the button actually reach the module, and can someone
find the control without a mouse.

UI tests are slow, so they never run in the quick PR check. They live in their
own tier with the end-to-end tests. Logic is never tested here: it belongs in
a plain function with a fast unit test (the `write-unit-tests` skill).

## 1. Decide: unit test, UI test, or neither?

| The question | Where it is answered |
|---|---|
| Is the decision right? (which items match, who may do it, which message a failure gets) | **Unit test**, fast tier. Move the decision out of the component first |
| Does using the screen reach the module? (Add a node, the change is sent, the canvas shows it) | **UI test** |
| Does the screen follow the state it is given? (read only hides editing, a failed save offers Retry) | **UI test**, when getting it wrong would let someone lose or change work |
| Can a control be found and used by keyboard and screen reader? | **UI test**, for the main controls of a screen |
| Does it look right? (spacing, colour, light and dark) | **Neither.** Check it by hand |
| Does a whole journey work across the app? (start the app, build, run, see the result) | **End-to-end test** |

A UI test has to protect a path someone uses. Keep them few: a test for every
component makes this tier as slow as the one it replaced.

- **One file per screen, a handful of journeys per file.** A large screen, such
  as the editor, may split by area: `editor.ui.test.tsx`,
  `editor-steps.ui.test.tsx`.
- **Regression tests do not count towards the handful.** A bug's test stays, and
  goes in the file of the screen it happened on.
- **A new file is only for a new area,** never for one more test or one more bug.

## 2. Say what you added

Same as unit tests: write them without asking first, and say which paths they
protect and what each checks, in plain words.

## 3. Bug fixes: red first

A bug that lives in the wiring (the logic is right, but the screen does not
reach it or does not follow it) gets a render test. A wrong decision gets a unit
test instead (the `write-unit-tests` skill).

1. Write the test in the screen's existing file, using the screen the way the
   person did when it went wrong.
2. Run it and see it **fail** for the reason the user saw.
3. Fix the code.
4. Run it and see it pass.

Name it after the symptom:
"going back right after typing still keeps the name", not
"flushes the save queue on unmount".

## 4. How to write one

**Use it like a person.** Find controls by role and name
(`getByRole('button', { name: 'Undo' })`), by label (`getByLabelText('Title')`)
or by visible text, because that also proves a person can find them. Never by
CSS class or component structure. Use a test id only for an area with no role
or name, never for a control. Act through `@testing-library/user-event` (`await user.click`,
`await user.type`, `await user.keyboard('{Escape}')`), never `fireEvent`.

**Check what a person would see,** or what reached the module: the node on the
canvas, the save line saying "Draft saved", the changed draft in the fake
module. Never that a handler or a function was called.

**Real modules behind the screen.** Render the real screen with the real
client, handed in the way the app hands it in, on a test host: the domain's
real modules on an in-memory store, reached through the same routes
(`@pandaos/automations-test-host`, rendered by `renderAutomations()`). The
screen then meets real saving, locks and refusals, and no second copy of the
rules can drift. Set up a starting point through the host (another window
holding a draft, saves failing), never by mocking. Never `vi.mock` a module,
never stub a global.

**Seeds use the shared helpers.** Build a starting point with `seedAutomation`,
read it back with `firstAutomation` (both beside `renderAutomations()`), and add
any new shared seed there. Never copy a seed into a test file.

**Time is fake, and it still ticks.** `renderAutomations()` uses vitest fake
timers with `shouldAdvanceTime`, so they move on by themselves and Testing
Library's waiting works. Move past a debounce or heartbeat by hand with `wait(ms)`,
and never sleep. `tooling/test/ui-setup.ts` gives `findBy*` and `waitFor` 3 seconds,
because screens wait on real module calls while the suite runs in parallel. A
longer timeout on one call is a sign of a slow path: find out why, then fix it or
move the wait into one shared helper. Never raise it just to get a test to pass.

**No DOM snapshots.** They break on every markup change and say nothing about
behaviour.

**One journey per test,** named as the person's goal:
"adding Deliver opens its setup and shows what is missing", not
"NodePicker calls onAdd".

**Names and copy:** glossary words (`GLOSSARY.md`), no model or harness names,
commas instead of em or en dashes.

## 5. Allowed exceptions

The real screen on the test host is the default. Only these two step away from it:

- **A hook on its own:** only for a race or timing bug the host cannot stage,
  such as an older answer landing after a newer one. Use `renderHook` with the
  real client, on a transport that holds answers back until the test lets them
  go. See `run-controls.ui.test.tsx`.
- **A component on its own:** only one that takes props and reaches no module.
  See `item-view.ui.test.tsx`.

## 6. Prove the test can fail

Break the wiring it protects for a moment (stop passing the handler, swap a
label), run it, see it red, restore. Once per file is enough.

## 7. Where they live and how they run

- Next to the screen, in `__tests__/`, named `*.ui.test.tsx`:
  `packages/automations/ui/src/editor/__tests__/editor.ui.test.tsx`.
  The name is what puts a test in the slow tier.
- Config `vitest.config.ui.ts` picks up `*.ui.test.tsx` only, in jsdom.
  `vitest.config.packages.ts` excludes them and has no DOM, so a render test
  in the wrong tier fails at once instead of slowing the quick check.
- Run: `npm run test:ui`, or `npx vitest run --config vitest.config.ui.ts <file>`
  while iterating.
- CI: the slow-checks workflow runs them with the end-to-end smoke tests on
  pull requests into `nightly` and `main`, and every night on `dev`. Never in
  the quick PR check.
- Fakes shared with unit tests come from the same `testing` packages.

## 8. Report

Say which paths are now protected and how each was seen failing, not test
counts.

## Never

- A UI test for logic that could be a plain function
- A test for spacing, colour, a style or an icon
- Finding elements by class or structure, or a control by test id
- A DOM snapshot
- Asserting that a handler was called
- `vi.mock` of a module or a stubbed global
- A hook or a lone component rendered outside the exceptions in section 5
- A seed copied into a test file
- Sleeping for real time, or `.only` / `.skip` left in a file
- A UI test in the quick PR check