// What Live assist shows while no call is on: an example call, so a colleague
// sees what the copilot does before a guest ever rings. Plain data, no React;
// the screen renders it read-only and says it is an example.
import type { Assist } from '../callsApi'
import type { CallRow, TranscriptLine } from './calls'

export const EXAMPLE_GUEST = { name: 'Giulia Romano', unitName: 'Hofgarten Family 7', bookingCode: 'DIR-48213' }

export const EXAMPLE_CALL: CallRow = {
  id: 'example',
  case_id: 'example',
  reservation_resource_id: 'example',
  status: 'live',
  colleague_id: 'example',
  guest_language: 'it',
  rang_at: '2026-11-28T18:02:00Z',
  answered_at: '2026-11-28T18:02:20Z',
  ended_at: null,
  summary: null,
}

export const EXAMPLE_LENGTH = '3:42'

export const EXAMPLE_SUMMARY =
  'No hot water in Hofgarten Family 7 since this evening; two children in the flat. The boiler shows a blinking red light and a reset did not help. Next: hand an urgent repair to Property Management Vienna and tell Giulia when the technician comes.'

export const EXAMPLE_LINES: TranscriptLine[] = [
  {
    id: 'l1',
    who: 'Giulia',
    mine: false,
    text: 'Hello, there is no hot water in the shower. My children need a bath before bed.',
    original: 'Buonasera, non c’è acqua calda nella doccia. I bambini devono fare il bagno prima di dormire.',
    translating: false,
  },
  { id: 'l2', who: 'You', mine: true, text: 'I’m sorry, Giulia. Can you check the boiler in the hallway cupboard? Is there a red light?', original: null, translating: false },
  {
    id: 'l3',
    who: 'Giulia',
    mine: false,
    text: 'Yes, a red light is blinking. I pressed the button but nothing changed.',
    original: 'Sì, c’è una luce rossa che lampeggia. Ho premuto il pulsante ma non è cambiato niente.',
    translating: false,
  },
]

export const EXAMPLE_ASSIST: Assist = {
  sayNext: {
    draftId: 'example',
    text: 'Thank you, Giulia. A technician comes tonight before 21:00. Until then there is a kettle in the kitchen for warm water.',
  },
  playbook: {
    source: 'workflow',
    title: 'No hot water',
    current: 3,
    steps: [
      { n: 1, text: 'Ask which taps are cold: one, or all of them.' },
      { n: 2, text: 'Guide a boiler reset: hold the reset button for 5 seconds.' },
      { n: 3, text: 'Still a red light: hand a repair to the local team, urgent.' },
      { n: 4, text: 'Tell the guest when the technician comes, and what to use until then.' },
    ],
  },
  proposals: [
    {
      id: 'example',
      title: 'Boiler shows a fault · Hofgarten Family 7',
      team: 'Property Management Vienna',
      urgency: 'urgent',
      scope: 'unit',
      job: { kind: 'repair', title: 'Boiler shows a fault', target: { scope: 'unit', unitId: 'example' }, handedToId: 'example', urgency: 'urgent' },
      caseIds: ['example'],
      opened: false,
    },
  ],
  lookedUp: [
    { label: 'Stay', value: 'Giulia Romano and 2 children · 26 Nov to 2 Dec' },
    { label: 'Boiler', value: 'Vaillant ecoTEC, hallway cupboard · serviced in March' },
    { label: 'Earlier on this flat', value: 'Same fault on 14 Oct, fixed by a reset on site' },
  ],
  tags: ['No hot water', 'Children in the flat', 'Italian'],
}
