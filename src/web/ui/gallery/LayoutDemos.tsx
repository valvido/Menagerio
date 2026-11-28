import {
  AdminLayout,
  Attn,
  Bubble,
  Button,
  ButtonLink,
  Card,
  CaseStatusPill,
  Chip,
  DeskLayout,
  Display,
  Icon,
  Input,
  Mono,
  Orb,
  PhoneLayout,
  SysLine,
  TagBrand,
  Text,
  UrgencyPill,
  type NavEntry,
} from '..'

// Sample content only, to see each layout with the design's screens in mind.

const ADMIN_NAV: NavEntry[] = [
  { to: '/admin', label: 'Overview', icon: 'overview', end: true },
  { to: '/admin/needs', label: 'Needs you', icon: 'needs', count: 3, countTone: 'hl' },
  { to: '/admin/conversations', label: 'Conversations', icon: 'chat', count: 7 },
  { to: '/admin/cases', label: 'Cases', icon: 'cases', count: 24 },
  { to: '/admin/assist', label: 'Live assist', icon: 'call' },
  { to: '/admin/workflows', label: 'Workflows', icon: 'workflows' },
  { to: '/admin/playbook', label: 'Playbook', icon: 'playbook' },
]

export function AdminDemo() {
  return (
    <AdminLayout
      nav={ADMIN_NAV}
      sections={[
        {
          title: 'Teams',
          items: [
            { to: '/admin/teams/pm', label: 'Property Management', count: 6 },
            { to: '/admin/teams/cleaning', label: 'Cleaning partner', count: 5 },
          ],
        },
      ]}
      sidebarFooter={
        <Card style={{ borderRadius: 16, padding: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
          <Orb state="listen" size={32} />
          <span style={{ display: 'flex', flexDirection: 'column' }}>
            <Text size="sm" style={{ fontWeight: 500 }}>
              Agent on
            </Text>
            <Text size="xs" tone="muted">
              7 live · auto-resolve
            </Text>
          </span>
        </Card>
      }
      user={{ name: 'Lena Hartmann', detail: 'Guest Communication · Berlin' }}
    >
      <header style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <Mono size="sm" className="muted">
          Saturday 28 Nov · 10:00 · Berlin
        </Mono>
        <Display size={48} as="h1">
          Three things need you.
        </Display>
      </header>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}>
        {['Guest asked for a person', 'No heating, toddler on site', 'Unverified caller at the door'].map((t) => (
          <Attn key={t} as="article" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <span style={{ alignSelf: 'flex-start' }}>
              <CaseStatusPill status="needs_you" />
            </span>
            <Display size={20} as="h3">
              {t}
            </Display>
            <Button variant="brand" size="sm" style={{ alignSelf: 'flex-start' }}>
              Take over
            </Button>
          </Attn>
        ))}
      </div>
    </AdminLayout>
  )
}

export function DeskDemo() {
  return (
    <DeskLayout
      team="Property Management · Berlin"
      nav={[
        { to: '/pm', label: 'Decisions', count: 5, end: true },
        { to: '/pm/jobs', label: 'Jobs' },
        { to: '/pm/owners', label: 'Owners' },
      ]}
      user={{ name: 'Jonas Albrecht', detail: 'On call this weekend: Sophie Wendt' }}
    >
      <Mono size="sm" className="muted">
        C-2040 · handed over by Guest Communication · Lena Hartmann · 09:04
      </Mono>
      <Display size={40} as="h1">
        Gas boiler shows F.28 again
      </Display>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
        <Attn style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Display size={24} as="span">
            Today 16:00
          </Display>
          <Text size="sm">Haustechnik Kowalczyk · weekend emergency</Text>
          <Button variant="brand" size="sm" style={{ alignSelf: 'flex-start' }}>
            Book today 16:00
          </Button>
        </Attn>
        <Card style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <Display size={24} as="span">
            Monday 08:00
          </Display>
          <Text size="sm">Haustechnik Kowalczyk · normal rate</Text>
          <Button size="sm" style={{ alignSelf: 'flex-start' }}>
            Book Monday
          </Button>
        </Card>
      </div>
    </DeskLayout>
  )
}

export function FieldPhoneDemo() {
  return (
    <PhoneLayout
      header={
        <div style={{ padding: '16px 16px 8px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <span style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <TagBrand style={{ alignSelf: 'flex-start' }}>On call · Sat 28.11.</TagBrand>
            <Display size={40} as="h1">
              4 jobs on you.
            </Display>
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <Chip shape="pill" size="sm" selected count={4}>
              Mine
            </Chip>
            <Chip shape="pill" size="sm" count={9}>
              Team
            </Chip>
          </div>
        </div>
      }
      tabs={[
        { to: '/field', label: 'My jobs', icon: 'jobs', end: true },
        { to: '/field/team', label: 'Team', icon: 'team' },
        { to: '/field/cases', label: 'Cases', icon: 'chat' },
      ]}
    >
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {(['urgent', 'high', 'medium', 'low'] as const).map((u) => (
          <Card key={u} to="/field" style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span style={{ display: 'flex', justifyContent: 'space-between' }}>
              <UrgencyPill urgency={u} />
              <Mono size="sm" className="muted">
                J-5121
              </Mono>
            </span>
            <Display size={24} as="span">
              2nd heater + check boiler
            </Display>
            <Text size="sm" tone="sec">
              Lindenhof Loft 31 · child, 2 · 15 °C
            </Text>
          </Card>
        ))}
      </div>
    </PhoneLayout>
  )
}

export function GuestPhoneDemo() {
  return (
    <PhoneLayout
      header={
        <div style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 12, borderBottom: '1px solid var(--divider)' }}>
          <ButtonLink to="/guest" label="Back" icon={<Icon name="back" />} style={{ borderRadius: '50%' }} />
          <Orb state="listen" size={36} />
          <span style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
            <Text style={{ fontWeight: 500 }}>Arbio</Text>
            <Text size="xs" tone="muted">
              Replies in seconds · any language
            </Text>
          </span>
          <Button variant="primary" size="sm">
            Call
          </Button>
        </div>
      }
      footer={
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Button label="Add photo" icon={<Icon name="plus" />} style={{ borderRadius: '50%' }} />
          <Input label="Message" hideLabel placeholder="Message Arbio" style={{ flex: 1 }} />
          <Button variant="primary" label="Voice" icon={<Icon name="mic" />} style={{ borderRadius: '50%' }} />
        </div>
      }
    >
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Bubble from="guest">Hi, we just got in and the apartment hasn't been cleaned.</Bubble>
        <Bubble from="agent">I'm sorry, Carlos. I'm sending a cleaner now.</Bubble>
        <SysLine>Case C-2041 opened</SysLine>
        <Bubble from="agent">Olena arrives around 18:40.</Bubble>
      </div>
    </PhoneLayout>
  )
}
