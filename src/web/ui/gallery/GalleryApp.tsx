import { useState } from 'react'
import { MemoryRouter } from 'react-router'
import { SegmentedToggle } from '..'
import { Gallery } from './Gallery'
import { AdminDemo, DeskDemo, FieldPhoneDemo, GuestPhoneDemo } from './LayoutDemos'

// Switches between the components page and each layout, each with its own router.
const PAGES = {
  components: { label: 'Components', start: '/cases', view: Gallery },
  admin: { label: 'Admin', start: '/admin', view: AdminDemo },
  desk: { label: 'Desk', start: '/pm', view: DeskDemo },
  field: { label: 'Field phone', start: '/field', view: FieldPhoneDemo },
  guest: { label: 'Guest phone', start: '/guest', view: GuestPhoneDemo },
} as const
type Page = keyof typeof PAGES

export function GalleryApp() {
  const [page, setPage] = useState<Page>('components')
  const View = PAGES[page].view
  return (
    <>
      <div style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 20, width: 'min(560px, calc(100vw - 24px))' }}>
        <SegmentedToggle
          label="Gallery page"
          size="sm"
          value={page}
          onChange={setPage}
          options={(Object.keys(PAGES) as Page[]).map((p) => ({ value: p, label: PAGES[p].label }))}
        />
      </div>
      <MemoryRouter key={page} initialEntries={[PAGES[page].start]}>
        <View />
      </MemoryRouter>
    </>
  )
}
