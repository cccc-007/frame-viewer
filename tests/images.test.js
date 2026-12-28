import assert from 'node:assert/strict'
import { once } from 'node:events'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import sharp from 'sharp'
import { compress, inspect, normalizeOptions, preview } from '../server/engine.js'
import { createApp } from '../server/images.js'

let root, input, png

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'frame-viewer-images-'))
  input = path.join(root, '透明测试.png')
  const raw = Buffer.alloc(360 * 240 * 4)
  for (let y = 0; y < 240; y++) {
    for (let x = 0; x < 360; x++) {
      const i = (y * 360 + x) * 4
      raw[i] = x * 3 + y
      raw[i + 1] = y * 3
      raw[i + 2] = x + y * 2
      raw[i + 3] = x < 90 ? 0 : x < 120 ? 128 : 255
    }
  }
  png = await sharp(raw, { raw: { width: 360, height: 240, channels: 4 } })
    .png({ compressionLevel: 0 }).toBuffer()
  await fs.writeFile(input, png)
})

after(async () => {
  sharp.cache(false)
  if (root) await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
})

test('rejects invalid image options, corrupt files and animated WebP', async () => {
  for (const opts of [{ quality: 101 }, { maxEdge: -1 }, { format: 'exe' }]) {
    assert.throws(() => normalizeOptions(opts))
  }
  const bad = path.join(root, 'bad.png')
  await fs.writeFile(bad, 'corrupt')
  await assert.rejects(inspect(bad))
  const animated = path.join(root, 'animated.webp')
  const pixels = Buffer.alloc(4 * 8 * 4, 180).fill(80, 4 * 4 * 4)
  await sharp(pixels, { raw: { width: 4, height: 8, channels: 4, pageHeight: 4 } })
    .webp({ loop: 0, delay: [100, 100] }).toFile(animated)
  assert.equal((await sharp(animated).metadata()).pages, 2)
  await assert.rejects(inspect(animated), /动画/)
})

test('refuses animated PNG even when the decoder reports a static image', async () => {
  // Two 4 x 4 frames with an acTL chunk following pHYs.
  const source = path.join(root, 'animated.png')
  await fs.writeFile(source, Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAABAAAAAQBPJcTWAAAACGFjVEwAAAACAAAAAYSKo+YAAAAaZmNUTAAAAAAAAAAEAAAABAAAAAAAAAAAAAEAAgAAWWFSWQAAACJJREFUeJxjYGBg+A/G/0EUiAVk/IcIInGARD2I8b+B4T8AyHYT7S92iioAAAAaZmNUTAAAAAEAAAAEAAAAAQAAAAAAAAADAAEAAgAAwH0cmwAAABlmZEFUAAAAAnicY/jfwMDwn4Gh/v9/hv8AI+wF+wUP+F8AAAAASUVORK5CYII=',
    'base64'
  ))
  await assert.rejects(inspect(source), /动画/)
})

test('PNG compression preserves transparency and never overwrites existing files', async () => {
  const output = path.join(root, 'compressed.png')
  const result = await compress(input, output, { quality: 80, format: 'original' })
  assert.ok(result.size < png.length / 2)
  assert.deepEqual(await fs.readFile(input), png)
  const pixel = await sharp(output).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer()
  assert.equal(pixel[3], 0)
  await assert.rejects(compress(input, output, { quality: 80 }), /EEXIST/)
})

test('keeps a smaller full-colour PNG instead of quantizing it', async () => {
  const pixels = Buffer.alloc(16 * 16 * 4)
  for (let i = 0; i < pixels.length; i += 4) {
    pixels.set([i * 7, i * 11, i * 13, 128], i)
  }
  const source = path.join(root, 'pattern.png')
  await sharp(pixels, { raw: { width: 16, height: 16, channels: 4 } }).png().toFile(source)
  const lossless = await sharp(source).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer()
  const output = path.join(root, 'optimized.png')
  const result = await compress(source, output, { quality: 80, format: 'png', keepSmaller: false })
  assert.equal(result.size, lossless.length)
  assert.deepEqual(await sharp(output).raw().toBuffer(), pixels)
})

test('comparison previews preserve partially transparent pixels on light and dark backgrounds', async () => {
  const rendered = await preview(input)
  for (const background of ['#000', '#fff']) {
    const flatten = image => sharp(image).flatten({ background }).raw().toBuffer()
    assert.deepEqual(await flatten(rendered), await flatten(input))
  }
})

test('converts WebP, AVIF and JPEG with proportional downsizing and a white JPEG background', async () => {
  for (const format of ['webp', 'avif', 'jpeg']) {
    const output = path.join(root, `converted.${format}`)
    await compress(input, output, { format, quality: 75, maxEdge: 180 })
    const meta = await sharp(output).metadata()
    assert.equal(meta.format, format === 'avif' ? 'heif' : format)
    assert.deepEqual([meta.width, meta.height], [180, 120])
    assert.equal(meta.hasAlpha, format !== 'jpeg')
    if (format === 'jpeg') {
      const pixel = await sharp(output).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer()
      assert.ok(pixel.every(channel => channel > 240))
    }
  }
  const result = await compress(input, path.join(root, 'no-upscale.webp'), { format: 'webp', maxEdge: 1000 })
  assert.deepEqual([result.width, result.height], [360, 240])
})

test('rejects invalid, conflicting or oversized custom dimensions', () => {
  for (const opts of [
    { width: 0 }, { height: -1 }, { width: 2.5 }, { height: 20001 },
    { width: 10001, height: 10000 }, { width: 200, height: 100, fit: 'unknown' },
    { maxEdge: 100, width: 30 }, { maxEdge: 100, height: 30 }
  ]) assert.throws(() => normalizeOptions(opts), JSON.stringify(opts))
})

