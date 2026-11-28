import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { guard, type Role } from '../claims.ts'
import { useSession } from './useSession.ts'

/** Shows its children only to `role`; everyone else is sent to /login or to their own home. */
export function RequireRole({ role, children }: { role: Role; children: ReactNode }) {
  const { loading, session } = useSession()
  const location = useLocation()
  if (loading) return null
  const decision = guard(session, role, location.pathname + location.search)
  if ('redirect' in decision) {
    return <Navigate to={decision.redirect} replace state={decision.from ? { from: decision.from } : undefined} />
  }
  return children
}
