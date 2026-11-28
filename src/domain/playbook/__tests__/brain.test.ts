import { describe, expect, it } from 'vitest'
import { buildBrain, isA, relationAllows, rootOf, topicsIn, type Brain, type RelationId } from '../index.ts'
import { IDS, cleaning, email, note, repair, unitWith, world } from './world.ts'

const linksFrom = (brain: Brain, from: string, rel: RelationId) => brain.edges.filter((e) => e.from === from && e.rel === rel).map((e) => e.to)
const node = (brain: Brain, id: string) => brain.nodes.find((n) => n.id === id)

const KOWALCZYK = { name: 'Haustechnik Kowalczyk', email: 'auftrag@kowalczyk.example' }
const BRANDL = { name: 'HV Brandl', email: 'verwaltung@hv-brandl.example' }

describe('the ontology', () => {
  it.each([
    ['a unit is part of a building', 'part_of', 'unit', 'building', true],
    ['a knowledge entry is about a unit', 'about', 'note', 'unit', true],
    ['a past job is about equipment', 'about', 'history', 'equipment', true],
    ['a past job is done by an outside company', 'done_by', 'history', 'partner', true],
    ['a past job can be done by the owner or a team', 'done_by', 'history', 'owner', true],
    ['a past job is not done by a place', 'done_by', 'history', 'unit', false],
    ['a team is not part of a place', 'part_of', 'team', 'city', false],
    ['only a knowledge entry is written by somebody', 'written_by', 'history', 'person', false],
    ['an email is sent by any kind of actor', 'sent_by', 'notice', 'building_management', true],
    ['a rule is not about a place', 'about', 'rule', 'unit', false],
  ] as const)('%s', (_, rel, from, to, allowed) => {
    expect(relationAllows(rel, from, to)).toBe(allowed)
  })

  it('knows what each class is a kind of', () => {
    expect([isA('unit', 'place'), isA('note', 'knowledge'), isA('note', 'place'), rootOf('building_management'), rootOf('topic')]).toEqual([true, true, false, 'actor', 'topic'])
  })

  it.each([
    ['a word in the title outweighs words in the text', 'Kanalblick: garage', 'The gate sometimes does not react. The remote is next to the door.', 'parking'],
    ['German words count', 'Neuer Türcode ab 01.12.2026', 'gilt für die Haustür', 'access'],
    ['a word ending is matched where the vocabulary allows it', 'Guests do not ventilate', '', 'mould'],
    ['"error codes" is not a door code', 'Gastherme: reset and error codes', '', 'heating'],
  ])('topics: %s', (_, title, text, main) => {
    expect(topicsIn(title, text)[0]).toBe(main)
  })

  it('finds no topic in a text that is about none', () => {
    expect(topicsIn('Your invoice for November is ready')).toEqual([])
  })
})

