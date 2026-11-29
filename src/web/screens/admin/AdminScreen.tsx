import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { mayTalkToGuests, teamLabel } from '../../../domain/teams'
import { signOut } from '../../session'
import { AdminLayout, Button, ButtonLink, Display, SectionTabs, Text, usePhone, type NavEntry, type SectionTab } from '../../ui'
import type { AdminDesk } from '../../../domain/teams'
import './admin.css'
import { AgentControlScreen } from './AgentControlScreen'
import { useAgents } from './agentData'
import { AgentDataProvider } from './AgentDataProvider'
import { AgentNavCard } from './AgentNavCard'
import { AgentSessionScreen } from './AgentSessionScreen'
import './agents.css'
import { agentCounts } from './logic/agents'
import { CaseScreen } from './CaseScreen'
import { CasesTrackerScreen } from './CasesTrackerScreen'
import { ConversationsScreen } from './ConversationsScreen'
import { EmailsScreen } from './EmailsScreen'
import { LiveAssistScreen } from './LiveAssistScreen'
import { NightHandoverScreen } from './NightHandoverScreen'
import { NightScreen } from './NightScreen'
import { callIsOn } from './logic/calls'
import { AdminDataProvider } from './AdminDataProvider'
import { useAdmin } from './data'
import { casesForDesk, overviewCounts } from './logic/cases'
import { DEFAULT_FILTER, workByTeam } from './logic/jobs'
import { urgentItems } from './logic/inbox'
import { UrgentScreen } from './UrgentScreen'
import { openCaseCount } from './logic/tracker'
import { movesFor } from '../moves/moves'
import { MovesScreen } from './MovesScreen'
import { GxDeskScreen } from '../gx/GxDeskScreen'
import { isWeekend } from '../../../domain/compensation'
import { OverviewScreen } from './OverviewScreen'
import { PlaybookScreen } from './PlaybookScreen'
import { WorkByTeamScreen } from './WorkByTeamScreen'
import { WorkflowScreen } from './workflows/WorkflowScreen'
import { WorkflowsScreen } from './workflows/WorkflowsScreen'
import { useRun } from './useRun'

/**
 * The admin dashboard, for Guest Communication and Guest Experience:
 *   /admin              Overview (Needs you, cases in progress)
 *   /admin/urgent       Urgent (in the sidebar only while something is): each item with the button that handles it (?item=)
 *   /admin/cases        Inbox: Needs you, Open, Resolved (?queue=), the open case beside it
 *   /admin/cases/all    Cases tracker: every case by stage, board or list
 *   /admin/cases/:id    One case: conversation, timeline, jobs
 *   /admin/conversations[/:reservationId]  Every guest conversation, opened on its case
 *   /admin/compensation(/:requestId), /refunds, /reviews  Guest Experience desk: compensation decisions (package 18; Guest Communication at weekends)
 *   /admin/moves/:id?   Moves: Guest Experience sends the refunds guests said yes to (Central Ops decides in /central-ops/moves)
 *   /admin/work(/:teamId)  Work by team, filtered to one team by the page's team tabs
 *   /admin/emails       Emails the agent sent to partners, technicians and back-office teams (package 31)
 *   /admin/workflows    Workflows: the list, the agent's drafts to approve
 *   /admin/workflows/:id One workflow: canvas and builder chat, versions, runs
 *   /admin/playbook     Playbook rules, learned rules to approve
 *   /admin/assist(/:id) Live assist: a call with a guest, the agent helping (package 15)
 *   /admin/night(/:id)  Night phone: the night colleague's call screen, made for a phone (package 16)
 *   /admin/night/handover  The morning handover to the day shift
 *   /admin/agents(/:caseId)  Agent control: everything the agent does live, one case watched (Guest Communication)
 */
export function AdminScreen() {
  return (
    <AdminDataProvider>
      <AgentDataProvider>
        <AdminShell />
      </AgentDataProvider>
    </AdminDataProvider>
  )
}

const TRACKER = '/admin/cases/all'

