import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFrameTimes } from '../src/mp4-index.js'

function words(...values) {
  const data = Buffer.alloc(4 * values.length)
  values.forEach((v, i) => data.writeUInt32BE(v >>> 0, 4 * i))
  return data
}

function box(type, ...parts) {
  const body = Buffer.concat(parts)
  return Buffer.concat([words(8 + body.length), Buffer.from(type), body])
}

const audio = box('trak', box('mdia', box('hdlr', words(0, 0), Buffer.from('soun'))))
function movie(tables, edits = [], extra = []) {
  const video = box('trak', ...edits, box('mdia',
    box('mdhd', words(0, 0, 0, 100)), box('hdlr', words(0, 0), Buffer.from('vide')),
    box('minf', box('stbl', ...tables))))
  return box('moov', box('mvhd', words(0, 0, 0, 1000)), audio, video, ...extra)
}

test('skips media payload and audio, reads variable frame durations after an extended-size box', async () => {
  const mdat = Buffer.concat([words(1), Buffer.from('mdat'), words(0, 1024), Buffer.alloc(1008)])
  const file = new Blob([mdat, movie([box('stts', words(0, 2, 2, 10, 2, 30))])])
  const reads = []
  const times = await readFrameTimes({ size:file.size, slice(start, end) {
    reads.push([start, end])
    return file.slice(start, end)
  } })
  assert.deepEqual([...times], [0, 0.1, 0.2, 0.5])
  assert.deepEqual(reads[0], [0, 16])
  assert.ok(reads.slice(1).every(([start]) => start >= 1024))
})

test('converts B-frame composition offsets and an edit in movie units to presentation order', async () => {
  const stts = box('stts', words(0, 1, 4, 10))
  const ctts = box('ctts', words(0, 3, 1, 20, 1, 40, 2, 10)) // 20, 50, 30, 40
  const edit = box('edts', box('elst', words(0, 1, 300, 20, 0x10000)))
  const times = await readFrameTimes(new Blob([movie([stts, ctts], [edit])]))
  assert.deepEqual([...times], [0, 0.1, 0.2])
})

test('supports signed composition offsets, leading empty edit and 64-bit edit entries', async () => {
  const stts = box('stts', words(0, 1, 4, 25))
  const ctts = box('ctts', words(1 << 24, 3, 1, 0, 1, 50, 2, -25))
  const edit = box('edts', box('elst', words(1 << 24, 2,
    0, 500, -1, -1, 0x10000, 0, 750, 0, 25, 0x10000)))
  const times = await readFrameTimes(new Blob([movie([stts, ctts], [edit])]))
  assert.deepEqual([...times], [0.5, 0.75, 1])
})

test('aligns a cut between frames to the first retained sample', async () => {
  const stts = box('stts', words(0, 3, 1, 10, 1, 40, 3, 30))
  const edit = box('edts', box('elst', words(0, 1, 1000, 25, 0x10000)))
  const times = await readFrameTimes(new Blob([movie([stts], [edit])]))
  assert.deepEqual([...times], [0, 0.3, 0.6])
})

test('returns null for missing, fragmented, truncated, oversized or inconsistent indexes', async () => {
  const valid = box('stts', words(0, 1, 3, 10))
  for (const data of [
    box('moov', audio), movie([valid], [], [box('mvex')]),
    movie([valid]).subarray(0, -1), movie([box('stts', words(0, 1, 0xffffffff, 10))]),
    movie([valid, box('ctts', words(0, 1, 2, 10))]),
    movie([valid], [box('edts', box('elst', words(0, 2, 100, 0, 0x10000, 100, 10, 0x10000)))])
  ]) assert.equal(await readFrameTimes(new Blob([data])), null)
})

test('propagates cancellation even during asynchronous reads', async () => {
  const controller = new AbortController()
  const result = readFrameTimes(new Blob([movie([])]), controller.signal)
  controller.abort()
  await assert.rejects(result, {name:'AbortError'})
})