describe('building the brain', () => {
  it('only makes links the ontology allows', () => {
    const brain = buildBrain(
      world({
        knowledge: [note('kne-1', 'Loft 31: heating', 'Reset the boiler.', '2026-11-13T10:00:00+01:00', [IDS.loft31])],
        cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, boiler shows F.28', '2026-11-12', 'Cleaned the electrode.', ['Haustechnik Kowalczyk'])],
        emails: [email('e1', 'Angebot Gastherme Lindenhofer Str. 38, HH 3. OG', 'Angebot anbei.', '2026-11-26T14:20:00+01:00', KOWALCZYK)],
        rules: [{ id: 'r1', category: 'building', title: 'Heating fails', applies_when: 'no heating', agent_does: 'Open a repair job', status: 'active' }],
      }),
    )
    const classOf = new Map(brain.nodes.map((n) => [n.id, n.class]))
    const broken = brain.edges.filter((e) => !relationAllows(e.rel, classOf.get(e.from)!, classOf.get(e.to)!))
    expect({ broken, links: brain.edges.length > 20 }).toEqual({ broken: [], links: true })
  })

  it('links what a record points at: the place, who wrote it, who did the job', () => {
    const brain = buildBrain(
      world({
        knowledge: [note('kne-1', 'Loft 31: heating', 'Reset the boiler.', '2026-11-13T10:00:00+01:00', [IDS.loft31, 'unt-gone'])],
        cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating', '2026-11-12', 'Fixed.', ['Haustechnik Kowalczyk', 'Malermeister Kunz'])],
      }),
    )
    expect({
      noteAbout: linksFrom(brain, 'kne-1', 'about'),
      writtenBy: linksFrom(brain, 'kne-1', 'written_by'),
      // Kunz is not in Arbio's people: no link, and no node made up for him.
      doneBy: linksFrom(brain, 'job:1', 'done_by'),
      unitIn: linksFrom(brain, IDS.loft31, 'part_of'),
    }).toEqual({ noteAbout: [IDS.loft31], writtenBy: [IDS.sophie], doneBy: [IDS.kowalczyk], unitIn: [IDS.back] })
  })

  it.each([
    ['a street and a house number name the property', 'Neuer Türcode Am Kanalbogen 7', 'Der neue Code gilt ab 01.12.2026.', IDS.kanalblick],
    ['"Vorderhaus" names the front building', 'Wartungsarbeiten Heizung Vorderhaus', 'Im Vorderhaus Lindenhofer Str. 38 gibt es kein Warmwasser.', IDS.front],
    ['"HH 3. OG" names the unit on that floor of the back building', 'Angebot Gastherme Lindenhofer Str. 38, HH 3. OG', 'Angebot anbei.', IDS.loft31],
    ['"Top 12" names the unit, not the neighbour in Top 11', 'Lärmbeschwerde Hofgartengasse 12, Top 12', 'Beschwerde der Bewohner von Top 11.', IDS.penthouse],
    ['a unit named by its name', 'Question about Kanalblick Loft', 'The garage remote is missing.', IDS.kanalLoft],
  ])('an email is filed under the place it names: %s', (_, subject, body, placeId) => {
    const brain = buildBrain(world({ emails: [email('e1', subject, body, '2026-11-27T11:00:00+01:00', BRANDL)] }))
    expect(linksFrom(brain, 'email:e1', 'about')).toEqual([placeId])
  })

  it('leaves out an email that names none of our places, and finds the sender of one that does', () => {
    const brain = buildBrain(
      world({
        emails: [
          email('e1', 'Your invoice for November is ready', 'It is available in the extranet.', '2026-11-28T06:30:00+01:00', { name: 'Booking.com', email: 'noreply@invoices.example' }),
          email('e2', 'Wartungsarbeiten Heizung Vorderhaus', 'Am 28.11.2026 im Vorderhaus Lindenhofer Str. 38. Datum der Nachricht: 20.11.2026', '2026-11-27T18:47:00+01:00', BRANDL),
          email('e3', 'WG: Lindenhofer Straße 38', 'FYI', '2026-11-27T19:00:00+01:00', { name: 'Lindenhof Grundbesitz GmbH (S. Weiß)', email: 'someone-else@example' }),
        ],
      }),
    )
    expect({
      invoice: node(brain, 'email:e1'),
      // The building management is known by its address, the owner by name.
      senders: [linksFrom(brain, 'email:e2', 'sent_by'), linksFrom(brain, 'email:e3', 'sent_by')],
      // The day the work happens, not the day the forwarded mail was written.
      takesEffect: node(brain, 'email:e2')?.effectiveOn,
    }).toEqual({ invoice: undefined, senders: [[IDS.brandl], [IDS.owner]], takesEffect: '2026-11-28' })
  })

  it('keeps repairs, and of the cleanings only those somebody wrote a note on', () => {
    const brain = buildBrain(
      world({
        cleaningAndRepairs: [
          repair(1, IDS.loft31, 'Shower drains slowly', '2026-11-18'),
          cleaning(2, IDS.loft31, 'Departure clean Lindenhof Loft 31', '2026-11-20'),
          cleaning(3, IDS.loft31, 'Extra cleaning: mould in the bathroom', '2026-10-15', 'Cleaned the ceiling corner.'),
        ],
      }),
    )
    expect(brain.nodes.filter((n) => n.class === 'history').map((n) => n.id)).toEqual(['job:1', 'job:3'])
  })

  it.each([
    ['a password after "is"', 'The wifi password is Kastanie-2203.', 'Kastanie-2203'],
    ['a password after PW', 'Wifi: Lindenhof-11 / PW: Kastanie-2203', 'Kastanie-2203'],
    ['a door code without a hash', 'Code December 2026: 8124', '8124'],
    ['a code after a date', 'Neuer Türcode ab 01.12.2026: 8124', '8124'],
    ['a code after a month and year', 'Türcode ab Dezember 2026 ist 8124', '8124'],
    ['a code on its own line', 'Ab morgen gilt folgender Türcode:\n\n8124', '8124'],
    ['two key box codes in a list', 'Key box codes: 4.1 = 7731, 1.2 = 6620', '6620'],
    ['a lockbox', 'Backup key in the lockbox in the bike room: 2580', '2580'],
    ['a German key box', 'Schlüsselkasten im Fahrradraum, Kombination 2580', '2580'],
    ['a code followed by a colon', 'Keybox code 2580: bike room, left side', '2580'],
    ['a three digit code', 'Key box in the bike room, code 372', '372'],
  ])('hides %s', (_, body, secret) => {
    const brain = buildBrain(world({ knowledge: [note('kne-1', 'Studio 11: getting in', body, '2026-10-29T10:00:00+01:00', [IDS.studio11])] }))
    expect(JSON.stringify(brain).includes(secret)).toBe(false)
  })

  it('hides a code in a title too, where findings quote it', () => {
    const brain = buildBrain(
      world({
        cleaningAndRepairs: [repair(1, IDS.studio11, 'Set the backup keybox code to 5566', '2026-11-20')],
        emails: [email('e1', 'Am Kanalbogen 7: neuer Türcode 8124 ab 01.12.2026', 'Siehe Betreff.', '2026-11-27T11:02:00+01:00', BRANDL)],
      }),
    )
    expect(['5566', '8124'].filter((code) => JSON.stringify(brain).includes(code))).toEqual([])
  })

  it('leaves text that only mentions a password or a number readable', () => {
    const brain = buildBrain(
      world({
        knowledge: [note('kne-1', 'Wifi', 'Network and password: in the check-in guide and on the fridge. Send the wifi name and password again. Speed 500 Mbit, router FRITZ!Box 5590 Fiber, repairs over 300 EUR need the owner. Installed 2019, quiet from 22:00.', '2026-10-29T10:00:00+01:00', [IDS.studio11])],
      }),
    )
    expect(node(brain, 'kne-1')?.text).toBe('Network and password: in the check-in guide and on the fridge. Send the wifi name and password again. Speed 500 Mbit, router FRITZ!Box 5590 Fiber, repairs over 300 EUR need the owner. Installed 2019, quiet from 22:00.')
  })

  it('a job done by a cleaning team or by the owner, or a team inside a team, does not break the brain', () => {
    const sources = world({ cleaningAndRepairs: [repair(1, IDS.loft31, 'Dripping tap', '2026-11-18', 'Fixed.', ['Lindenhof Grundbesitz GmbH', 'property_management_de'])] })
    sources.people = [...sources.people, { id: 'team-sub', type: 'Team', name: 'Field Ops Berlin', parent_id: IDS.pmBerlin, status: 'active', doc: {} }]
    const brain = buildBrain(sources)
    expect({ doneBy: linksFrom(brain, 'job:1', 'done_by').sort(), teamInTeam: linksFrom(brain, 'team-sub', 'member_of') }).toEqual({ doneBy: [IDS.owner, IDS.pmBerlin].sort(), teamInTeam: [] })
  })

  it('never shows a door code, a key box code or a wifi password, and keeps the other numbers', () => {
    const brain = buildBrain(
      world({
        units: [unitWith(IDS.studio11, { operationalInfo: { notes: 'Backup keybox in the bike room, code 2580 (changed 10/2026?).' }, profile: { wifiDetails: { ssid: 'Lindenhof-11', password: 'Kastanie-2203' } } })],
        knowledge: [
          note('kne-1', 'Kanalblick: building door code', 'Code November 2026: **4471#**\nPasswort: Neukoelln2020\nEmergency line: 030 23125 299. The boiler is from 2009, a new one costs 4.380,00 EUR.', '2026-10-29T10:00:00+01:00', [IDS.kanalblick]),
        ],
        emails: [email('e1', 'Neuer Türcode Am Kanalbogen 7 ab 01.12.2026', 'Ab dem 01.12.2026 gilt der neue Code: 8124#', '2026-11-27T11:02:00+01:00', BRANDL)],
      }),
    )
    const everything = JSON.stringify(brain)
    expect({
      leaked: ['2580', '4471', '8124', 'Kastanie-2203', 'Neukoelln2020'].filter((secret) => everything.includes(secret)),
      note: node(brain, 'kne-1')?.text,
    }).toEqual({
      leaked: [],
      note: 'Code November 2026: [code]\nPasswort: [hidden]\nEmergency line: 030 23125 299. The boiler is from 2009, a new one costs 4.380,00 EUR.',
    })
  })
})
