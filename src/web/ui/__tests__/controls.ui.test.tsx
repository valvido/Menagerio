// The kit's controls on their own (they take props and reach no module):
// can a person find them by name and use them by keyboard.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { Button, Chip, Icon, Input, SegmentedToggle, ThemeProvider, ThemeToggle } from '..'

function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    items,
  }
}

describe('text field', () => {
  function BookingCode({ error }: { error?: string }) {
    const [code, setCode] = useState('')
    return (
      <>
        <Input label="Booking code" hint="It's in your confirmation email." code value={code} onChange={(e) => setCode(e.target.value)} error={error} />
        <p>Typed: {code}</p>
      </>
    )
  }

  it('is found by its label, announces its hint, and takes what the guest types', async () => {
    const user = userEvent.setup()
    render(<BookingCode />)
    const field = screen.getByRole('textbox', { name: 'Booking code' })
    expect(field).toHaveAccessibleDescription("It's in your confirmation email.")

    await user.click(screen.getByText('Booking code'))
    await user.keyboard('BER-88213')

    expect(field).toHaveFocus()
    expect(screen.getByText('Typed: BER-88213')).toBeInTheDocument()
  })

  it('announces what is wrong with the value', () => {
    render(<BookingCode error="We can't find this booking." />)
    const field = screen.getByRole('textbox', { name: 'Booking code' })
    expect(field).toBeInvalid()
    expect(field).toHaveAccessibleDescription(/We can't find this booking\./)
  })

  it('a hidden label still names the field', () => {
    render(<Input label="Message" hideLabel placeholder="Message Arbio" />)
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeVisible()
  })
})

describe('segmented toggle', () => {
  function WhoAreYou() {
    const [who, setWho] = useState<'guest' | 'team'>('guest')
    return (
      <>
        <SegmentedToggle
          label="Who are you"
          value={who}
          onChange={setWho}
          options={[
            { value: 'guest', label: "I'm staying with Arbio" },
            { value: 'team', label: 'Arbio team' },
          ]}
        />
        <p>Chosen: {who}</p>
        <Button>After</Button>
      </>
    )
  }

  it('is one tab stop, and the arrow keys move the choice', async () => {
    const user = userEvent.setup()
    render(<WhoAreYou />)
    expect(screen.getByRole('radiogroup', { name: 'Who are you' })).toBeInTheDocument()

    await user.tab()
    expect(screen.getByRole('radio', { name: "I'm staying with Arbio" })).toHaveFocus()
    expect(screen.getByRole('radio', { name: "I'm staying with Arbio" })).toBeChecked()

    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: 'Arbio team' })).toHaveFocus()
    expect(screen.getByRole('radio', { name: 'Arbio team' })).toBeChecked()
    expect(screen.getByText('Chosen: team')).toBeInTheDocument()

    await user.keyboard('{ArrowRight}')
    expect(screen.getByRole('radio', { name: "I'm staying with Arbio" })).toBeChecked()

    await user.tab()
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
  })

  it('a click chooses too', async () => {
    const user = userEvent.setup()
    render(<WhoAreYou />)
    await user.click(screen.getByRole('radio', { name: 'Arbio team' }))
    expect(screen.getByText('Chosen: team')).toBeInTheDocument()
  })
})

describe('buttons and chips', () => {
  function Counter() {
    const [n, setN] = useState(0)
    return (
      <>
        <Button label="Add photo" icon={<Icon name="plus" />} onClick={() => setN(n + 1)} />
        <p>Photos: {n}</p>
      </>
    )
  }

  it('an icon-only button is announced by its label and works from the keyboard', async () => {
    const user = userEvent.setup()
    render(<Counter />)
    await user.tab()
    expect(screen.getByRole('button', { name: 'Add photo' })).toHaveFocus()
    await user.keyboard('{Enter}')
    await user.keyboard(' ')
    expect(screen.getByText('Photos: 2')).toBeInTheDocument()
  })

  it('a button inside a form does not send it by accident', async () => {
    const user = userEvent.setup()
    let sent = 0
    render(
      <form onSubmit={(e) => (e.preventDefault(), sent++)}>
        <Button>Cancel</Button>
      </form>,
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(sent).toBe(0)
  })

  function Filter() {
    const [mine, setMine] = useState(false)
    return (
      <Chip selected={mine} count={4} onClick={() => setMine(!mine)}>
        Mine
      </Chip>
    )
  }

  it('a filter chip tells screen readers whether it is on', async () => {
    const user = userEvent.setup()
    render(<Filter />)
    const chip = screen.getByRole('button', { name: 'Mine 4' })
    expect(chip).toHaveAttribute('aria-pressed', 'false')
    await user.click(chip)
    expect(chip).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('theme', () => {
  it('the toggle switches between day and night and remembers the choice', async () => {
    const user = userEvent.setup()
    const storage = memoryStorage()
    const { container } = render(
      <ThemeProvider storage={storage}>
        <ThemeToggle />
      </ThemeProvider>,
    )
    const root = container.firstElementChild!
    expect(root).not.toHaveClass('dark')

    await user.click(screen.getByRole('button', { name: 'Switch to dark theme' }))
    expect(root).toHaveClass('ar', 'dark')
    expect(storage.items.get('menagerio.theme')).toBe('dark')

    await user.click(screen.getByRole('button', { name: 'Switch to light theme' }))
    expect(root).not.toHaveClass('dark')
  })

  it('opens in the theme chosen last time', () => {
    const { container } = render(
      <ThemeProvider storage={memoryStorage({ 'menagerio.theme': 'dark' })}>
        <ThemeToggle withText />
      </ThemeProvider>,
    )
    expect(container.firstElementChild).toHaveClass('dark')
    expect(screen.getByRole('button', { name: 'Day theme' })).toBeInTheDocument()
  })
})
