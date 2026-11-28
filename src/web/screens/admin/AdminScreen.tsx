import { Route, Routes } from 'react-router'
import { teamLabel } from '../../../domain/teams'
import { signOut } from '../../session'
import { AdminLayout, Button, Text, type NavEntry } from '../../ui'
import './admin.css'
import { CaseScreen } from './CaseScreen'
import { CasesTrackerScreen } from './CasesTrackerScreen'
import { ConversationsScreen } from './ConversationsScreen'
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
import { OverviewScreen } from './OverviewScreen'
import { PlaybookScreen } from './PlaybookScreen'
import { WorkByTeamScreen } from './WorkByTeamScreen'
import { WorkflowScreen } from './workflows/WorkflowScreen'
import { WorkflowsScreen } from './workflows/WorkflowsScreen'
import { DemoLauncher } from '../../demo'

/**
 * The admin dashboard, for Guest Communication and Guest Experience:
 *   /admin              Overview (Needs you, cases in progress)
 *   /admin/cases        Cases, with the queue on the left
 *   /admin/cases/all    Cases tracker: every case by stage, board or list
 *   /admin/cases/:id    One case: conversation, timeline, jobs
 *   /admin/conversations[/:reservationId]  Every guest conversation, opened on its case
 *   /admin/moves/:id?   Moves: Guest Experience sends the refunds guests said yes to (Central Ops decides in /central-ops/moves)
 *   /admin/work         Work by team
 *   /admin/workflows    Workflows: the list, the agent's drafts to approve
 *   /admin/workflows/:id One workflow: canvas and builder chat, versions, runs
 *   /admin/playbook     Playbook rules, learned rules to approve
 *   /admin/assist(/:id) Live assist: a call with a guest, the agent helping (package 15)
 *   /admin/night(/:id)  Night phone: the night colleague's call screen, made for a phone (package 16)
 *   /admin/night/handover  The morning handover to the day shift
 */
export function AdminScreen() {
  return (
    <AdminDataProvider>
      <AdminShell />
    </AdminDataProvider>
  )
}

const TRACKER = '/admin/cases/all'

function AdminShell() {
  const data = useAdmin()
  const { me, connection } = data
  const mine = casesForDesk(me.desk, me.teamId, data)
  const counts = overviewCounts(mine, me.personId, data.now)
  const openJobs = workByTeam(data.jobs, DEFAULT_FILTER, data.now).reduce((n, t) => n + t.open, 0)
  const team = data.people.get(me.teamId)
  const liveConversations = conversations(data.messages, data.cases).filter((c) => isLive(c, data.now)).length

  const nav: NavEntry[] = [
    { to: '/admin', label: 'Overview', icon: 'overview', end: true },
    me.desk === 'guest_communication'
      ? { to: '/admin/cases', label: 'Needs you', icon: 'needs', count: counts.needsYou, countTone: 'hl', except: [TRACKER] }
      : { to: '/admin/cases', label: 'Our cases', icon: 'cases', count: counts.open, except: [TRACKER] },
    { to: TRACKER, label: me.desk === 'guest_experience' ? 'All cases' : 'Cases', icon: 'cases', count: openCaseCount(data.cases) },
    ...(me.desk === 'guest_experience' ? [{ to: '/admin/moves', label: 'Moves', icon: 'forward', count: movesFor(data.jobs, me.teamId).length } as const] : []),
    { to: '/admin/conversations', label: 'Conversations', icon: 'chat', count: liveConversations },
    { to: '/admin/work', label: 'Work by team', icon: 'jobs', count: openJobs },
    // The dot while a call rings or you are on one.
    { to: '/admin/assist', label: 'Live assist', icon: 'call', ...(callIsOn(data.calls, me.personId) ? { count: <span aria-label="Call on">●</span>, countTone: 'hl' as const } : {}) },
    // The dot while a call rings for you at night.
    { to: '/admin/night', label: 'Night phone', icon: 'moon', ...(data.calls.some((c) => c.status === 'ringing' && c.routed_to_id === me.personId) ? { count: <span aria-label="Call ringing">●</span>, countTone: 'hl' as const } : {}) },
    { to: '/admin/workflows', label: 'Workflows', icon: 'workflows' },
    { to: '/admin/playbook', label: 'Playbook', icon: 'playbook' },
  ]

  return (
    <AdminLayout
      nav={nav}
      tools={<DemoLauncher opens="up" />}
      user={{ name: me.name, detail: team ? teamLabel(team.name) : undefined }}
      sidebarFooter={
        <div className="adm-foot">
          <Text size="xs" tone="muted" role="status">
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
        <Route path="cases/all" element={<CasesTrackerScreen />} />
        <Route path="cases/:id" element={<CaseScreen />} />
        <Route path="conversations" element={<ConversationsScreen />} />
        <Route path="conversations/:reservationId" element={<ConversationsScreen />} />
        <Route path="moves" element={<MovesScreen />} />
        <Route path="moves/:jobId" element={<MovesScreen />} />
        <Route path="work" element={<WorkByTeamScreen />} />
        <Route path="workflows" element={<WorkflowsScreen />} />
        <Route path="workflows/:id" element={<WorkflowScreen />} />
        <Route path="playbook" element={<PlaybookScreen />} />
        <Route path="night" element={<NightScreen />} />
        <Route path="night/handover" element={<NightHandoverScreen />} />
        <Route path="night/:id" element={<NightScreen />} />
        <Route path="assist" element={<LiveAssistScreen />} />
        <Route path="assist/:id" element={<LiveAssistScreen />} />
        <Route path="*" element={<OverviewScreen />} />
      </Routes>
    </AdminLayout>
  )
}

