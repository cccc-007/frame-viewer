import assert from 'node:assert/strict'
import {test} from 'node:test'
import {parseAtlas, parseJSONAtlas, parsePlistAtlas, parseSpineAtlas, readPlist, extractionPlan, drawAtlasFrame} from '../src/atlas-format.js'
import {atlasManifest, packRectangles} from '../src/texture-packer-core.js'

test('TexturePacker JSON restores rotated frames and keeps asymmetric trimming', () => {
  const result = parseJSONAtlas({frames:{'hero/run.png':{frame:{x:10,y:20,w:30,h:12},rotated:true,
    spriteSourceSize:{x:7,y:9,w:12,h:30},sourceSize:{w:40,h:50}}},meta:{image:'sheet.png'}})
  const entry = result.frames[0]
  assert.deepEqual([entry.width,entry.height,entry.w,entry.h,entry.rotation],[12,30,30,12,90])
  assert.deepEqual(extractionPlan(entry), {width:40,height:50,x:7,y:9,rotation:90,sx:10,sy:20,sw:30,sh:12,widthTrim:12,heightTrim:30})
  assert.deepEqual([extractionPlan(entry, false).width,extractionPlan(entry,false).height,extractionPlan(entry,false).x],[12,30,0])
})

test('TexturePacker JSON arrays and multipack resolve each texture independently', () => {
  const result = parseJSONAtlas({textures:[
    {image:'a.png',frames:[{filename:'one',frame:{x:0,y:0,w:3,h:5}}]},
    {image:'b.webp',frames:[{filename:'two',frame:{x:1,y:2,w:4,h:6}}]}
  ]})
  assert.deepEqual(result.pages, ['a.png','b.webp'])
  assert.deepEqual(result.frames.map(f=>[f.name,f.sourceWidth,f.sourceHeight]), [['one',3,5],['two',4,6]])
})

const xml = (body, format=3) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>metadata</key><dict><key>format</key><integer>${format}</integer><key>textureFileName</key><string>sheet.png</string></dict>
<key>frames</key><dict><key>hero&amp;friend.png</key><dict>${body}</dict></dict></dict></plist>`

test('Cocos plist 3 uses logical spriteSize for rotated textureRect and center offset', () => {
  const result = parsePlistAtlas(xml(`<key>spriteSize</key><string>{12,30}</string>
    <key>spriteSourceSize</key><string>{40,50}</string><key>spriteOffset</key><string>{-7,1}</string>
    <key>textureRect</key><string>{{10,20},{30,12}}</string><key>textureRotated</key><true/><key>aliases</key><array/>`))
  const entry = result.frames[0]
  assert.equal(entry.name,'hero&friend.png')
  assert.deepEqual([entry.x,entry.y,entry.w,entry.h,entry.offsetX,entry.offsetY,entry.rotation],[10,20,30,12,7,9,90])
})

test('Cocos plist 2 treats frame sizes as unrotated and supports exact sourceColorRect', () => {
  const result = parsePlistAtlas(xml(`<key>frame</key><string>{{10,20},{12,30}}</string><key>rotated</key><true/>
    <key>sourceSize</key><string>{40,50}</string><key>offset</key><string>{-7,1}</string>
    <key>sourceColorRect</key><string>{{7,9},{12,30}}</string>`,2))
  const entry=result.frames[0]
  assert.deepEqual([entry.width,entry.height,entry.w,entry.h,entry.offsetX,entry.offsetY],[12,30,30,12,7,9])
})

test('Cocos plist 0 retains original size and offset', () => {
  const entry = parsePlistAtlas(xml(`<key>x</key><integer>1</integer><key>y</key><integer>2</integer>
    <key>width</key><integer>10</integer><key>height</key><integer>20</integer>
    <key>originalWidth</key><integer>30</integer><key>originalHeight</key><integer>40</integer>
    <key>offsetX</key><integer>2</integer><key>offsetY</key><integer>-1</integer>`,0)).frames[0]
  assert.deepEqual([entry.sourceWidth,entry.sourceHeight,entry.offsetX,entry.offsetY],[30,40,12,11])
})

test('Spine old and new atlas formats invert counterclockwise rotation and bottom offsets', () => {
  const atlas = `sheet.png
