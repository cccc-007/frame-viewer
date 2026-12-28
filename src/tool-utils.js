export const toolIcon = name => `<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`

export function download(data, name) {
  const blob = data instanceof Blob ? data : new Blob([data])
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function canvasBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob)
    else reject(new Error('图片导出失败，请减小输出尺寸后重试。'))
  }, 'image/png'))
}

export async function loadImage(file) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode()
    return image
  } catch {
    throw new Error(`无法读取图片 ${file.name || ''}`)
  } finally { URL.revokeObjectURL(url) }
}

const crcTable = Uint32Array.from({length:256}, (_, value) => {
  for (let i = 0; i < 8; i++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
  return value >>> 0
})
export function crc32(data) {
  let value = 0xffffffff
  for (const byte of data) value = crcTable[(value ^ byte) & 255] ^ (value >>> 8)
  return (value ^ 0xffffffff) >>> 0
}

async function compressZipEntry(data) {
  if (!data.length) return {payload:data, method:0}
  if (typeof CompressionStream !== 'function') throw new Error('当前浏览器不支持 ZIP 压缩，请使用新版 Chrome 或 Edge。')
  let compressor, wrapped = false
  try {
    compressor = new CompressionStream('deflate-raw')
  } catch {
    // Older browsers expose zlib-wrapped DEFLATE. ZIP stores the raw stream.
    compressor = new CompressionStream('deflate')
    wrapped = true
  }
  const stream = new Blob([data]).stream().pipeThrough(compressor)
  let payload = new Uint8Array(await new Response(stream).arrayBuffer())
  if (wrapped) payload = payload.subarray(2, payload.length - 4)
  return payload.length < data.length ? {payload, method:8} : {payload:data, method:0}
}

// Native DEFLATE keeps ZIP export local and preserves each file byte for byte.
export async function zipBlob(entries) {
  if (entries.length > 65535) throw new Error('ZIP 文件数量超出上限。')
  const encoder = new TextEncoder(), chunks = [], central = [], names = new Set()
  let offset = 0, centralSize = 0
  for (const entry of entries) {
    const safeName = String(entry.name).replaceAll('\\', '/').split('/').filter(p => p && p !== '.' && p !== '..').join('/')
    if (!safeName || names.has(safeName)) throw new Error('导出文件名为空或重复，请调整文件名。')
    names.add(safeName)
    const name = encoder.encode(safeName)
    if (name.length > 65535) throw new Error('导出文件名过长。')
    const data = entry.data instanceof Blob ? new Uint8Array(await entry.data.arrayBuffer())
      : typeof entry.data === 'string' ? encoder.encode(entry.data)
      : entry.data instanceof ArrayBuffer ? new Uint8Array(entry.data) : entry.data
    if (!(data instanceof Uint8Array)) throw new Error('不支持的 ZIP 文件数据。')
    if (data.length > 0xffffffff) throw new Error('ZIP 文件过大，请分批导出。')
    const checksum = crc32(data)
    const {payload, method} = await compressZipEntry(data)
    const local = new Uint8Array(30 + name.length), a = new DataView(local.buffer)
    a.setUint32(0, 0x04034b50, true)
    a.setUint16(4, 20, true)
    a.setUint16(6, 0x0800, true)
    a.setUint16(8, method, true)
    a.setUint16(12, 0x0021, true)
    a.setUint32(14, checksum, true)
    a.setUint32(18, payload.length, true)
    a.setUint32(22, data.length, true)
    a.setUint16(26, name.length, true)
    local.set(name, 30)
    const record = new Uint8Array(46 + name.length), b = new DataView(record.buffer)
    b.setUint32(0, 0x02014b50, true)
    b.setUint16(4, 20, true)
    b.setUint16(6, 20, true)
    b.setUint16(8, 0x0800, true)
    b.setUint16(10, method, true)
    b.setUint16(14, 0x0021, true)
    b.setUint32(16, checksum, true)
    b.setUint32(20, payload.length, true)
    b.setUint32(24, data.length, true)
    b.setUint16(28, name.length, true)
    b.setUint32(42, offset, true)
    record.set(name, 46)
    chunks.push(local, payload)
    central.push(record)
    offset += local.length + payload.length
    centralSize += record.length
    if (offset + centralSize > 0xffffffff) throw new Error('ZIP 文件过大，请分批导出。')
  }
  const end = new Uint8Array(22), view = new DataView(end.buffer)
  view.setUint32(0, 0x06054b50, true)
  view.setUint16(8, entries.length, true)
  view.setUint16(10, entries.length, true)
  view.setUint32(12, centralSize, true)
  view.setUint32(16, offset, true)
  return new Blob([...chunks, ...central, end], {type:'application/zip'})
}

export async function zipDownload(entries, name) {
  download(await zipBlob(entries), name)
}
