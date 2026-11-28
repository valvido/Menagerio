// Layouts on their own (they take props and reach no module): can a person
// find the navigation, see where they are, and move by keyboard.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { AdminLayout, DeskLayout, PhoneLayout, ThemeProvider, type NavEntry } from '..'

const ADMIN_NAV: NavEntry[] = [
  { to: '/admin', label: 'Overview', icon: 'overview', end: true },
  { to: '/admin/needs', label: 'Needs you', icon: 'needs', count: 3, countTone: 'hl' },
  { to: '/admin/cases', label: 'Cases', icon: 'cases', count: 24 },
]

function at(path: string, ui: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider storage={null}>
        <Routes>
          <Route path="*" element={ui} />
        </Routes>
      </ThemeProvider>
    </MemoryRouter>,
  )
}

function Page() {
  return <h1>Page</h1>
}

describe('admin layout', () => {
  const admin = (
    <AdminLayout
      nav={ADMIN_NAV}
      sections={[{ title: 'Teams', items: [{ to: '/admin/teams/pm', label: 'Property Management', count: 6 }] }]}
      user={{ name: 'Lena Hartmann', detail: 'Guest Communication · Berlin' }}
    >
      <Page />
    </AdminLayout>
  )

  it('marks the open page in the main navigation and moves the mark on a click', async () => {
    const user = userEvent.setup()
    at('/admin/cases', admin)
    const main = screen.getByRole('navigation', { name: 'Main' })
    expect(within(main).getByRole('link', { name: 'Cases 24' })).toHaveAttribute('aria-current', 'page')
    expect(within(main).getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')

    await user.click(within(main).getByRole('link', { name: 'Needs you 3' }))
    expect(within(main).getByRole('link', { name: 'Needs you 3' })).toHaveAttribute('aria-current', 'page')
    expect(within(main).getByRole('link', { name: 'Cases 24' })).not.toHaveAttribute('aria-current')
  })

  it('Overview is only current on its own page, not on every admin page', () => {
    at('/admin/needs', admin)
    expect(screen.getByRole('link', { name: 'Overview' })).not.toHaveAttribute('aria-current')
  })

  it('a keyboard user can skip the sidebar straight to the page', async () => {
    const user = userEvent.setup()
    at('/admin', admin)
    await user.tab()
    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(screen.getByRole('main')).toHaveFocus()
    expect(within(screen.getByRole('main')).getByRole('heading', { name: 'Page' })).toBeInTheDocument()
  })

  it('shows who is signed in and a labelled section for teams', () => {
    at('/admin', admin)
    expect(screen.getByText('Lena Hartmann')).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Teams' })).getByRole('link', { name: 'Property Management 6' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Switch to (dark|light) theme/ })).toBeInTheDocument()
  })
})

describe('desk layout', () => {
  it('marks the open section in the top bar', () => {
    at(
      '/pm/jobs',
      <DeskLayout
        team="Property Management · Berlin"
        nav={[
          { to: '/pm', label: 'Decisions', count: 5, end: true },
          { to: '/pm/jobs', label: 'Jobs' },
        ]}
      >
        <Page />
      </DeskLayout>,
    )
    const sections = screen.getByRole('navigation', { name: 'Sections' })
    expect(within(sections).getByRole('link', { name: 'Jobs' })).toHaveAttribute('aria-current', 'page')
    expect(within(sections).getByRole('link', { name: 'Decisions 5' })).not.toHaveAttribute('aria-current')
  })
})

describe('phone layout', () => {
  it('the tab bar marks the open tab and reads its count', async () => {
    const user = userEvent.setup()
    at(
      '/field',
      <PhoneLayout
        tabs={[
          { to: '/field', label: 'My jobs', icon: 'jobs', count: 4, end: true },
          { to: '/field/team', label: 'Team', icon: 'team' },
        ]}
      >
        <Page />
      </PhoneLayout>,
    )
    const tabs = screen.getByRole('navigation', { name: 'Main' })
    expect(within(tabs).getByRole('link', { name: 'My jobs, 4' })).toHaveAttribute('aria-current', 'page')
    await user.click(within(tabs).getByRole('link', { name: 'Team' }))
    expect(within(tabs).getByRole('link', { name: 'Team' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('main')).toHaveTextContent('Page')
  })
})
