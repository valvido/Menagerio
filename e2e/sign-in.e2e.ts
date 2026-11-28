import { expect, test, type Page } from '@playwright/test'

// Signing in, for each role: guests with booking code and last name, colleagues
// with their Arbio email. Runs against the local Supabase with Arbio's data
// (npm run db:reset). Daniel Okafor's stay (rsv-198d6c3f0eda) runs 28 Nov to 1 Dec 2026.

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql

async function signInAsGuest(page: Page, bookingCode: string, lastName: string) {
  await page.goto('/login')
  await page.getByLabel('Booking code', { exact: true }).fill(bookingCode)
  await page.getByLabel('Last name on the booking').fill(lastName)
  await page.getByRole('button', { name: /Open my stay/ }).click()
}

async function signInAsColleague(page: Page, email: string) {
  await page.goto('/login')
  await page.getByRole('radio', { name: 'Arbio team' }).click()
  await page.getByLabel('Work email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: /Sign in/ }).click()
}

test.describe('Signing in', () => {
  test('a guest signs in with booking code and last name and lands on their stay', async ({ page }) => {
    await test.step('Daniel types his booking code and his last name in lower case', async () => {
      await signInAsGuest(page, '5173388875', 'okafor')
    })

    await test.step('he lands on Your stay, for his reservation', async () => {
      await expect(page).toHaveURL(/\/stay$/)
      await expect(page.getByRole('heading', { name: 'Lindenhof Studio 11' })).toBeVisible()
      await expect(page.getByText('Your stay · 5173388875')).toBeVisible()
    })

    await test.step('the admin dashboard sends him back to his stay', async () => {
      await page.goto('/admin')
      await expect(page).toHaveURL(/\/stay$/)
    })

    await test.step('after signing out he is back at sign in', async () => {
      await page.getByRole('button', { name: 'Account and sign out' }).click()
      await page.getByRole('button', { name: 'Sign out', exact: true }).click()
      await expect(page).toHaveURL(/\/login$/)
    })
  })

  test('a wrong booking code is refused without saying which field was wrong', async ({ page }) => {
    await signInAsGuest(page, '5173388870', 'Okafor')
    await expect(page.getByRole('alert')).toContainText('couldn’t find a current booking')
    await expect(page).toHaveURL(/\/login$/)
  })

  test('Aylin in Guest Communication lands on the admin dashboard', async ({ page }) => {
    await signInAsColleague(page, 'aylin.demir@arbio.example')
    await expect(page).toHaveURL(/\/admin$/)
    await expect(page.getByRole('heading', { level: 1, name: /needs? you/ })).toBeVisible()
  })

  test('Sophie in Property Management lands on the management app', async ({ page }) => {
    await signInAsColleague(page, 'sophie.wendt@arbio.example')
    await expect(page).toHaveURL(/\/management$/)
    await expect(page.getByRole('heading', { name: /on you$/ })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /My jobs/ })).toHaveAttribute('aria-current', 'page')
  })

  test('a page asked for before signing in opens after signing in', async ({ page }) => {
    await page.goto('/admin/cases')
    await expect(page).toHaveURL(/\/login$/)
    await page.getByRole('radio', { name: 'Arbio team' }).click()
    await page.getByLabel('Work email').fill('lena.hartmann@arbio.example')
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByRole('button', { name: /Sign in/ }).click()
    await expect(page).toHaveURL(/\/admin\/cases$/)
  })
})
