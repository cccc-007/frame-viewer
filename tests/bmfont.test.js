import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canvasDimensions, canvasFontFamily, createBMFontText, createImageFont, fitImageFontCanvas, glyphRectangle, inferImageCharacter, layoutBitmapText, packGlyphs, uniqueCharacters } from '../src/bmfont-core.js'

test('BMFont deduplicates Unicode code points and excludes line/control characters', () => {
  assert.deepEqual(uniqueCharacters('A😀A\n游\r\t \0😀\u007f\u0085'), ['A', '😀', '游', ' '])
})

test('glyph measurements round outward and retain negative bearings and advance', () => {
  const rect = glyphRectangle({ actualBoundingBoxLeft: 2.4, actualBoundingBoxAscent: 16.7, actualBoundingBoxRight: 9.2, actualBoundingBoxDescent: 4.1, width: 13.4 }, 20)
  assert.deepEqual(rect, { width: 13, height: 22, xoffset: -3, yoffset: 3, xadvance: 13 })
})

test('canvas font selection keeps generic families active and safely quotes installed names', () => {
  assert.equal(canvasFontFamily('serif'), 'serif')
  assert.equal(canvasFontFamily('monospace'), 'monospace')
  assert.equal(canvasFontFamily('Microsoft YaHei'), '"Microsoft YaHei", sans-serif')
  assert.equal(canvasFontFamily('Invalid"\\\nFont'), '"InvalidFont", sans-serif')
})

test('glyph atlas retains whitespace advances, padding offsets and fits without overlap', () => {
  const input = [
    { id: 65, width: 8, height: 10, xoffset: -1, yoffset: 3, xadvance: 9 },
    { id: 66, width: 6, height: 10, xoffset: 0, yoffset: 3, xadvance: 8 },
    { id: 32, width: 0, height: 0, xoffset: 0, yoffset: 20, xadvance: 5 }
  ]
  const glyphs = packGlyphs(input, 32, 2)
  assert.equal(glyphs[0].width, 12)
  assert.equal(glyphs[0].xoffset, -3)
  assert.equal(glyphs[0].yoffset, 1)
  assert.equal(glyphs[0].xadvance, 9)
  assert.equal(glyphs[1].x, 13)
  assert.deepEqual([glyphs[2].width, glyphs[2].height, glyphs[2].xadvance], [0, 0, 5])
  assert.equal(input[0].width, 8)
  assert.throws(() => packGlyphs(input, 8, 2), /超过图集尺寸/)
  assert.throws(() => packGlyphs(input, 16, 2), /放不下/)
})

test('BMFont descriptor uses Unicode ids and a matching single-page texture', () => {
  const glyphs = packGlyphs([{ id: 0x1f600, width: 10, height: 12, xoffset: -2, yoffset: 3, xadvance: 12 }], 64)
  const result = createBMFontText({ face: 'Test"\nFont', size: 16, padding: 2, lineHeight: 24, base: 18, width: 64, height: 64, glyphs }, 'game.png')
  assert.match(result, /info face="TestFont" size=16/)
  assert.match(result, /common lineHeight=24 base=18 scaleW=64 scaleH=64 pages=1 packed=0/)
  assert.match(result, /page id=0 file="game.png"/)
  assert.match(result, /chars count=1/)
  assert.match(result, /char id=128512 x=0 y=0 width=14 height=16 xoffset=-4 yoffset=1 xadvance=12 page=0 chnl=15/)
  assert.match(result, /kernings count=0\r\n$/)
})

test('bitmap preview lays out exported glyph coordinates, whitespace and new lines', () => {
  const glyphs = packGlyphs([
    { id: 65, width: 8, height: 12, xoffset: -1, yoffset: 4, xadvance: 10 },
    { id: 32, width: 0, height: 0, xoffset: 0, yoffset: 0, xadvance: 5 }
  ], 64, 1)
  const font = { glyphs, lineHeight: 20, size: 16 }
  const layout = layoutBitmapText('A A\nA😀', font)
  assert.equal(layout.draws.length, 3)
  assert.deepEqual(layout.draws.map(draw => [draw.x, draw.y]), [[-2, 3], [13, 3], [-2, 23]])
  assert.deepEqual(layout.missing, ['😀'])
  assert.equal(layout.minX, -2)
  assert.equal(layout.height, 40)
  const wrapped = layoutBitmapText('AAA', font, 15)
  assert.deepEqual(wrapped.draws.map(draw => draw.y), [3, 23, 43])
})

