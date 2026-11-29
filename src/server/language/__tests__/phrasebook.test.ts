import { describe, expect, it } from 'vitest'
import { phrasebookLanguage, type CaseForBrief } from '../index.ts'

// The language adapter without a model: it must translate the scripted demo
// call both ways and never garble anything else.

const language = phrasebookLanguage([{ language: 'pl', said: 'Dobrze, dziękuję.', english: 'All right, thank you.' }])

describe('translating without a model', () => {
  it.each([
    ['a known sentence into English, with its language', 'Dobrze,  dziękuję. ', 'en', { text: 'All right, thank you.', from: 'pl' }],
    ['a known English sentence into the guest\'s language', 'All right, thank you.', 'pl', { text: 'Dobrze, dziękuję.', from: 'en' }],
    ['an unknown sentence stays as it is, taken as English', 'The technician comes at 16:00.', 'pl', { text: 'The technician comes at 16:00.', from: 'en' }],
  ])('%s', async (_, text, to, expected) => {
    expect(await language.translate(text, to)).toEqual(expected)
  })
})

describe('shorter', () => {
  it.each([
    ['keeps the first sentence', 'Yes, he comes at 16:00. We keep you posted.', 'Yes, he comes at 16:00.'],
    ['keeps one sentence as it is', 'He comes at 16:00', 'He comes at 16:00'],
    ['does not cut at a time or a decimal', 'He comes at 16.30 today! Bye.', 'He comes at 16.30 today!'],
  ])('%s', async (_, text, expected) => {
    expect(await language.shorten(text)).toBe(expected)
  })
})

describe('a call summary', () => {
  it('names who talked, how long, in which language, and the last words of each side', async () => {
    expect(
      await language.summarize({
        guestName: 'Anna Zielińska',
        colleagueName: 'Marek Nowak',
        guestLanguage: 'pl',
        minutes: 4,
        lines: [
          { speaker: 'guest', english: 'It is cold.' },
          { speaker: 'colleague', english: 'The technician comes at 16:00. Sorry.' },
          { speaker: 'guest', english: 'All right, thank you. Goodbye.' },
        ],
      }),
    ).toBe('Marek talked with Anna for 4 min, in Polish. Anna: "All right, thank you." Marek: "The technician comes at 16:00."')
  })
})

describe('the agent\'s draft rewritten without a model', () => {
  it.each([
    ['shorter keeps the first sentence', 'Hi Anna, Tomasz comes at 19:15. Two heaters arrive by courier.', 'shorter', 'Hi Anna, Tomasz comes at 19:15.'],
    ['warmer opens with an apology', 'Tomasz comes at 19:15.', 'warmer', 'I am sorry for the trouble, and thank you for your patience. Tomasz comes at 19:15.'],
    [
      'warmer twice does not apologise twice',
      'I am sorry for the trouble, and thank you for your patience. Tomasz comes at 19:15.',
      'warmer',
      'I am sorry for the trouble, and thank you for your patience. Tomasz comes at 19:15.',
    ],
  ] as const)('%s', async (_, text, how, expected) => {
    expect(await language.rewrite(text, how)).toBe(expected)
  })
})

describe('a case brief without a model', () => {
  const brief = (fields: Partial<CaseForBrief>) =>
    language.brief({ title: 'Wifi down', guestName: 'Henrik Lund', unit: 'Kanalblick', holder: 'the agent', needsPerson: false, tickets: [], lines: [], ...fields })
  const guest = { who: 'guest' as const, text: 'Still no internet.', internal: false }
  const agent = { who: 'agent' as const, text: 'Please unplug the router.', internal: false }

  it.each([
    ['the guest wrote last: answer them first', { lines: [agent, guest] }, 0, /^Answer Henrik/],
    ['needs a person while the agent holds it: take over', { lines: [guest, agent], needsPerson: true }, 0, /^Take over/],
    ['a ticket is open: follow it', { lines: [guest, agent], tickets: ['Repair · in progress'] }, 0, /^Follow the open ticket/],
    ['nothing open: hand it on or confirm it is solved', { lines: [guest, agent] }, 0, /^Hand the work to a team/],
  ])('%s', async (_, fields, at, step) => {
    expect((await brief(fields)).nextSteps[at]).toMatch(step)
  })

  it('lists what the guest last said and every ticket as facts, at most five', async () => {
    const tickets = ['A', 'B', 'C', 'D', 'E']
    const facts = (await brief({ lines: [guest, agent], tickets })).facts
    expect(facts).toEqual(['Henrik last said: "Still no internet."', 'Ticket: A', 'Ticket: B', 'Ticket: C', 'Ticket: D'])
  })
})
