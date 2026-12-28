function place(rectangles, width, height, padding) {
  let free = [{x:0,y:0,w:width,h:height}]
  const packed = []
  for (const rect of rectangles) {
    const w = rect.width + padding * 2, h = rect.height + padding * 2
    let best, score = Infinity, secondary = Infinity
    for (const space of free) {
      if (w > space.w || h > space.h) continue
      const a = Math.min(space.w - w, space.h - h), b = Math.max(space.w - w, space.h - h)
      if (a < score || a === score && b < secondary) { best = space; score = a; secondary = b }
    }
    if (!best) return null
    const used = {x:best.x,y:best.y,w,h}
    packed.push({...rect,x:used.x + padding,y:used.y + padding})
    const next = []
    for (const space of free) {
      if (used.x >= space.x + space.w || used.x + w <= space.x || used.y >= space.y + space.h || used.y + h <= space.y) { next.push(space); continue }
      if (used.x > space.x) next.push({...space,w:used.x-space.x})
      if (used.x + w < space.x + space.w) next.push({...space,x:used.x+w,w:space.x+space.w-used.x-w})
      if (used.y > space.y) next.push({...space,h:used.y-space.y})
      if (used.y + h < space.y + space.h) next.push({...space,y:used.y+h,h:space.y+space.h-used.y-h})
    }
    free = next.filter((a,i) => !next.some((b,j) => i !== j &&
      a.x >= b.x && a.y >= b.y && a.x+a.w <= b.x+b.w && a.y+a.h <= b.y+b.h &&
      (a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h || j < i)))
  }
  return packed
}

export function packRectangles(input, {maxSize=2048,padding=2,powerOfTwo=true}={}) {
  if (!Number.isInteger(maxSize) || maxSize < 16 || maxSize > 8192 || !Number.isInteger(padding) || padding < 0 || padding > 32) throw new Error('图集尺寸或间距无效。')
  if (!input.length) throw new Error('请先添加图片。')
  if (input.some(r => !Number.isInteger(r.width) || !Number.isInteger(r.height) || r.width < 1 || r.height < 1)) throw new Error('图片尺寸无效。')
  const sorted = [...input].sort((a,b) => Math.max(b.width,b.height)-Math.max(a.width,a.height) || b.width*b.height-a.width*a.height)
  const area = sorted.reduce((n,r) => n+(r.width+2*padding)*(r.height+2*padding),0)
  const sizes = []
  for (let size = 16; size <= maxSize; size *= 2) sizes.push(size)
  if (!powerOfTwo && !sizes.includes(maxSize)) sizes.push(maxSize)
  const choices = []
  for (const w of sizes) for (const h of sizes) if (w*h >= area) choices.push({w,h})
  choices.sort((a,b) => a.w*a.h-b.w*b.h || Math.abs(a.w-a.h)-Math.abs(b.w-b.h) || a.w-b.w)
  for (const {w,h} of choices) {
    const frames = place(sorted,w,h,padding)
    if (frames) return {
      width:powerOfTwo ? w : Math.max(...frames.map(r => r.x+r.width+padding)),
      height:powerOfTwo ? h : Math.max(...frames.map(r => r.y+r.height+padding)), frames
    }
  }
  throw new Error(`图片无法放入 ${maxSize} × ${maxSize} 的单页图集，请增大尺寸或减少图片。`)
}

export function alphaBounds(data, width, height) {
  let left=width,top=height,right=-1,bottom=-1
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) if (data[(y*width+x)*4+3]) {
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)
  }
  return right < 0 ? {x:0,y:0,width:1,height:1} : {x:left,y:top,width:right-left+1,height:bottom-top+1}
}

const xml = value => String(value).replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]))
export function atlasManifest(atlas, imageName, format='json') {
  const frameData = r => ({frame:{x:r.x,y:r.y,w:r.width,h:r.height},rotated:false,
    trimmed:r.width!==r.sourceWidth || r.height!==r.sourceHeight,
    spriteSourceSize:{x:r.trimX || 0,y:r.trimY || 0,w:r.width,h:r.height},
    sourceSize:{w:r.sourceWidth,h:r.sourceHeight}})
  if (format === 'plist') {
    const frames = atlas.frames.map(r => `<key>${xml(r.name)}</key><dict>
<key>spriteOffset</key><string>{${(r.trimX||0)+r.width/2-r.sourceWidth/2},${r.sourceHeight/2-(r.trimY||0)-r.height/2}}</string>
<key>spriteSize</key><string>{${r.width},${r.height}}</string>
<key>spriteSourceSize</key><string>{${r.sourceWidth},${r.sourceHeight}}</string>
<key>textureRect</key><string>{{${r.x},${r.y}},{${r.width},${r.height}}}</string>
<key>textureRotated</key><false/>
</dict>`).join('\n')
    return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict><key>frames</key><dict>${frames}</dict><key>metadata</key><dict><key>format</key><integer>3</integer><key>textureFileName</key><string>${xml(imageName)}</string><key>realTextureFileName</key><string>${xml(imageName)}</string><key>size</key><string>{${atlas.width},${atlas.height}}</string></dict></dict></plist>`
  }
  if (!['json','json-array'].includes(format)) throw new Error('不支持的图集格式。')
  const frames = format === 'json-array' ? atlas.frames.map(r => ({filename:r.name,...frameData(r)}))
    : Object.fromEntries(atlas.frames.map(r => [r.name,frameData(r)]))
  return JSON.stringify({frames,meta:{app:'StarKit',version:'1.0',image:imageName,format:'RGBA8888',size:{w:atlas.width,h:atlas.height},scale:'1'}},null,2)
}
