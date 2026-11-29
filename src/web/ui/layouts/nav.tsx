import type { ReactNode } from 'react'
import { Icon, type IconName } from '../Icon'
import type { CountTone } from '../misc'

/** One link in a layout's navigation. The layout marks it current when its route is open. */
export interface NavEntry {
  to: string
  label: string
  icon?: IconName
  /** Shown after the label, e.g. how many cases need you. */
  count?: ReactNode
  /** `hl` (lime) only for Needs you. Default `muted`. */
  countTone?: CountTone
  /** Only current on this exact path, not below it. */
  end?: boolean
  /** Paths below `to` that belong to another entry, e.g. /admin/cases/all under /admin/cases. */
  except?: readonly string[]
  /** Other paths this entry also stands for, e.g. the tabs of a grouped page (Back office: /admin/refunds, /admin/emails). */
  also?: readonly string[]
  /** Admin on a phone: also a tab in the bottom bar, under this short label. */
  tab?: string
  /** Admin on a phone: left out of the menu (a page made for a big screen). */
  desktopOnly?: boolean
}

export function navIcon(entry: NavEntry, size = 18) {
  return entry.icon ? <Icon name={entry.icon} size={size} /> : undefined
}

/** Who is signed in, shown in the layout's corner. */
export interface LayoutUser {
  name: string
  /** Team and city, e.g. "Guest Communication · Berlin". */
  detail?: string
}
