// What the people in the scenarios do, the way the demo guide tells it
// (documentation/demo-guide.md, section 4). The same steps as the e2e tests
// (e2e/s01-heating.e2e.ts, e2e/s02-late-arrival.e2e.ts), but paced for a
// viewer, and tolerant of the real agent: with Gemini the agent words its
// answers its own way, so the steps wait for answers, not for exact text.
import type { DemoScenario } from '../../src/domain/autopilot/index.ts'
import { appears, waitUntil, type Actor, type Stage } from './stage.ts'

type Situation = DemoScenario

/** The heating repair and request, however the agent named them. */
const HEATING = /heating|boiler|Loft 31/i

/** A job whose title matches, on the colleague's own list or else on the team board. */
async function findJob(staff: Actor, title: RegExp) {
  for (const path of ['/management', '/management/team']) {
    await staff.goto(path)
    const job = staff.page.getByRole('link', { name: /^Open J-\d+:/ }).and(staff.page.getByRole('link', { name: title }))
    if (await appears(job, 10_000)) return job.first()
  }
  return null
}

/** Marek, on the Demo page, plays the situation's events up to `hhmm` on Saturday. */
async function playUntil(marek: Actor, situation: Situation, hhmm: string) {
  const page = marek.page
  if (!page.url().endsWith('/admin/demo')) await marek.goto('/admin/demo')
  await marek.click(page.getByRole('group', { name: 'Situation' }).getByRole('button', { name: situation === 'S01' ? 'S01 Heating' : 'S02 Late arrival' }))
  const select = page.getByLabel('Play until')
  await select.waitFor()
  const value = await select.locator('option', { hasText: new RegExp(`^Sat ${hhmm} `) }).first().getAttribute('value', { timeout: 10_000 })
  if (!value) throw new Error(`The Demo page offers no stop at ${hhmm}`)
  await marek.click(select)
  await select.selectOption(value)
  await marek.pause(500)
  const play = page.getByRole('button', { name: /^Play until/ })
  await marek.click(play)
  // Playing runs the agent on each event: wait until the page is ready again.
  await waitUntil(`playing until ${hhmm}`, async () => (await page.getByRole('button', { name: 'Reset to Saturday 10:00' }).isEnabled()) && (await page.getByRole('status', { name: 'Server time' }).innerText()).includes(hhmm), 180_000)
  await marek.pause(1200)
}

/** The guest writes in the chat and waits for the agent's answer. */
async function guestWrites(guest: Actor, text: string) {
  const page = guest.page
  if (!page.url().endsWith('/stay/chat')) await guest.goto('/stay/chat')
  const answers = page.getByRole('log', { name: 'Conversation' }).getByRole('article', { name: /^Arbio,/ })
  await page.getByLabel('Message').waitFor()
  const before = await answers.count()
  await guest.type(page.getByLabel('Message'), text)
  await guest.click(page.getByRole('button', { name: 'Send' }))
  // The agent may stay quiet (a person owns the conversation): go on after a while.
  await waitUntil('the agent’s answer', async () => (await answers.count()) > before, 90_000).catch(() => {})
  await guest.pause(2500)
}

/** The guest opens their request about `topic` (Requests → the request). */
async function openRequest(guest: Actor, topic: RegExp) {
  const page = guest.page
  await guest.goto('/stay/requests')
  const link = page.getByRole('link', { name: topic })
  if (!(await appears(link, 30_000))) await page.getByRole('link').filter({ hasText: /./ }).first().waitFor()
  const target = (await link.count()) ? link.first() : page.getByRole('main').getByRole('link').first()
  await guest.click(target)
  await page
    .getByRole('list', { name: 'Updates' })
    .waitFor({ timeout: 15_000 })
    .catch(() => {})
  await guest.pause(2500)
}

/** A colleague takes a job and walks it through: on the way, here, a report. */
async function workTheJob(staff: Actor, report: string) {
  const page = staff.page
  for (const name of ['Take this job', 'I’m on the way', 'I’m here']) {
    const button = page.getByRole('button', { name })
    if (await appears(button, 5_000)) await staff.click(button)
  }
  await writeReport(staff, report)
}

