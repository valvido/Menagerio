import { expect, test, type Browser, type Page } from '@playwright/test'
import { world } from './support/world.ts'

// Scenario 2 (documentation/user-scenarios.md): the heating stops on a cold
// Saturday. Based on S01. The world player plays Anna's 10:20 message into the
// real server (scripted agent); Anna and Camille use the guest app, Jonas and
// Sophie the management app, Marek the admin dashboard. Runs against the local
// Supabase after npm run db:reset. It moves the server's clock, so it runs in
// the world project after the other files (playwright.config.ts).

const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql
const GUESTS = { anna: ['5147351108', 'zielinska'], camille: ['HMW3M7A4R4', 'moreau'] } as const
const STAFF = { jonas: 'jonas.albrecht', sophie: 'sophie.wendt', marek: 'marek.nowak' } as const
type Who = keyof typeof GUESTS | keyof typeof STAFF

async function signedIn(browser: Browser, who: Who): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/login')
  if (who === 'anna' || who === 'camille') {
    await page.getByLabel('Booking code').fill(GUESTS[who][0])
    await page.getByLabel('Last name on the booking').fill(GUESTS[who][1])
    await page.getByRole('button', { name: /Open my stay/ }).click()
    await expect(page).toHaveURL(/\/stay$/)
  } else {
    await page.getByRole('radio', { name: 'Arbio team' }).click()
    await page.getByLabel('Work email').fill(`${STAFF[who]}@arbio.example`)
    await page.getByLabel('Password').fill(PASSWORD)
    await page.getByRole('button', { name: /Sign in/ }).click()
    await expect(page).toHaveURL(who === 'marek' ? /\/admin$/ : /\/management$/)
  }
  return page
}

/** The guest writes in the chat and waits for the agent's next answer. Returns all the agent's answers, to filter by text. */
async function writes(page: Page, text: string) {
  await page.goto('/stay/chat')
  const answers = page.getByRole('log', { name: 'Conversation' }).getByRole('article', { name: /^Arbio,/ })
  await expect(page.getByLabel('Message')).toBeVisible()
  const before = await answers.count()
  await page.getByLabel('Message').fill(text)
  await page.getByRole('button', { name: 'Send' }).click()
  await expect.poll(() => answers.count()).toBeGreaterThan(before)
  return answers
}

/** The updates on the guest's heating request. */
async function heatingRequest(page: Page) {
  await page.goto('/stay/requests')
  await page.getByRole('link', { name: /Heating/ }).first().click()
  return page.getByRole('list', { name: 'Updates' })
}

