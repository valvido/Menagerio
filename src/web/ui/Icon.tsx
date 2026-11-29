// The heavy, square-capped single-ink icons used across the design screens.
const PATHS = {
  overview: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  needs: 'M12 3l9 16H3zM12 10v4M12 17v.5',
  chat: 'M4 5h16v11H9l-5 4z',
  cases: 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z',
  call: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  workflows: 'M3 4h6v5H3zM15 15h6v5h-6zM6 9v4a2 2 0 0 0 2 2h7',
  playbook: 'M5 4h11l3 3v13H5zM9 10h6M9 14h6',
  jobs: 'M5 6h14M5 12h14M5 18h9',
  team: 'M9 5a3 3 0 1 1 0 6a3 3 0 1 1 0-6M3 20c0-3 3-5 6-5s6 2 6 5M16 5a3 3 0 0 1 0 6M18 15c2 1 3 3 3 5',
  back: 'M15 6l-6 6 6 6',
  forward: 'M9 6l6 6-6 6',
  plus: 'M12 5v14M5 12h14',
  check: 'M5 12l5 5 9-10',
  close: 'M6 6l12 12M18 6L6 18',
  mic: 'M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3',
  moon: 'M20 14A8 8 0 1 1 10 4a6 6 0 0 0 10 10z',
  sun: 'M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  search: 'M11 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14M16 16l5 5',
  clock: 'M12 4a8 8 0 1 1 0 16a8 8 0 1 1 0-16M12 8v4l3 2',
  flag: 'M5 21V4h11l-2 4 2 4H5',
  send: 'M4 12l16-8-6 16-2-6z',
  key: 'M7 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6M10 12h11M18 12v3M21 12v3',
  mail: 'M3 6h18v12H3zM3 7l9 6 9-6',
  chevron: 'M6 9l6 6 6-6',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  bolt: 'M13 2L4 14h7l-1 8 10-12h-7z',
  building: 'M4 21V5h10v16M14 10h6v11M8 9h2M8 13h2M8 17h2M17 14h1M17 17h1',
  hash: 'M9 4L7 20M17 4l-2 16M4 9h16M3 15h16',
  device: 'M7 7h10v10H7zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4',
  photo: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a3.5 3.5 0 1 1 0 7a3.5 3.5 0 1 1 0-7',
} as const

export type IconName = keyof typeof PATHS

/** An icon. Decorative: give the control around it a label. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  )
}
