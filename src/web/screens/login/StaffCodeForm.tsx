import { useState, type FormEvent } from 'react'
import { confirmStaffCode, sendStaffCode, type CodeSent, type StaffCodeError } from '../../session'
import { Button, Input, Text } from '../../ui'

const CODE_ERRORS: Record<StaffCodeError, string> = {
  wrong_code: 'That code isn’t right.',
  expired: 'This code has run out. Send a new one.',
  too_many_attempts: 'Too many wrong codes. Send a new one.',
  too_many_sends: 'We sent several codes already. Please wait a few minutes.',
  no_phone: 'We have no mobile number for you. Ask your team lead to add it.',
  failed: 'Something went wrong on our side. Please try again.',
}

/** The second step of a colleague's sign-in: the code we texted (STAFF_2FA). On success the session changes and the page moves on. */
export function StaffCodeForm({ sent: firstSent, onCancel }: { sent: CodeSent; onCancel: () => void }) {
  const [sent, setSent] = useState(firstSent)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ kind: StaffCodeError; attemptsLeft?: number } | null>(null)
  const [resent, setResent] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    const result = await confirmStaffCode(code)
    if (result.ok) return
    setError({ kind: result.error, attemptsLeft: result.attemptsLeft })
    setBusy(false)
  }

  async function resend() {
    setBusy(true)
    setError(null)
    const result = await sendStaffCode()
    if (result.ok) {
      setSent(result.sent)
      setCode('')
      setResent(true)
    } else setError({ kind: result.error })
    setBusy(false)
  }

  const message = error && (error.kind === 'wrong_code' && error.attemptsLeft ? `${CODE_ERRORS.wrong_code} ${error.attemptsLeft} ${error.attemptsLeft === 1 ? 'try' : 'tries'} left.` : CODE_ERRORS[error.kind])

  return (
    <form onSubmit={submit} className="login-form" style={{ display: 'flex', flexDirection: 'column' }}>
      <Text as="p" style={{ margin: 0 }}>
        {resent ? 'We sent a new code' : 'We texted you a sign-in code'}
        {sent.sentTo ? ` to ${sent.sentTo}` : ''}. It works for 5 minutes.
      </Text>
      <Input
        label="Code from the SMS"
        code
        required
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={10}
        autoFocus
        placeholder="123456"
        hint={sent.devCode ? `Demo without SMS: the code is ${sent.devCode}.` : undefined}
        value={code}
        onChange={(e) => setCode(e.target.value)}
      />
      {message && (
        <Text as="p" role="alert" style={{ margin: 0, color: 'var(--color-danger, #c0392b)' }}>
          {message}
        </Text>
      )}
      <Button type="submit" variant="primary" size="lg" block disabled={busy}>
        {busy ? 'Checking…' : 'Confirm →'}
      </Button>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          Back
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => void resend()} disabled={busy}>
          Send a new code
        </Button>
      </div>
    </form>
  )
}