test('custom rectangular canvas keeps exact non-power-of-two dimensions and wraps by width', () => {
  assert.deepEqual(canvasDimensions(1024), { width: 1024, height: 1024 })
  assert.deepEqual(canvasDimensions({ width: 317, height: 149 }), { width: 317, height: 149 })
  assert.deepEqual(canvasDimensions({ width: 8192, height: 1 }), { width: 8192, height: 1 })
  for (const dimensions of [{ width: 0, height: 1 }, { width: 100.2, height: 20 }, { width: 10, height: NaN }, { width: 10, height: 8193 }, undefined]) {
    assert.throws(() => canvasDimensions(dimensions), /画布宽高/)
  }
  const glyphs = packGlyphs([
    { id: 65, width: 7, height: 5, xoffset: 0, yoffset: 0, xadvance: 7 },
    { id: 66, width: 7, height: 5, xoffset: 0, yoffset: 0, xadvance: 7 },
    { id: 67, width: 7, height: 5, xoffset: 0, yoffset: 0, xadvance: 7 }
  ], { width: 19, height: 15 }, 1)
  assert.deepEqual(glyphs.map(glyph => [glyph.x, glyph.y]), [[0, 0], [10, 0], [0, 8]])
  assert.throws(() => packGlyphs(glyphs.map(glyph => ({ ...glyph, width: 7, height: 5 })), { width: 19, height: 14 }, 1), /放不下/)
})

test('image filenames infer a complete Unicode code point from the final filename stem', () => {
  assert.equal(inferImageCharacter('digit_0.png'), '0')
  assert.equal(inferImageCharacter('numbers/outlined.9.png'), '9')
  assert.equal(inferImageCharacter('folder\\glyph_游.webp'), '游')
  assert.equal(inferImageCharacter('glyph_😀.png'), '😀')
  assert.equal(inferImageCharacter('.png'), '')
  assert.equal(inferImageCharacter('A'), 'A')
})

test('image font preserves image pixels, editable bearings and advance in padded rectangles', () => {
  const images = [
    { key: 'first', character: 'A', width: 7, height: 5, xoffset: -3, yoffset: 4, xadvance: 11 },
    { key: 'second', character: '😀', width: 3, height: 8, xoffset: 2, yoffset: -2, xadvance: 0 }
  ]
  const font = createImageFont(images, { width: 31, height: 17, padding: 2, lineHeight: 12, base: 9, face: 'Sprites' })
  assert.deepEqual([font.width, font.height, font.size, font.lineHeight, font.base], [31, 17, 8, 12, 9])
  assert.deepEqual(font.glyphs.map(glyph => [glyph.key, glyph.id, glyph.width, glyph.height, glyph.xoffset, glyph.yoffset, glyph.xadvance]), [
    ['first', 65, 11, 9, -5, 2, 11], ['second', 128512, 7, 12, 0, -4, 0]
  ])
  // Source images draw at glyph.x/y + padding, with no resizing. Their visible
  // content lands at the requested bearing after rendering the padded glyph.
  const layout = layoutBitmapText('A😀', font)
  assert.deepEqual(layout.draws.map(draw => [draw.x + font.padding, draw.y + font.padding]), [[-3, 4], [13, -2]])
  assert.equal(images[0].width, 7)
  assert.equal(images[0].xoffset, -3)
  const text = createBMFontText(font, 'sprites.png')
  assert.match(text, /common lineHeight=12 base=9 scaleW=31 scaleH=17 pages=1/)
  assert.match(text, /char id=128512 .*xoffset=0 yoffset=-4 xadvance=0/)
  assert.match(text, /page id=0 file="sprites.png"/)
})

test('image fonts derive defaults while validating characters, metrics and canvas fit', () => {
  const image = { key: 1, character: '0', width: 10, height: 14 }
  const font = createImageFont([image], { width: 20, height: 30, padding: 0 })
  assert.deepEqual([font.size, font.lineHeight, font.base, font.glyphs[0].xadvance], [14, 14, 14, 10])
  const build = (images, options = {}) => createImageFont(images, { width: 100, height: 100, ...options })
  assert.throws(() => build([]), /添加字形图片/)
  assert.throws(() => build([image, { ...image, key: 2 }]), /重复/)
  for (const character of ['', 'AB', '\n', '\u0085', '\ud800', '\u2028']) {
    assert.throws(() => build([{ ...image, character }]), /一个字符/)
  }
  assert.throws(() => build([{ ...image, xadvance: 1.2 }]), /前进宽度必须是整数/)
  assert.throws(() => build([{ ...image, width: 0 }]), /图片尺寸必须大于零/)
  assert.throws(() => build([{ ...image, yoffset: Infinity }]), /Y 偏移必须是整数/)
  assert.throws(() => build([image], { lineHeight: 0 }), /行高必须大于零/)
  assert.throws(() => build([image], { base: -1 }), /基线不能小于零/)
  assert.throws(() => build([image], { width: 13, height: 17 }), /超过图集尺寸/)
  assert.equal(build([{ ...image, xadvance: -4 }]).glyphs[0].xadvance, -4)
})

