import { describe, expect, it } from 'vitest'
import { createTurnDetector, type SttMessage, type TurnAction } from '../turns.ts'

const text = (t: string): SttMessage => ({ type: 'text', text: t })
/** A step whose longest horizon has this chance of silence. */
const step = (p: number): SttMessage => ({ type: 'step', vad: [{ horizon_s: 0.5, inactivity_prob: 0.99 }, { horizon_s: 3, inactivity_prob: p }] })
const quiet = step(0.9)
const loud = step(0.1)
const flushed = (id: number): SttMessage => ({ type: 'flushed', flush_id: id })

const run = (messages: SttMessage[], detector = createTurnDetector()): TurnAction[] => messages.flatMap((m) => detector.feed(m))
const turns = (actions: TurnAction[]) => actions.filter((a) => a.kind === 'turn' || a.kind === 'flush')

describe('the end of the guest’s turn', () => {
  it('words, then three quiet steps, ask Gradium to flush; flushed closes the turn with every word', () => {
    expect(run([text('The heating'), loud, text('is off'), quiet, quiet, quiet, text('again.'), flushed(1)])).toEqual([
      { kind: 'speech' },
      { kind: 'partial', text: 'The heating' },
      { kind: 'partial', text: 'The heating is off' },
      { kind: 'flush', id: 1 },
      { kind: 'partial', text: 'The heating is off again.' },
      { kind: 'turn', text: 'The heating is off again.' },
    ])
  })

  it('a pause shorter than three quiet steps does not end the turn', () => {
    expect(turns(run([text('Hi'), quiet, quiet, loud, quiet, quiet]))).toEqual([])
  })

  it('a word between quiet steps starts the count again', () => {
    expect(turns(run([text('Hi'), quiet, quiet, text('there'), quiet, quiet]))).toEqual([])
  })

  it('silence with nothing said is not a turn', () => {
    expect(run([quiet, quiet, quiet, quiet, quiet])).toEqual([])
  })

  it('only the longest horizon counts', () => {
    expect(turns(run([text('Hi'), step(0.4), step(0.4), step(0.4)]))).toEqual([])
  })

  it('a flushed for another flush is ignored', () => {
    expect(turns(run([text('Hi'), quiet, quiet, quiet, flushed(7)]))).toEqual([{ kind: 'flush', id: 1 }])
  })

  it('when flushed never comes, the turn closes about a second later anyway', () => {
    const waiting = Array.from({ length: 12 }, () => quiet)
    expect(turns(run([text('Hello?'), quiet, quiet, quiet, ...waiting]))).toEqual([
      { kind: 'flush', id: 1 },
      { kind: 'turn', text: 'Hello?' },
    ])
  })

  it('the next turn starts afresh, with a new flush id and a new speech signal', () => {
    const detector = createTurnDetector()
    run([text('One'), quiet, quiet, quiet, flushed(1)], detector)
    expect(run([text('Two'), quiet, quiet, quiet, flushed(2)], detector)).toEqual([
      { kind: 'speech' },
      { kind: 'partial', text: 'Two' },
      { kind: 'flush', id: 2 },
      { kind: 'turn', text: 'Two' },
    ])
  })

  it('the end of the stream closes what was said; an error closes it and says so', () => {
    expect([turns(run([text('Bye'), { type: 'end_of_stream' }])), run([text('Wait'), { type: 'error', message: 'Session expired' }]).slice(2)]).toEqual([
      [{ kind: 'turn', text: 'Bye' }],
      [
        { kind: 'turn', text: 'Wait' },
        { kind: 'error', message: 'Session expired' },
      ],
    ])
  })

  it('empty text, ready and unknown messages change nothing', () => {
    expect(run([{ type: 'ready' }, text('  '), { type: 'end_text' }, quiet, quiet, quiet])).toEqual([])
  })
})

describe('the guest ends the turn by tapping (manual turns)', () => {
  const manual = () => createTurnDetector({ manual: true })
  const longQuiet = Array.from({ length: 10 }, () => quiet)

  it('silence after some words says quiet once, never flushes, and says it again after the next words', () => {
    expect(run([text('The heating'), ...longQuiet, quiet, quiet, text('is off'), ...longQuiet], manual()).filter((a) => a.kind !== 'partial')).toEqual([
      { kind: 'speech' },
      { kind: 'quiet' },
      { kind: 'quiet' },
    ])
  })

  it('silence before anything was said is not quiet', () => {
    expect(run(longQuiet, manual())).toEqual([])
  })

  it('finishing flushes, and flushed closes the turn with every word, the late ones too', () => {
    const detector = manual()
    run([text('The heating')], detector)
    expect([detector.finish(), run([text('is off'), flushed(1)], detector)]).toEqual([
      [{ kind: 'flush', id: 1 }],
      [
        { kind: 'partial', text: 'The heating is off' },
        { kind: 'turn', text: 'The heating is off' },
      ],
    ])
  })

  it('finishing with nothing said still closes the turn, empty, so the screen is not left waiting', () => {
    const detector = manual()
    detector.finish()
    expect(run([flushed(1)], detector)).toEqual([{ kind: 'turn', text: '' }])
  })

  it('when flushed never comes after finishing, the turn closes about a second later anyway', () => {
    const detector = manual()
    run([text('Hello?')], detector)
    detector.finish()
    expect(turns(run(Array.from({ length: 12 }, () => quiet), detector))).toEqual([{ kind: 'turn', text: 'Hello?' }])
  })

  it('a turn finished while Gradium is still catching up on held audio is not closed before its words arrive', () => {
    // 30 frames were sent in one go and not answered yet: their 30 steps come back at once, before any word.
    const detector = manual()
    const asked = detector.finish(30)
    const catchingUp = run(Array.from({ length: 30 }, () => quiet), detector)
    const words = run([text('The heating is off'), flushed(1)], detector)
    expect({ asked, catchingUp: turns(catchingUp), words: turns(words) }).toEqual({
      asked: [{ kind: 'flush', id: 1 }],
      catchingUp: [],
      words: [{ kind: 'turn', text: 'The heating is off' }],
    })
  })

  it('once Gradium has caught up and flushed still never comes, the turn closes about a second later', () => {
    const detector = manual()
    run([text('Hello?')], detector)
    detector.finish(30)
    const steps = (n: number) => turns(run(Array.from({ length: n }, () => quiet), detector))
    expect([steps(41), steps(1)]).toEqual([[], [{ kind: 'turn', text: 'Hello?' }]])
  })
})
