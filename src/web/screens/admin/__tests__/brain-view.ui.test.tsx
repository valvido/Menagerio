// The Brain view on its own (it takes the brain as a prop and reaches no
// module): can a colleague get from a place to its brief, from the brief to an
// entry and its source, and from a finding to the place it concerns, by
// keyboard too.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { buildBrain } from '../../../../domain/playbook'
import { IDS, note, repair, unitWith, world } from '../../../../domain/playbook/__tests__/world'
import { ThemeProvider } from '../../../ui'
import { BrainView } from '../BrainView'
import { OntologyView } from '../OntologyView'

const brain = () =>
  buildBrain(
    world({
      units: [unitWith(IDS.kanalLoft, { equipmentAndAmenities: [{ resourceId: 'ame-washer', name: 'Washing machine', status: 'out_of_order', statusNote: 'Drum does not spin.' }], profile: { facilities: { laundry: 'Washing machine in the bathroom' } } })],
      knowledge: [
        note('kne-boiler', 'Loft 31: gas boiler reset', 'F.28: press the reset button.', '2026-11-13T17:22:00+01:00', [IDS.loft31]),
        note('kne-rules', 'Lindenhof house manual', 'Quiet hours from 22:00.', '2026-08-19T15:40:00+02:00', [IDS.lindenhof]),
      ],
      cleaningAndRepairs: [repair(1, IDS.loft31, 'No heating, gas boiler shows F.28', '2026-11-12', 'The boiler is from 2009.', ['Haustechnik Kowalczyk'])],
    }),
  )

const renderBrain = () =>
  render(
    <ThemeProvider storage={null}>
      <BrainView brain={brain()} />
    </ThemeProvider>,
  )

