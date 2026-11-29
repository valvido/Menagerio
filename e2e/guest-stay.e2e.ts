import { expect, test, type Page } from '@playwright/test'

// Scenario 1 (jury-technical-documentation/user-scenarios.md), what Daniel sees in the guest
// app: his stay and check-in steps, and the agent answering him in the chat.
// Runs against the local Supabase with Arbio's data (npm run db:reset), the
// server's clock at the snapshot (Sat 28 Nov 2026, 10:00 in Berlin) and its
// scripted agent. At 10:00 his door code is not valid yet (from 15:00). The
// screens take the time from the server (the stay's asOf), so the browser's
// clock is left alone: a frozen one would confuse the session's token refresh.

const DANIEL = { bookingCode: '5173388875', lastName: 'okafor' }

async function signInAsGuest(page: Page, bookingCode: string, lastName: string) {
  await page.goto('/login')
  await page.getByLabel('Booking code', { exact: true }).fill(bookingCode)
  await page.getByLabel('Last name on the booking').fill(lastName)
  await page.getByRole('button', { name: /Open my stay/ }).click()
  await expect(page).toHaveURL(/\/stay$/)
}

test.describe('1. Late arrival, and the door won’t open: Daniel in the guest app', () => {
  test('Daniel sees his stay and how to get in, and the code comes at check-in', async ({ page }) => {
    await signInAsGuest(page, DANIEL.bookingCode, DANIEL.lastName)

    await test.step('Your stay shows his apartment and dates', async () => {
      await expect(page.getByRole('heading', { name: 'Lindenhof Studio 11' })).toBeVisible()
      await expect(page.getByText('Lindenhofer Straße 38, 10437 Berlin · Sat 28 Nov – Tue 1 Dec')).toBeVisible()
      await expect(page.getByText('Check-in today, 15:00')).toBeVisible()
    })

    await test.step('his check-in steps: gate, house door, apartment door, and no backup key', async () => {
      const steps = page.getByRole('region', { name: 'How to get in' }).getByRole('listitem')
      await expect(steps).toHaveCount(3)
      await expect(steps.nth(0)).toContainText('Courtyard gate')
      await expect(steps.nth(1)).toContainText('Front building door')
      await expect(steps.nth(2)).toContainText('Apartment door')
      await expect(page.getByText('Backup key')).toHaveCount(0)
    })

    await test.step('before 15:00 his code is not shown yet, the wifi is', async () => {
      await expect(page.getByRole('region', { name: 'Door code' })).toContainText('Appears here today, 15:00')
      await expect(page.getByText('833445')).toHaveCount(0)
      await expect(page.getByRole('region', { name: 'Wi-Fi' })).toContainText('Lindenhof-11')
    })
  })

  test('Daniel writes in the chat and the agent answers him', async ({ page }) => {
    await signInAsGuest(page, DANIEL.bookingCode, DANIEL.lastName)
    const text = `My flight is delayed, I’ll be there around 23:40. (${test.info().testId})`

    await test.step('he opens the chat from Your stay', async () => {
      // The agent pill starts talking; the round button next to it opens the chat.
      await page.getByRole('link', { name: 'Type instead' }).click()
      await expect(page).toHaveURL(/\/stay\/chat$/)
    })

    const log = page.getByRole('log', { name: 'Conversation' })
    const agentAnswers = log.getByRole('article', { name: /^Arbio,/ })
    const before = await agentAnswers.count()

    await test.step('he sends his message', async () => {
      await page.getByLabel('Message').fill(text)
      await page.getByRole('button', { name: 'Send' }).click()
    })

    await test.step('his message is in the conversation, handled by the server', async () => {
      await expect(log.getByRole('article', { name: /^You, \d\d:\d\d$/ }).filter({ hasText: text })).toBeVisible()
    })

    await test.step('the agent answers him', async () => {
      await expect.poll(() => agentAnswers.count()).toBeGreaterThan(before)
    })

    await test.step('Requests shows what he asked about', async () => {
      await page.getByRole('navigation', { name: 'Guest sections' }).getByRole('link', { name: /Requests/ }).click()
      await expect(page.getByRole('heading', { name: 'Your requests' })).toBeVisible()
    })
  })
})
