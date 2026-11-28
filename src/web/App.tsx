import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AdminScreen } from './screens/admin/AdminScreen'
import { StayScreen } from './screens/guest/StayScreen'
import { LoginScreen } from './screens/login/LoginScreen'
import { ManagementScreen } from './screens/management/ManagementScreen'
import { homeFor, RequireRole, SessionProvider, useSession } from './session'

// Routes: /login for everyone; each role's app under its home. The role
// packages fill their app under /stay/*, /admin/* and /management/*.
export default function App() {
  return (
    <SessionProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginScreen />} />
          <Route path="/stay/*" element={<RequireRole role="guest"><StayScreen /></RequireRole>} />
          <Route path="/admin/*" element={<RequireRole role="admin"><AdminScreen /></RequireRole>} />
          <Route path="/management/*" element={<RequireRole role="management"><ManagementScreen /></RequireRole>} />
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