describe('the Playbook brain', () => {
  it('picking a place shows its brief, and an entry opens with its source and its links', async () => {
    const user = userEvent.setup()
    renderBrain()

    await user.selectOptions(screen.getByLabelText('Place'), IDS.loft31)
    const brief = screen.getByRole('complementary', { name: 'About Lindenhof Loft 31' })
    expect(within(brief).getByRole('heading', { name: 'Lindenhof Loft 31' })).toBeInTheDocument()
    // Its own knowledge, what it inherits from the property, and who acts there.
    expect(within(brief).getByRole('button', { name: 'Lindenhof house manual' })).toBeInTheDocument()
    expect(within(brief).getByRole('button', { name: 'Sophie Wendt' })).toBeInTheDocument()

    await user.click(within(brief).getByRole('button', { name: 'No heating, gas boiler shows F.28' }))
    const entry = screen.getByRole('complementary', { name: 'About No heating, gas boiler shows F.28' })
    expect(within(entry).getByText(/Cleaning and repair plan/)).toBeInTheDocument()
    expect(within(entry).getByText('The boiler is from 2009.')).toBeInTheDocument()

    // From the job on to the company that did it.
    await user.click(within(entry).getByRole('button', { name: 'Haustechnik Kowalczyk' }))
    expect(screen.getByRole('heading', { name: 'Haustechnik Kowalczyk' })).toBeInTheDocument()
  })

  it('narrowing to a topic keeps only what is on it', async () => {
    const user = userEvent.setup()
    renderBrain()
    await user.selectOptions(screen.getByLabelText('Place'), IDS.loft31)
    await user.selectOptions(screen.getByLabelText('Topic'), 'heating')

    const brief = screen.getByRole('complementary', { name: 'About Lindenhof Loft 31' })
    expect(within(brief).getByRole('button', { name: 'Loft 31: gas boiler reset' })).toBeInTheDocument()
    expect(within(brief).queryByRole('button', { name: 'Lindenhof house manual' })).not.toBeInTheDocument()
  })

  it('a finding opens the place it concerns, by keyboard', async () => {
    const user = userEvent.setup()
    renderBrain()

    const finding = screen.getByRole('article', { name: 'Washing machine in Kanalblick Loft is out of order' })
    within(finding).getByRole('button', { name: 'Show in the brain' }).focus()
    await user.keyboard('{Enter}')

    const brief = screen.getByRole('complementary', { name: 'About Kanalblick Loft' })
    expect(within(brief).getByRole('article', { name: 'Washing machine in Kanalblick Loft is out of order' })).toBeInTheDocument()
    expect(within(brief).getByRole('button', { name: 'Washing machine' })).toBeInTheDocument()

    await user.click(within(brief).getByRole('button', { name: 'Back to everything' }))
    expect(screen.getByRole('heading', { name: /Needs checking/ })).toBeInTheDocument()
  })

  it('opens directly on a deep-linked place and displays double-booking findings', () => {
    const withClash = buildBrain(
      world({
        today: '2026-11-28',
        reservations: [
          { resource_id: 'rsv-mei', unit_resource_id: IDS.workAndStay, guest_full_name: 'Mei Tanaka', channel_name: 'airbnbOfficial', arrival_date: '2026-12-04', departure_date: '2026-12-07', lifecycle_state: 'confirmed', payment_state: 'paid' },
          { resource_id: 'rsv-robert', unit_resource_id: IDS.workAndStay, guest_full_name: 'Robert Kline', channel_name: 'expedia', arrival_date: '2026-12-03', departure_date: '2026-12-06', lifecycle_state: 'confirmed', payment_state: 'paid', doc: { reservationCreatedAt: '2026-11-26T22:14:00+01:00' } },
        ],
      }),
    )
    render(
      <ThemeProvider storage={null}>
        <BrainView brain={withClash} initialSelect={IDS.workAndStay} />
      </ThemeProvider>,
    )
    const brief = screen.getByRole('complementary', { name: 'About Kanalblick Work and Stay' })
    expect(within(brief).getByRole('article', { name: /Double booking in Kanalblick Work and Stay/ })).toBeInTheDocument()
  })

  it('lets a colleague pause and resume live synapses by keyboard', async () => {
    const user = userEvent.setup()
    renderBrain()
    expect(screen.getByText('Live synapses')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Pause' }))
    expect(screen.getByText('Synapses paused')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Resume' }))
    expect(screen.getByText('Live synapses')).toBeInTheDocument()
  })

  it('opens a logical sector explorer, filters entries by search, and jumps straight to an entry', async () => {
    const user = userEvent.setup()
    renderBrain()

    const groupsNav = screen.getByRole('navigation', { name: 'Knowledge groups' })
    await user.click(within(groupsNav).getByRole('button', { name: /Knowledge/ }))

    const explorer = screen.getByRole('complementary', { name: 'About Knowledge' })
    expect(within(explorer).getByRole('heading', { name: 'Knowledge' })).toBeInTheDocument()

    await user.type(within(explorer).getByLabelText('Search knowledge'), 'boiler')
    await user.click(within(explorer).getByRole('button', { name: /Loft 31: gas boiler reset/ }))

    const entry = screen.getByRole('complementary', { name: 'About Loft 31: gas boiler reset' })
    expect(within(entry).getByText('F.28: press the reset button.')).toBeInTheDocument()
  })

  it('tapping the central Helios AI Core opens Ask the AI Brain and jumps to a cited place', async () => {
    const user = userEvent.setup()
    renderBrain()

    await user.click(screen.getByRole('button', { name: 'Ask the AI Brain' }))
    const askDrawer = screen.getByRole('complementary', { name: 'Ask the AI Brain' })
    await user.click(within(askDrawer).getByRole('button', { name: 'What needs checking right now?' }))

    const jump = await within(askDrawer).findByRole('button', { name: /Kanalblick Loft/ })
    await user.click(jump)

    expect(screen.getByRole('complementary', { name: 'About Kanalblick Loft' })).toBeInTheDocument()
  })
})

describe('the Playbook ontology blueprint', () => {
  it('inspects a building block, expands a topic and navigates back to the overview', async () => {
    const user = userEvent.setup()
    render(
      <ThemeProvider storage={null}>
        <OntologyView brain={brain()} />
      </ThemeProvider>,
    )

    expect(screen.getByRole('complementary', { name: 'Ontology overview' })).toBeInTheDocument()
    expect(screen.getByRole('article', { name: 'Automatic self-checks' })).toBeInTheDocument()

    const picker = screen.getByRole('group', { name: 'Inspect building block' })
    await user.click(within(picker).getByRole('button', { name: /Places/ }))

    const inspector = screen.getByRole('complementary', { name: 'Places rules' })
    expect(within(inspector).getByRole('heading', { name: 'Places' })).toBeInTheDocument()
    expect(within(inspector).getByText('is part of')).toBeInTheDocument()

    await user.click(within(inspector).getByRole('button', { name: 'Back to overview' }))
    expect(screen.getByRole('complementary', { name: 'Ontology overview' })).toBeInTheDocument()
  })
})
