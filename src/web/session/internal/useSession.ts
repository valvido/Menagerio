import { useContext } from 'react'
import { SessionContext, type SessionState } from './context.ts'

/** Who is signed in. `loading` is true until Supabase has restored any saved session. */
export function useSession(): SessionState {
  const state = useContext(SessionContext)
  if (!state) throw new Error('useSession needs a <SessionProvider> above it')
  return state
}