test('custom dimensions default to centered transparent padding or white for JPEG', async () => {
  const source = path.join(root, 'opaque.png')
  await sharp(input).flatten().png().toFile(source)
  for (const format of ['png', 'webp', 'jpeg']) {
    const output = path.join(root, `padded.${format}`)
    await compress(source, output, { width: 120, height: 120, format, quality: 100 })
    const { data, info } = await sharp(output).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [120, 120])
    for (const y of [4, 115]) {
      const i = (y * info.width + 60) * 4
      if (format === 'jpeg') assert.ok(data.subarray(i, i + 3).every(channel => channel > 240))
      else assert.equal(data[i + 3], 0)
    }
    assert.equal(data[(60 * info.width + 60) * 4 + 3], 255)
  }
})

test('cover crops the center while fill stretches the complete image', async () => {
  // Alpha changes at x=90 and 120. Cover removes 60 px per side, fill scales x by 2/3.
  for (const [fit, expected] of [['cover', [128, 255]], ['fill', [0, 128]]]) {
    const output = path.join(root, `${fit}.png`)
    await compress(input, output, { width: 240, height: 240, fit, quality: 100 })
    const { data, info } = await sharp(output).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [240, 240])
    assert.deepEqual([data[45], data[75]], expected)
  }
})

test('keeps the smaller original unless a requested width requires enlargement', async () => {
  const tiny = path.join(root, 'tiny.jpg')
  const output = path.join(root, 'retained.jpg')
  await sharp(input).flatten().jpeg({ quality: 20, mozjpeg: true }).toFile(tiny)
  const result = await compress(tiny, output, { quality: 100, format: 'original' })
  assert.equal(result.retained, true)
  assert.deepEqual(await fs.readFile(output), await fs.readFile(tiny))
  const enlarged = path.join(root, 'enlarged.jpg')
  const resized = await compress(tiny, enlarged, { quality: 100, width: 540 })
  assert.equal(resized.retained, false)
  assert.ok(resized.size > result.size)
  const meta = await sharp(enlarged).metadata()
  assert.deepEqual([meta.width, meta.height], [540, 360])
})

test('applies EXIF orientation before removing camera metadata', async () => {
  const source = path.join(root, 'camera.jpg')
  const output = path.join(root, 'rotated.webp')
  await sharp(input).flatten().jpeg().withMetadata({ orientation: 6 }).toFile(source)
  const info = await inspect(source)
  assert.deepEqual([info.width, info.height], [240, 360])
  await compress(source, output, { format: 'webp' })
  const meta = await sharp(output).metadata()
  assert.deepEqual([meta.width, meta.height], [240, 360])
  assert.equal(meta.orientation, undefined)
  const scaled = await compress(source, path.join(root, 'oriented.webp'), { height: 180, format: 'webp' })
  assert.deepEqual([scaled.width, scaled.height], [120, 180])
})

test('local image API handles mixed uploads, duplicate names, previews, downloads and queue cleanup', async t => {
  const app = await createApp(root)
  const server = app.listen(0, '127.0.0.1')
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, 'listening')
  const api = (route, options) => fetch(`http://127.0.0.1:${server.address().port}/api/${route}`, options)
  const state = async () => (await api('state')).json()
  assert.equal((await api('state', { headers: { Origin: 'https://example.org' } })).status, 403)
  const body = new FormData()
  body.append('files', new Blob([png]), '中文.png')
  body.append('files', new Blob([png]), '中文.png')
  body.append('files', new Blob(['corrupt']), 'bad.png')
  const uploaded = await (await api('upload', { method: 'POST', body })).json()
  assert.deepEqual(uploaded.added.map(item => item.name), ['中文.png', '中文.png'])
  assert.equal(uploaded.errors.length, 1)
  assert.equal(uploaded.added[0].path, undefined)
  const id = uploaded.added[0].id
  assert.equal((await api(`download/${id}`)).status, 404)
  const job = await api('jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ quality: 70, format: 'webp' })
  })
  assert.equal(job.status, 200)
  let batch = await state()
  for (let i = 0; i < 200 && batch.job.state === 'running'; i++) {
    await delay(50)
    batch = await state()
  }
  assert.equal(batch.job.state, 'done')
  assert.equal(batch.job.processed, 2)
  assert.ok(batch.items.every(item => item.state === 'done' && !item.result.path))
  const names = batch.items.map(item => item.result.name)
  assert.equal(new Set(names).size, 2)
  for (const side of ['before', 'after']) {
    const response = await api(`preview/${id}/${side}`)
    assert.equal(response.headers.get('content-type'), 'image/webp')
    assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).width, 360)
  }
  const download = Buffer.from(await (await api(`download/${id}`)).arrayBuffer())
  assert.equal((await sharp(download).metadata()).format, 'webp')
  const zip = Buffer.from(await (await api('download-all')).arrayBuffer())
  assert.equal(zip.subarray(0, 2).toString(), 'PK')
  for (const name of names) assert.ok(zip.includes(name))
  assert.equal((await api(`items/${batch.items[1].id}`, { method: 'DELETE' })).status, 200)
  assert.deepEqual((await state()).items.map(item => item.id), [id])
  const historical = path.join(root, '.data', 'results', 'historical-batch')
  await fs.mkdir(historical, { recursive: true })
  const old = path.join(historical, 'old.webp')
  await fs.writeFile(old, download)
  assert.equal((await api('items', { method: 'DELETE' })).status, 200)
  const cleared = await state()
  assert.deepEqual(cleared.items, [])
  assert.equal(cleared.job, null)
  assert.deepEqual(await fs.readFile(old), download)
  assert.deepEqual(await fs.readdir(path.join(root, '.data', 'uploads')), [])
  assert.equal((await api(`download/${id}`)).status, 404)
})
