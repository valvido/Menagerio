import { useSyncExternalStore } from 'react'

/** Phone width: the admin dashboard swaps its sidebar for a top bar and tabs, and split screens show one pane at a time. */
export const PHONE_QUERY = '(max-width: 760px)'

function subscribe(onChange: () => void) {
  if (typeof window.matchMedia !== 'function') return () => {}
  const query = window.matchMedia(PHONE_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

const isPhone = () => typeof window.matchMedia === 'function' && window.matchMedia(PHONE_QUERY).matches

/** True on a phone-sized screen, following rotation and resizing. False where there is no matchMedia (tests). */
export function usePhone(): boolean {
  return useSyncExternalStore(subscribe, isPhone, () => false)
}
