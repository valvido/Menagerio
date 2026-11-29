import { expect, test, type Browser, type Page } from '@playwright/test'
import { seedDecisionJob } from './support/jobs.ts'

// Scenario 2, follow-up (jury-technical-documentation/user-scenarios.md, "The owner's written
// OK"): Jonas asks the owner about the gas boiler in Lindenhof Loft 31, Frau
// Weiß (Lindenhof Grundbesitz GmbH) chooses "Repair Monday" in writing on her
// phone, and Jonas's decision is unblocked. Starts from the repair job waiting
// for a decision, as the agent leaves it after the technician's call. Runs
// against the local Supabase after npm run db:reset.

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const LOFT_31 = 'unt-a80ad179fd0b'

async function signedIn(browser: Browser, email: string, home: RegExp, phone = false): Promise<Page> {
  const page = await (await browser.newContext(phone ? { viewport: { width: 390, height: 844 } } : {})).newPage()
  await page.goto('/login')
  await page.getByRole('radio', { name: 'Arbio team' }).click()
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /Sign in/ }).click()
  await expect(page).toHaveURL(home)
  return page
}

test.describe("2. The heating stops on a cold Saturday: the owner's written OK", () => {
  test('Jonas asks the owner, Frau Weiß chooses Repair Monday on her phone, and Jonas decides', async ({ browser }) => {
    const title = `Gas boiler ${Date.now()}`
    const { jobId } = await seedDecisionJob({
      title,
      details: 'F.28 · ignition electrode, second failure in 3 weeks',
      unitId: LOFT_31,
      openedAt: '2026-11-28T16:45:00+01:00',
      options: [
        { id: 'monday', label: 'Repair Monday 08:00', costEur: 240, when: '2026-11-30T08:00:00+01:00', needsOwnerConsent: false },
        { id: 'replace', label: 'Replace the boiler', costEur: 4200, needsOwnerConsent: true },
      ],
    })

    const jonas = await signedIn(browser, 'jonas.albrecht@arbio.example', /\/management$/)
    await test.step('Jonas asks the owner for the boiler consent in Decisions', async () => {
      await jonas.goto(`/management/decisions/${jobId}`)
      await jonas.getByRole('button', { name: 'Ask the owner' }).click()
      await expect(jonas.getByRole('region', { name: 'Owner’s consent' })).toContainText('Waiting for the owner’s consent in writing')
    })

    const owner = await signedIn(browser, 'kontakt@lindenhof-grundbesitz.example', /\/owner$/, true)
    await test.step('Frau Weiß sees the request that needs her written OK, and opens it', async () => {
      await owner.getByRole('link', { name: `Review: ${title}` }).click()
      await expect(owner.getByRole('heading', { level: 1 })).toContainText(`${title}, Lindenhof Loft 31`)
      await expect(owner.getByRole('region', { name: 'What happened' })).toContainText('Haustechnik Kowalczyk')
    })

    await test.step('she chooses Repair Monday, signs with her name and agrees in writing', async () => {
      await owner.getByRole('radio', { name: /Repair Monday 08:00/ }).check()
      await expect(owner.getByLabel('Your name')).toHaveValue(/Lindenhof Grundbesitz GmbH/)
      await owner.getByRole('checkbox', { name: 'I agree in writing' }).check()
      await owner.getByRole('button', { name: 'Send to Property Management' }).click()
      await expect(owner.getByRole('status')).toContainText('Sent to Property Management')
    })

    await test.step("Done when: the answer lands in Jonas's Decisions, and choosing her option goes ahead", async () => {
      await jonas.reload()
      await expect(jonas.getByRole('region', { name: 'The owner’s answer' })).toContainText('The owner chose “Repair Monday 08:00” in writing')
      await jonas.getByRole('article', { name: 'Repair Monday 08:00' }).getByRole('button', { name: 'Choose' }).click()
      await expect(jonas.getByRole('navigation', { name: 'Waiting for you' }).getByRole('link', { name: new RegExp(title) })).toHaveCount(0)
    })
  })
})
