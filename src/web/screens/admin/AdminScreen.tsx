import type { ReactNode } from 'react'
import { Route, Routes } from 'react-router'
import { mayTalkToGuests, teamLabel } from '../../../domain/teams'
import { signOut } from '../../session'
import { AdminLayout, Button, ButtonLink, Display, Text, usePhone, type NavEntry } from '../../ui'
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
import { conversations, isLive } from './logic/conversations'
import { DEFAULT_FILTER, workByTeam } from './logic/jobs'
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
 *   /admin/cases        Cases, with the queue on the left
 *   /admin/cases/all    Cases tracker: every case by stage, board or list
 *   /admin/cases/:id    One case: conversation, timeline, jobs
 *   /admin/conversations[/:reservationId]  Every guest conversation, opened on its case
 *   /admin/compensation(/:requestId), /refunds, /reviews  Guest Experience desk: compensation decisions (package 18; Guest Communication at weekends)
 *   /admin/moves/:id?   Moves: Guest Experience sends the refunds guests said yes to (Central Ops decides in /central-ops/moves)
 *   /admin/work(/:teamId)  Work by team, or one team's column (the sidebar's Teams)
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
  const liveConversations = conversations(data.messages, data.cases).filter((c) => isLive(c, data.now)).length
  const agents = useAgents()
  const agentNumbers = agentCounts(agents.live)
  const switchAll = useRun()
  // Only Guest Communication controls the agent (casework refuses anyone else).
  const controlsAgent = mayTalkToGuests(me.desk)

  const nav: NavEntry[] = [
    // `tab`: also a bottom tab on a phone. `desktopOnly`: left out of the phone's menu (see BigScreenOnly).
    { to: '/admin', label: 'Overview', icon: 'overview', end: true, tab: 'Overview' },
    me.desk === 'guest_communication'
      ? { to: '/admin/cases', label: 'Needs you', icon: 'needs', count: counts.needsYou, countTone: 'hl', except: [TRACKER], tab: 'Needs you' }
      : { to: '/admin/cases', label: 'Our cases', icon: 'cases', count: counts.open, except: [TRACKER], tab: 'Cases' },
    { to: TRACKER, label: me.desk === 'guest_experience' ? 'All cases' : 'Cases', icon: 'cases', count: openCaseCount(data.cases), desktopOnly: true },
    // Guest Experience decides compensation; at weekends Guest Communication does, within its limits.
    ...(me.desk === 'guest_experience' || (me.desk === 'guest_communication' && isWeekend(data.now))
      ? [
          { to: '/admin/compensation', label: 'Compensation', icon: 'flag' } as const,
          { to: '/admin/refunds', label: 'Refunds', icon: 'check' } as const,
          { to: '/admin/reviews', label: 'Reviews', icon: 'clock' } as const,
        ]
      : []),
    ...(me.desk === 'guest_experience' ? [{ to: '/admin/moves', label: 'Moves', icon: 'forward', count: movesFor(data.jobs, me.teamId).length } as const] : []),
    { to: '/admin/conversations', label: 'Conversations', icon: 'chat', count: liveConversations, tab: 'Chats' },
    { to: '/admin/work', label: 'Work by team', icon: 'jobs', count: openJobs, end: true, desktopOnly: true },
    { to: '/admin/emails', label: 'Emails', icon: 'mail' },
    // The dot while a call rings or you are on one.
    { to: '/admin/assist', label: 'Live assist', icon: 'call', tab: 'Calls', ...(callIsOn(data.calls, me.personId) ? { count: <span aria-label="Call on">●</span>, countTone: 'hl' as const } : {}) },
    // The dot while a call rings for you at night.
    { to: '/admin/night', label: 'Night phone', icon: 'moon', ...(data.calls.some((c) => c.status === 'ringing' && c.routed_to_id === me.personId) ? { count: <span aria-label="Call ringing">●</span>, countTone: 'hl' as const } : {}) },
    { to: '/admin/workflows', label: 'Workflows', icon: 'workflows', desktopOnly: true },
    { to: '/admin/playbook', label: 'Playbook', icon: 'playbook', desktopOnly: true },
  ]
  // Teams (Nav-Admin): each team with jobs and how many are open, opening Work by team on that team.
  const sections = [
    {
      title: 'Teams',
      desktopOnly: true,
      items: teamColumns.map((t) => ({ to: `/admin/work/${encodeURIComponent(t.teamId)}`, label: teamLabel(data.people.get(t.teamId)?.name ?? t.teamId), count: t.open })),
    },
  ]

  return (
    <AdminLayout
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
        <Route path="cases" element={<CaseScreen />} />
        <Route path="cases/all" element={<BigScreenOnly><CasesTrackerScreen /></BigScreenOnly>} />
        <Route path="cases/:id" element={<CaseScreen />} />
        <Route path="conversations" element={<ConversationsScreen />} />
        <Route path="conversations/:reservationId" element={<ConversationsScreen />} />
        <Route path="compensation" element={<GxDeskScreen tab="compensation" />} />
        <Route path="compensation/:requestId" element={<GxDeskScreen tab="compensation" />} />
        <Route path="refunds" element={<GxDeskScreen tab="refunds" />} />
        <Route path="reviews" element={<GxDeskScreen tab="reviews" />} />
        <Route path="moves" element={<MovesScreen />} />
        <Route path="moves/:jobId" element={<MovesScreen />} />
        <Route path="work" element={<BigScreenOnly><WorkByTeamScreen /></BigScreenOnly>} />
        <Route path="work/:teamId" element={<BigScreenOnly><WorkByTeamScreen /></BigScreenOnly>} />
        <Route path="emails" element={<EmailsScreen />} />
        <Route path="workflows" element={<BigScreenOnly><WorkflowsScreen /></BigScreenOnly>} />
        <Route path="workflows/:id" element={<BigScreenOnly><WorkflowScreen /></BigScreenOnly>} />
        <Route path="playbook" element={<BigScreenOnly><PlaybookScreen /></BigScreenOnly>} />
        <Route path="night" element={<NightScreen />} />
        <Route path="night/handover" element={<NightHandoverScreen />} />
        <Route path="night/:id" element={<NightScreen />} />
        <Route path="assist" element={<LiveAssistScreen />} />
        <Route path="assist/:id" element={<LiveAssistScreen />} />
        {controlsAgent && <Route path="agents" element={<BigScreenOnly><AgentControlScreen /></BigScreenOnly>} />}
        {controlsAgent && <Route path="agents/:caseId" element={<BigScreenOnly><AgentSessionScreen /></BigScreenOnly>} />}
        <Route path="*" element={<OverviewScreen />} />
      </Routes>
    </AdminLayout>
  )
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
