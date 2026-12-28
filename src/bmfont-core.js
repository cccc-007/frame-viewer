// AngelCode BMFont text metrics and single-page layout, independent of the DOM.
export function uniqueCharacters(text) {
  return [...new Set([...String(text)].filter(character => {
    const id = character.codePointAt(0)
    return id >= 32 && !(id >= 127 && id <= 159) && id !== 0x2028 && id !== 0x2029
  }))]
}

export function glyphRectangle(metrics, base) {
  const left = Math.floor(-metrics.actualBoundingBoxLeft)
  const top = Math.floor(-metrics.actualBoundingBoxAscent)
  const right = Math.ceil(metrics.actualBoundingBoxRight)
  const bottom = Math.ceil(metrics.actualBoundingBoxDescent)
  return {
    width: Math.max(0, right - left), height: Math.max(0, bottom - top),
    xoffset: left, yoffset: base + top, xadvance: Math.round(metrics.width)
  }
}

export function canvasFontFamily(family) {
  const name = String(family).trim() || 'sans-serif'
  const generic = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|emoji|math|fangsong)$/i
  return generic.test(name) ? name.toLowerCase() : '"' + name.replace(/["\\\r\n\0]/g, '') + '", sans-serif'
}

export function canvasDimensions(size) {
  const { width, height } = typeof size === 'number' ? { width: size, height: size } : size || {}
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192) {
    throw new Error('画布宽高必须是 1 到 8192 之间的整数')
  }
  if (width * height > 67108864) throw new Error('画布总像素不能超过 6400 万')
  return { width, height }
}

export function inferImageCharacter(filename) {
  const basename = String(filename).replaceAll('\\', '/').split('/').at(-1)
  const stem = basename.replace(/\.[^.]*$/, '')
  return [...stem].at(-1) || ''
}

// Find the least occupied area using the same ordered shelves as packGlyphs.
// Only dimensions participate, so missing or repeated character mappings do
// not prevent the import screen from fitting its canvas.
export function fitImageFontCanvas(images, padding = 2) {
  if (!Array.isArray(images) || !images.length) throw new Error('请先添加字形图片')
  if (!Number.isInteger(padding) || padding < 0 || padding > 32) throw new Error('留白必须在 0 到 32 之间')
  const limit = 8192
  let minimumWidth = 0, totalWidth = images.length - 1, pixels = 0
  const rectangles = images.map((image, index) => {
    if (!Number.isInteger(image?.width) || !Number.isInteger(image?.height) || image.width < 1 || image.height < 1) {
      throw new Error(`第 ${index + 1} 张图片的宽高必须是大于零的整数`)
    }
    const width = image.width + padding * 2, height = image.height + padding * 2
    if (width > limit || height > limit) throw new Error('字形与留白超过 8192 像素，请减小图片或留白')
    minimumWidth = Math.max(minimumWidth, width)
    totalWidth += width
    pixels += width * height
    return {width, height, id:String(image.character ?? '').codePointAt(0) ?? index}
  })
  if (pixels > limit * limit) throw new Error('全部字形无法放入 8192 × 8192 的单页画布，请减少图片或留白')
  rectangles.sort((a, b) => b.height - a.height || b.width - a.width || a.id - b.id)

  let best, bestArea = Infinity, bestSkew = Infinity
  const maximumWidth = Math.min(limit, totalWidth)
  for (let width = minimumWidth; width <= maximumWidth; width++) {
    let x = 0, y = 0, rowHeight = 0, usedWidth = 0
    for (const rectangle of rectangles) {
      if (x + rectangle.width > width) {
        x = 0
        y += rowHeight + 1
        rowHeight = 0
      }
      rowHeight = Math.max(rowHeight, rectangle.height)
      if (y + rowHeight > limit) break
      usedWidth = Math.max(usedWidth, x + rectangle.width)
      x += rectangle.width + 1
    }
    const height = y + rowHeight
    if (height > limit) continue
    const area = usedWidth * height, skew = Math.abs(usedWidth - height)
    if (area < bestArea || area === bestArea && (skew < bestSkew || skew === bestSkew && usedWidth > best.width)) {
      best = {width:usedWidth, height}
      bestArea = area
      bestSkew = skew
    }
  }
  if (!best) throw new Error('全部字形无法放入 8192 × 8192 的单页画布，请减少图片或留白')
  return best
}

export function packGlyphs(glyphs, atlasSize, padding = 2) {
  const { width, height } = canvasDimensions(atlasSize)
  if (!Number.isInteger(padding) || padding < 0 || padding > 32) throw new Error('留白必须在 0 到 32 之间')
  const result = glyphs.map(glyph => ({ ...glyph, x: 0, y: 0, page: 0, chnl: 15 }))
  const visible = result.filter(glyph => glyph.width > 0 && glyph.height > 0)
  // Stable, height-sorted shelves leave predictable transparent borders.
  visible.sort((a, b) => b.height - a.height || b.width - a.width || a.id - b.id)
  let x = 0, y = 0, rowHeight = 0
  for (const glyph of visible) {
    glyph.width += padding * 2
    glyph.height += padding * 2
    glyph.xoffset -= padding
    glyph.yoffset -= padding
    if (glyph.width > width || glyph.height > height) throw new Error('字形超过图集尺寸，请增大画布或减小字形')
    if (x + glyph.width > width) {
      x = 0
      y += rowHeight + 1
      rowHeight = 0
    }
    if (y + glyph.height > height) throw new Error('当前图集放不下全部字符，请增大画布、减小字形或减少字符')
    glyph.x = x
    glyph.y = y
    x += glyph.width + 1
    rowHeight = Math.max(rowHeight, glyph.height)
  }
  for (const glyph of result) {
    if (!glyph.width || !glyph.height) {
      glyph.width = 0
      glyph.height = 0
      glyph.xoffset = 0
      glyph.yoffset = 0
    }
  }
  return result
}

