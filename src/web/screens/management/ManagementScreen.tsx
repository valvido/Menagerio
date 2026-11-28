import { Route, Routes } from 'react-router'
import { BuildingEmailScreen } from './BuildingEmailScreen'
import { DecisionsScreen } from './DecisionsScreen'
import { JobReportScreen, JobScreen } from './JobScreen'
import { ManagementDataProvider } from './ManagementDataProvider'
import { MyJobsScreen } from './MyJobsScreen'
import { TeamBoardScreen } from './TeamBoardScreen'
import './management.css'

/**
 * The management app under /management, for Property Management. On the
 * phone: My jobs (the field route), the Team board, one job's tracker and
 * report. On desktop: Decisions.
 */
export function ManagementScreen() {
  return (
    <ManagementDataProvider>
      <Routes>
        <Route index element={<MyJobsScreen />} />
        <Route path="team" element={<TeamBoardScreen />} />
        <Route path="jobs/:jobId" element={<JobScreen />} />
        <Route path="jobs/:jobId/report" element={<JobReportScreen />} />
        <Route path="decisions" element={<DecisionsScreen />} />
        <Route path="decisions/:jobId" element={<DecisionsScreen />} />
        <Route path="building-email/:emailId" element={<BuildingEmailScreen />} />
      </Routes>
    </ManagementDataProvider>
  )
}