function AdminShell() {
  const data = useAdmin()
  const { me, connection } = data
  const mine = casesForDesk(me.desk, me.teamId, data)
  const counts = overviewCounts(mine, me.personId, data.now)
  const teamColumns = workByTeam(data.jobs, DEFAULT_FILTER, data.now)
  const openJobs = teamColumns.reduce((n, t) => n + t.open, 0)
  const team = data.people.get(me.teamId)
  const agents = useAgents()
  const agentNumbers = agentCounts(agents.live)
  const switchAll = useRun()
  // Only Guest Communication controls the agent (casework refuses anyone else).
  const controlsAgent = mayTalkToGuests(me.desk)

  const callDot = callIsOn(data.calls, me.personId) || data.calls.some((c) => c.status === 'ringing' && c.routed_to_id === me.personId)
  const backOffice = backOfficeTabs(me.desk, data.now, movesFor(data.jobs, me.teamId).length)
  // Urgent: guests blocked or past due, overdue tickets, double bookings (the same as the Overview's).
  const urgent = urgentItems({ cases: mine, jobs: data.jobs, caseJobs: data.caseJobs, doubleBookings: data.doubleBookings, desk: me.desk, teamId: me.teamId, now: data.now })

  // Two groups, short enough to never scroll: Workspace is talking to guests and following
  // their cases; Operations is the work behind it. A grouped item opens a page with tabs (SectionTabs).
  const nav: NavEntry[] = [
    // `tab`: also a bottom tab on a phone. `desktopOnly`: left out of the phone's menu (see BigScreenOnly).
    { to: '/admin', label: 'Overview', icon: 'overview', end: true, tab: 'Overview' },
    // Only while something is urgent: one clean list, each item with the button that handles it.
    ...(urgent.length > 0 ? [{ to: '/admin/urgent', label: 'Urgent', icon: 'needs', count: urgent.length, countTone: 'hl' } as const] : []),
    me.desk === 'guest_communication'
      ? // The guests' conversations; a case opened from the board, Urgent or the Overview is part of it.
        { to: '/admin/conversations', label: 'Inbox', icon: 'chat', count: counts.needsYou, countTone: counts.needsYou > 0 ? 'hl' : 'muted', except: [TRACKER], also: ['/admin/cases'], tab: 'Inbox' }
      : { to: '/admin/cases', label: 'Our cases', icon: 'cases', count: counts.open, except: [TRACKER], also: ['/admin/conversations'], tab: 'Cases' },
    { to: TRACKER, label: me.desk === 'guest_experience' ? 'All cases' : 'Cases', icon: 'cases', count: openCaseCount(data.cases), desktopOnly: true },
    // Live assist and the night phone. The dot while a call rings for you or you are on one.
    { to: '/admin/assist', label: 'Calls', icon: 'call', also: ['/admin/night'], tab: 'Calls', ...(callDot ? { count: <span aria-label="Call on">●</span>, countTone: 'hl' as const } : {}) },
  ]
  const sections = [
    {
      title: 'Operations',
      items: [
        // Every team's tickets, filtered by team on the page.
        { to: '/admin/work', label: 'Work by team', icon: 'jobs', count: openJobs, desktopOnly: true },
        // Compensation, refunds, reviews and moves (for the desk that decides them), and the agent's emails, as tabs.
        { to: backOffice[0]!.to, label: 'Back office', icon: 'flag', also: backOffice.map((t) => t.to) },
        // The rules the agent follows, and the workflows it runs.
        { to: '/admin/playbook', label: 'Playbook', icon: 'playbook', desktopOnly: true },
        { to: '/admin/workflows', label: 'Workflows', icon: 'workflows', desktopOnly: true },
      ] satisfies NavEntry[],
    },
  ]
  const tabbed = (label: string, tabs: readonly SectionTab[], page: ReactNode) => (
    <>
      <SectionTabs label={label} tabs={tabs} />
      {page}
    </>
  )
  const calls: SectionTab[] = [
    { to: '/admin/assist', label: 'Live assist' },
    { to: '/admin/night', label: 'Night phone' },
  ]

  return (
    <AdminLayout
      homeTo="/admin"
      navTitle="Workspace"
      nav={nav}
      sections={sections}
      sidebarTop={
        controlsAgent ? (
          <AgentNavCard
            on={agents.switches.all}
            live={agentNumbers.live}
            needsYou={agentNumbers.needsYou}
            busy={switchAll.busy}
            error={switchAll.error}
            onSwitch={(on) => void switchAll.run({ type: 'agent.switched', agent: 'all', on })}
          />
        ) : undefined
      }
      user={{ name: me.name, detail: team ? teamLabel(team.name) : undefined }}
      sidebarFooter={
        <div className="adm-foot">
          <Text size="xs" tone="muted" role="status" className="adm-conn">
            <span className={connection === 'live' ? 'adm-conn-dot is-live' : 'adm-conn-dot'} aria-hidden="true" />
            {connection === 'live' ? 'Live' : connection === 'reconnecting' ? 'Reconnecting…' : 'Connecting…'}
          </Text>
          <Button size="sm" variant="ghost" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      }
    >
      <Routes>
        <Route index element={<OverviewScreen />} />
        <Route path="urgent" element={<UrgentScreen />} />
        <Route path="cases" element={<CaseScreen />} />
        <Route path="cases/all" element={<BigScreenOnly><CasesTrackerScreen /></BigScreenOnly>} />
        <Route path="cases/:id" element={<CaseScreen />} />
        <Route path="conversations" element={<ConversationsScreen />} />
        <Route path="conversations/:reservationId" element={<ConversationsScreen />} />
        <Route path="compensation" element={tabbed('Back office', backOffice, <GxDeskScreen tab="compensation" />)} />
        <Route path="compensation/:requestId" element={tabbed('Back office', backOffice, <GxDeskScreen tab="compensation" />)} />
        <Route path="refunds" element={tabbed('Back office', backOffice, <GxDeskScreen tab="refunds" />)} />
        <Route path="reviews" element={tabbed('Back office', backOffice, <GxDeskScreen tab="reviews" />)} />
        <Route path="moves" element={tabbed('Back office', backOffice, <MovesScreen />)} />
        <Route path="moves/:jobId" element={tabbed('Back office', backOffice, <MovesScreen />)} />
        <Route path="emails" element={tabbed('Back office', backOffice, <EmailsScreen />)} />
        <Route path="work" element={<BigScreenOnly><WorkByTeamScreen /></BigScreenOnly>} />
        <Route path="work/:teamId" element={<BigScreenOnly><WorkByTeamScreen /></BigScreenOnly>} />
        <Route path="workflows" element={<BigScreenOnly><WorkflowsScreen /></BigScreenOnly>} />
        <Route path="workflows/:id" element={<BigScreenOnly><WorkflowScreen /></BigScreenOnly>} />
        <Route path="playbook" element={<BigScreenOnly><PlaybookScreen /></BigScreenOnly>} />
        <Route path="night" element={tabbed('Calls', calls, <NightScreen />)} />
        <Route path="night/handover" element={<NightHandoverScreen />} />
        <Route path="night/:id" element={tabbed('Calls', calls, <NightScreen />)} />
        <Route path="assist" element={tabbed('Calls', calls, <LiveAssistScreen />)} />
        <Route path="assist/:id" element={tabbed('Calls', calls, <LiveAssistScreen />)} />
        {controlsAgent && <Route path="agents" element={<BigScreenOnly><AgentControlScreen /></BigScreenOnly>} />}
        {controlsAgent && <Route path="agents/:caseId" element={<BigScreenOnly><AgentSessionScreen /></BigScreenOnly>} />}
        <Route path="*" element={<OverviewScreen />} />
      </Routes>
    </AdminLayout>
  )
}


