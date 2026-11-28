// The owner app's data. Owners read no table and cannot subscribe to jobs, so
// everything loads through the owner_* functions: on open, when the tab comes
// back, every 20 seconds, and right after the owner sends an answer.
import { useCallback, useEffect, useState } from 'react'
import { supabase, useSession } from '../../session'
import type { OwnerMonth, OwnerProfile, OwnerRequest, OwnerUpdate } from './logic'

export type OwnerData = {
  requests: OwnerRequest[]
  updates: OwnerUpdate[]
  month: OwnerMonth | null
  profile: OwnerProfile | null
  /** The signed-in person's own name ("Frau Weiß"), from their account. */
  personName: string | null
}

export type OwnerState = { data: OwnerData | null; error: string | null; reload: () => void }

const RELOAD_EVERY_MS = 20_000

async function load(day: string): Promise<OwnerData> {
  const [requests, updates, month, profile, user] = await Promise.all([
    supabase.rpc('owner_requests'),
    supabase.rpc('owner_updates'),
    supabase.rpc('owner_month', { day }),
    supabase.rpc('owner_profile'),
    supabase.auth.getSession(),
  ])
  const failed = [requests, updates, month, profile].find((r) => r.error)?.error
  if (failed) throw new Error(failed.message)
  const name = user.data.session?.user.user_metadata?.name
  return {
    requests: requests.data ?? [],
    updates: updates.data ?? [],
    month: month.data?.[0] ?? null,
    profile: profile.data?.[0] ?? null,
    personName: typeof name === 'string' && name.trim() ? name.trim() : null,
  }
}

/** Everything the owner's screens show, for the month of `day` (YYYY-MM-DD). */
export function useOwnerData(day: string): OwnerState {
  const { session } = useSession()
  const [state, setState] = useState<{ data: OwnerData | null; error: string | null }>({ data: null, error: null })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let current = true
    load(day).then(
      (data) => current && setState({ data, error: null }),
      () => current && setState((s) => ({ ...s, error: 'Could not load. Check your connection; we try again shortly.' })),
    )
    return () => {
      current = false
    }
  }, [day, version, session?.userId])

  useEffect(() => {
    const timer = setInterval(reload, RELOAD_EVERY_MS)
    const onVisible = () => document.visibilityState === 'visible' && reload()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [reload])

  return { ...state, reload }
}
