import { describe, expect, it } from 'vitest'
import { answer, answerFromServer, cleanName, findBookingCode, findContact, MAX_LENGTH, MAX_MISSES, start, type Intake, type Turn } from '../intake'

/** Plays what the person types, one message at a time, from the start. */
const play = (...texts: string[]): Turn => texts.reduce<Turn>((t, text) => answer(t.intake, text), start())
const stepOf = (t: Turn) => t.intake.step

describe('the Can’t get in chat asks for the problem, the last name and the booking code', () => {
  it('starts by asking what is going on', () => {
    expect(stepOf(start())).toBe('problem')
  })

  it('asks for the booking code after the last name, then checks both with the server', () => {
    const t = play('The door code does not work', 'Okafor', '5173388875')
    expect({ step: stepOf(t), send: t.send }).toEqual({
      step: 'waiting',
      send: { problem: 'The door code does not work', lastName: 'Okafor', bookingCode: '5173388875' },
    })
  })

  it('skips the booking code question when the problem already names it', () => {
    const t = play('Can’t get in, booking 5173388875', 'my last name is Okafor.')
    expect(t.send).toEqual({ problem: 'Can’t get in, booking 5173388875', lastName: 'Okafor', bookingCode: '5173388875' })
  })

  it('asks for a phone or email when they have no booking code, and sends it to a person', () => {
    const t = play('Locked out', 'Okafor', 'I don’t have it with me', '+49 151 2345678')
    expect(t.send).toEqual({ problem: 'Locked out', lastName: 'Okafor', contact: '+49 151 2345678' })
  })

  it('understands a phone’s curly apostrophe in “I don’t have it”', () => {
    expect(stepOf(play('Locked out', 'Okafor', 'I don’t have it'))).toBe('contact')
  })

  it('asks again when the contact is neither a phone number nor an email', () => {
    const t = play('Locked out', 'Okafor', 'no code', 'call me')
    expect({ step: stepOf(t), send: t.send }).toEqual({ step: 'contact', send: null })
  })

  it('cuts a long last name or booking code to what the server takes, so the chat never gets stuck on a refusal', () => {
    const long = `My last name is Okafor but it might be booked under my husband’s name ${'x'.repeat(200)}`
    const t = play('Locked out', long, `the code is ${'y'.repeat(100)}`)
    expect({ lastName: t.send?.lastName?.length, bookingCode: t.send?.bookingCode?.length }).toEqual({
      lastName: MAX_LENGTH.lastName,
      bookingCode: MAX_LENGTH.bookingCode,
    })
  })

  it('ignores typing while it waits for the server', () => {
    const waiting = play('Locked out', 'Okafor', '5173388875')
    expect(answer(waiting.intake, 'hello?')).toEqual({ intake: waiting.intake, say: [], send: null })
  })
})

describe('what the server answers', () => {
  const checking = (): Intake => play('Locked out', 'Okafor', '5173388875').intake

  it('a match signs them in', () => {
    expect(stepOf(answerFromServer(checking(), { status: 'signed_in' }))).toBe('signed_in')
  })

  it('a first miss asks for last name and code once more, from scratch', () => {
    const t = answerFromServer(checking(), { status: 'not_found' })
    expect({ step: stepOf(t), lastName: t.intake.lastName, bookingCode: t.intake.bookingCode, misses: t.intake.misses }).toEqual({
      step: 'last_name',
      lastName: '',
      bookingCode: '',
      misses: 1,
    })
  })

  it(`after ${MAX_MISSES} misses a person takes over: it asks how to reach them`, () => {
    const once = answerFromServer(checking(), { status: 'not_found' })
    const again = answer(answer(once.intake, 'Okafor').intake, '5173388876')
    expect(stepOf(answerFromServer(again.intake, { status: 'not_found' }))).toBe('contact')
  })

  it('too many tries goes to a person', () => {
    expect(stepOf(answerFromServer(checking(), { status: 'too_many_attempts' }))).toBe('contact')
  })

  it('a refused request goes back to the question before too', () => {
    expect(stepOf(answerFromServer(checking(), { status: 'refused' }))).toBe('booking_code')
  })

  it('a failure on our side goes back to the question before, to send again', () => {
    expect(stepOf(answerFromServer(checking(), { status: 'failed' }))).toBe('booking_code')
    const handing = play('Locked out', 'Okafor', 'no code', 'a@b.de')
    expect(stepOf(answerFromServer(handing.intake, { status: 'failed' }))).toBe('contact')
  })

  it('handed to a person names the request', () => {
    const handing = play('Locked out', 'Okafor', 'no code', 'a@b.de')
    const t = answerFromServer(handing.intake, { status: 'handed_to_person', caseId: 'C-2041' })
    expect(stepOf(t)).toBe('handed_to_person')
    expect(t.say.join(' ')).toContain('C-2041')
  })
})

describe('reading what they wrote', () => {
  it.each([
    ['Booking.com, ten digits', 'it is 5173388875 I think', '5173388875'],
    ['Airbnb', 'code hm93tzxqf8', 'HM93TZXQF8'],
    ['direct', 'DIR-90257', 'DIR-90257'],
    ['city prefix', 'BER-88213', 'BER-88213'],
    ['no code', 'the door is stuck', null],
  ])('a booking code: %s', (_, text, expected) => {
    expect(findBookingCode(text)).toBe(expected)
  })

  it.each([
    ['an email', 'mail me at daniel@example.com please', 'daniel@example.com'],
    ['a phone number', 'call +49 151 2345678', '+49 151 2345678'],
    ['neither', 'call me', null],
  ])('a contact: %s', (_, text, expected) => {
    expect(findContact(text)).toBe(expected)
  })

  it.each([
    ['My name is Okafor.', 'Okafor'],
    ['it’s Okafor', 'Okafor'],
    ["it's Okafor", 'Okafor'],
    ['  van der Berg ', 'van der Berg'],
  ])('a last name: %s', (text, expected) => {
    expect(cleanName(text)).toBe(expected)
  })
})
