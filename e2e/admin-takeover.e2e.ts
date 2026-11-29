import { expect, test, type Page } from '@playwright/test'
import { seedNeedsYouCase } from './support/cases.ts'

// Takeover (jury-technical-documentation/architecture-overview.html, flow "Takeover"): the agent
// handed a case to a person; Aylin in Guest Communication takes over and sends
// the agent's draft. Runs against the real app, server and local Supabase
// (npm run db:reset), with the server's scripted agent.

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
// Sarah Whitfield, staying until 29 Nov. No unit test uses her stay, so the case
// this test leaves behind can't change what casework's tests see.
const SARAH = 'rsv-03585cf0370c'

async function signInAsColleague(page: Page, email: string) {
  await page.goto('/login')
  await page.getByRole('radio', { name: 'Arbio team' }).click()
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /Sign in/ }).click()
  await expect(page).toHaveURL(/\/admin$/)
}

test.describe('Takeover', () => {
  test('Aylin takes over a case that needs her and sends the agent draft, edited', async ({ page }) => {
    const seeded = await seedNeedsYouCase({
      reservationId: SARAH,
      title: `No heating, guest asks for a person (${Date.now()})`,
      guestSaid: 'The radiators are cold since this morning. Can a real person help, please?',
      handoverNote: 'Reset failed twice. Guest asked for a person. Repair job not opened yet.',
      // Unique per run: the case shows the guest's whole thread, so an earlier run's text would match twice.
      draft: `Hi Sarah, a technician will come today. We will update you within 30 minutes. (${Date.now()})`,
    })

    await test.step('Aylin signs in and sees the case in Needs you', async () => {
      await signInAsColleague(page, 'aylin.demir@arbio.example')
      const today = page.getByRole('list', { name: 'Needs you today' })
      await expect(today.getByRole('link', { name: `Open ${seeded.caseId}: ${seeded.title}` })).toContainText('Asked for a person')
    })

    await test.step('she opens it and reads the handover note', async () => {
      await page.getByRole('link', { name: `Open ${seeded.caseId}: ${seeded.title}` }).click()
      await expect(page).toHaveURL(new RegExp(`/admin/cases/${seeded.caseId}$`))
      await expect(page.getByLabel('Handover note')).toContainText('Reset failed twice')
      await expect(page.getByRole('status').filter({ hasText: 'talking to the guest' })).toHaveText('The agent is talking to the guest.')
    })

    await test.step('she takes over, and the agent draft is hers to send', async () => {
      await page.getByRole('button', { name: 'Take over' }).click()
      await expect(page.getByRole('status').filter({ hasText: 'talking to the guest' })).toHaveText(/You are talking to the guest/)
      await expect(page.getByLabel('Agent draft')).toHaveValue(seeded.draft)
    })

    await test.step('she edits the draft and sends it as Aylin', async () => {
      const edited = `${seeded.draft} Aylin from Arbio.`
      await page.getByLabel('Agent draft').fill(edited)
      await page.getByRole('button', { name: 'Send as Aylin' }).click()

      const thread = page.getByRole('list', { name: 'Conversation and timeline' })
      await expect(thread.getByText(edited, { exact: true })).toBeVisible()
      await expect(page.getByLabel('Agent draft')).toHaveCount(0)
      await expect(page.getByLabel('Reply to the guest')).toBeVisible()
    })
  })
})