async function writeReport(staff: Actor, report: string) {
  const page = staff.page
  await staff.click(page.getByRole('link', { name: 'Write job report' }))
  await staff.click(page.getByRole('radio', { name: 'Fixed on site' }))
  await staff.type(page.getByLabel('What you did'), report)
  await staff.click(page.getByRole('button', { name: 'Send report' }))
  await page.getByLabel('Report sent').waitFor({ timeout: 30_000 })
  await staff.pause(1500)
}

/** Marek opens the guest's case from Needs you, takes over, sends the draft and hands back. */
async function takeOver(marek: Actor, guestName: string) {
  const page = marek.page
  await marek.goto('/admin')
  const card = page.getByRole('list', { name: 'Needs you queue' }).getByRole('article').filter({ hasText: guestName })
  await waitUntil(`${guestName} in Needs you`, async () => (await card.count()) > 0, 60_000)
  await marek.pause(1500)
  await marek.click(card.first().getByRole('link', { name: /^Open C-\d+:/ }))
  await page.getByLabel('Handover note').waitFor({ timeout: 30_000 }).catch(() => {})
  await marek.step('Marek reads the agent’s handover note, then takes over the conversation')
  await marek.pause(2000)
  await marek.click(page.getByRole('button', { name: 'Take over' }))
  const draft = page.getByLabel('Agent draft')
  if (await appears(draft, 30_000)) {
    await marek.step('The agent drafted a reply for him: he sends it')
    await marek.pause(2000)
    await marek.click(page.getByRole('button', { name: /^Send as/ }))
  } else {
    await marek.step('He writes to the guest himself')
    await marek.type(page.getByLabel('Reply to the guest'), 'Hello, Marek from Arbio here. The technician is booked; I’ll keep an eye on it for you.')
    await marek.click(page.getByRole('button', { name: /^Send/ }))
  }
  await page.getByLabel('Reply to the guest').waitFor({ timeout: 30_000 })
  await marek.pause(1500)
  await marek.step('Done: he hands the conversation back to the agent')
  await marek.click(page.getByRole('button', { name: 'Hand back to the agent' }))
  await page.getByRole('button', { name: 'Take over' }).waitFor({ timeout: 30_000 })
  await marek.pause(1500)
}

/** S01: the heating stops on a cold Saturday (demo guide, section 4). */
async function s01(stage: Stage) {
  const marek = await stage.person('marek')
  await marek.step('10:20 Anna asks for news about the heating: Marek plays the morning on the Demo page')
  await playUntil(marek, 'S01', '10:20')

  const anna = await stage.person('anna')
  await anna.step('Anna opens her heating request: what the agent has done so far, urgent because of her 2-year-old')
  await openRequest(anna, HEATING)

  const jonas = await stage.person('jonas')
  await jonas.step('Jonas, Property Management, has a decision waiting: when the technician comes')
  await jonas.goto('/management/decisions')
  const waiting = jonas.page.getByRole('navigation', { name: 'Waiting for you' }).getByRole('link')
  // With the real agent the job may open without times: the technician calls back with them at 11:40.
  // With the real agent the job may open without times: the technician calls back with them at 11:40.
  if (!(await appears(waiting, 15_000))) {
    await marek.step('No times offered yet: Marek plays on to 11:40, when the technician calls back')
    await playUntil(marek, 'S01', '11:40')
    await jonas.goto('/management/decisions')
  }
  if (await appears(waiting, 20_000)) {
    const heating = waiting.filter({ hasText: HEATING })
    await jonas.click((await heating.count()) ? heating.first() : waiting.first())
    const today = jonas.page.getByRole('article', { name: 'Today 16:00, weekend surcharge' })
    const offered = jonas.page.getByRole('article').filter({ has: jonas.page.getByRole('button', { name: 'Choose' }) })
    const choice = (await appears(today, 5_000)) ? today : offered.first()
    if (await appears(choice, 10_000)) {
      await jonas.step('He chooses the earliest time, today 16:00 with the weekend surcharge')
      await jonas.click(choice.getByRole('button', { name: 'Choose' }))
      await jonas.pause(1500)
      await anna.step('Anna is told when the technician comes')
      await openRequest(anna, HEATING)
    }
  } else {
    await jonas.step('The agent booked the repair without times to choose: nothing waits for Jonas')
    await jonas.pause(2500)
  }

  const camille = await stage.person('camille')
  await camille.step('Camille, in the same building, has no heating either')
  await guestWrites(camille, 'Hello, we have no heating either since this morning.')
  await camille.step('She opens her request: the agent knows two flats in one building have no heating')
  await openRequest(camille, HEATING)

  const sophie = await stage.person('sophie')
  await sophie.step('Sophie, on call, finds the building check on the team board')
  await sophie.goto('/management/team')
  const open = sophie.page.getByRole('region', { name: 'Not taken yet' })
  const check = open.getByRole('link', { name: /Open J-\d+: Check the heating/ })
  if (await appears(check, 30_000)) {
    await sophie.click(check.first())
    await sophie.step('She takes it, goes there, and reports the building heating fine')
    await workTheJob(sophie, 'Building heating is fine; the problem is in the flats’ boilers.')
  } else {
    await sophie.step('No building check on the board this time: the agent handled Camille in her own case')
    await sophie.pause(2500)
  }

  await anna.step('Anna asks to talk to a person')
  await guestWrites(anna, 'I want to talk to a person please.')

  await marek.step('Marek finds Anna in Needs you, with the agent’s handover note')
  await takeOver(marek, 'Anna Zielińska')

  await anna.step('Anna reads Marek’s answer')
  await anna.goto('/stay/chat')
  await anna.pause(3000)

  await jonas.step('16:40 the technician fixed the boiler: Jonas writes the report and checks the work')
  await jonas.goto('/management')
  const repair = await findJob(jonas, HEATING)
  if (repair) {
    await jonas.click(repair)
    await workTheJob(jonas, 'Haustechnik Kowalczyk replaced the ignition electrode.')
    const confirm = jonas.page.getByLabel('Check the repair').getByRole('button', { name: 'Checked: the work is done' })
    if (await appears(confirm, 15_000)) {
      await jonas.click(confirm)
      await jonas.pause(1500)
    }
  } else {
    await jonas.step('No heating repair on Property Management’s lists this time')
    await jonas.pause(2000)
  }

  await anna.step('Anna is asked whether it is warm again, and says yes')
  await anna.goto('/stay/chat')
  await anna.pause(2000)
  await guestWrites(anna, 'Yes, it is warm again, thank you!')
  await anna.step('Her request is resolved')
  await openRequest(anna, HEATING)
}

