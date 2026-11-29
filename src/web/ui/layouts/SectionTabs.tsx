import { NavLink, useLocation } from 'react-router'
import { isUnder } from '../paths'

export interface SectionTab {
  to: string
  label: string
  /** Shown after the label, e.g. how many wait. */
  count?: number
  /** Other paths that belong to this tab (e.g. /admin/night/handover under Night phone). */
  also?: readonly string[]
}

/**
 * The tabs of a grouped page: one sidebar item (Back office, Calls, Playbook)
 * opens a page with these at the top. Each tab is a link, so the URL says
 * which one is open and Back works.
 */
export function SectionTabs({ label, tabs, className }: { label: string; tabs: readonly SectionTab[]; className?: string }) {
  const { pathname } = useLocation()
  if (tabs.length < 2) return null
  return (
    <nav aria-label={label} className={className ? `ui-section-tabs ${className}` : 'ui-section-tabs'}>
      {tabs.map((t) => {
        const here = isUnder(pathname, t.to) || (t.also?.some((p) => isUnder(pathname, p)) ?? false)
        return (
          <NavLink key={t.to} to={t.to} aria-current={here ? 'page' : undefined} className={here ? 'ui-section-tab on' : 'ui-section-tab'}>
            {t.label}
            {t.count !== undefined && t.count > 0 && (
              <>
                {' '}
                <span className="ui-section-tab-n">{t.count}</span>
              </>
            )}
          </NavLink>
        )
      })}
    </nav>
  )
}