/**
 * The Back office tabs this desk sees. Guest Experience decides compensation;
 * at weekends Guest Communication does, within its limits. Moves are Guest
 * Experience's. The agent's emails are for everyone.
 */
function backOfficeTabs(desk: AdminDesk | null, now: Date, moves: number): SectionTab[] {
  const decides = desk === 'guest_experience' || (desk === 'guest_communication' && isWeekend(now))
  return [
    ...(decides
      ? [
          { to: '/admin/compensation', label: 'Compensation' },
          { to: '/admin/refunds', label: 'Refunds' },
          { to: '/admin/reviews', label: 'Reviews' },
        ]
      : []),
    ...(desk === 'guest_experience' ? [{ to: '/admin/moves', label: 'Moves', count: moves }] : []),
    { to: '/admin/emails', label: 'Emails' },
  ]
}

/**
 * A page made for a big screen (boards, canvases, the Playbook). On a phone it
 * says so and points to what works there: answering guests and taking calls.
 */
function BigScreenOnly({ children }: { children: ReactNode }) {
  const phone = usePhone()
  if (!phone) return children
  return (
    <section className="adm-bigscreen" aria-labelledby="adm-bigscreen-title">
      <Display size={24} as="h1" id="adm-bigscreen-title">
        Open this on a computer
      </Display>
      <Text tone="sec">This page needs a bigger screen. On your phone you can answer guests and take calls.</Text>
      <div className="adm-row-8 adm-wrap">
        <ButtonLink to="/admin/conversations" variant="primary">
          Conversations
        </ButtonLink>
        <ButtonLink to="/admin/assist">Calls</ButtonLink>
      </div>
    </section>
  )
}
