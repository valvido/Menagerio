import { describe, expect, it } from 'vitest'
import { roomFor, toSend, type Attachment } from '../attachments.ts'

const ready = (n: number): Attachment => ({ key: `k${n}`, preview: `blob:${n}`, state: 'ready', path: `rsv-1/${n}.jpg` })
const uploading: Attachment = { key: 'up', preview: 'blob:up', state: 'uploading' }
const failed: Attachment = { key: 'bad', preview: 'blob:bad', state: 'failed' }

describe('toSend', () => {
  it.each([
    ['text alone', 'The flat is dirty ', [], { text: 'The flat is dirty', photos: [], previews: [] }],
    ['photos alone', '  ', [ready(1), ready(2)], { text: '', photos: ['rsv-1/1.jpg', 'rsv-1/2.jpg'], previews: ['blob:1', 'blob:2'] }],
    ['text and a photo, leaving out one that failed', 'Look', [ready(1), failed], { text: 'Look', photos: ['rsv-1/1.jpg'], previews: ['blob:1'] }],
    ['nothing waits while a photo still uploads', 'Look', [ready(1), uploading], null],
    ['nothing to send', ' ', [], null],
    ['only a photo that failed', '', [failed], null],
  ])('%s', (_, draft, attached, expected) => {
    expect(toSend(draft, attached)).toEqual(expected)
  })
})

describe('roomFor', () => {
  it.each([
    ['all of a few photos fit', 0, 2, 2],
    ['only up to four photos on a message', 1, 5, 3],
    ['none once four are attached', 4, 1, 0],
  ])('%s', (_, already, picked, expected) => {
    expect(roomFor(Array.from({ length: already }, (_, i) => ready(i)), picked)).toBe(expected)
  })
})
