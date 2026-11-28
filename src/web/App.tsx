import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AdminScreen } from './screens/admin/AdminScreen'
import { BuildingReplyScreen } from './screens/building/BuildingReplyScreen'
import { CentralOpsScreen } from './screens/central-ops/CentralOpsScreen'
import { FinOpsScreen } from './screens/finops/FinOpsScreen'
import { HelpScreen } from './screens/help/HelpScreen'
import { StayScreen } from './screens/guest/StayScreen'
import { LoginScreen } from './screens/login/LoginScreen'
import { ManagementScreen } from './screens/management/ManagementScreen'
import { OwnerScreen } from './screens/owner/OwnerScreen'
import { homeFor, RequireRole, SessionProvider, useSession } from './session'

// Routes: /login and /help ("Can't get in?") for everyone; each role's app
// under its home. The role packages fill their app under /stay/*, /admin/*,
// /management/*, /central-ops/*, /finops/* and /owner/*.
export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/help" element={<HelpScreen />} />
          {/* The building management answers without login: the link's one-time token is the key. */}
          <Route path="/building/reply/:token" element={<BuildingReplyScreen />} />
          <Route path="/stay/*" element={<RequireRole role="guest"><StayScreen /></RequireRole>} />
          <Route path="/admin/*" element={<RequireRole role="admin"><AdminScreen /></RequireRole>} />
          <Route path="/management/*" element={<RequireRole role="management"><ManagementScreen /></RequireRole>} />
          <Route path="/central-ops/*" element={<RequireRole role="central_ops"><CentralOpsScreen /></RequireRole>} />
          <Route path="/finops/*" element={<RequireRole role="finops"><FinOpsScreen /></RequireRole>} />
          <Route path="/owner/*" element={<RequireRole role="owner"><OwnerScreen /></RequireRole>} />
          <Route path="*" element={<ToHome />} />
        </Routes>
      </BrowserRouter>
    </SessionProvider>
  )
}

/** Anything else: your home when signed in, otherwise sign in. */
function ToHome() {
  const { loading, session } = useSession()
  if (loading) return null
  return <Navigate to={session?.role ? homeFor(session.role) : '/login'} replace />
}
