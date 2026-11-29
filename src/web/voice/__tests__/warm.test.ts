import { describe, expect, it } from 'vitest'
import { createWarm } from '../warm.ts'

/** A warm mic whose opening the test finishes by hand. */
function setup() {
  const opened: { id: number; live: boolean; closed: boolean }[] = []
  const finish: (() => void)[] = []
  const warm = createWarm({
    open: () =>
      new Promise<(typeof opened)[number]>((resolve) => {
        const mic = { id: opened.length + 1, live: true, closed: false }
        opened.push(mic)
        finish.push(() => resolve(mic))
      }),
    close: (mic) => void (mic.closed = true),
    alive: (mic) => mic.live,
  })
  return { warm, opened, finish }
}

describe('the mic kept open between turns', () => {
  it('a guest who leaves while the mic is still opening does not leave it open', async () => {
    const { warm, opened, finish } = setup()
    const asked = warm.take().then(
      () => 'opened',
      (e: { reason?: string }) => e.reason,
    )
    warm.rest()
    finish[0]()
    expect({ asked: await asked, closed: opened[0].closed, current: warm.current() }).toEqual({ asked: 'unavailable', closed: true, current: null })
  })

  it('coming back after leaving opens a new mic, and the abandoned one does not replace it', async () => {
    const { warm, opened, finish } = setup()
    const first = warm.take().catch(() => null)
    warm.rest()
    const second = warm.take()
    finish[1]()
    const mic = await second
    finish[0]()
    await first
    expect({ mic: mic.id, current: warm.current()?.id, closed: opened.map((m) => m.closed) }).toEqual({ mic: 2, current: 2, closed: [true, false] })
  })

  it('every turn gets the same open mic, and turns that ask while it opens share one', async () => {
    const { warm, opened, finish } = setup()
    const both = Promise.all([warm.take(), warm.take()])
    finish[0]()
    const [a, b] = await both
    const later = await warm.take()
    expect({ same: a === b && b === later, opened: opened.length }).toEqual({ same: true, opened: 1 })
  })

  it('a mic that ended on its own is closed and opened again', async () => {
    const { warm, opened, finish } = setup()
    const first = warm.take()
    finish[0]()
    ;(await first).live = false
    const again = warm.take()
    finish[1]()
    expect({ again: (await again).id, firstClosed: opened[0].closed }).toEqual({ again: 2, firstClosed: true })
  })

  it('resting closes the open mic', async () => {
    const { warm, opened, finish } = setup()
    const taken = warm.take()
    finish[0]()
    await taken
    warm.rest()
    expect({ closed: opened[0].closed, current: warm.current() }).toEqual({ closed: true, current: null })
  })
})
