import assert from 'node:assert/strict'
import { inflateRawSync } from 'node:zlib'
import { crc32 } from '../src/tool-utils.js'

// Validate the central directory as well as local headers. This makes browser
// exports exercise the offsets and sizes used by ordinary ZIP extractors.
export function readZipRecords(input) {
  const buffer = Buffer.from(input)
  assert.ok(buffer.length >= 22, 'ZIP contains an end record')
  const end = buffer.length - 22
  assert.equal(buffer.readUInt32LE(end), 0x06054b50)
  assert.equal(buffer.readUInt16LE(end + 4), 0)
  assert.equal(buffer.readUInt16LE(end + 6), 0)
  assert.equal(buffer.readUInt16LE(end + 20), 0)
  const count = buffer.readUInt16LE(end + 10)
  assert.equal(buffer.readUInt16LE(end + 8), count)
  const directorySize = buffer.readUInt32LE(end + 12)
  const directoryOffset = buffer.readUInt32LE(end + 16)
  assert.equal(directoryOffset + directorySize, end)
  const records = [], names = new Set()
  let cursor = directoryOffset, nextLocal = 0
  for (let i = 0; i < count; i++) {
    const centralOffset = cursor
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50)
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const checksum = buffer.readUInt32LE(cursor + 16)
    const compressedSize = buffer.readUInt32LE(cursor + 20)
    const uncompressedSize = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const localOffset = buffer.readUInt32LE(cursor + 42)
    assert.ok(flags & 0x0800, 'Entry names are UTF-8')
    assert.equal(flags & 0x0009, 0, 'Entries use known sizes and no encryption')
    assert.ok(method === 0 || method === 8, 'Entry uses Store or DEFLATE')
    assert.equal(localOffset, nextLocal, 'Central offset points to the next local file header')
    assert.equal(buffer.readUInt32LE(localOffset), 0x04034b50)
    assert.equal(buffer.readUInt16LE(localOffset + 6), flags)
    assert.equal(buffer.readUInt16LE(localOffset + 8), method)
    assert.equal(buffer.readUInt32LE(localOffset + 14), checksum)
    assert.equal(buffer.readUInt32LE(localOffset + 18), compressedSize)
    assert.equal(buffer.readUInt32LE(localOffset + 22), uncompressedSize)
    assert.equal(buffer.readUInt16LE(localOffset + 26), nameLength)
    const filenameBytes = buffer.subarray(cursor + 46, cursor + 46 + nameLength)
    assert.deepEqual(buffer.subarray(localOffset + 30, localOffset + 30 + nameLength), filenameBytes)
    const name = filenameBytes.toString('utf8')
    assert.ok(!names.has(name), 'ZIP entries have unique names')
    names.add(name)
    const dataOffset = localOffset + 30 + nameLength + buffer.readUInt16LE(localOffset + 28)
    assert.ok(dataOffset + compressedSize <= directoryOffset, 'Payload stays before the central directory')
    const payload = buffer.subarray(dataOffset, dataOffset + compressedSize)
    const data = method === 8 ? inflateRawSync(payload) : Buffer.from(payload)
    assert.equal(data.length, uncompressedSize, 'Decoded size matches the ZIP header')
    assert.equal(crc32(data), checksum, 'Decoded bytes match the ZIP checksum')
    records.push({name, method, compressedSize, uncompressedSize, checksum, localOffset, centralOffset, dataOffset, data})
    nextLocal = dataOffset + compressedSize
    cursor += 46 + nameLength + extraLength + commentLength
  }
  assert.equal(cursor, end, 'Central directory size matches its entries')
  assert.equal(nextLocal, directoryOffset, 'Local files end at the central directory')
  return records
}

export function readZipEntries(buffer) {
  return new Map(readZipRecords(buffer).map(record => [record.name, record.data]))
}