export function createImageFont(images, options = {}) {
  if (!Array.isArray(images) || !images.length) throw new Error('请先添加字形图片')
  const { width, height } = canvasDimensions(options)
  const ids = new Set()
  const integer = (value, label) => {
    if (!Number.isSafeInteger(value)) throw new Error(label + '必须是整数')
    return value
  }
  const sources = images.map((image, index) => {
    const character = String(image.character ?? '')
    const id = character.codePointAt(0)
    if ([...character].length !== 1 || id < 32 || id >= 127 && id <= 159 || id >= 0xd800 && id <= 0xdfff || id === 0x2028 || id === 0x2029) {
      throw new Error(`第 ${index + 1} 张图片需要对应一个字符，请检查字符映射`)
    }
    if (ids.has(id)) throw new Error(`字符“${character}”重复，请修改字符映射`)
    ids.add(id)
    const sourceWidth = integer(image.width, `字符“${character}”的图片宽度`)
    const sourceHeight = integer(image.height, `字符“${character}”的图片高度`)
    if (sourceWidth < 1 || sourceHeight < 1) throw new Error(`字符“${character}”的图片尺寸必须大于零`)
    return {
      key: image.key, character, id, width: sourceWidth, height: sourceHeight,
      xoffset: integer(image.xoffset ?? 0, `字符“${character}”的 X 偏移`),
      yoffset: integer(image.yoffset ?? 0, `字符“${character}”的 Y 偏移`),
      xadvance: integer(image.xadvance ?? sourceWidth, `字符“${character}”的前进宽度`)
    }
  })
  const size = Math.max(...sources.map(glyph => glyph.height))
  const lineHeight = integer(options.lineHeight ?? size, '行高')
  const base = integer(options.base ?? lineHeight, '基线')
  if (lineHeight < 1) throw new Error('行高必须大于零')
  if (base < 0) throw new Error('基线不能小于零')
  const padding = options.padding ?? 2
  const glyphs = packGlyphs(sources, { width, height }, padding)
  return {
    face: String(options.face || 'image-font'), size, bold: false, italic: false,
    padding, width, height, base, lineHeight, glyphs
  }
}

const quoted = value => String(value).replace(/["\r\n\0]/g, '')

export function createBMFontText(font, textureName) {
  const { size, face, bold, italic, padding, lineHeight, base, width, height, glyphs } = font
  const lines = [
    `info face="${quoted(face)}" size=${size} bold=${bold ? 1 : 0} italic=${italic ? 1 : 0} charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=${padding},${padding},${padding},${padding} spacing=1,1 outline=0`,
    `common lineHeight=${lineHeight} base=${base} scaleW=${width} scaleH=${height} pages=1 packed=0 alphaChnl=0 redChnl=0 greenChnl=0 blueChnl=0`,
    `page id=0 file="${quoted(textureName)}"`,
    `chars count=${glyphs.length}`
  ]
  for (const glyph of [...glyphs].sort((a, b) => a.id - b.id)) {
    lines.push('char ' + ['id', 'x', 'y', 'width', 'height', 'xoffset', 'yoffset', 'xadvance', 'page', 'chnl']
      .map(key => `${key}=${glyph[key]}`).join(' '))
  }
  lines.push('kernings count=0')
  return lines.join('\r\n') + '\r\n'
}

export function layoutBitmapText(text, font, wrapWidth = 960) {
  const map = new Map(font.glyphs.map(glyph => [glyph.id, glyph]))
  const draws = [], missing = new Set()
  let x = 0, y = 0, minX = 0, minY = 0, maxX = 0, maxY = font.lineHeight
  for (const character of String(text).replaceAll('\r\n', '\n').replaceAll('\r', '\n')) {
    if (character === '\n') {
      x = 0
      y += font.lineHeight
      maxY = Math.max(maxY, y + font.lineHeight)
      continue
    }
    const glyph = map.get(character.codePointAt(0))
    if (!glyph) missing.add(character)
    const advance = glyph?.xadvance ?? Math.round(font.size / 2)
    if (x > 0 && x + advance > wrapWidth) {
      x = 0
      y += font.lineHeight
    }
    if (glyph?.width && glyph.height) {
      const draw = { glyph, x: x + glyph.xoffset, y: y + glyph.yoffset }
      draws.push(draw)
      minX = Math.min(minX, draw.x)
      minY = Math.min(minY, draw.y)
      maxX = Math.max(maxX, draw.x + glyph.width)
      maxY = Math.max(maxY, draw.y + glyph.height)
    }
    x += advance
    maxX = Math.max(maxX, x)
    maxY = Math.max(maxY, y + font.lineHeight)
  }
  return { draws, missing: [...missing], minX, minY, width: maxX - minX, height: maxY - minY }
}
