import { expect, test, type Page } from '@playwright/test'
import { JONAS_ALBRECHT, seedFieldJob, SOPHIE_WENDT } from './support/jobs.ts'

// 1. Late arrival, and the door won't open (jury-technical-documentation/user-scenarios.md),
// Sophie's part: the lock battery job on her field route. She marks I'm here
// and reports when done. The job starts where casework leaves it after the
// 18:30 battery alert (opening it from the alert is the lock package's step).
// Runs against the real app, server and local Supabase (npm run db:reset).

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const LINDENHOF_STUDIO_11 = 'unt-04d1cfc2733a'
const LINDENHOF_FRONT_BUILDING = 'bld-c4dd6b9eba2c'

async function signInAsColleague(page: Page, email: string) {
  await page.goto('/login')
  await page.getByRole('radio', { name: 'Arbio team' }).click()
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /Sign in/ }).click()
}

test.describe('1. Late arrival, and the door won’t open', () => {
  test('Sophie changes the lock batteries before the guest arrives and reports it done', async ({ page }) => {
    const job = await seedFieldJob({
      title: `Change lock batteries (5%) (${Date.now()})`,
      details: 'Guest arrives 23:30, must be done before.',
      unitId: LINDENHOF_STUDIO_11,
      heldById: SOPHIE_WENDT,
      openedAt: '2026-11-28T18:30:00+01:00',
      dueAt: '2026-11-28T23:30:00+01:00',
    })
    const card = page.getByRole('list', { name: 'Field route' }).getByRole('article', { name: `${job.jobId}: ${job.title}` })

    await test.step('Sophie signs in and finds the job on her field route', async () => {
      await signInAsColleague(page, 'sophie.wendt@arbio.example')
      await expect(page).toHaveURL(/\/management$/)
      await expect(card).toContainText('Lindenhof Studio 11')
      await expect(card).toContainText('Next: Accept job')
    })

    await test.step('she opens it, accepts it and sets off', async () => {
      await card.getByRole('link', { name: `Open ${job.jobId}: ${job.title}` }).click()
      await expect(page).toHaveURL(new RegExp(`/management/jobs/${job.jobId}$`))
      await expect(page.getByRole('heading', { name: job.title })).toBeVisible()
      await page.getByRole('button', { name: 'Accept job' }).click()
      await page.getByRole('button', { name: 'I’m on the way' }).click()
    })

    await test.step('at the door she marks I’m here', async () => {
      await page.getByRole('button', { name: 'I’m here' }).click()
      await expect(page.getByRole('button', { name: 'Start work' })).toBeVisible()
    })

    await test.step('she reports the batteries changed, fixed on site', async () => {
      await page.getByRole('link', { name: 'Write job report' }).click()
      await page.getByRole('radio', { name: 'Fixed on site' }).click()
      await page.getByLabel('What you did').fill('Changed the batteries, the lock is reachable again.')
      await page.getByRole('button', { name: 'Send report' }).click()
      await expect(page.getByLabel('Report sent')).toContainText('Fixed on site')
    })

    await test.step('done when: the job is done and off her route', async () => {
      await page.getByRole('link', { name: 'Back to my jobs' }).click()
      await expect(card).toHaveCount(0)
      await expect(page.getByRole('region', { name: 'Done' }).getByRole('article', { name: `${job.jobId}: ${job.title}` })).toBeVisible()
    })
  })

  test('Sophie opens the building job Jonas holds from the team board, and only reads it', async ({ page }) => {
    // What can follow: the heating of the Lindenhof front building (S01) is Jonas's job.
    const job = await seedFieldJob({
      title: `Check the boiler room (${Date.now()})`,
      buildingId: LINDENHOF_FRONT_BUILDING,
      heldById: JONAS_ALBRECHT,
      openedAt: '2026-11-28T18:30:00+01:00',
      dueAt: '2026-11-28T23:30:00+01:00',
    })

    await test.step('on the team board, Jonas’s job opens its tracker', async () => {
      await signInAsColleague(page, 'sophie.wendt@arbio.example')
      await expect(page).toHaveURL(/\/management$/)
      await page.goto('/management/team')
      await page.getByRole('region', { name: 'Jonas Albrecht' }).getByRole('link', { name: `${job.jobId} ${job.title}` }).click()
      await expect(page).toHaveURL(new RegExp(`/management/jobs/${job.jobId}$`))
    })

    await test.step('it says which building, by name, and offers Sophie nothing to change', async () => {
      await expect(page.getByRole('heading', { name: job.title })).toBeVisible()
      await expect(page.getByText('2 apartments in Lindenhof, front building')).toBeVisible()
      await expect(page.getByText('Held by Jonas Albrecht')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Accept job' })).toHaveCount(0)
      await expect(page.getByRole('link', { name: 'Write job report' })).toHaveCount(0)
    })
  })
})
