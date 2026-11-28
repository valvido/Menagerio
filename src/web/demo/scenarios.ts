// The stories the demo player plays, from documentation/user-scenarios.md:
// 1 (S02, late arrival), 2 (S01, the heating) and 2b (another place to stay).
// Plain data. The words are what the app would show; nothing is sent or saved.
import type { DemoScenario } from './script'

const heating: DemoScenario = {
  id: 'S01',
  title: 'The heating stops on a cold Saturday',
  summary: 'Anna’s boiler is out with a toddler in the flat. The agent books a technician, one building check serves two flats, Marek steps in.',
  screens: { guest: 'Anna · guest app', ops: 'Marek · Guest Communication', team: 'Jonas & Sophie · Property Management' },
  steps: [
    {
      at: '10:12',
      who: 'Anna',
      screen: 'guest',
      caption: 'Anna writes in the guest app: the heating is off again, it’s 15 degrees, and they have a two year old.',
      do: [
        { kind: 'say', from: 'guest', text: 'The heating is off again and there is no hot water. The boiler shows F.28. It is 15 degrees and our son is two.' },
        { kind: 'typing' },
      ],
    },
    {
      at: '10:12',
      who: 'The agent',
      screen: 'ops',
      caption: 'The agent reads what Anna already wrote on Booking.com and follows the playbook rule “No heating or hot water in the unit”. It opens an urgent case.',
      do: [
        { kind: 'openCase', case: { id: 'C-2040', title: 'No heating in Lindenhof Loft 31', status: 'in_progress', urgency: 'urgent', owner: 'Agent' } },
        { kind: 'log', text: 'Playbook: No heating or hot water in the unit' },
        { kind: 'log', text: 'Case opened, urgent: a small child in a cold flat' },
      ],
    },
    {
      at: '10:13',
      who: 'The agent',
      screen: 'team',
      caption: 'It opens a repair job for Property Management, sent to Haustechnik Kowalczyk, with two options to decide: today at 16:00 with the surcharge, or Monday 08:00.',
      do: [
        {
          kind: 'openJob',
          job: { id: 'J-5120', title: 'Gas boiler F.28 in Loft 31', team: 'Property Management Berlin', status: 'waiting', waitingFor: 'decision', detail: 'Haustechnik Kowalczyk', options: ['Today 16:00 (+90 € surcharge)', 'Monday 08:00'] },
        },
        { kind: 'log', text: 'Job J-5120 for Property Management: decide when the technician comes' },
      ],
    },
    {
      at: '10:13',
      who: 'The agent',
      screen: 'guest',
      caption: 'Anna gets an answer at once, and the space heater tip from earlier, in plain words.',
      do: [{ kind: 'say', from: 'agent', text: 'I’m sorry, that’s really cold with a little one. We are booking a heating technician now and I’ll tell you when he comes. Meanwhile the spare heater is in the hallway cupboard.' }],
    },
    {
      at: '10:40',
      who: 'Jonas',
      screen: 'team',
      caption: 'Jonas sees the job in Decisions and chooses today 16:00. The technician is booked.',
      do: [
        { kind: 'job', id: 'J-5120', patch: { status: 'in_progress', waitingFor: null, chosen: 'Today 16:00 (+90 € surcharge)', detail: 'Booked: Kowalczyk today 16:00' } },
        { kind: 'log', text: 'Jonas chose today 16:00. Technician booked' },
      ],
    },
    {
      at: '10:40',
      who: 'The agent',
      screen: 'guest',
      caption: 'Anna is told without anyone writing to her: the job’s update reaches her request.',
      do: [{ kind: 'say', from: 'agent', text: 'A heating technician comes today at 16:00.' }],
    },
    {
      at: '11:05',
      who: 'Camille',
      screen: 'ops',
      caption: 'Camille, in Garden Flat 02 in the same back building, writes that her heating is off too. The agent opens her case and one building check that serves both.',
      do: [
        { kind: 'openCase', case: { id: 'C-2041', title: 'No heating in Garden Flat 02', status: 'in_progress', urgency: 'high', owner: 'Agent' } },
        { kind: 'openJob', job: { id: 'J-5121', title: 'Building check: heating, Lindenhof back building', team: 'Property Management Berlin', status: 'to_do', detail: '2 flats · serves C-2040 and C-2041' } },
        { kind: 'log', text: 'Building check J-5121 serves this case and C-2041' },
      ],
    },
    {
      at: '11:20',
      who: 'Sophie',
      screen: 'team',
      caption: 'Sophie, on call, takes the building check from the team board and goes over.',
      do: [{ kind: 'job', id: 'J-5121', patch: { status: 'in_progress', detail: 'Sophie is on the way' } }],
    },
    {
      at: '12:02',
      who: 'Anna',
      screen: 'guest',
      caption: 'Anna has had enough of writing to a bot and asks for a person.',
      do: [{ kind: 'say', from: 'guest', text: 'Can I please talk to a real person?' }],
    },
    {
      at: '12:02',
      who: 'The agent',
      screen: 'ops',
      caption: 'The case goes to Needs you with a handover note: what the agent did and which jobs are open. The copilot drafts an answer for Marek.',
      do: [
        { kind: 'case', id: 'C-2040', patch: { status: 'needs_you', owner: 'Needs a person', note: 'Technician booked for 16:00 (J-5120). Building check under way (J-5121). Guest asks for a person.' } },
        { kind: 'log', text: 'Handed to a person: the guest asked' },
        { kind: 'suggest', text: 'Hi Anna, this is Marek from Arbio. The technician is confirmed for 16:00, and my colleague Sophie is checking the building right now. I’ll stay with you until it’s warm.' },
      ],
    },
    {
      at: '12:04',
      who: 'Marek',
      screen: 'ops',
      caption: 'Marek takes over, sends the copilot’s draft, and Anna hears from a person within two minutes.',
      do: [
        { kind: 'case', id: 'C-2040', patch: { status: 'in_progress', owner: 'Marek' } },
        { kind: 'say', from: 'human', text: 'Hi Anna, this is Marek from Arbio. The technician is confirmed for 16:00, and my colleague Sophie is checking the building right now. I’ll stay with you until it’s warm.' },
        { kind: 'suggest', text: null },
        { kind: 'log', text: 'Marek took over and answered' },
      ],
    },
    {
      at: '12:30',
      who: 'Sophie',
      screen: 'team',
      caption: 'Sophie reports the building check: the shared gas supply is fine, the fault is in Loft 31’s boiler.',
      do: [
        { kind: 'job', id: 'J-5121', patch: { status: 'done', detail: 'Checked: gas supply fine, fault is in Loft 31' } },
        { kind: 'log', text: 'Building check done: the fault is Loft 31’s boiler' },
      ],
    },
    {
      at: '16:45',
      who: 'Jonas',
      screen: 'team',
      caption: 'The technician replaced the ignition electrode. Jonas checks the work; only then is the repair done.',
      do: [
        { kind: 'job', id: 'J-5120', patch: { status: 'done', detail: 'Repaired and checked by Jonas' } },
        { kind: 'log', text: 'Repair checked by Property Management' },
      ],
    },
    {
      at: '16:46',
      who: 'The agent',
      screen: 'guest',
      caption: 'With every job done, the agent asks Anna whether it’s warm again.',
      do: [
        { kind: 'case', id: 'C-2040', patch: { status: 'waiting_on_guest', owner: 'Agent' } },
        { kind: 'say', from: 'agent', text: 'The heating is repaired. Is it warm again and is there hot water?' },
      ],
    },
    {
      at: '17:20',
      who: 'Anna',
      screen: 'guest',
      caption: 'Anna confirms. Her case is resolved, and she sees it resolved on her request.',
      do: [
        { kind: 'say', from: 'guest', text: 'Yes! It’s warm again. Thank you.' },
        { kind: 'case', id: 'C-2040', patch: { status: 'resolved', note: undefined } },
        { kind: 'log', text: 'Resolved: the guest confirmed' },
      ],
    },
  ],
}

