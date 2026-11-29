import { describe, expect, it } from 'vitest'
import { seeingPhotos, type AgentContext, type AgentModel, type DecideOptions, type Image, type Trigger } from '../index.ts'

const DIRTY = 'rsv-3eeb36b503f1/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f12.jpg'
const GONE = 'rsv-3eeb36b503f1/0f8b9a52-6d1e-4c3a-9b7e-2a4c6d8e0f13.jpg'
const stored: Record<string, Image> = { [DIRTY]: { type: 'image/jpeg', bytes: new Uint8Array([0xff, 0xd8, 0xff]) } }

/** A model that answers with what it was given, so the test sees what reached it. */
const echo: AgentModel = {
  name: 'echo',
  decide: async (_context, _tools, options?: DecideOptions) => [{ name: 'saw', args: options ?? null }],
}

const contextWith = (trigger: Trigger) => ({ trigger }) as AgentContext

const seen = async (trigger: Trigger, options?: DecideOptions) =>
  (await seeingPhotos(echo, async (path) => stored[path] ?? null).decide(contextWith(trigger), [], options))[0].args

describe('seeingPhotos', () => {
  it('shows the model the photos on the guest’s message, keeping the decision’s level', async () => {
    expect(await seen({ kind: 'guest_message', text: 'It is dirty', channel: 'chat', photos: [DIRTY] }, { level: 'careful' })).toEqual({
      level: 'careful',
      images: [stored[DIRTY]],
    })
  })

  it('decides without a photo that is gone from storage', async () => {
    expect(await seen({ kind: 'guest_message', text: '', channel: 'chat', photos: [GONE, DIRTY] })).toEqual({ images: [stored[DIRTY]] })
  })

  it.each([
    ['a message without photos', { kind: 'guest_message', text: 'Hi', channel: 'chat' } as Trigger],
    ['a job update', { kind: 'job_update', jobTitle: 'Cleaning', guestLine: null, allJobsDone: false } as Trigger],
  ])('passes %s to the model as it is', async (_, trigger) => {
    expect(await seen(trigger, { level: 'fast' })).toEqual({ level: 'fast' })
  })
})