test.describe('2. The heating stops on a cold Saturday', () => {
  test.describe.configure({ mode: 'serial' })
  test.beforeAll(async () => {
    await world.requireFresh('S01')
  })
  test.afterAll(async ({ request }) => {
    await world.reset(request)
  })

  test('Property Management books the technician, the building is checked, Anna talks to a person, and the checked repair resolves her case', async ({ browser, request }) => {
    test.setTimeout(120_000)
    await world.reset(request)

    await test.step('10:20 Anna asks for news; the agent follows the playbook and opens a repair job for a decision', async () => {
      await world.playUntil(request, '10:20', 'S01')
    })

    const marek = await signedIn(browser, 'marek')
    const board = (stage: string) => marek.getByRole('region', { name: stage })
    await test.step('Marek’s Cases board shows Anna’s case with the agent', async () => {
      await marek.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Cases/ }).click()
      await expect(marek).toHaveURL(/\/admin\/cases\/all$/)
      await expect(board('Agent handling').getByRole('article', { name: /Anna Zielińska/ })).toBeVisible()
    })

    const anna = await signedIn(browser, 'anna')
    await test.step('Anna reads on her request that we are booking a heating technician', async () => {
      await expect(await heatingRequest(anna)).toContainText('We are booking a heating technician.')
    })

    const jonas = await signedIn(browser, 'jonas')
    await test.step('Jonas, in Decisions, chooses today 16:00 with the weekend surcharge', async () => {
      await jonas.goto('/management/decisions')
      await jonas.getByRole('navigation', { name: 'Waiting for you' }).getByRole('link', { name: /Heating technician for Lindenhof Loft 31/ }).click()
      const today = jonas.getByRole('article', { name: 'Today 16:00, weekend surcharge' })
      await expect(today).toContainText('180 €')
      await today.getByRole('button', { name: 'Choose' }).click()
      await expect(jonas.getByRole('article', { name: 'Today 16:00, weekend surcharge' })).toHaveCount(0)
    })

    await test.step('Anna is told when the technician comes', async () => {
      await expect(await heatingRequest(anna)).toContainText('A technician comes today at 16:00.')
    })

    const camille = await signedIn(browser, 'camille')
    await test.step('Camille, same building, has no heating either: one building check serves both flats', async () => {
      const answers = await writes(camille, 'Hello, we have no heating either since this morning.')
      await expect(answers.filter({ hasText: 'Other apartments in your building' })).toBeVisible()
      await expect(await heatingRequest(camille)).toContainText('We are checking the heating for the whole building.')
    })

    await test.step('on the board, Anna’s case moved on its own to Waiting on a team, together with Camille’s under Lindenhof', async () => {
      const annasCase = board('Waiting on a team').getByRole('article', { name: /Anna Zielińska/ })
      await expect(annasCase).toBeVisible()
      await expect(marek.getByRole('group', { name: /^Lindenhof.*: 2 cases share/ }).filter({ hasText: 'Camille Moreau' })).toBeVisible()
    })

    const inbox = marek.getByRole('list', { name: 'Conversations' }).getByRole('listitem')
    await test.step('Marek sees Anna’s and Camille’s conversations as they happen, both with the agent', async () => {
      await marek.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Conversations/ }).click()
      await expect(marek).toHaveURL(/\/admin\/conversations$/)
      for (const guest of ['Anna Zielińska', 'Camille Moreau']) {
        await expect(inbox.filter({ hasText: guest })).toContainText('Agent')
      }
    })

    const sophie = await signedIn(browser, 'sophie')
    await test.step('Sophie, on call, takes the building check and reports the building heating fine', async () => {
      await sophie.goto('/management/team')
      const open = sophie.getByRole('region', { name: 'Not taken yet' })
      await expect(open).toContainText('Check the heating for the whole building')
      // The building by name, not its id: Anna's and Camille's flats are in the Lindenhof back building.
      await expect(open).toContainText('2 apartments in Lindenhof, back building')
      await open.getByRole('link', { name: /Open J-\d+: Check the heating for the whole building/ }).click()
      await sophie.getByRole('button', { name: 'Take this job' }).click()
      await sophie.getByRole('button', { name: 'I’m on the way' }).click()
      await sophie.getByRole('button', { name: 'I’m here' }).click()
      await sophie.getByRole('link', { name: 'Write job report' }).click()
      await sophie.getByRole('radio', { name: 'Fixed on site' }).click()
      await sophie.getByLabel('What you did').fill('Building heating is fine; the problem is in the flats’ boilers.')
      await sophie.getByRole('button', { name: 'Send report' }).click()
      await expect(sophie.getByLabel('Report sent')).toContainText('Fixed on site')
    })

    await test.step('Anna asks for a person; Marek finds her case in Needs you with the handover note', async () => {
      const answers = await writes(anna, 'I want to talk to a person please.')
      await expect(answers.filter({ hasText: 'passing you to a colleague' })).toBeVisible()
      await expect(inbox.first()).toContainText('Anna Zielińska')
      await expect(inbox.first()).toContainText('Asked for a person')
      await marek.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Cases/ }).click()
      await expect(board('Needs you').getByRole('article', { name: /Anna Zielińska/ })).toBeVisible()
      await marek.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Overview/ }).click()
      const queue = marek.getByRole('list', { name: 'Needs you queue' })
      const annasCase = queue.getByRole('article').filter({ hasText: 'Anna Zielińska' })
      await expect(annasCase).toBeVisible()
      await annasCase.getByRole('link', { name: /^Open C-\d+:/ }).click()
      await expect(marek.getByLabel('Handover note')).toContainText('Heating technician for Lindenhof Loft 31')

      await test.step('he takes over, sends the agent draft and hands back to the agent', async () => {
        await marek.getByRole('button', { name: 'Take over' }).click()
        await expect(marek.getByLabel('Agent draft')).toHaveValue(/The technician is booked/)
        await marek.getByRole('button', { name: 'Send as Marek' }).click()
        await expect(marek.getByLabel('Reply to the guest')).toBeVisible()
        await marek.getByRole('button', { name: 'Hand back to the agent' }).click()
        await expect(marek.getByRole('button', { name: 'Take over' })).toBeVisible()
      })
      await expect(anna.getByRole('log', { name: 'Conversation' })).toContainText('The technician is booked')
    })

    await test.step('the technician fixed the boiler; Jonas reports it and checks the work', async () => {
      await jonas.goto('/management')
      await jonas.getByRole('link', { name: /Open J-\d+: Heating technician for Lindenhof Loft 31/ }).click()
      await jonas.getByRole('link', { name: 'Write job report' }).click()
      await jonas.getByRole('radio', { name: 'Fixed on site' }).click()
      await jonas.getByLabel('What you did').fill('Haustechnik Kowalczyk replaced the ignition electrode.')
      await jonas.getByRole('button', { name: 'Send report' }).click()
      await expect(jonas.getByLabel('Report sent')).toContainText('Fixed on site')
      const check = jonas.getByLabel('Check the repair')
      await check.getByRole('button', { name: 'Checked: the work is done' }).click()
      await expect(check).toContainText('The job is done.')
    })

    await test.step('done when: Anna is asked whether it works, confirms, and her request is resolved', async () => {
      await anna.goto('/stay/chat')
      await expect(anna.getByRole('log', { name: 'Conversation' })).toContainText('The repair is done. Is everything working again?')
      await writes(anna, 'Yes, it is warm again, thank you!')
      await expect(await heatingRequest(anna)).toContainText('Your request is resolved.')
    })

    await test.step('on the board Anna’s case is resolved today; the list groups it under Lindenhof with Camille’s and the building check', async () => {
      await marek.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /^Cases/ }).click()
      await expect(board('Resolved today').getByRole('article', { name: /Anna Zielińska/ })).toBeVisible()
      await marek.getByRole('radiogroup', { name: 'View' }).getByRole('radio', { name: 'List' }).click()
      const lindenhof = marek.getByRole('list', { name: 'Cases' }).getByRole('group', { name: /^Lindenhof.*: 2 cases share/ })
      await expect(lindenhof).toContainText('Anna Zielińska')
      await expect(lindenhof).toContainText('Camille Moreau')
      await expect(lindenhof.getByRole('listitem').filter({ hasText: 'shared' }).first()).toBeVisible()
    })
  })

  test('Anna asks for a person on a call; Marek answers in Live assist, sees her words translated, opens the job the copilot proposes, and the summary goes on her case', async ({ browser, request }) => {
    test.setTimeout(90_000)
    await world.reset(request)
    const marek = await signedIn(browser, 'marek')

    await test.step('14:05 Anna, talking to Arbio by voice in Polish, asks for a person: the call rings in Live assist', async () => {
      await world.playUntil(request, '14:05', 'S01')
      await expect(marek.getByRole('link', { name: /Live assist/ })).toContainText('●')
      await marek.getByRole('link', { name: /Live assist/ }).click()
      await expect(marek.getByRole('heading', { name: 'Anna Zielińska' })).toBeVisible()
      await expect(marek.getByText('Polish → English', { exact: false })).toBeVisible()
      await expect(marek.getByRole('list', { name: 'Transcript' })).toContainText('I would like to talk to someone from your team, a real person.')
    })

    await test.step('Marek answers; Anna says the bedroom is cold, and he reads it in English', async () => {
      await marek.getByRole('button', { name: 'Answer' }).click()
      await expect(marek.getByRole('button', { name: 'End call' })).toBeVisible()
      await world.playUntil(request, '14:06', 'S01')
      await expect(marek.getByRole('list', { name: 'Transcript' })).toContainText('The bedroom under the roof is very cold')
    })

    await test.step('the copilot suggests what to say, the playbook step, its tags and a job for Property Management', async () => {
      await expect(marek.getByRole('region', { name: 'Say next' })).toContainText('second heater')
      await expect(marek.getByRole('list', { name: 'Tags' })).toContainText('Heating failure')
      const proposal = marek.getByRole('region', { name: 'Hand to teams' }).getByRole('listitem', { name: /Bring a second electric heater/ })
      await expect(proposal).toContainText('Property Management Berlin')

      await test.step('one click opens the job it proposes', async () => {
        await proposal.getByRole('button', { name: 'Hand over' }).click()
        await expect(proposal).toContainText('Handed ✓')
      })
    })

    await test.step('Marek says the suggestion; it reaches Anna in her conversation', async () => {
      await marek.getByRole('region', { name: 'Say next' }).getByRole('button', { name: 'Copy to chat' }).click()
      await expect(marek.getByRole('list', { name: 'Transcript' }).getByRole('listitem').filter({ hasText: /^You/ })).toContainText('second heater')
    })

    await test.step('done when: ending the call puts the summary on Anna\'s case', async () => {
      await marek.getByRole('button', { name: 'End call' }).click()
      await expect(marek.getByRole('status').filter({ hasText: 'The call ended' })).toBeVisible()
      await marek.getByRole('link', { name: 'Open the case' }).click()
      await expect(marek.getByRole('region', { name: 'Conversation' })).toContainText(/Call with Anna, \d+ min/)
    })
  })
})
