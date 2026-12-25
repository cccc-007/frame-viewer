import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openWebP, parseWebP } from '../src/webp.js'

// A 3×1 red row, a blue pixel, a clear pixel (VP8L), and one translucent
// red pixel (ALPH + VP8). Reuse the compressed data in partial frames.
const red = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAgAAAAcQ/Y/+ByKi/wEA', 'base64')
const blue = Buffer.from('UklGRhwAAABXRUJQVlA4TA8AAAAvAAAAAAcQ0f/+ByKi/wEA', 'base64')
const clear = Buffer.from('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 'base64')
const alpha = Buffer.from('UklGRlgAAABXRUJQVlA4WAoAAAAQAAAAAAAAAAAAQUxQSAIAAAAAZlZQOCAwAAAA0AEAnQEqAQABAAFAJiWgAnS6AfgAA7AA/vLrf/zYFc1z7/f/0uD9Lg/S4P/SkAAA', 'base64')

function chunk(tag, ...parts) {
  const header = Buffer.alloc(8)
  header.write(tag)
  header.writeUInt32LE(parts.reduce((sum, part) => sum + part.length, 0), 4)
  return Buffer.concat([header, ...parts])
}

function frame(image, x, ms, flags) {
  const params = Buffer.alloc(16)
  params[0] = x / 2
  params[6] = image === red ? 2 : 0
  params.writeUIntLE(ms, 12, 3)
  params[15] = flags
  return chunk('ANMF', params, image.subarray(image === alpha ? 30 : 12))
}

const animation = chunk('RIFF', Buffer.from('WEBP'),
  chunk('VP8X', Buffer.from([18, 0, 0, 0, 2, 0, 0, 0, 0, 0])),
  chunk('ANIM', Buffer.from([0, 0, 0, 0, 2, 0])),
  frame(red, 0, 80, 2),
  frame(blue, 2, 120, 1),
  frame(clear, 0, 40, 0),
  frame(clear, 0, 60, 2),
  frame(alpha, 2, 300, 0))

test('reads still images and variable frame durations', () => {
  assert.equal(parseWebP(red).width, 3)
  assert.equal(parseWebP(alpha).duration, 0)
  const anim = parseWebP(animation)
  assert.equal(anim.loopCount, 2)
  assert.equal(anim.duration, 0.6)
  assert.deepEqual(anim.frames.map(f => f.time), [0, 0.08, 0.2, 0.24, 0.3])
  assert.equal(anim.frames[1].x, 2)
  assert.equal(anim.frames[4].alpha, true)
})

test('rejects broken headers, truncated frames and invalid bounds', () => {
  assert.throws(() => parseWebP(Buffer.from('RIFF')), /WebP/)
  assert.throws(() => parseWebP(animation.subarray(0, -1)), /WebP/)
  const broken = Buffer.from(animation)
  broken[broken.indexOf('ANMF') + 8] = 1
  assert.throws(() => parseWebP(broken), /WebP/)
})

test('rebuilds stills, composites sub-rectangles and seeks both ways', async t => {
  const colors = new Map([[red, 'RRR'], [blue, 'B'], [clear, '.'], [alpha, 'A']])
  const pixels = []
  const layer = {
    canvas: {},
    clearRect(x, y, w) { for (let i = x; i < x + w; i++) pixels[i] = '.' },
    drawImage(image, x) {
      for (const [i, color] of [...image.row].entries()) {
        if (color !== '.') pixels[x + i] = color
      }
    },
  }
  globalThis.document = { createElement: () => ({ getContext: () => layer }) }
  globalThis.Image = class {
    async decode() {
      const bytes = Buffer.from(await (await fetch(this.src)).arrayBuffer())
      const [match, row] = [...colors].find(([img]) => bytes.equals(img))
      this.naturalWidth = parseWebP(match).width
      this.naturalHeight = 1
      this.row = row
    }
    removeAttribute() {}
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.Image
  })
  const player = await openWebP(new Blob([animation]))
  const ctx = { drawImage: () => {} }
  for (const [time, expected] of [
    [0, 'RRR'], [0.08, 'RRB'], [0.2, 'RR.'], [0.24, '.R.'], [0.6, '.RA'],
    [0.1, 'RRB'], [0.5, '.RA'], [0, 'RRR'],
  ]) {
    player.draw(ctx, time)
    assert.equal(pixels.join(''), expected)
  }
  player.destroy()
  assert.equal(layer.canvas.width, 0)
  const still = await openWebP(new Blob([red]))
  assert.equal(still.frameCount, 1)
  assert.equal(still.width, 3)
  still.destroy()
})