const lateArrival: DemoScenario = {
  id: 'S02',
  title: 'Late arrival, and the door won’t open',
  summary: 'A lock battery is dying before Daniel’s 23:30 check-in. The agent prevents it, then opens the door remotely.',
  screens: { guest: 'Daniel · guest app', ops: 'Marek · Guest Communication', team: 'Sophie · Property Management, on call' },
  steps: [
    {
      at: '18:30',
      who: 'The lock',
      screen: 'ops',
      caption: 'The apartment door lock of Lindenhof Studio 11 reports 8% battery. The event goes to the agent like a guest message would.',
      do: [
        { kind: 'openCase', case: { id: 'C-2042', title: 'Lock battery low before tonight’s arrival', status: 'in_progress', urgency: 'urgent', owner: 'Agent' } },
        { kind: 'log', text: 'Lock event: Studio 11 apartment door, battery 8%' },
        { kind: 'log', text: 'Daniel Okafor arrives tonight around 23:30, self check-in' },
      ],
    },
    {
      at: '18:31',
      who: 'The agent',
      screen: 'team',
      caption: 'A guest arrives tonight at a lock that will die. The agent opens an urgent job for Property Management: change the batteries before 23:30.',
      do: [
        { kind: 'openJob', job: { id: 'J-5122', title: 'Change lock batteries, Studio 11', team: 'Property Management Berlin', status: 'to_do', detail: 'Due before 23:30 · on Sophie’s field route' } },
        { kind: 'log', text: 'Urgent job J-5122: before the guest arrives' },
      ],
    },
    {
      at: '19:10',
      who: 'Sophie',
      screen: 'team',
      caption: 'Sophie takes it from her field route and heads over.',
      do: [{ kind: 'job', id: 'J-5122', patch: { status: 'in_progress', detail: 'Sophie is on the way' } }],
    },
    {
      at: '23:34',
      who: 'Daniel',
      screen: 'guest',
      caption: 'Daniel arrives. His code opens the gate and the house door, but the apartment door stays shut.',
      do: [
        { kind: 'say', from: 'guest', text: 'Hi, I’m at the apartment door, the code doesn’t work. The gate and house door opened.' },
        { kind: 'typing' },
      ],
    },
    {
      at: '23:34',
      who: 'The agent',
      screen: 'ops',
      caption: 'The agent checks the lock: reachable, it belongs to Daniel’s stay, and it’s after check-in time. These limits are enforced in code, not left to the model.',
      do: [
        { kind: 'openCase', case: { id: 'C-2043', title: 'Can’t get into Studio 11', status: 'in_progress', urgency: 'urgent', owner: 'Agent' } },
        { kind: 'log', text: 'Checked: signed-in guest, current stay, door on his check-in steps' },
        { kind: 'log', text: 'Unlocked the apartment door remotely' },
      ],
    },
    {
      at: '23:35',
      who: 'The agent',
      screen: 'guest',
      caption: 'The door opens remotely, without waking anyone up. That’s step 1 of Arbio’s own process, done in seconds.',
      do: [{ kind: 'say', from: 'agent', text: 'I’ve just opened the apartment door for you. Push it now. Welcome to Berlin!' }],
    },
    {
      at: '23:36',
      who: 'Daniel',
      screen: 'guest',
      caption: 'Daniel is in.',
      do: [
        { kind: 'say', from: 'guest', text: 'It worked, I’m in. Thanks!' },
        { kind: 'case', id: 'C-2043', patch: { status: 'resolved' } },
        { kind: 'log', text: 'Resolved: the guest is inside' },
      ],
    },
    {
      at: '23:58',
      who: 'Sophie',
      screen: 'team',
      caption: 'Sophie changes the batteries and reports it done. Jonas checks it in the morning; the battery case closes.',
      do: [
        { kind: 'job', id: 'J-5122', patch: { status: 'done', detail: 'Batteries changed: 100%' } },
        { kind: 'case', id: 'C-2042', patch: { status: 'resolved' } },
        { kind: 'log', text: 'Batteries changed, lock at 100%' },
      ],
    },
  ],
}

