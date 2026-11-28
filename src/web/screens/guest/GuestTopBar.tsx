import { useEffect, useId, useRef, useState } from 'react'
import { NavLink } from 'react-router'
import { signOut } from '../../session'
import { AvatarButton, Button, Card, Display, Text } from '../../ui'

/** Stay · Chat · Requests, with the number of open requests. */
export type GuestSection = { to: string; label: string; end?: boolean; count?: number }

type Props = { sections: readonly GuestSection[]; guestName: string | null }

/** The guest app's 52 px top bar: the wordmark, the sections as a small pill switch, and the account (sign out lives there). */
export function GuestTopBar({ sections, guestName }: Props) {
  return (
    <div style={{ height: 52, padding: '0 12px 0 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
      <Display size={24} as="span" style={{ fontSize: 22, letterSpacing: '-0.04em' }}>
        Arbio
      </Display>
      <nav aria-label="Guest sections" className="guest-sections">
        {sections.map((s) => (
          <NavLink key={s.to} to={s.to} end={s.end} className={({ isActive }) => (isActive ? 'on' : undefined)}>
            {s.label}
            {s.count ? (
              <span className="guest-section-count">
                <span aria-hidden="true">{s.count}</span>
                <span className="ui-vh">, {s.count} open</span>
              </span>
            ) : null}
          </NavLink>
        ))}
      </nav>
      <Account guestName={guestName} />
    </div>
  )
}

/** The account button: who is signed in, and sign out. */
function Account({ guestName }: { guestName: string | null }) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('keydown', close)
    document.addEventListener('pointerdown', close)
    return () => {
      document.removeEventListener('keydown', close)
      document.removeEventListener('pointerdown', close)
    }
  }, [open])

  return (
    <div ref={root} style={{ position: 'relative' }}>
      <AvatarButton name={guestName ?? ''} label="Account and sign out" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen((o) => !o)} />
      {open && (
        <Card id={menuId} style={{ position: 'absolute', right: 0, top: 40, zIndex: 5, padding: 12, minWidth: 180, background: 'var(--background)', boxShadow: '0 12px 32px rgba(0,0,0,.16)', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {guestName && (
            <Text size="sm" tone="sec">
              Signed in as {guestName}
            </Text>
          )}
          <Button size="sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </Card>
      )}
    </div>
  )
}
