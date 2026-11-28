import { createContext } from 'react'
import type { Session } from '../claims.ts'

export type SessionState = { loading: true; session: null } | { loading: false; session: Session | null }

export const SessionContext = createContext<SessionState | null>(null)
