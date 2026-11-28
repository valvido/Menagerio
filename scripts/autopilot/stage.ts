/// <reference lib="dom" />
// (The caption and the ring run inside the page, so this file knows the DOM.)
// The stage: one browser window per watched person, laid out on the screen,
// and one hidden browser for everybody else. Each person signs in through the
// real login page. In a watched window the actions are slowed down to a pace
// a person can follow, with a caption saying what happens and a ring around
// what is clicked.
import { chromium, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'
import { autopilotLine, demoWindows, DEMO_PEOPLE, type AutopilotMessage, type DemoPerson, type DemoRun } from '../../src/domain/autopilot/index.ts'

// AUTOPILOT_HEADLESS=1 plays the watched people out of sight too, at their pace (for checking a scenario still plays).
const HEADLESS = process.env.AUTOPILOT_HEADLESS === '1'
const PASSWORD = 'menagerio-demo' // local demo accounts only, see supabase/seed_app.sql

const ACCOUNTS: Record<DemoPerson, { staff: string } | { bookingCode: string; lastName: string }> = {
  marek: { staff: 'marek.nowak@arbio.example' },
  jonas: { staff: 'jonas.albrecht@arbio.example' },
  sophie: { staff: 'sophie.wendt@arbio.example' },
  anna: { bookingCode: '5147351108', lastName: 'zielinska' },
  camille: { bookingCode: 'HMW3M7A4R4', lastName: 'moreau' },
  daniel: { bookingCode: '5173388875', lastName: 'okafor' },
}

/** Tells the server what happens (one line on stdout). */
export function report(message: AutopilotMessage) {
  process.stdout.write(`${autopilotLine(message)}\n`)
}

/** Waits until `check` is true, trying again every half second. Throws `what` after `timeout` ms. */
export async function waitUntil(what: string, check: () => Promise<boolean>, timeout = 60_000) {
  const end = Date.now() + timeout
  for (;;) {
    if (await check().catch(() => false)) return
    if (Date.now() > end) throw new Error(`Timed out: ${what}`)
    await new Promise((r) => setTimeout(r, 500))
  }
}

/** True when the locator shows up within `timeout` ms. */
export async function appears(locator: Locator, timeout = 10_000) {
  return locator
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false)
}

export class Actor {
  private caption = ''
  readonly who: DemoPerson
  readonly page: Page
  readonly watched: boolean

  constructor(who: DemoPerson, page: Page, watched: boolean) {
    this.who = who
    this.page = page
    this.watched = watched
    // A full page load wipes the caption: put it back.
    page.on('load', () => void this.showCaption())
  }

  /** Says what this person does next: in the run's status, and on their window. */
  async step(text: string) {
    report({ kind: 'step', who: this.who, text })
    this.caption = text
    await this.showCaption()
    await this.pause(900)
  }

  /** A pause a viewer can follow. None for a hidden person. */
  async pause(ms = 600) {
    if (this.watched) await this.page.waitForTimeout(ms)
  }

  async goto(path: string) {
    await this.page.goto(path)
    await this.pause(500)
  }

  async click(locator: Locator) {
    await locator.waitFor({ timeout: 60_000 })
    if (this.watched) {
      await locator.scrollIntoViewIfNeeded().catch(() => {})
      await ring(locator)
      await this.page.waitForTimeout(650)
    }
    await locator.click()
    await this.pause(400)
  }

  async type(locator: Locator, text: string) {
    await locator.waitFor({ timeout: 60_000 })
    if (!this.watched) return locator.fill(text)
    await ring(locator)
    await locator.click()
    await locator.fill('')
    await locator.pressSequentially(text, { delay: 28 })
    await this.page.waitForTimeout(300)
  }

  private async showCaption() {
    if (!this.watched || !this.caption) return
    const { name, role } = DEMO_PEOPLE[this.who]
    await this.page
      .evaluate(
        ({ title, text }) => {
          let box = document.getElementById('menagerio-autopilot')
          if (!box) {
            box = document.createElement('div')
            box.id = 'menagerio-autopilot'
            box.setAttribute('aria-hidden', 'true')
            Object.assign(box.style, {
              position: 'fixed',
              left: '50%',
              bottom: '18px',
              transform: 'translateX(-50%)',
              zIndex: '2147483647',
              maxWidth: 'min(560px, calc(100% - 32px))',
              padding: '10px 16px',
              borderRadius: '14px',
              background: 'rgba(20, 20, 22, 0.9)',
              color: '#fff',
              font: '500 14px/1.4 Inter, system-ui, sans-serif',
              boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
              pointerEvents: 'none',
            })
            document.body.appendChild(box)
          }
          box.innerHTML = ''
          const head = document.createElement('div')
          head.textContent = title
          Object.assign(head.style, { font: '600 11px/1.3 Inter, system-ui, sans-serif', letterSpacing: '0.06em', textTransform: 'uppercase', color: '#ff8a65', marginBottom: '2px' })
          const body = document.createElement('div')
          body.textContent = text
          box.append(head, body)
        },
        { title: `Autopilot · ${name}, ${role}`, text: this.caption },
      )
      .catch(() => {})
  }
}

