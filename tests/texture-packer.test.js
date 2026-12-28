import test from 'node:test'
import assert from 'node:assert/strict'
import { packRectangles, alphaBounds, atlasManifest } from '../src/texture-packer-core.js'
import { crc32, zipBlob } from '../src/tool-utils.js'

test('packing preserves every sprite and padding without overlap', () => {
  let seed=19
  const next=()=>{seed=(seed*16807)%2147483647;return seed}
  const input=Array.from({length:60},(_,i)=>({name:`${i}.png`,width:8+next()%95,height:8+next()%95}))
  const atlas=packRectangles(input,{maxSize:1024,padding:3})
  assert.equal(atlas.frames.length,input.length)
  assert.equal(new Set(atlas.frames.map(f=>f.name)).size,input.length)
  assert.equal(atlas.width & (atlas.width-1),0)
  assert.equal(atlas.height & (atlas.height-1),0)
  for (const a of atlas.frames) {
    assert.ok(a.x>=3 && a.y>=3 && a.x+a.width+3<=atlas.width && a.y+a.height+3<=atlas.height)
    for (const b of atlas.frames) if(a!==b) assert.ok(
      a.x+a.width+6<=b.x || b.x+b.width+6<=a.x || a.y+a.height+6<=b.y || b.y+b.height+6<=a.y,
      `${a.name} overlaps ${b.name}`)
  }
  assert.deepEqual(packRectangles(input,{maxSize:1024,padding:3}),atlas)
})

test('tight output, transparent bounds, and overflow are handled',()=>{
  assert.deepEqual(packRectangles([{width:17,height:29}],{padding:2,maxSize:128,powerOfTwo:false}),{width:21,height:33,frames:[{width:17,height:29,x:2,y:2}]})
  assert.throws(()=>packRectangles([{width:128,height:1}],{padding:1,maxSize:128}),/无法放入/)
  assert.throws(()=>packRectangles([]),/添加/)
  const pixels=new Uint8Array(6*5*4)
  pixels[(1*6+2)*4+3]=255;pixels[(3*6+4)*4+3]=1
  assert.deepEqual(alphaBounds(pixels,6,5),{x:2,y:1,width:3,height:3})
  assert.deepEqual(alphaBounds(new Uint8Array(16),2,2),{x:0,y:0,width:1,height:1})
})

test('JSON and plist exports retain trim offset and source dimensions',()=>{
  const atlas={width:128,height:64,frames:[{name:'icon<&>.png',x:4,y:5,width:20,height:10,trimX:7,trimY:8,sourceWidth:40,sourceHeight:30}]}
  const hash=JSON.parse(atlasManifest(atlas,'sheet.png'))
  assert.deepEqual(hash.frames['icon<&>.png'].spriteSourceSize,{x:7,y:8,w:20,h:10})
  assert.deepEqual(hash.frames['icon<&>.png'].sourceSize,{w:40,h:30})
  assert.equal(hash.frames['icon<&>.png'].trimmed,true)
  assert.equal(hash.meta.image,'sheet.png')
  const array=JSON.parse(atlasManifest(atlas,'sheet.png','json-array'))
  assert.equal(array.frames[0].filename,'icon<&>.png')
  const plist=atlasManifest(atlas,'sheet.png','plist')
  assert.match(plist,/icon&lt;&amp;&gt;\.png/)
  assert.match(plist,/<key>spriteOffset<\/key><string>\{-3,2\}<\/string>/)
  assert.match(plist,/<key>textureRect<\/key><string>\{\{4,5\},\{20,10\}\}<\/string>/)
})

test('browser ZIP export writes UTF-8 entries, checksums and correct directory offsets',async()=>{
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926)
  const bytes=new Uint8Array(await (await zipBlob([{name:'精灵.png',data:new Uint8Array([1,2,3])},{name:'sheet.json',data:'{}'}])).arrayBuffer())
  const v=new DataView(bytes.buffer)
  assert.equal(v.getUint32(0,true),0x04034b50)
  assert.equal(v.getUint16(6,true),0x0800)
  const end=bytes.length-22
  assert.equal(v.getUint32(end,true),0x06054b50)
  assert.equal(v.getUint16(end+10,true),2)
  const directory=v.getUint32(end+16,true)
  assert.equal(v.getUint32(directory,true),0x02014b50)
  assert.equal(v.getUint32(directory+42,true),0)
  assert.equal(v.getUint32(directory+16,true),crc32(new Uint8Array([1,2,3])))
  assert.match(new TextDecoder().decode(bytes),/精灵.png/)
  await assert.rejects(zipBlob([{name:'a',data:''},{name:'a',data:''}]),/重复/)
})
