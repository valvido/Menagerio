---
user-invocable: true
name: write-e2e-tests
description: 'Turn a user scenario into an end-to-end test: a real browser drives the real app, server and local database, the way the people in the scenario would. Use before adding or proposing any Playwright test, when a scenario in jury-technical-documentation/user-scenarios.md is added or changed, or when the user asks to test a whole flow.'
---

# Write End-to-End Tests

An end-to-end test runs one **user scenario** from
`jury-technical-documentation/user-scenarios.md` in a real browser: the real web app, the real
Hono server, the local Supabase database. It answers the one question nothing
else can: does the whole situation work out for the people in it, from start to
"Done when".

They are slow and the most fragile tests we have, so there are few of them. A
test that does not stand for a scenario someone would care about is not written.

## 1. Decide: end-to-end, or somewhere else?

| The question | Where it is answered |
|---|---|
| Does a whole scenario work out for everyone in it? (Daniel gets in, Sophie gets the job, Marek sees the case) | **End-to-end test** |
| Is a rule right? (who may unlock, which hours, how many unlocks per stay) | **Unit test** (`write-unit-tests`). The end-to-end test crosses the rule once, it does not walk every edge |
| Does one screen reach its module and follow its state? | **UI test** (`write-ui-tests`) |
| Does the app start, can someone sign in? | **Smoke test**, `e2e/smoke.e2e.ts`, one or two at most |
| Does it look right? | **Neither.** Check it by hand |
| Does an outside service behave? (Gemini, Vonage, Tavily, a lock vendor) | **Neither.** Its adapter is tested on its own; the end-to-end run uses the simulated one |

**The budget:** one file per scenario. In it, one test for the main path and
one test for each branch the scenario names where getting it wrong hurts a
person (locked out, a job lost, a door opened for the wrong person). For
scenario 1 that is: the battery job is done in time, the door opens remotely,
the backup key, the handover to a person. Not every permutation.

A scenario not yet in `user-scenarios.md` gets written there first, in its
format, and agreed with the user. The test follows the document, never the
other way round.

## 2. From scenario to test

Each part of a scenario maps to one part of the test:

| In the scenario | In the test |
|---|---|
| Title and number | File `e2e/s01-late-arrival.e2e.ts`, `test.describe('1. Late arrival, and the door won't open')` |
| **The situation** (unit, reservation, time, device state) | The starting point: seeded data plus the fixed time |
| **What Erio does**, numbered steps | One `test.step()` per step, named in the scenario's words |
| **What each person sees** | The assertions, on each person's own screen |
| **Done when** | The last step: every line checked |
| **What can follow** | Not tested here. It is its own scenario |

```ts
test('the lock dies before arrival, and Sophie changes the batteries in time', async ({ browser }) => {
  const sophie = await openAs(browser, 'sophie')   // management app
  const marek = await openAs(browser, 'marek')     // admin dashboard

  await test.step('18:30, the smart lock reports battery critical', async () => {
    await scenario.playDeviceEvent('lock-battery-critical', { unit: LINDENHOF_11 })
  })

  await test.step('Sophie finds the urgent job on her field route', async () => {
    await sophie.goto('/manage/route')
    await expect(sophie.getByRole('listitem').filter({ hasText: 'Change lock batteries' }))
      .toContainText('must be done before 23:30')
  })

  await test.step('Marek sees the case with the job opened', async () => {
    await marek.goto('/admin/cases')
    await expect(marek.getByRole('row', { name: /Lindenhof Studio 11/ })).toContainText('Job opened')
  })
  // ... Sophie marks I'm here, reports done; Done when: the job is checked
})
```

**Several people, one test.** When the scenario has more than one person, each
gets their own browser context, signed in as that role (`openAs`). Never switch
users inside one page.

**Names** are the person's goal or the scenario's outcome, in glossary words
(`GLOSSARY.md`): "the door opens remotely when the lock is reachable", not
"POST /unlock returns 200". Commas, never em or en dashes.

## 3. The starting point

