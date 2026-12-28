// All normalized rectangles use pixels and top-left origins. Rotation records
// how the pixels were stored, clockwise, so extraction applies its inverse.
const values = value => typeof value === 'string' ? (value.match(/-?\d+(?:\.\d+)?/g) || []).map(Number) : []
const bool = value => value === true || value === 'true' || value === 1
const number = (value, fallback = 0) => value == null ? fallback : Number(value)

function frame(data) {
  for (const key of ['x', 'y', 'w', 'h', 'width', 'height', 'sourceWidth', 'sourceHeight', 'offsetX', 'offsetY']) {
    if (!Number.isFinite(data[key]) || !Number.isInteger(data[key])) throw new Error(`精灵 ${data.name} 的 ${key} 应为整数像素`)
  }
  if (data.x < 0 || data.y < 0 || data.w < 1 || data.h < 1 || data.width < 1 || data.height < 1) throw new Error(`精灵 ${data.name} 的区域无效`)
  if (data.sourceWidth < 1 || data.sourceHeight < 1 || data.sourceWidth > 16384 || data.sourceHeight > 16384 || data.sourceWidth * data.sourceHeight > 67108864) {
    throw new Error(`精灵 ${data.name} 的原始画布过大或尺寸无效`)
  }
  if (data.offsetX < 0 || data.offsetY < 0 || data.offsetX + data.width > data.sourceWidth || data.offsetY + data.height > data.sourceHeight) {
    throw new Error(`精灵 ${data.name} 的裁剪偏移超出原始画布`)
  }
  return data
}

export function parseJSONAtlas(data) {
  const textures = data.textures || [data]
  const frames = []
  for (const texture of textures) {
    if (!texture.frames || typeof texture.frames !== 'object') throw new Error('JSON 中没有 frames，请选择 TexturePacker JSON 图集')
    const page = String(texture.meta?.image || texture.image || '')
    const entries = Array.isArray(texture.frames) ? texture.frames.map((entry, i) => [entry.filename || entry.name || String(i), entry]) : Object.entries(texture.frames)
    for (const [name, entry] of entries) {
      if (entry.vertices || entry.triangles) throw new Error('暂不支持多边形网格图集，请导出矩形精灵图集')
      const rect = entry.frame || entry
      const rotated = bool(entry.rotated)
      const w = number(rect.w ?? rect.width), h = number(rect.h ?? rect.height)
      const width = rotated ? h : w, height = rotated ? w : h
      const source = entry.sourceSize || {}, trim = entry.spriteSourceSize || {}
      frames.push(frame({name, page, x:number(rect.x), y:number(rect.y), w, h, width, height,
        sourceWidth:number(source.w ?? source.width, width), sourceHeight:number(source.h ?? source.height, height),
        offsetX:number(trim.x), offsetY:number(trim.y), rotation:rotated ? 90 : 0}))
    }
  }
  return finish('TexturePacker JSON', frames)
}

function decodeXML(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity[0] === '#') return String.fromCodePoint(parseInt(entity.slice(entity[1].toLowerCase() === 'x' ? 2 : 1), entity[1].toLowerCase() === 'x' ? 16 : 10))
    return {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'"}[entity.toLowerCase()]
  })
}

// The XML property-list types used by sprite sheets, with no network or DTD
// expansion. Keeping this parser independent of DOM makes it testable in Node.
export function readPlist(xml) {
  const clean = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, '').replace(/<\/?plist\b[^>]*>/g, '').trim()
  const tokens = clean.match(/<[^>]*>|[^<]+/g) || []
  let index = 0
  const whitespace = () => { while (tokens[index]?.trim() === '') ++index }
  function read() {
    whitespace()
    const opening = tokens[index++]
    const match = opening?.match(/^<(dict|array|key|string|integer|real|true|false)\s*(\/?)>$/)
    if (!match) throw new Error('无法读取 XML plist，请选择文本格式的 Cocos 图集')
    const [, tag, empty] = match
    if (empty) {
      if (tag === 'true' || tag === 'false') return tag === 'true'
      return tag === 'dict' ? Object.create(null) : tag === 'array' ? [] : ''
    }
    if (tag === 'dict' || tag === 'array') {
      const result = tag === 'dict' ? Object.create(null) : []
      while (true) {
        whitespace()
        if (tokens[index] === `</${tag}>`) { ++index; return result }
        if (index >= tokens.length) throw new Error('plist 结构不完整')
        if (tag === 'dict') {
          if (!/^<key\s*(?:\/)?>$/.test(tokens[index])) throw new Error('plist 字典缺少 key')
          const key = read()
          result[key] = read()
        } else result.push(read())
      }
    }
    let text = ''
    while (index < tokens.length && tokens[index] !== `</${tag}>`) {
      if (tokens[index].startsWith('<')) throw new Error('plist 字符串格式无效')
      text += tokens[index++]
    }
    if (tokens[index++] !== `</${tag}>`) throw new Error('plist 结构不完整')
    if (tag === 'true' || tag === 'false') return tag === 'true'
    if (tag === 'integer' || tag === 'real') return Number(text)
    return decodeXML(text)
  }
  const result = read()
  whitespace()
  if (index !== tokens.length) throw new Error('plist 结构无效')
  return result
}