test('automatic image canvas includes exact padding and fits mixed sizes without trailing gaps', () => {
  const single = [{character:'A', width:17, height:9, xadvance:500, xoffset:-50, yoffset:100}]
  assert.deepEqual(fitImageFontCanvas(single), {width:21, height:13})
  assert.deepEqual(fitImageFontCanvas(single, 0), {width:17, height:9})
  const images = [{key:1, character:'0', width:7, height:9}, {key:2, character:'1', width:11, height:5}]
  const before = structuredClone(images)
  const size = fitImageFontCanvas(images, 2)
  assert.deepEqual(size, {width:15, height:23})
  assert.ok(size.width * size.height < 27 * 13, 'Stacking these glyphs occupies less area than a single row')
  const font = createImageFont(images, {...size, padding:2})
  assert.equal(Math.max(...font.glyphs.map(glyph => glyph.x + glyph.width)), size.width)
  assert.equal(Math.max(...font.glyphs.map(glyph => glyph.y + glyph.height)), size.height)
  assert.deepEqual(images, before)
})

test('automatic image canvas chooses deterministic bounds and handles the supported size limit', () => {
  const images = Array.from({length:4}, (_, i) => ({character:String(i), width:3000, height:3000}))
  assert.deepEqual(fitImageFontCanvas(images, 0), {width:6001, height:6001})
  const font = createImageFont(images, {...fitImageFontCanvas(images, 0), padding:0})
  assert.equal(font.glyphs.length, 4)
  // Matching areas and aspect ratios choose a wider orientation.
  assert.deepEqual(fitImageFontCanvas([{width:3, height:3}, {width:3, height:3}], 0), {width:7, height:3})
  assert.deepEqual(fitImageFontCanvas([{width:8192, height:1}], 0), {width:8192, height:1})
  assert.deepEqual(fitImageFontCanvas([{width:2, height:5, character:''}, {width:3, height:2, character:''}], 0), {width:3, height:8})
  assert.throws(() => fitImageFontCanvas([], 0), /添加字形图片/)
  assert.throws(() => fitImageFontCanvas([{width:1, height:1}], -1), /留白/)
  assert.throws(() => fitImageFontCanvas([{width:1.5, height:1}], 0), /宽高/)
  assert.throws(() => fitImageFontCanvas([{width:1, height:0}], 0), /宽高/)
  assert.throws(() => fitImageFontCanvas([{width:8192, height:1}], 1), /超过 8192/)
  assert.throws(() => fitImageFontCanvas([{width:8192, height:4096}, {width:8192, height:4096}], 0), /无法放入/)
})

test('automatic image canvas matches exhaustive shelf packing for varied small glyphs', () => {
  let seed = 41
  const random = () => {seed = seed * 16807 % 2147483647; return seed}
  for (let attempt = 0; attempt < 30; attempt++) {
    const padding = random() % 3
    const images = Array.from({length:2 + random() % 7}, (_, index) => ({
      key:index, character:String.fromCodePoint(65 + index), width:1 + random() % 12, height:1 + random() % 12
    }))
    const totalWidth = images.reduce((sum, image) => sum + image.width + padding * 2 + 1, -1)
    let expected
    for (let width = 1; width <= totalWidth; width++) {
      let font
      try {font = createImageFont(images, {width, height:8192, padding})} catch {continue}
      const bounds = {width:Math.max(...font.glyphs.map(g => g.x + g.width)), height:Math.max(...font.glyphs.map(g => g.y + g.height))}
      const area = bounds.width * bounds.height, skew = Math.abs(bounds.width - bounds.height)
      if (!expected || area < expected.width * expected.height || area === expected.width * expected.height &&
        (skew < Math.abs(expected.width - expected.height) || skew === Math.abs(expected.width - expected.height) && bounds.width > expected.width)) expected = bounds
    }
    const actual = fitImageFontCanvas(images, padding)
    assert.deepEqual(actual, expected)
    assert.doesNotThrow(() => createImageFont(images, {...actual, padding}))
  }
})
