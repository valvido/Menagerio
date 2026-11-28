import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DemoPlayer } from '../DemoPlayer'
import { DEMO_SCENARIOS } from '../scenarios'

// Chrome's smooth scrollIntoView returns a Promise. The chat once returned that from
// its effect, React took it for a clean-up, and the player went black on the next message.
const scrollIntoView = Element.prototype.scrollIntoView
afterEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView
})

describe('the demo player', () => {
  it('keeps playing when the guest chat scrolls to a new message (scrollIntoView returning a Promise, as in Chrome)', async () => {
    Element.prototype.scrollIntoView = vi.fn(() => Promise.resolve()) as unknown as typeof scrollIntoView
    const errors: unknown[] = []
    const onError = (e: ErrorEvent) => errors.push(e.error)
    window.addEventListener('error', onError)
    const user = userEvent.setup()
    render(<DemoPlayer scenario={DEMO_SCENARIOS[0]} onClose={() => {}} />)

    for (let i = 0; i < 4; i++) await user.click(screen.getByRole('button', { name: 'Next' }))

    window.removeEventListener('error', onError)
    expect(errors).toEqual([])
    expect(screen.getByRole('log', { name: 'Guest chat' })).toBeInTheDocument()
  })
})
