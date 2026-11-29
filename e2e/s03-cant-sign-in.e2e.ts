import { expect, test, type Page } from '@playwright/test'

// Scenario 3 (jury-technical-documentation/user-scenarios.md): can't sign in, and still gets
// help. Runs against the real app, server and local Supabase (npm run db:reset),
// with the server's scripted agent.

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql

async function openHelp(page: Page) {
  await page.goto('/login')
  await page.getByRole('link', { name: /Can’t get in\? Talk to us now/ }).click()
  await expect(page).toHaveURL(/\/help$/)
}

async function say(page: Page, text: string) {
  await page.getByLabel('Message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
}

async function signInAsAylin(page: Page) {
  await page.goto('/login')
  await page.getByRole('radio', { name: 'Arbio team' }).click()
  await page.getByLabel('Work email').fill('aylin.demir@arbio.example')
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /Sign in/ }).click()
  await expect(page).toHaveURL(/\/admin$/)
}

test.describe('3. Can’t sign in, and still gets help', () => {
  test('a guest whose booking checks out in the chat is signed in, and the agent has their problem', async ({ browser }) => {
    const guest = await (await browser.newContext()).newPage()
    // Unique per run: the guest's chat shows every earlier run's messages too.
    const problem = `The wifi password in the guide does not work (${Date.now()})`

    await test.step('Mikkel opens Can’t get in from the sign-in page', async () => {
      await openHelp(guest)
      await expect(guest.getByRole('log', { name: 'Conversation' })).toContainText('What’s going on?')
    })

    await test.step('he says what is wrong, his last name and his booking code', async () => {
      await say(guest, problem)
      await say(guest, 'Lund')
      await say(guest, 'dir 90257')
    })

    await test.step('he is signed in and lands in his chat, with his message there', async () => {
      await expect(guest).toHaveURL(/\/stay\/chat$/, { timeout: 15_000 })
      await expect(guest.getByRole('article').filter({ hasText: problem })).toBeVisible()
    })
  })

  test('someone whose booking cannot be found leaves a phone number, and Aylin finds the case in Needs you', async ({ browser }) => {
    const guest = await (await browser.newContext()).newPage()
    const problem = `Locked out, the code is not accepted (${Date.now()})`

    await test.step('the agent asks twice for last name and booking code, then for a phone or email', async () => {
      await openHelp(guest)
      await say(guest, problem)
      await say(guest, 'Nobody')
      await say(guest, '0000000001')
      await expect(guest.getByRole('log', { name: 'Conversation' })).toContainText('Let’s try once more')
      await say(guest, 'Nobody')
      await say(guest, '0000000002')
      await expect(guest.getByLabel('Message')).toHaveAttribute('placeholder', 'Phone number or email')
    })

    await test.step('they leave a phone number and get a request number', async () => {
      await say(guest, '+49 151 2345678')
      await expect(guest.getByRole('log', { name: 'Conversation' })).toContainText(/Your request C-\d+ is with our team/)
    })

    const caseId = (await guest.getByRole('log', { name: 'Conversation' }).textContent())!.match(/C-\d+/)![0]

    await test.step('Aylin sees it in Needs you as an unverified contact, flagged Couldn’t sign in', async () => {
      const aylin = await (await browser.newContext()).newPage()
      await signInAsAylin(aylin)
      await aylin.goto(`/admin/cases/${caseId}`)
      await expect(aylin.getByLabel('Handover note')).toContainText('+49 151 2345678')
      const flag = aylin.getByLabel('Couldn’t sign in')
      await expect(flag).toContainText('No booking has this booking code.')
      await expect(flag).toContainText('reach them at +49 151 2345678')
    })
  })
})
