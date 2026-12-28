import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { zipBlob } from '../src/tool-utils.js'
import { readZipEntries, readZipRecords } from './zip-reader.js'

const archive = async entries => Buffer.from(await (await zipBlob(entries)).arrayBuffer())

test('ZIP DEFLATE reduces repetitive Unicode font data and restores exact UTF-8 bytes', async () => {
  const text = 'char id=65 x=2 y=2 width=40 height=48 xoffset=0 yoffset=0 xadvance=42 page=0 chnl=15\r\n'.repeat(300)
  const unicode = '游戏字体 金币 😀\n'.repeat(500)
  const buffer = await archive([{name:'字体/游戏.fnt', data:text}, {name:'备注😀.txt', data:unicode}])
  const records = readZipRecords(buffer)
  assert.deepEqual(records.map(record => record.name), ['字体/游戏.fnt', '备注😀.txt'])
  for (const record of records) {
    assert.equal(record.method, 8)
    assert.ok(record.compressedSize < record.uncompressedSize / 4)
  }
  assert.deepEqual(records[0].data, Buffer.from(text))
  assert.deepEqual(records[1].data, Buffer.from(unicode))
  assert.ok(buffer.length < Buffer.byteLength(text + unicode) / 4)
})

test('mixed ZIP entries retain PNG bytes, input views and empty files without increasing payload size', async () => {
  const png = await sharp({create:{width:37, height:19, channels:4, background:'#7a35cd88'}}).png().toBuffer()
  const bytes = new Uint8Array([93, 11, 242, 77, 26, 158, 192, 64, 209, 3, 117, 201, 8, 44, 151, 63])
  const view = bytes.subarray(2, 9)
  const descriptor = 'common lineHeight=48 base=40 scaleW=37 scaleH=19 pages=1\r\n'.repeat(30)
  const buffer = await archive([
    {name:'sprites.png', data:new Blob([png], {type:'image/png'})},
    {name:'subset.bin', data:view},
    {name:'tiny.bin', data:new Uint8Array([1, 2, 3])},
    {name:'empty.txt', data:''},
    {name:'game.fnt', data:descriptor}
  ])
  const records = readZipRecords(buffer)
  assert.deepEqual(records.map(record => record.name), ['sprites.png', 'subset.bin', 'tiny.bin', 'empty.txt', 'game.fnt'])
  for (const record of records) assert.ok(record.compressedSize <= record.uncompressedSize)
  const entries = readZipEntries(buffer)
  assert.deepEqual(entries.get('sprites.png'), png)
  assert.deepEqual(entries.get('subset.bin'), Buffer.from(view))
  assert.deepEqual(entries.get('tiny.bin'), Buffer.from([1, 2, 3]))
  assert.deepEqual(entries.get('empty.txt'), Buffer.alloc(0))
  assert.equal(entries.get('game.fnt').toString(), descriptor)
  assert.equal(records.find(record => record.name === 'tiny.bin').method, 0)
  assert.equal(records.find(record => record.name === 'empty.txt').method, 0)
  assert.equal(records.find(record => record.name === 'game.fnt').method, 8)
  const metadata = await sharp(entries.get('sprites.png')).metadata()
  assert.deepEqual([metadata.width, metadata.height, metadata.hasAlpha], [37, 19, true])
})

test('empty ZIP has a valid end record and no local files or central entries', async () => {
  const buffer = await archive([])
  assert.equal(buffer.length, 22)
  assert.deepEqual(readZipRecords(buffer), [])
  assert.deepEqual([...readZipEntries(buffer)], [])
})

test('ZIP compression falls back to wrapped DEFLATE when raw streams are unavailable', async () => {
  const NativeCompressionStream = globalThis.CompressionStream
  const text = 'font glyph texture game 字体\n'.repeat(400)
  const formats = []
  globalThis.CompressionStream = class {
    constructor(format) {
      formats.push(format)
      if (format === 'deflate-raw') throw new TypeError('Raw streams unavailable in this browser')
      return new NativeCompressionStream(format)
    }
  }
  try {
    const [record] = readZipRecords(await archive([{name:'fallback.fnt', data:text}]))
    assert.equal(record.method, 8)
    assert.ok(record.compressedSize < record.uncompressedSize)
    assert.equal(record.data.toString(), text)
    assert.ok(formats.includes('deflate-raw'))
    assert.ok(formats.includes('deflate'))
  } finally {
    globalThis.CompressionStream = NativeCompressionStream
  }
})

test('ZIP reports unavailable compression and still supports an empty archive', async () => {
  const NativeCompressionStream = globalThis.CompressionStream
  globalThis.CompressionStream = undefined
  try {
    await assert.rejects(archive([{name:'font.fnt', data:'font descriptor'.repeat(30)}]))
    assert.deepEqual(readZipRecords(await archive([])), [])
  } finally {
    globalThis.CompressionStream = NativeCompressionStream
  }
})

test('ZIP record validation detects corrupted payload sizes and directory offsets', async () => {
  const buffer = await archive([{name:'fixed.bin', data:new Uint8Array([1, 2, 3])}])
  const [record] = readZipRecords(buffer)
  const corruptedPayload = Buffer.from(buffer)
  corruptedPayload[record.dataOffset] ^= 0x40
  assert.throws(() => readZipEntries(corruptedPayload), /checksum/)
  const corruptedSize = Buffer.from(buffer)
  corruptedSize.writeUInt32LE(record.uncompressedSize + 1, record.localOffset + 22)
  assert.throws(() => readZipEntries(corruptedSize))
  const corruptedDirectory = Buffer.from(buffer)
  corruptedDirectory.writeUInt32LE(record.localOffset + 1, record.centralOffset + 42)
  assert.throws(() => readZipEntries(corruptedDirectory), /Central offset/)
})
