import { useEffect, useState, type ReactNode } from 'react'
import { sessionFromAccessToken } from '../claims.ts'
import { supabase } from './client.ts'
import { SessionContext, type SessionState } from './context.ts'

/** Follows Supabase's session (sign-in, refresh, sign-out, other tabs) and shares it with useSession(). */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ loading: true, session: null })

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, current) => {
      setState({ loading: false, session: current ? sessionFromAccessToken(current.access_token) : null })
    })
    return () => data.subscription.unsubscribe()
  }, [])

  return <SessionContext.Provider value={state}>{children}</SessionContext.Provider>
}
