// Read the ISO BMFF presentation timeline only. The browser decodes the video.
const maxFrames = 2_000_000
const maxMetadata = 64 * 1024 * 1024

function check(ok) {
  if (!ok) throw new Error('Unsupported MP4 index')
}

function header(data, pos, limit) {
  let size = data.getUint32(pos)
  const type = String.fromCharCode(...new Uint8Array(data.buffer, data.byteOffset + pos + 4, 4))
  const body = pos + (size === 1 ? 16 : 8)
  if (size === 1) size = Number(data.getBigUint64(pos + 8))
  else if (!size) size = limit - pos
  check(body <= pos + size && pos + size <= limit)
  return { type, body, end: pos + size }
}

function boxes(data) {
  const children = Object.create(null)
  for (let pos = 0, count = 0; pos < data.byteLength;) {
    check(++count <= 4096)
    const { type, body, end } = header(data, pos, data.byteLength)
    const view = new DataView(data.buffer, data.byteOffset + body, end - body)
    if (type === 'trak') (children.trak ??= []).push(view)
    else children[type] = view
    pos = end
  }
  return children
}

function timescale(data) {
  const version = data.getUint8(0)
  const scale = data.getUint32(version ? 20 : 12)
  check(version <= 1 && scale)
  return scale
}

function* runs(table) {
  const version = table.getUint8(0), count = table.getUint32(4)
  check(version <= 1 && count <= maxFrames && 8 + count * 8 <= table.byteLength)
  for (let i = 0, p = 8; i < count; ++i, p += 8) {
    const n = table.getUint32(p)
    check(n)
    yield [n, version ? table.getInt32(p + 4) : table.getUint32(p + 4)]
  }
}

function presentationTimes({ stts, ctts }) {
  check(stts.getUint8(0) === 0)
  let count = 0
  for (const [n] of runs(stts)) count += n
  check(count && count <= maxFrames)
  const times = new Float64Array(count)
  let i = 0, t = 0
  for (const [n, delta] of runs(stts)) {
    for (let j = 0; j < n; ++j, t += delta) times[i++] = t
  }
  // B frames can have a different display order from the decode order.
  if (ctts) {
    i = 0
    for (const [n, offset] of runs(ctts)) {
      check(i + n <= count)
      for (let j = 0; j < n; ++j) times[i++] += offset
    }
    check(i === count)
    times.sort()
  }
  return times
}

// One continuous edit, optionally preceded by an empty edit. Durations
// use movie units; media_time and the sample tables use track units.
function editRange(edts, mvhd, scale) {
  const { elst } = boxes(edts)
  const version = elst.getUint8(0), count = elst.getUint32(4)
  check(version <= 1 && (count === 1 || count === 2))
  const movieScale = timescale(mvhd)
  let delay = 0
  for (let i = 0, p = 8; i < count; ++i, p += version ? 20 : 12) {
    const length = version ? Number(elst.getBigUint64(p)) : elst.getUint32(p)
    const offset = version ? Number(elst.getBigInt64(p + 8)) : elst.getInt32(p + 4)
    check(elst.getInt32(p + (version ? 16 : 8)) === 0x10000)
    if (i === count - 1) {
      check(offset >= 0)
      return { delay, start:offset, duration:length ? length / movieScale : Infinity }
    }
    check(offset === -1)
    delay = Math.round(length * scale / movieScale)
  }
}

function trackTimes(movie) {
  // Fragmented MP4 carries sample timing in the fragments, outside moov.
  if (movie.mvex) return null
  for (const track of movie.trak) {
    const { mdia, edts } = boxes(track)
    const { mdhd, hdlr, minf } = boxes(mdia)
    if (hdlr.getUint32(8) !== 0x76696465) continue // vide
    const scale = timescale(mdhd)
    const times = presentationTimes(boxes(boxes(minf).stbl))
    const { delay, start, duration } = edts
      ? editRange(edts, movie.mvhd, scale)
      : { delay:0, start:0, duration:Infinity }
    let origin = 0, n = 0
    for (const t of times) {
      if (t < start || (t - start) / scale >= duration) continue
      // Chromium aligns a trim between frames to the first retained sample.
      if (edts && !n) origin = t
      const seconds = (t - origin + delay) / scale
      check(!n || seconds > times[n - 1])
      times[n++] = seconds
    }
    return n ? times.subarray(0, n) : null
  }
  return null
}

export async function readFrameTimes(file, signal) {
  async function read(start, end) {
    const buffer = await file.slice(start, end).arrayBuffer()
    signal?.throwIfAborted()
    return new DataView(buffer)
  }
  try {
    signal?.throwIfAborted()
    // moov often follows a multi-GB mdat. Skip it by size, without loading it.
    for (let pos = 0, count = 0; pos < file.size && count++ < 256;) {
      const data = await read(pos, pos + 16)
      const { type, body, end } = header(data, 0, file.size - pos)
      if (type === 'moov') {
        check(end - body <= maxMetadata)
        return trackTimes(boxes(await read(pos + body, pos + end)))
      }
      pos += end
    }
  } catch {
    signal?.throwIfAborted()
  }
  return null
}