**Data:** the local Supabase database with the app seed. A scenario uses the
unit and reservation the scenario document names (`unt-04d1cfc2733a`,
`rsv-198d6c3f0eda`). A test that changes data either resets what it touched in
`beforeEach` through the shared helpers in `e2e/support/`, or works on rows no
other test uses. Tests never depend on each other's order or leftovers.
The whole run leaves the database as it found it: the web server is started by
`e2e/support/clean-db-server.ts`, which saves the data before the app starts
and puts it back after it stops. Within a run, tests still see each other's writes.

**Time:** scenarios happen at a set time on the snapshot weekend (Saturday 28
November 2026, Europe/Berlin). The browser gets that time with
`page.clock.setFixedTime()` or `page.clock.install()` **before** `goto`, and
the config sets `timezoneId: 'Europe/Berlin'`. The server takes its time from
its injected clock, set by the same helper. Move time by moving the clock, never
by waiting.

**Sign-in:** a setup project (`e2e/auth.setup.ts`) signs in each role once and
saves it to `playwright/.auth/<role>.json` (gitignored): the guest with booking
code and last name, Property Management, Guest Communication. Tests reuse
those files. Signing in is tested once, in the smoke test, not in every scenario.

**Outside services:** the server runs with its simulated adapters (locks, SMS,
the agent's model). The agent's answers come from a scripted adapter, so a run
gives the same result every time. Never call a real external service, and never
`page.route` our own `/api`: that would skip the server the test exists to prove.
`page.route` is only for a third party the browser calls directly.

**Device events and other things that happen to the system** (a battery report,
a guest message from a channel) are played through the same entry point the real
source uses, through `scenario.*` helpers in `e2e/support/`, never written
straight into a table.

## 4. How to write one

- **Find things like a person.** `getByRole`, `getByLabel`, `getByText`. Never
  CSS classes, DOM structure or XPath. A test id only for an area with no role
  or name, never for a control. If a control has no accessible name, give it one
  in the app.
- **Assertions that wait.** Always `await expect(locator).toBeVisible()` /
  `toHaveText()` / `toContainText()`. Never `expect(await locator.isVisible())`,
  never `page.waitForTimeout`.
- **Check what the person sees**, on their screen: the job on the route, the key
  box code in the guest's chat, the case in *Needs you*. Not database rows, not
  API responses, not that something was called.
- **Helpers stay thin.** `e2e/support/` holds sign-in, seeds, the clock and
  `scenario.*` events. No page objects that hide the steps: a reader should see
  the scenario in the test.
- **No screenshots or visual snapshots** as assertions.

## 5. Bug found in a flow: red first

A bug that only shows when the parts work together gets a step or a test in that
scenario's file. A wrong rule gets a unit test instead.

1. Add the step, using the app the way the person did when it went wrong.
2. Run it and see it **fail** for the reason the person saw.
3. Fix the code, run it, see it pass.

Name it after the symptom: "the guest gets the key box code when the lock is
unreachable", not "fallback handler fires".

## 6. Prove the test can fail

Once per file, break the flow it protects for a moment (stop opening the job,
rename the button), run it, see it red, restore.

## 7. Where they live and how they run

- `e2e/<sNN-scenario-slug>.e2e.ts`, one per scenario; helpers in `e2e/support/`.
  The `.e2e.ts` name keeps them out of Vitest.
- Before a run: local Supabase up and reset (`npm run db:reset`).
- `npm run test:e2e`; one file with `npx playwright test e2e/s01-late-arrival.e2e.ts`;
  `npm run test:e2e:ui` to watch it.
- A failure: open the trace (`npx playwright show-report`), not a video.
- CI: with the slow tier, never in the quick PR check.

## 8. Report

Say which scenario and which branches are now protected, and how each was seen
failing. Not test counts.

## Never

- An end-to-end test that does not stand for a scenario in `user-scenarios.md`
- Walking every edge of a rule end to end (that is a unit test)
- A real external service, or `page.route` on our own `/api`
- Data written straight into tables to skip a step the scenario describes
- CSS or XPath locators, a control found by test id
- `waitForTimeout`, real waiting for time to pass, or a non-waiting assertion
- A test that depends on another test's data or order
- Screenshots or visual snapshots as assertions
- `.only` or `.skip` left in a file
