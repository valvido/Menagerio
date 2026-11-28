import { createClient } from '@supabase/supabase-js'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { world } from './support/world.ts'

// Scenario 2, continued (documentation/user-scenarios.md): the heating stays
// off, and Anna asks for another place to stay. Based on S01 13:30 ("book us a
// hotel for tonight") and 17:10 ("move to another apartment or money back").
// The world player plays Anna's messages into the real server (scripted
// agent); Anna uses the guest app, Felix the Central Ops app's Moves desk, Priya
// (Guest Experience) the admin dashboard's, Marek follows the case.
// Runs against the local Supabase after npm run db:reset. It moves the
// server's clock, so it runs in the world project, one file at a time.

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const ANNA = ['5147351108', 'zielinska'] as const
const STAFF = { felix: 'felix.brandt', priya: 'priya.menon', marek: 'marek.nowak' } as const

try {
  process.loadEnvFile()
} catch {
  // No .env: use the real environment.
}

/**
 * The world handles each row once: Anna's 17:10 message must not have been played into this database yet.
 * Her 13:30 message may have been (the Live assist test in s01-heating plays until 14:06): then its move job is already waiting for Central Ops.
 */
async function requireUnplayed(rows: string[]) {
  const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } })
  const { count, error } = await db.from('handled_events').select('id', { count: 'exact', head: true }).in('id', rows.map((r) => `world:${r}`))
  if (error) throw new Error(`checking for a fresh database failed: ${error.message}`)
  if (count) throw new Error('Anna’s 17:10 message was already played into this database. Run npm run db:reset first.')
}

async function signedIn(browser: Browser, who: 'anna' | keyof typeof STAFF): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/login')
  if (who === 'anna') {
    await page.getByLabel('Booking code').fill(ANNA[0])
    await page.getByLabel('Last name on the booking').fill(ANNA[1])
    await page.getByRole('button', { name: /Open my stay/ }).click()
    await expect(page).toHaveURL(/\/stay$/)
  } else {
    await page.getByRole('radio', { name: 'Arbio team' }).click()
    await page.getByLabel('Work email').fill(`${STAFF[who]}@arbio.example`)
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByRole('button', { name: /Sign in/ }).click()
    await expect(page).toHaveURL(who === 'felix' ? /\/central-ops$/ : /\/admin$/)
  }
  return page
}

/** Anna's open request: the heating one, or the one her hotel question opened. */
async function annasRequest(page: Page) {
  await page.goto('/stay/requests')
  await page.getByRole('link', { name: /In progress|A colleague is on it/ }).first().click()
  return page
}

/** One option on Felix's or Priya's Moves desk. */
const option = (page: Page, label: RegExp) => page.getByRole('region', { name: /^J-\d+:/ }).getByRole('article', { name: label })

test.describe('2b. Another place to stay: a hotel for tonight, then move or money back', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async () => {
    await requireUnplayed(['S01-1710-anna'])
  })
  test.afterAll(async ({ request }) => {
    await world.reset(request)
  })

  test('Central Ops offers one option at a time, Anna says yes or no, and a refund goes to Guest Experience', async ({ browser, request }) => {
    test.setTimeout(150_000)
    await world.reset(request)

    await test.step('13:30 Anna asks for a hotel for tonight; no Arbio flat is free, so Central Ops gets the decision', async () => {
      await world.playUntil(request, '13:30', 'S01')
    })

    const anna = await signedIn(browser, 'anna')
    await test.step('Anna reads that we are looking for another place for her', async () => {
      await annasRequest(anna)
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('We are looking for another place for you to stay.')
    })

    const felix = await signedIn(browser, 'felix')
    await test.step('Felix, Central Ops, offers the hotel up to the cap', async () => {
      await felix.goto('/central-ops/moves')
      const hotel = option(felix, /^Hotel nearby for 1 night/)
      await expect(hotel).toContainText('150 €')
      await hotel.getByRole('button', { name: 'Offer this to the guest' }).click()
      await expect(option(felix, /^Hotel nearby for 1 night/)).toContainText('Offered, waiting for the guest')
    })

    await test.step('Anna gets that one option and says yes', async () => {
      const offer = anna.getByRole('region', { name: 'A hotel nearby for tonight' })
      await expect(offer).toContainText('If we do not hear from you, nothing changes.')
      await offer.getByRole('button', { name: 'Yes, I accept' }).click()
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('You said yes. We are booking it now.')
    })

    await test.step('Felix books it, and Anna is told', async () => {
      await felix.getByRole('button', { name: 'Booked: tell the guest' }).click()
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('Your hotel is booked.')
    })

    await test.step('17:10 Anna wants to move or get money back; Felix offers Lindenhof Balcony 21, free from Sunday, and Anna says no', async () => {
      await world.playUntil(request, '17:10', 'S01')
      await felix.goto('/central-ops/moves')
      await option(felix, /^Move to Lindenhof Balcony 21/).getByRole('button', { name: 'Offer this to the guest' }).click()
      await annasRequest(anna)
      await anna.getByRole('region', { name: 'Move to Lindenhof Balcony 21' }).getByRole('button', { name: 'No, thank you' }).click()
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('You said no. We will come back to you with another option.')
    })

    await test.step('the move cannot be offered again; Felix offers the refund of the two nights and Anna says yes', async () => {
      const move = option(felix, /^Move to Lindenhof Balcony 21/)
      await expect(move).toContainText('The guest said no')
      await expect(move.getByRole('button', { name: 'Offer this to the guest' })).toHaveCount(0)
      await option(felix, /^Cancel 2 nights and refund 236 €/).getByRole('button', { name: 'Offer this to the guest' }).click()
      await anna.getByRole('region', { name: 'Cancel 2 nights and get 236 € back' }).getByRole('button', { name: 'Yes, I accept' }).click()
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('You said yes. We are arranging your refund.')
    })

    const priya = await signedIn(browser, 'priya')
    await test.step('Priya, Guest Experience, takes the refund and sends it; Anna is told', async () => {
      await priya.goto('/admin/moves')
      await priya.getByRole('button', { name: 'Take this job' }).click()
      await priya.getByRole('button', { name: 'Refund sent: tell the guest' }).click()
      await expect(anna.getByRole('list', { name: 'Updates' })).toContainText('Your refund is on its way.')
    })

    const marek = await signedIn(browser, 'marek')
    await test.step('done when: Guest Communication sees every answer on Anna’s case', async () => {
      await marek.goto('/admin/cases')
      await marek.getByRole('link', { name: /Anna Zielińska/ }).first().click()
      const timeline = marek.getByRole('list', { name: 'Conversation and timeline' })
      await expect(timeline).toContainText('Anna Zielińska said yes to: A hotel nearby for tonight')
      await expect(timeline).toContainText('Anna Zielińska said no to: Move to Lindenhof Balcony 21')
      await expect(timeline).toContainText('Anna Zielińska said yes to: Cancel 2 nights and get 236 € back')
    })
  })
})