/** S02: the late arrival and the dying lock (demo guide, section 4). */
async function s02(stage: Stage) {
  const marek = await stage.person('marek')
  await marek.step('18:30 the lock in Studio 11 reports 5% battery: Marek plays the evening on the Demo page')
  await playUntil(marek, 'S02', '18:30')

  const sophie = await stage.person('sophie')
  await sophie.step('Sophie, on call, has the urgent battery job on her field route, due before the guest arrives')
  await sophie.goto('/management')
  await appears(sophie.page.getByRole('list', { name: 'Field route' }), 30_000)
  await sophie.pause(3000)

  await marek.step('22:10 to 23:46 Daniel’s flight is late, he gets in downstairs, then the apartment lock stops answering')
  await playUntil(marek, 'S02', '23:46')

  const daniel = await stage.person('daniel')
  await daniel.step('23:47 Daniel stands at the apartment door, and it won’t open')
  await daniel.click(daniel.page.getByRole('link', { name: /Something wrong\?/ }))
  await guestWrites(daniel, 'The door of the apartment does not open. The keypad blinks red. I am standing in the staircase with my suitcase.')
  await daniel.step('The agent tries a remote unlock; when the lock is dead it sends him the key box code in the bike room')
  await daniel.pause(3500)

  await sophie.step('Property Management has a new job: bring the backup key back')
  await sophie.goto('/management/team')
  await appears(sophie.page.getByRole('region', { name: 'Not taken yet' }), 30_000)
  await sophie.pause(3000)

  await marek.step('Marek, on the night phone, sees Daniel’s case with both jobs')
  await marek.goto('/admin/cases')
  const queue = marek.page.getByRole('navigation', { name: 'Cases in the queue' }).getByRole('link')
  const daniels = queue.filter({ hasText: /Daniel|Okafor|Studio 11/ })
  if (await appears(queue, 30_000)) await marek.click((await daniels.count()) ? daniels.first() : queue.first())
  await marek.page.getByRole('complementary', { name: 'Case details' }).waitFor({ timeout: 15_000 }).catch(() => {})
  await marek.pause(4000)
}

export const SCENES: Record<DemoScenario, (stage: Stage) => Promise<void>> = { S01: s01, S02: s02 }
