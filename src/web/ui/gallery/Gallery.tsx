import { Fragment, useState, type ReactNode } from 'react'
import {
  Attn,
  Avatar,
  Bubble,
  Button,
  ButtonLink,
  Card,
  CaseStatusPill,
  Chip,
  Count,
  Display,
  Divider,
  Glass,
  Icon,
  IconTile,
  Input,
  Inverse,
  JobStatusPill,
  Kbd,
  Mono,
  NavItem,
  Orb,
  Panel,
  Pill,
  Row,
  Scope,
  Select,
  SegmentedToggle,
  SysLine,
  Tag,
  TagBrand,
  Text,
  TextArea,
  TextLink,
  ThemeToggle,
  UrgencyPill,
  type IconName,
} from '..'

const wrap = { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' } as const
const stack = { display: 'flex', flexDirection: 'column', gap: 12 } as const

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={stack}>
      <Mono size="sm" className="muted">
        {title}
      </Mono>
      {children}
    </section>
  )
}

const ICONS: IconName[] = ['overview', 'needs', 'chat', 'cases', 'call', 'workflows', 'playbook', 'jobs', 'team', 'back', 'forward', 'plus', 'check', 'close', 'mic', 'moon', 'sun', 'search', 'clock', 'flag', 'key']

export function Gallery() {
  const [who, setWho] = useState<'guest' | 'team'>('guest')
  const [filter, setFilter] = useState('all')
  const [code, setCode] = useState('BER-88213')

  return (
    <div style={{ maxWidth: 1080, margin: '0 auto', padding: '48px 24px', display: 'flex', flexDirection: 'column', gap: 40 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
        <div style={stack}>
          <Mono className="muted">Menagerio · ui kit</Mono>
          <Display size={64} as="h1">
            Components
          </Display>
          <Text tone="sec" size="sm">
            Every primitive from design/arbio.css as a React component, imported from src/web/ui.
          </Text>
        </div>
        <ThemeToggle withText />
      </header>

      <Section title="Type">
        <Card style={{ padding: 24, display: 'grid', gridTemplateColumns: '120px 1fr', gap: '12px 24px', alignItems: 'baseline' }}>
          {([64, 48, 40, 32, 24, 20] as const).map((s) => (
            <Fragment key={s}>
              <Mono size="sm" className="muted">
                Display {s}
              </Mono>
              <Display size={s} as="span">
                Three things need you.
              </Display>
            </Fragment>
          ))}
          <Mono size="sm" className="muted">
            Text
          </Mono>
          <span style={stack}>
            <Text>Cleaning partner told, guest told to expect them by 18:40.</Text>
            <Text size="sm" tone="sec">
              Res. BER-88213 · 3 nights · 2 guests
            </Text>
            <Text size="xs" tone="muted">
              Updated 2 min ago
            </Text>
            <Mono>Take over</Mono>
          </span>
        </Card>
      </Section>

      <Section title="Buttons">
        <div style={wrap}>
          <Button variant="primary">Take over</Button>
          <Button>Hand to team</Button>
          <Button variant="ghost">Snooze</Button>
          <Button variant="brand">Approve</Button>
          <Button variant="danger">End call</Button>
          <Button variant="primary" size="sm">
            Small
          </Button>
          <Button variant="primary" size="lg">
            Open my stay →
          </Button>
          <Button label="Add photo" icon={<Icon name="plus" />} />
          <Button variant="primary" icon={<Icon name="mic" />}>
            Call
          </Button>
          <Button disabled>Disabled</Button>
          <ButtonLink to="/cases" variant="secondary" size="sm">
            Track request
          </ButtonLink>
          <TextLink to="/cases">Open queue</TextLink>
        </div>
        <div style={{ ...wrap, padding: 12, background: '#121212', borderRadius: 16 }}>
          <Button variant="white">On a dark surface</Button>
        </div>
      </Section>

      <Section title="Fields">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          <Input label="Booking code" code hint="It's in your confirmation email." value={code} onChange={(e) => setCode(e.target.value)} />
          <Input label="Last name on the booking" placeholder="Zimmerman" error="We can't find a booking with this name." />
          <Input label="Search" hideLabel size="sm" placeholder="Search cases, guests, units" />
          <Select
            label="Hand to"
            options={[
              { value: 'pm', label: 'Property Management' },
              { value: 'cleaning', label: 'Cleaning partner' },
              { value: 'gx', label: 'Guest Experience' },
            ]}
          />
          <TextArea label="Note for the team" placeholder="What did you try?" />
        </div>
        <SegmentedToggle
          label="Who are you"
          value={who}
          onChange={setWho}
          options={[
            { value: 'guest', label: "I'm staying with Arbio" },
            { value: 'team', label: 'Arbio team' },
          ]}
        />
        <SegmentedToggle
          label="Filter"
          size="sm"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'mine', label: 'Mine' },
            { value: 'team', label: 'Team' },
          ]}
        />
      </Section>

      <Section title="Pills · tags · chips">
        <div style={wrap}>
          <CaseStatusPill status="needs_you" />
          <CaseStatusPill status="in_progress" />
          <CaseStatusPill status="waiting_on_guest" />
          <CaseStatusPill status="resolved" />
          <Pill tone="agent">Agent handling</Pill>
        </div>
        <div style={wrap}>
          <JobStatusPill status="to_do" />
          <JobStatusPill status="waiting" waitingFor="owner_consent" />
          <JobStatusPill status="in_progress" overdue />
          <JobStatusPill status="done" />
          <UrgencyPill urgency="urgent" />
          <UrgencyPill urgency="high" />
          <UrgencyPill urgency="medium" />
          <UrgencyPill urgency="low" />
        </div>
        <div style={wrap}>
          <Tag>Cleaning partner</Tag>
          <Tag>Property Management</Tag>
          <TagBrand>On call · Sat 28.11.</TagBrand>
          <Scope scope="reservation" />
          <Scope scope="unit" />
          <Scope scope="multi_unit" />
        </div>
        <div style={wrap}>
          <Chip selected>All</Chip>
          <Chip count={119}>Berlin</Chip>
          <Chip shape="pill" size="sm" selected count={4}>
            Mine
          </Chip>
          <Chip shape="pill" size="sm" count={2}>
            Done
          </Chip>
        </div>
      </Section>

      <Section title="Surfaces">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          <Card as="article" style={{ padding: 20, ...stack }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <Mono size="sm" className="muted">
                C-2041
              </Mono>
              <CaseStatusPill status="in_progress" />
            </div>
            <Display size={20} as="h3">
              Not clean on arrival
            </Display>
            <Text size="sm" tone="sec">
              Kanalblick Loft 4.1 · Unit
            </Text>
            <Text size="sm" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <Avatar name="Olena Shevchenko" size="sm" />
              Olena
            </Text>
          </Card>
          <Attn as="article" style={{ padding: 20, ...stack }}>
            <span style={{ alignSelf: 'flex-start' }}>
              <CaseStatusPill status="needs_you" />
            </span>
            <Display size={20} as="h3">
              Guest asked for a person
            </Display>
            <Text size="sm" tone="sec">
              "The heating still isn't working and we have a baby."
            </Text>
            <Button variant="brand" size="sm" style={{ alignSelf: 'flex-start' }}>
              Take over
            </Button>
          </Attn>
          <Inverse style={{ padding: 20, borderRadius: 20, ...stack }}>
            <Mono size="sm">Solved by agent today</Mono>
            <Display size={48} as="span">
              41
            </Display>
          </Inverse>
          <Card to="/cases/C-2040" style={{ padding: 20, ...stack }}>
            <Text>A card that is a link</Text>
            <Text size="sm" tone="sec">
              Opens the case
            </Text>
          </Card>
        </div>
        <Panel>
          {['C-2041 Not clean on arrival', 'C-2040 No heating, toddler on site', 'C-2043 Building heating off'].map((r) => (
            <Row key={r} to="/cases" style={{ padding: '14px 20px' }}>
              {r}
            </Row>
          ))}
        </Panel>
        <div style={{ position: 'relative', padding: 24, borderRadius: 20, background: 'linear-gradient(135deg,#9cc3e6,#e9d8b4)' }}>
          <Glass style={{ padding: 20, ...stack }}>
            <Text>Glass, only over a photo</Text>
            <Glass tone="dark" style={{ padding: '8px 12px', borderRadius: 10, alignSelf: 'flex-start' }}>
              <Mono size="sm">Berlin · Vienna</Mono>
            </Glass>
          </Glass>
        </div>
      </Section>

      <Section title="Conversation">
        <Card style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Bubble from="guest">The apartment wasn't cleaned. Towels on the floor.</Bubble>
          <Bubble from="agent">Sorry, Marco. Olena is on her way and will be there by 18:40.</Bubble>
          <SysLine>Case C-2041 · Cleaning · Urgent</SysLine>
          <Bubble from="human">Lena here, I've added a late check-out on Monday.</Bubble>
        </Card>
      </Section>

      <Section title="Agent orb">
        <div style={{ ...wrap, gap: 28 }}>
          <Orb state="idle" size={56} />
          <Orb state="listen" size={56} />
          <Orb state="think" size={56} label="Agent is thinking" />
          <Orb state="speak" size={56} />
          <Orb state="listen" size={32} />
        </div>
      </Section>

      <Section title="Misc">
        <div style={wrap}>
          <Avatar name="Lena Hartmann" />
          <Avatar name="Jonas Albrecht" size="lg" announce />
          <IconTile>
            <Icon name="key" />
          </IconTile>
          <IconTile size="lg">
            <Icon name="flag" size={22} />
          </IconTile>
          <Count value={3} tone="hl" />
          <Count value={24} tone="muted" />
          <Kbd>⌘K</Kbd>
        </div>
        <div style={{ width: 248, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <NavItem to="/overview" icon={<Icon name="overview" />}>
            Overview
          </NavItem>
          <NavItem to="/needs" icon={<Icon name="needs" />} count={3} countTone="hl">
            Needs you
          </NavItem>
          <NavItem to="/cases" icon={<Icon name="cases" />} count={24}>
            Cases
          </NavItem>
        </div>
        <Divider />
        <div style={{ ...wrap, color: 'var(--text-default)' }}>
          {ICONS.map((n) => (
            <span key={n} title={n}>
              <Icon name={n} size={20} />
            </span>
          ))}
        </div>
      </Section>
    </div>
  )
}
