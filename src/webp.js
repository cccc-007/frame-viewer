// https://developers.google.com/speed/webp/docs/riff_container
// Each ANMF rectangle can be decoded as a still image. This also works on
// plain HTTP over the LAN, where WebCodecs ImageDecoder may be unavailable.
const MiB = 1024 * 1024

function check(valid) {
  if (!valid) throw new Error('WebP 文件不完整或格式有误，请检查原文件。')
}

function checkSize(width, height) {
  check(width && height)
  if (width > 16384 || height > 16384 || width * height > 32 * MiB) {
    throw new Error('WebP 画布过大，请将单边缩至 16384 像素以内，总像素不超过 33554432。')
  }
}

function* chunks(data, start, end) {
  for (let pos = start; pos < end;) {
    check(pos + 8 <= end)
    const tag = String.fromCharCode(...new Uint8Array(data.buffer, data.byteOffset + pos, 4))
    const size = data.getUint32(pos + 4, true)
    const body = pos + 8
    pos = body + size + (size & 1)
    check(pos <= end)
    yield { tag, size, body, end: pos }
  }
}

function dimensions(data, { tag, size, body }) {
  if (tag === 'VP8L') {
    check(size >= 5 && data.getUint8(body) === 0x2f)
    const bits = data.getUint32(body + 1, true)
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
  }
  check(tag === 'VP8 ' && size >= 10)
  return [data.getUint16(body + 6, true) & 0x3fff, data.getUint16(body + 8, true) & 0x3fff]
}

export function parseWebP(buffer) {
  const data = ArrayBuffer.isView(buffer)
    ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new DataView(buffer)
  check(data.byteLength >= 12 && data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250)
  const end = 8 + data.getUint32(4, true)
  check(end <= data.byteLength)
  const u24 = pos => data.getUint16(pos, true) + (data.getUint8(pos + 2) << 16)
  let width, height, loopCount, profile, still
  let animated = false
  let durationMs = 0
  const frames = []
  for (const chunk of chunks(data, 12, end)) {
    const { tag, size, body } = chunk
    if (tag === 'VP8X') {
      check(!width && size >= 10)
      animated = !!(data.getUint8(body) & 2)
      width = u24(body + 4) + 1
      height = u24(body + 7) + 1
      checkSize(width, height)
    } else if (tag === 'ICCP') {
      profile = [body - 8, chunk.end]
    } else if (tag === 'VP8 ' || tag === 'VP8L') {
      check(!animated && !still)
      still = dimensions(data, chunk)
      checkSize(...still)
    } else if (animated && tag === 'ANIM') {
      check(size >= 6 && loopCount === undefined)
      loopCount = data.getUint16(body + 4, true)
    } else if (animated && tag === 'ANMF') {
      check(size >= 24 && loopCount !== undefined)
      if (frames.length >= 10000) throw new Error('WebP 帧数超过 10000，请拆分后查看。')
      const x = u24(body) * 2
      const y = u24(body + 3) * 2
      const w = u24(body + 6) + 1
      const h = u24(body + 9) + 1
      check(x + w <= width && y + h <= height)
      const flags = data.getUint8(body + 15)
      const parts = chunks(data, body + 16, body + size)
      const first = parts.next().value
      const separateAlpha = first?.tag === 'ALPH'
      const pixels = separateAlpha ? parts.next().value : first
      check(pixels && (!separateAlpha || pixels.tag === 'VP8 '))
      const [pw, ph] = dimensions(data, pixels)
      check(w === pw && h === ph)
      const alpha = separateAlpha || (pixels.tag === 'VP8L' && !!(data.getUint8(pixels.body + 4) & 16))
      frames.push({
        x, y, w, h, alpha, separateAlpha, start: body + 16, end: pixels.end,
        replace: !!(flags & 2), dispose: !!(flags & 1), time: durationMs / 1000,
      })
      durationMs += u24(body + 12) || 100
    }
  }
  if (!animated) {
    check(still && (!width || (width === still[0] && height === still[1])))
    return { width: still[0], height: still[1], loopCount: 1, duration: 0, frames: [] }
  }
  check(frames.length)
  return { width, height, loopCount, profile, duration: durationMs / 1000, frames }
}

