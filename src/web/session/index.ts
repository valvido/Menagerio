// Who is signed in, and signing in and out. Screens use this module only; it
// is the one place that talks to Supabase Auth and to /api/session.

export { SessionProvider } from './internal/SessionProvider.tsx'
export { useSession } from './internal/useSession.ts'
export { RequireRole } from './internal/RequireRole.tsx'
export { askForHelp, confirmStaffCode, sendStaffCode, signInDemoStaff, signInGuest, signInStaff, signOut } from './internal/actions.ts'
export type { CodeSent, DemoSignInError, GuestSignInResult, HelpAnswer, HelpRequest, StaffSignInError, StaffSignInResult } from './internal/actions.ts'
export { afterSignIn, guard, guestSignInError, homeFor, isColleagueRole, secondFactorPending, sessionFromAccessToken, signsInWithEmail, staffCodeError } from './claims.ts'
export type { ColleagueRole, GuestSignInError, Role, Session, StaffCodeError } from './claims.ts'
export type { SessionState } from './internal/context.ts'
export { supabase } from './internal/client.ts'
