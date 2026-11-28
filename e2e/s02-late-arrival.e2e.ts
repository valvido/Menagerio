import { expect, test, type Browser, type Page } from '@playwright/test'
import { world } from './support/world.ts'

// Scenario 1 (documentation/user-scenarios.md): late arrival, and the door
// won't open. Based on S02. The world player plays the evening into the real
// server (simulated locks, scripted agent) and moves the server's clock; Daniel
// and Sophie use their own apps. Runs against the local Supabase after
// npm run db:reset. It moves the server's clock, so it runs in its own project
// after the other files (playwright.config.ts).

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const DANIEL = { bookingCode: '5173388875', lastName: 'okafor' }
const STUCK = 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.'

async function signedIn(browser: Browser, as: 'daniel' | 'sophie'): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/login')
  if (as === 'daniel') {
    await page.getByLabel('Booking code').fill(DANIEL.bookingCode)
    await page.getByLabel('Last name on the booking').fill(DANIEL.lastName)
    await page.getByRole('button', { name: /Open my stay/ }).click()
    await expect(page).toHaveURL(/\/stay$/)
  } else {
    await page.getByRole('radio', { name: 'Arbio team' }).click()
    await page.getByLabel('Work email').fill('sophie.wendt@arbio.example')
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByRole('button', { name: /Sign in/ }).click()
    await expect(page).toHaveURL(/\/management$/)
  }
  return page
}

/** Daniel writes in the chat and waits for the agent's next answer, which it returns. */
async function danielWrites(page: Page, text: string) {
  await page.getByRole('link', { name: /Something wrong\?/ }).click()
  const answers = page.getByRole('log', { name: 'Conversation' }).getByRole('article', { name: /^Arbio,/ })
  const before = await answers.count()
  await page.getByLabel('Message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect.poll(() => answers.count()).toBeGreaterThan(before)
  return answers
}

test.describe('1. Late arrival, and the door won’t open', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async () => {
    await world.requireFresh('S02')
  })
  test.afterAll(async ({ request }) => {
    await world.reset(request)
  })

  test('the lock dies before arrival, and Daniel gets in with the backup key', async ({ browser, request }) => {
    await world.reset(request)

    await test.step('18:30 the lock reports battery critical; 22:10 to 23:46 Daniel arrives and the lock stops answering', async () => {
      await world.playUntil(request, '23:46', 'S02')
    })

    const sophie = await signedIn(browser, 'sophie')
    await test.step('Sophie, on call, has the urgent batteries job on her field route', async () => {
      await expect(sophie.getByRole('list', { name: 'Field route' })).toContainText('Change lock batteries (5%) · Lindenhof Studio 11')
    })

    const daniel = await signedIn(browser, 'daniel')
    await test.step('23:47 Daniel writes that the door won’t open, and gets the key box code and where the box is', async () => {
      const answers = await danielWrites(daniel, STUCK)
      await expect(answers.filter({ hasText: 'The code of the key box is 2580' })).toBeVisible()
      await expect(answers.filter({ hasText: 'bike room' }).first()).toBeVisible()
    })

    await test.step('Property Management has the job to bring the backup key back', async () => {
      await sophie.goto('/management/team')
      await expect(sophie.getByRole('region', { name: 'Not taken yet' })).toContainText('Backup key must go back · Lindenhof Studio 11')
    })
  })

  test('the door opens remotely while the lock still answers', async ({ browser, request }) => {
    await world.reset(request)
    await world.playUntil(request, '22:10', 'S02')

    const daniel = await signedIn(browser, 'daniel')
    await test.step('Daniel is stuck at the apartment door, and the agent opens it remotely', async () => {
      const answers = await danielWrites(daniel, STUCK)
      // His latest answer: the door is open, and no key box code (the first test's code is earlier in the chat).
      await expect(answers.last()).toContainText('I opened the apartment door for you remotely')
      await expect(answers.last()).not.toContainText('key box')
    })
  })
})