function stillBlob(file, frame, profile) {
  const { w, h, alpha, start, end } = frame
  const extended = frame.separateAlpha || profile
  const header = new DataView(new ArrayBuffer(extended ? 30 : 12))
  header.setUint32(0, 0x52494646) // RIFF
  header.setUint32(4, header.byteLength - 8 + (profile?.size ?? 0) + end - start, true)
  header.setUint32(8, 0x57454250) // WEBP
  if (extended) {
    header.setUint32(12, 0x56503858) // VP8X
    header.setUint32(16, 10, true)
    header.setUint8(20, (profile ? 0x20 : 0) | (alpha ? 0x10 : 0))
    header.setUint16(24, w - 1, true)
    header.setUint16(27, h - 1, true)
  }
  const parts = profile ? [header, profile] : [header]
  parts.push(file.slice(start, end))
  return new Blob(parts, { type: 'image/webp' })
}

async function loadImage(blob, index, signal) {
  const image = new Image()
  const url = URL.createObjectURL(blob)
  try {
    image.src = url
    await image.decode()
    return image
  } catch {
    signal?.throwIfAborted()
    throw new Error(`WebP 第 ${index + 1} 帧解码失败，请检查文件或使用新版浏览器。`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function openWebP(file, signal) {
  if (file.size > 256 * MiB) throw new Error('WebP 文件过大，请选择 256 MB 以内的文件。')
  signal?.throwIfAborted()
  const { width, height, duration, loopCount, frames, profile } = parseWebP(await file.arrayBuffer())
  const icc = profile && file.slice(...profile)
  const frameTimes = frames.length ? frames.map(frame => frame.time) : [0]
  // Retain compressed stills instead of pinning a full RGBA canvas for every
  // frame. The browser can evict and re-decode pixels under memory pressure.
  const images = []
  let next = 0
  let disposed = false
  let layer
  function destroy() {
    disposed = true
    for (const image of images) image?.removeAttribute('src')
    images.length = 0
    if (layer) layer.canvas.width = 0
  }
  async function decode() {
    while (!disposed && next < frameTimes.length) {
      signal?.throwIfAborted()
      const index = next++
      const blob = frames.length ? stillBlob(file, frames[index], icc) : file.slice(0, file.size, 'image/webp')
      const image = await loadImage(blob, index, signal)
      if (!disposed) images[index] = image
    }
  }
  try {
    await Promise.all(Array.from({ length: 4 }, decode))
    signal?.throwIfAborted()
    if (frames.length) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      layer = canvas.getContext('2d')
      if (!layer) throw new Error('无法创建 WebP 画布，请关闭部分页面后重试。')
    }
  } catch (error) {
    destroy()
    throw error
  }

  let current = -1
  function draw(ctx, seconds) {
    if (disposed) return
    if (!frames.length) return ctx.drawImage(images[0], 0, 0)
    let target = 0
    let high = frames.length
    while (high - target > 1) {
      const mid = (target + high) >>> 1
      if (frameTimes[mid] <= seconds) target = mid
      else high = mid
    }
    if (target !== current) {
      // Seek back to an independent frame when scrubbing or restarting.
      let start = target
      while (start > 0 && start !== current + 1) {
        const frame = frames[start]
        if (frame.replace && frame.w === width && frame.h === height) break
        start--
      }
      if (start === 0) layer.clearRect(0, 0, width, height)
      for (let i = start; i <= target; i++) {
        const prev = frames[i - 1]
        // As in browser playback, dispose to transparent so the viewer's
        // chosen background remains visible through unpainted areas.
        if (prev?.dispose) layer.clearRect(prev.x, prev.y, prev.w, prev.h)
        const { x, y, w, h, replace } = frames[i]
        if (replace) layer.clearRect(x, y, w, h)
        layer.drawImage(images[i], x, y)
      }
      current = target
    }
    ctx.drawImage(layer.canvas, 0, 0)
  }
  return {
    width: layer ? width : images[0].naturalWidth,
    height: layer ? height : images[0].naturalHeight,
    duration, frameCount: frameTimes.length, frameTimes, loopCount, draw, destroy,
  }
}