size: 64,64
pma: true
hero
  rotate: true
  xy: 10,20
  size: 12,30
  orig: 40,50
  offset: 7,11
  index: 2

second.png
size: 100,100
orb
  bounds: 1,2,10,20
  offsets: 3,4,30,40
  rotate: 270`
  const result = parseSpineAtlas(atlas)
  assert.deepEqual(result.pages,['sheet.png','second.png'])
  const [hero,orb]=result.frames
  assert.deepEqual([hero.w,hero.h,hero.rotation,hero.offsetX,hero.offsetY,hero.index,hero.pma],[30,12,270,7,9,2,true])
  assert.deepEqual([orb.w,orb.h,orb.rotation,orb.offsetX,orb.offsetY,orb.pma],[20,10,90,3,16,false])
})

test('rotation is inverted about the correct corner and rejects out-of-range textures', () => {
  const entry = parseJSONAtlas({frames:{hero:{frame:{x:2,y:3,w:30,h:12},rotated:true}}}).frames[0]
  const calls = []
  const ctx = Object.fromEntries(['save','restore','translate','rotate','drawImage'].map(name=>[name,(...args)=>calls.push([name,...args])]))
  const image={width:64,height:64}
  drawAtlasFrame(ctx,image,entry)
  assert.deepEqual(calls.filter(call=>call[0]==='translate'),[['translate',0,0],['translate',0,30]])
  assert.equal(calls.find(call=>call[0]==='rotate')[1],-Math.PI/2)
  assert.deepEqual(calls.find(call=>call[0]==='drawImage'),['drawImage',image,2,3,30,12,0,0,30,12])
  assert.throws(()=>drawAtlasFrame(ctx,{width:10,height:10},entry),/超出贴图边界/)
})

test('invalid geometry, polygon atlases and malformed plist are reported', () => {
  assert.throws(()=>parseJSONAtlas({frames:{invalid:{frame:{x:0,y:0,w:-1,h:4}}}}),/区域无效/)
  assert.throws(()=>parseJSONAtlas({frames:{polygon:{frame:{x:0,y:0,w:4,h:4},vertices:[]}}}),/多边形/)
  assert.throws(()=>parseJSONAtlas({frames:{oversize:{frame:{x:0,y:0,w:4,h:4},sourceSize:{w:20000,h:20000}}}}),/过大/)
  assert.throws(()=>parseJSONAtlas({frames:{invalid:{frame:{x:0,y:0,w:10,h:10},sourceSize:{w:4,h:4}}}}),/偏移/)
  assert.throws(()=>readPlist('<dict><key>unfinished</key></dict>'),/plist/)
  assert.throws(()=>readPlist('<dict/><string>extra</string>'),/plist/)
  assert.throws(()=>parseAtlas('{"skeleton":{"spine":"4.1"}}','hero.json'),/frames/)
})

test('packer JSON hash, array and Cocos plist exports retain exact trim positions on import', () => {
  const sprites = [
    {name:'ui/button&glow.png',width:13,height:21,sourceWidth:30,sourceHeight:42,trimX:3,trimY:12},
    {name:'hero/idle.png',width:22,height:8,sourceWidth:41,sourceHeight:19,trimX:14,trimY:1},
    {name:'solid.png',width:8,height:9,sourceWidth:8,sourceHeight:9,trimX:0,trimY:0}
  ]
  const packed = packRectangles(sprites,{maxSize:128,padding:2})
  for (const format of ['json','json-array','plist']) {
    const text = atlasManifest(packed,'sprites&effects.png',format)
    const imported = parseAtlas(text,format === 'plist' ? 'sheet.plist' : 'sheet.json')
    assert.deepEqual(imported.pages,['sprites&effects.png'],format)
    for (const expected of packed.frames) {
      const entry = imported.frames.find(frame=>frame.name===expected.name)
      assert.ok(entry,`${format} ${expected.name}`)
      assert.deepEqual([entry.x,entry.y,entry.w,entry.h,entry.offsetX,entry.offsetY,entry.sourceWidth,entry.sourceHeight],
        [expected.x,expected.y,expected.width,expected.height,expected.trimX,expected.trimY,expected.sourceWidth,expected.sourceHeight],format)
    }
  }
})
