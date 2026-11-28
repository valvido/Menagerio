import { describe, expect, it } from 'vitest'
import { demoView, stopToPlay, type WorldState } from '../demo'

// The demo control (design gap "Replaying the day"): what the world player
// played, what comes next, and the times it can play until.

const row = (id: string, situation: 'S01' | 'S02', at: string, what: string) => ({ id, situation, at: new Date(at).toISOString(), what })
const sat = (time: string) => `2026-11-28T${time}:00+01:00`

const STATE: WorldState = {
  now: new Date(sat('10:20')).toISOString(),
  played: [{ ...row('S01-1020-anna', 'S01', sat('10:20'), 'Anna: any news?'), result: 'played' }],
  upcoming: [
    row('S01-1140-kowalczyk', 'S01', sat('11:40'), 'Haustechnik Kowalczyk calls back'),
    row('S02-1830-battery', 'S02', sat('18:30'), 'Lindenhof 11 lock: battery critical (5%)'),
    row('S02-2341-gate', 'S02', sat('23:41'), "Courtyard gate opened with Daniel's code"),
    row('S02-2341-x', 'S02', sat('23:41'), 'Another row at the same minute'),
  ],
}

describe('the demo control', () => {
  it('shows what was played last and what comes next across both situations', () => {
    const view = demoView(STATE, 'all')
    expect({ last: view.last?.id, next: view.next?.id, upcoming: view.upcoming.length }).toEqual({ last: 'S01-1020-anna', next: 'S01-1140-kowalczyk', upcoming: 4 })
  })

  it('for one situation, only its rows come next', () => {
    const view = demoView(STATE, 'S02')
    expect({ next: view.next?.id, upcoming: view.upcoming.map((r) => r.id) }).toEqual({
      next: 'S02-1830-battery',
      upcoming: ['S02-1830-battery', 'S02-2341-gate', 'S02-2341-x'],
    })
  })

  it('offers each upcoming time once to play until, in time order', () => {
    expect(demoView(STATE, 'S02').stops.map((s) => s.at)).toEqual([new Date(sat('18:30')).toISOString(), new Date(sat('23:41')).toISOString()])
  })

  it('nothing comes next once every row is played', () => {
    expect(demoView({ ...STATE, upcoming: [] }, 'all')).toMatchObject({ next: null, stops: [] })
  })

  it('the played rows read newest first', () => {
    const played = [...STATE.played, { ...row('S02-1830-battery', 'S02', sat('18:30'), 'battery'), result: 'skipped' as const, why: 'only if x' }]
    expect(demoView({ ...STATE, played }, 'all').played.map((p) => p.id)).toEqual(['S02-1830-battery', 'S01-1020-anna'])
  })

  it('"Play until" starts at the next stop, keeps the time chosen while it is still ahead, and moves on once it was played', () => {
    const stops = demoView(STATE, 'S02').stops
    const later = new Date(sat('23:41')).toISOString()
    const played = new Date(sat('11:40')).toISOString()
    expect([stopToPlay(stops, ''), stopToPlay(stops, later), stopToPlay(stops, played), stopToPlay([], '')]).toEqual([
      new Date(sat('18:30')).toISOString(),
      later,
      new Date(sat('18:30')).toISOString(),
      '',
    ])
  })
})