/** A ring around what is about to be clicked or typed into. */
async function ring(locator: Locator) {
  await locator
    .first()
    .evaluate((el: HTMLElement) => {
      const before = { outline: el.style.outline, offset: el.style.outlineOffset }
      el.style.outline = '3px solid #ff5a36'
      el.style.outlineOffset = '3px'
      setTimeout(() => {
        el.style.outline = before.outline
        el.style.outlineOffset = before.offset
      }, 1100)
    })
    .catch(() => {})
}

export class Stage {
  private readonly origin: string
  private readonly browsers: Browser[] = []
  private hidden: Promise<Browser> | null = null
  private readonly windows: Map<DemoPerson, { x: number; y: number; width: number; height: number }>
  private readonly actors = new Map<DemoPerson, Promise<Actor>>()

  constructor(run: DemoRun, origin: string) {
    this.origin = origin
    const places = demoWindows(run.watch.length, run.screen)
    this.windows = new Map(run.watch.map((who, i) => [who, places[i]]))
  }

  /** The person, signed in (once) in their own window or out of sight. */
  person(who: DemoPerson): Promise<Actor> {
    let actor = this.actors.get(who)
    if (!actor) {
      actor = this.signIn(who)
      this.actors.set(who, actor)
    }
    return actor
  }

  /** Waits until every watched window is closed by hand. */
  async whenClosed() {
    await Promise.all(this.browsers.filter((b) => b.isConnected()).map((b) => new Promise<void>((resolve) => b.once('disconnected', () => resolve()))))
  }

  /** A screenshot of every person's page, to see where a headless run stopped. */
  async screenshots(prefix: string) {
    for (const [who, actor] of this.actors) {
      const { page } = await actor
      await page.screenshot({ path: `test-results/${prefix}-${who}.png`, fullPage: true }).catch(() => {})
    }
  }

  async close() {
    await Promise.all([...this.browsers, ...(this.hidden ? [await this.hidden] : [])].map((b) => b.close().catch(() => {})))
  }

  private async context(who: DemoPerson): Promise<BrowserContext> {
    const place = this.windows.get(who)
    if (!place) {
      this.hidden ??= chromium.launch({ headless: true })
      return (await this.hidden).newContext({ baseURL: this.origin, viewport: { width: 1280, height: 800 } })
    }
    const browser = await chromium.launch({
      headless: HEADLESS,
      args: [`--window-position=${place.x},${place.y}`, `--window-size=${place.width},${place.height}`, '--no-first-run', '--no-default-browser-check'],
    })
    this.browsers.push(browser)
    return browser.newContext({ baseURL: this.origin, viewport: HEADLESS ? { width: place.width, height: place.height } : null })
  }

  private async signIn(who: DemoPerson): Promise<Actor> {
    const context = await this.context(who)
    const page = await context.newPage()
    const actor = new Actor(who, page, this.windows.has(who))
    await page.goto('/login')
    await actor.step(`${DEMO_PEOPLE[who].name} signs in`)
    const account = ACCOUNTS[who]
    if ('staff' in account) {
      await actor.click(page.getByRole('radio', { name: 'Arbio team' }))
      await actor.type(page.getByLabel('Work email'), account.staff)
      await actor.type(page.getByLabel('Password'), PASSWORD)
      await actor.click(page.getByRole('button', { name: /Sign in/ }))
      await page.waitForURL(/\/(admin|management)/, { timeout: 30_000 })
    } else {
      await actor.type(page.getByLabel('Booking code'), account.bookingCode)
      await actor.type(page.getByLabel('Last name on the booking'), account.lastName)
      await actor.click(page.getByRole('button', { name: /Open my stay/ }))
      await page.waitForURL(/\/stay/, { timeout: 30_000 })
    }
    await actor.pause(800)
    return actor
  }
}