export function parsePlistAtlas(text) {
  const data = readPlist(text), metadata = data.metadata || {}, frames = []
  if (!data.frames || typeof data.frames !== 'object') throw new Error('plist 中没有 frames 图集数据')
  const format = Number(metadata.format || 0)
  if (![0,1,2,3].includes(format)) throw new Error(`暂不支持 plist 格式 ${format}`)
  for (const [name, entry] of Object.entries(data.frames)) {
    const rect = format === 0 ? [entry.x, entry.y, entry.width, entry.height].map(Number) : values(entry.textureRect || entry.frame)
    const rotated = bool(entry.textureRotated ?? entry.rotated)
    const sprite = values(entry.spriteSize)
    // Cocos formats 1/2 store logical (unrotated) sizes in frame. Format 3
    // includes spriteSize and stores the physical bounds in textureRect.
    const width = sprite[0] ?? rect[2], height = sprite[1] ?? rect[3]
    const source = format === 0 ? [Math.abs(entry.originalWidth || width), Math.abs(entry.originalHeight || height)] : values(entry.spriteSourceSize || entry.sourceSize)
    const offset = format === 0 ? [number(entry.offsetX), number(entry.offsetY)] : values(entry.spriteOffset || entry.offset)
    const sourceWidth = source[0] ?? width, sourceHeight = source[1] ?? height
    const sourceRect = values(entry.sourceColorRect)
    frames.push(frame({name, page:String(metadata.realTextureFileName || metadata.textureFileName || ''),
      x:rect[0], y:rect[1], w:rotated ? height : width, h:rotated ? width : height, width, height, sourceWidth, sourceHeight,
      offsetX:sourceRect[0] ?? Math.round((sourceWidth - width) / 2 + (offset[0] || 0)),
      offsetY:sourceRect[1] ?? Math.round((sourceHeight - height) / 2 - (offset[1] || 0)), rotation:rotated ? 90 : 0}))
  }
  return finish(`Cocos plist ${format}`, frames)
}

export function parseSpineAtlas(text) {
  const frames = []
  let page = '', region, pageStart = true, pma = false
  function complete() {
    if (!region) return
    const bounds = region.bounds || [...(region.xy || []), ...(region.size || [])]
    const [x,y,width,height] = bounds
    const angle = region.rotate === 'true' ? 90 : region.rotate === 'false' || region.rotate == null ? 0 : Number(region.rotate)
    if (![0,90,180,270,360].includes(angle)) throw new Error('仅支持以 90° 为单位旋转的 Spine 图集')
    const offsets = region.offsets || [...(region.offset || [0,0]), ...(region.orig || [width,height])]
    const [offsetX, bottom, sourceWidth, sourceHeight] = offsets
    frames.push(frame({name:region.name, index:region.index?.[0] ?? -1, page, x,y,width,height,
      w:angle % 180 ? height : width, h:angle % 180 ? width : height,
      sourceWidth, sourceHeight, offsetX, offsetY:sourceHeight - height - bottom, rotation:(360 - angle) % 360,
      pma}))
    region = undefined
  }
  for (const original of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = original.trim()
    if (!line) { complete(); pageStart = true; continue }
    const property = line.match(/^([\w]+)\s*:\s*(.*)$/)
    if (property) {
      if (region) {
        const [, key, value] = property
        region[key] = key === 'rotate' ? value : values(value)
      } else if (property[1] === 'pma') pma = property[2] === 'true'
      continue
    }
    complete()
    if (pageStart) { page = line; pageStart = false; pma = false }
    else region = {name:line}
  }
  complete()
  return finish('Spine Atlas', frames)
}

function finish(format, frames) {
  if (!frames.length) throw new Error('图集中没有可用的精灵')
  if (frames.length > 50000) throw new Error('图集超过 50000 个精灵，请分批导入')
  return {format, frames, pages:[...new Set(frames.map(entry => entry.page))]}
}

export function parseAtlas(text, filename = '') {
  const clean = text.replace(/^\uFEFF/, '').trim()
  if (/\.plist$/i.test(filename) || clean.startsWith('<')) return parsePlistAtlas(clean)
  if (/\.json$/i.test(filename) || clean.startsWith('{')) return parseJSONAtlas(JSON.parse(clean))
  return parseSpineAtlas(clean)
}

export function extractionPlan(frame, restore = true) {
  return {width:restore ? frame.sourceWidth : frame.width, height:restore ? frame.sourceHeight : frame.height,
    x:restore ? frame.offsetX : 0, y:restore ? frame.offsetY : 0,
    rotation:frame.rotation, sx:frame.x, sy:frame.y, sw:frame.w, sh:frame.h, widthTrim:frame.width, heightTrim:frame.height}
}

export function drawAtlasFrame(ctx, image, entry, restore = true) {
  const plan = extractionPlan(entry, restore)
  const iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height
  if (plan.sx + plan.sw > iw || plan.sy + plan.sh > ih) throw new Error(`精灵 ${entry.name} 超出贴图边界，请检查贴图是否匹配`)
  ctx.save()
  ctx.translate(plan.x, plan.y)
  const rotation = (plan.rotation % 360 + 360) % 360
  if (rotation === 90) ctx.translate(0, plan.heightTrim)
  else if (rotation === 180) ctx.translate(plan.widthTrim, plan.heightTrim)
  else if (rotation === 270) ctx.translate(plan.widthTrim, 0)
  ctx.rotate(-rotation * Math.PI / 180)
  ctx.drawImage(image, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, plan.sw, plan.sh)
  ctx.restore()
}
