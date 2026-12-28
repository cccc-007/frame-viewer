import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import sharp from 'sharp'
import { readZipEntries, readZipRecords } from './zip-reader.js'

function readGlyphs(descriptor) {
  const glyphs = new Map()
  for (const line of descriptor.split(/\r?\n/).filter(line => line.startsWith('char '))) {
    const glyph = Object.fromEntries([...line.matchAll(/(\w+)=(-?\d+)/g)].map(([, key, value]) => [key, Number(value)]))
    glyphs.set(glyph.id, glyph)
  }
  return glyphs
}

async function asymmetricImage(width, height, color) {
  const pixels = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4
    pixels[offset] = x < width / 2 ? color[0] : color[2]
    pixels[offset + 1] = y < height / 2 ? color[1] : color[0]
    pixels[offset + 2] = x + y < width ? color[2] : color[1]
    pixels[offset + 3] = 255
  }
  return { width, height, pixels, png: await sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer() }
}

export async function testBMFontImages(page) {
  const get = id => page.locator('#' + id)
  const rows = get('bmImageList').locator('[data-image-key]')
  const row = name => rows.filter({ hasText: name })
  async function download(button) {
    const [file] = await Promise.all([page.waitForEvent('download'), button.click()])
    return { name: file.suggestedFilename(), buffer: await fs.readFile(await file.path()) }
  }
  async function generate() {
    await get('bmGenerate').click()
    await page.waitForSelector('#bmExport:enabled')
  }
  async function noticeMatches(expression) {
    await page.waitForFunction(source => new RegExp(source).test(document.getElementById('bmNotice').textContent), expression.source)
  }
  async function waitForCanvas(width, height) {
    await page.waitForFunction(([width, height]) => {
      const get = id => document.getElementById(id)
      return Number(get('bmWidth').value) === width && Number(get('bmHeight').value) === height &&
        get('bmAtlas').width === width && get('bmAtlas').height === height && !get('bmExport').disabled
    }, [width, height])
  }
  const originalCharacters = await get('bmChars').inputValue()
  const zero = await asymmetricImage(7, 9, [255, 64, 8])
  const one = await asymmetricImage(11, 5, [16, 128, 255])
  const zeroFile = { name: 'digit_0.png', mimeType: 'image/png', buffer: zero.png }
  const oneFile = { name: 'digit_1.png', mimeType: 'image/png', buffer: one.png }

  await get('bmModeImages').click()
  if (await get('bmImageClear').isEnabled()) await get('bmImageClear').click()
  assert.ok(await get('bmImageAutoSize').isChecked(), 'Image fonts start with automatic canvas sizing enabled')
  await get('bmImageFiles').setInputFiles([zeroFile, oneFile])
  await rows.nth(1).waitFor()
  assert.equal(await rows.count(), 2)
  const zeroRow = row('digit_0.png'), oneRow = row('digit_1.png')
  assert.equal(await zeroRow.locator('[data-glyph-char]').inputValue(), '0')
  assert.equal(await oneRow.locator('[data-glyph-char]').inputValue(), '1')
  assert.equal(Number(await zeroRow.locator('[data-glyph-xadvance]').inputValue()), zero.width)
  assert.equal(Number(await oneRow.locator('[data-glyph-xadvance]').inputValue()), one.width)
  await waitForCanvas(15, 23)
  const autoZip = readZipEntries((await download(get('bmExport'))).buffer)
  const autoDescriptor = [...autoZip].find(([name]) => name.endsWith('.fnt'))[1].toString('utf8')
  const autoTexture = [...autoZip].find(([name]) => name.endsWith('.png'))[1]
  assert.match(autoDescriptor, /scaleW=15 scaleH=23/)
  const autoGlyphs = [...readGlyphs(autoDescriptor).values()]
  assert.equal(Math.max(...autoGlyphs.map(glyph => glyph.x + glyph.width)), 15, 'Automatic width ends at the padded glyph bounds')
  assert.equal(Math.max(...autoGlyphs.map(glyph => glyph.y + glyph.height)), 23, 'Automatic height ends at the padded glyph bounds')
  const autoTextureSize = await sharp(autoTexture).metadata()
  assert.deepEqual([autoTextureSize.width, autoTextureSize.height], [15, 23])
  await get('bmPadding').fill('3')
  await waitForCanvas(17, 27)
  await get('bmPadding').fill('2')
  await waitForCanvas(15, 23)
  await get('bmAtlasSize').selectOption('256')
  assert.ok(!await get('bmImageAutoSize').isChecked(), 'Selecting a preset keeps its explicit canvas dimensions')
  await waitForCanvas(256, 256)
  await get('bmImageAutoSize').check()
  await waitForCanvas(15, 23)

  await get('bmName').fill('image-font')
  await get('bmWidth').fill('123')
  await get('bmHeight').fill('79')
  assert.ok(!await get('bmImageAutoSize').isChecked(), 'Editing canvas dimensions switches to manual sizing')
  await get('bmPadding').fill('2')
  await get('bmImageLineHeight').fill('18')
  await get('bmImageBase').fill('13')
  await zeroRow.locator('[data-glyph-xadvance]').fill('13')
  await zeroRow.locator('[data-glyph-xoffset]').fill('-2')
  await zeroRow.locator('[data-glyph-yoffset]').fill('3')
  const mappedCharacter = oneRow.locator('[data-glyph-char]')
  await mappedCharacter.fill('')
  await mappedCharacter.press('?')
  assert.equal(await mappedCharacter.inputValue(), '?')
  assert.ok(await get('help').isHidden(), 'Typing a question mark edits the glyph mapping without opening keyboard help')
  await mappedCharacter.fill('😀')
  await oneRow.locator('[data-glyph-xadvance]').fill('17')
  await oneRow.locator('[data-glyph-xoffset]').fill('4')
  await oneRow.locator('[data-glyph-yoffset]').fill('-1')
  await get('bmViewText').click()
  await get('bmSample').fill('0😀\n😀0')
  await generate()
  const archive = (await download(get('bmExport'))).buffer
  const records = readZipRecords(archive)
  const compressedDescriptor = records.find(record => record.name === 'image-font.fnt')
  assert.equal(compressedDescriptor.method, 8, 'Image font ZIP compresses its descriptor')
  assert.ok(compressedDescriptor.compressedSize < compressedDescriptor.uncompressedSize)
  const zip = readZipEntries(archive)
  assert.deepEqual([...zip.keys()].sort(), ['image-font.fnt', 'image-font.png'])
  const fnt = zip.get('image-font.fnt').toString('utf8')
  assert.match(fnt, /common lineHeight=18 base=13 scaleW=123 scaleH=79 pages=1/)
  assert.match(fnt, /chars count=2/)
  const glyphs = readGlyphs(fnt)
  assert.deepEqual([...glyphs.keys()], [48, 128512])
  const png = zip.get('image-font.png')
  const image = await sharp(png).metadata()
  assert.deepEqual([image.width, image.height, image.hasAlpha], [123, 79, true])
  for (const [id, source, xoffset, yoffset, xadvance] of [[48, zero, -2, 3, 13], [128512, one, 4, -1, 17]]) {
    const glyph = glyphs.get(id)
    assert.deepEqual([glyph.width, glyph.height, glyph.xoffset, glyph.yoffset, glyph.xadvance], [source.width + 4, source.height + 4, xoffset - 2, yoffset - 2, xadvance])
    const rectangle = await sharp(png).extract({ left: glyph.x, top: glyph.y, width: glyph.width, height: glyph.height }).ensureAlpha().raw().toBuffer()
    const expected = Buffer.alloc(glyph.width * glyph.height * 4)
    for (let y = 0; y < source.height; y++) source.pixels.copy(expected, ((y + 2) * glyph.width + 2) * 4, y * source.width * 4, (y + 1) * source.width * 4)
    assert.deepEqual(rectangle, expected, `U+${id.toString(16)} retains source pixels with transparent padding`)
  }
  const visible = await get('bmTextPreview').evaluate(canvas => {
    const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, index) => index % 4 === 3 && value > 0)
  })
  assert.ok(visible, 'Image font renders the generated glyphs in the text preview')

  // Invalid settings must prevent an older valid result from being exported.
  await oneRow.locator('[data-glyph-char]').fill('0')
  assert.ok(await get('bmExport').isDisabled())
  await get('bmGenerate').click()
  await noticeMatches(/重复|相同字符|同一字符/)
  assert.ok(await get('bmPng').isDisabled())
  await oneRow.locator('[data-glyph-char]').fill('😀')
  await get('bmWidth').fill('3')
  await get('bmHeight').fill('3')
  await get('bmGenerate').click()
  await noticeMatches(/放不下|超出|超过|尺寸/)
  assert.ok(await get('bmExport').isDisabled())
  await get('bmWidth').fill('123')
  await get('bmHeight').fill('79')
  await generate()

  // Both source modes accept custom rectangular dimensions and retain their settings.
  await get('bmModeFont').click()
  assert.equal(await get('bmChars').inputValue(), originalCharacters)
  await get('bmWidth').fill('431')
  await get('bmHeight').fill('257')
  await generate()
  const systemFontImage = await sharp((await download(get('bmPng'))).buffer).metadata()
  assert.deepEqual([systemFontImage.width, systemFontImage.height], [431, 257])
  await get('bmModeImages').click()
  assert.equal(await rows.count(), 2)
  assert.equal(await oneRow.locator('[data-glyph-char]').inputValue(), '😀')
  assert.equal(await zeroRow.locator('[data-glyph-xoffset]').inputValue(), '-2')
  await get('bmWidth').fill('123')
  await get('bmHeight').fill('79')
  await generate()
  await zeroRow.locator('[data-glyph-remove]').click()
  assert.equal(await rows.count(), 1)
  await generate()
  const oneGlyph = (await download(get('bmFnt'))).buffer.toString('utf8')
  assert.match(oneGlyph, /chars count=1/)
  assert.match(oneGlyph, /char id=128512 /)

  await get('bmImageClear').click()
  assert.equal(await rows.count(), 0)
  assert.ok(await get('bmExport').isDisabled())
  await get('bmImageFiles').setInputFiles([zeroFile, oneFile])
  await rows.nth(1).waitFor()
  await waitForCanvas(123, 79)
  assert.ok(!await get('bmImageAutoSize').isChecked(), 'Additional imports preserve explicit manual canvas sizing')
  await get('bmImageAutoSize').check()
  await waitForCanvas(15, 23)
  await zeroRow.locator('[data-glyph-remove]').click()
  await waitForCanvas(15, 9)
  assert.equal(await rows.count(), 1)
  await get('bmImageClear').click()
  assert.equal(await rows.count(), 0)
  assert.ok(await get('bmImageAutoSize').isChecked())
  await page.evaluate(files => {
    const transfer = new DataTransfer()
    for (const file of files) transfer.items.add(new File([new Uint8Array(file.bytes)], file.name, { type: 'image/png' }))
    document.getElementById('bmImageDrop').dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }))
  }, [{ name: zeroFile.name, bytes: [...zero.png] }, { name: oneFile.name, bytes: [...one.png] }])
  await rows.nth(1).waitFor()
  await waitForCanvas(15, 23)
  await get('bmViewText').click()
  await get('bmSample').fill('0101')
  await generate()
  await get('bmViewAtlas').click()
  assert.deepEqual(await get('bmAtlas').evaluate(canvas => [canvas.width, canvas.height]), [15, 23])
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Image font page fits mobile width')
  assert.ok(await get('toolPage').evaluate(element => element.scrollWidth <= element.clientWidth + 1), 'Image glyph editor fits mobile width')
  await page.setViewportSize({ width: 1440, height: 900 })
  console.log('PASS image BMFont auto canvas sizing, drag/drop, padding, removal, manual overrides, Unicode mappings, exact PNG pixels, export validation and mobile layout')
}