const anotherPlace: DemoScenario = {
  id: 'S01b',
  title: 'A hotel for tonight, then move or money back',
  summary: 'Still cold: Anna asks for a hotel, then a move or a refund. Central Ops offers one option at a time; Anna says yes or no.',
  screens: { guest: 'Anna · guest app', ops: 'Marek · Guest Communication', team: 'Felix & Priya · Central Ops, Guest Experience' },
  steps: [
    {
      at: '13:30',
      who: 'Anna',
      screen: 'guest',
      caption: 'The heating is still off. Anna’s son has a runny nose, and she asks for a hotel for tonight.',
      do: [
        // Anna's case is still open from S01.
        { kind: 'openCase', case: { id: 'C-2040', title: 'No heating in Lindenhof Loft 31', status: 'in_progress', urgency: 'urgent', owner: 'Agent' } },
        { kind: 'say', from: 'guest', text: 'Our son has a runny nose now. Can you book us a hotel for tonight?' },
        { kind: 'typing' },
      ],
    },
    {
      at: '13:31',
      who: 'The agent',
      screen: 'team',
      caption: 'The agent doesn’t promise anything itself. It asks Central Ops for another place, with options prepared in code: a free flat, a hotel up to 150 € a night, or money back.',
      do: [
        {
          kind: 'openJob',
          job: { id: 'J-5123', title: 'Another place for tonight: Anna, 3 guests', team: 'Central Ops', status: 'waiting', waitingFor: 'decision', detail: 'No Arbio flat in Berlin is free tonight', options: ['Hotel nearby, 1 night, up to 150 €', 'Cancel tonight, 118 € back'] },
        },
        { kind: 'log', text: 'Move job J-5123 for Central Ops' },
      ],
    },
    {
      at: '13:31',
      who: 'The agent',
      screen: 'guest',
      caption: 'Anna hears what is happening, honestly.',
      do: [{ kind: 'say', from: 'agent', text: 'I’ve asked our team to find you another place for tonight. You’ll see an offer on your request soon.' }],
    },
    {
      at: '13:45',
      who: 'Felix',
      screen: 'team',
      caption: 'Felix in Central Ops offers the hotel. Only one option at a time: while Anna has it, nothing else can be offered.',
      do: [
        { kind: 'job', id: 'J-5123', patch: { waitingFor: 'guest', chosen: 'Hotel nearby, 1 night, up to 150 €', detail: 'Offered to the guest, answer by 14:45' } },
        { kind: 'log', text: 'Offer: a hotel nearby for tonight' },
      ],
    },
    {
      at: '13:45',
      who: 'The agent',
      screen: 'guest',
      caption: 'Anna reads the one option and by when to answer, with Yes and No buttons on her request.',
      do: [{ kind: 'say', from: 'agent', text: 'We have one option for you: a hotel nearby for tonight, paid by us. Please answer yes or no on your request by 14:45.' }],
    },
    {
      at: '13:52',
      who: 'Anna',
      screen: 'guest',
      caption: 'Anna taps Yes, I accept.',
      do: [
        { kind: 'say', from: 'guest', text: 'Yes, I accept.' },
        { kind: 'job', id: 'J-5123', patch: { status: 'in_progress', waitingFor: null, detail: 'The guest said yes: book it' } },
        { kind: 'log', text: 'Anna said yes to the hotel' },
      ],
    },
    {
      at: '14:05',
      who: 'Felix',
      screen: 'team',
      caption: 'Felix books it and marks it done. Anna is told by the job itself.',
      do: [
        { kind: 'job', id: 'J-5123', patch: { status: 'done', detail: 'Hotel booked' } },
        { kind: 'say', from: 'agent', text: 'Your hotel is booked: Hotel Lindenhof Garten, 5 minutes’ walk. The details are on your request.' },
      ],
    },
    {
      at: '17:10',
      who: 'Anna',
      screen: 'guest',
      caption: 'For the rest of the stay, Anna wants to move, or get money back.',
      do: [
        { kind: 'say', from: 'guest', text: 'We can’t stay in a cold flat until Tuesday. Can we move to another apartment, or get our money back?' },
        { kind: 'typing' },
      ],
    },
    {
      at: '17:11',
      who: 'The agent',
      screen: 'team',
      caption: 'A second move job for Sunday to Tuesday. Lindenhof Balcony 21 is free from Sunday: same address, it fits everyone.',
      do: [
        {
          kind: 'openJob',
          job: { id: 'J-5124', title: 'Another place, Sun to Tue: Anna, 3 guests', team: 'Central Ops', status: 'waiting', waitingFor: 'decision', options: ['Move to Lindenhof Balcony 21', 'Cancel 2 nights, 236 € back'] },
        },
        { kind: 'say', from: 'agent', text: 'I’ve asked our team about a move or a refund for the nights from Sunday. You’ll get an offer on your request.' },
      ],
    },
    {
      at: '17:30',
      who: 'Anna',
      screen: 'guest',
      caption: 'Felix offers Balcony 21. Anna says no: they don’t want to pack again. The move can’t be offered twice.',
      do: [
        { kind: 'job', id: 'J-5124', patch: { waitingFor: 'guest', chosen: 'Move to Lindenhof Balcony 21', detail: 'Offered to the guest' } },
        { kind: 'say', from: 'agent', text: 'We have one option for you: move to Lindenhof Balcony 21 from Sunday, at the same address. Please answer by 18:30.' },
        { kind: 'say', from: 'guest', text: 'No, thank you.' },
        { kind: 'log', text: 'Anna said no to the move' },
      ],
    },
    {
      at: '17:40',
      who: 'Felix',
      screen: 'team',
      caption: 'Felix offers the refund instead: 236 € for the two nights. Anna says yes, and the job goes to Guest Experience.',
      do: [
        { kind: 'job', id: 'J-5124', patch: { chosen: 'Cancel 2 nights, 236 € back', status: 'in_progress', waitingFor: null, team: 'Guest Experience', detail: 'The guest said yes: send 236 €' } },
        { kind: 'say', from: 'guest', text: 'Yes, I accept.' },
        { kind: 'log', text: 'Anna said yes to 236 € back. Handed to Guest Experience' },
      ],
    },
    {
      at: '18:02',
      who: 'Priya',
      screen: 'team',
      caption: 'Priya in Guest Experience sends the refund. Anna is told, and Marek sees every offer and answer on the case.',
      do: [
        { kind: 'job', id: 'J-5124', patch: { status: 'done', detail: '236 € refunded' } },
        { kind: 'say', from: 'agent', text: 'We’ve refunded 236 € for Sunday and Monday night. It reaches your card in a few days.' },
        { kind: 'log', text: 'Refund sent by Priya' },
      ],
    },
  ],
}

export const DEMO_SCENARIOS: readonly DemoScenario[] = [heating, lateArrival, anotherPlace]
