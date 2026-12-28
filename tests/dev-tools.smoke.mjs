import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { testTween } from './tween.smoke.mjs'
import { testBMFontImages } from './bmfont-images.smoke.mjs'
import { readZipEntries as zipEntries, readZipRecords } from './zip-reader.js'

const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(existsSync)
const server = spawn(process.execPath, ['server.mjs','--port','19768'], {stdio:['ignore','pipe','inherit'],windowsHide:true})
let browser
try {
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Developer tools test server unavailable')})])
  browser=await chromium.launch({executablePath,headless:true,args:['--no-proxy-server']})
  const page=await browser.newPage({viewport:{width:1440,height:1000}})
  page.setDefaultTimeout(12000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.stack || error.message))
  const get=id=>page.locator('#'+id)
  async function route(id) {
    await page.evaluate(id=>{location.hash=id},id)
    await page.waitForSelector('#tab-'+id+'[aria-current=page]')
  }
  async function download(button) {
    const [result]=await Promise.all([page.waitForEvent('download'),button.click()])
    return {name:result.suggestedFilename(),buffer:await fs.readFile(await result.path())}
  }
  await page.goto('http://127.0.0.1:19768/')
  assert.equal(await page.locator('#toolGrid>a').count(),7)

  // Pack two asymmetric, trimmed sprites and use every exported descriptor to split them again.
  await get('launch-texturepacker').click()
  const pixels=Buffer.alloc(12*10*4)
  for(let y=2;y<8;y++)for(let x=3;x<10;x++) {
    const i=(y*12+x)*4;pixels[i]=x<7?255:0;pixels[i+1]=y<5?0:255;pixels[i+2]=x>=7?255:0;pixels[i+3]=255
  }
  const original=await sharp(pixels,{raw:{width:12,height:10,channels:4}}).png().toBuffer()
  const second=await sharp({create:{width:9,height:13,channels:4,background:'#27aaff'}}).png().toBuffer()
  await get('packFiles').setInputFiles([{name:'角色.png',mimeType:'image/png',buffer:original},{name:'extra.png',mimeType:'image/png',buffer:second}])
  await page.waitForFunction(()=>document.getElementById('packCount').textContent==='2')
  await get('packName').fill('roundtrip')
  await get('packBuild').click()
  await get('packZip').waitFor({state:'visible'})
  const packed=zipEntries((await download(get('packZip'))).buffer)
  assert.equal(packed.size,2)
  const texture=packed.get('roundtrip.png')
  const metadata=JSON.parse(packed.get('roundtrip.json'))
  assert.deepEqual(metadata.frames['角色.png'].spriteSourceSize,{x:3,y:2,w:7,h:6})
  for(const format of ['json','json-array','plist']) {
    await route('texturepacker')
    await get('packFormat').selectOption(format)
    const descriptor=await download(get('packData'))
    await route('atlas')
    await get('atlasClear').click()
    await get('atlasFiles').setInputFiles([{name:'roundtrip.png',mimeType:'image/png',buffer:texture},{name:descriptor.name,mimeType:'text/plain',buffer:descriptor.buffer}])
    await get('atlasList').locator('button').filter({hasText:'角色.png'}).click()
    const extracted=await download(get('atlasSave'))
    assert.deepEqual(await sharp(extracted.buffer).ensureAlpha().raw().toBuffer(),pixels,format+' restores source pixels and offsets')
    await get('atlasRestore').uncheck()
    const trimmed=await sharp((await download(get('atlasSave'))).buffer).metadata()
    assert.deepEqual([trimmed.width,trimmed.height],[7,6])
    await get('atlasRestore').check()
  }
  await get('atlasSearch').fill('角色')
  const sprites=zipEntries((await download(get('atlasZip'))).buffer)
  assert.deepEqual([...sprites.keys()],['角色.png'])
  await get('atlasSheetView').click()
  await page.waitForFunction(()=>document.getElementById('atlasCanvas').width>12)
  console.log('PASS atlas packing, JSON hash/array + Cocos plist pixel round trips, trim, Unicode ZIP and search')

  // An asymmetrical rotated sprite catches rotation direction and dimension swaps.
  const rotated=await sharp(pixels,{raw:{width:12,height:10,channels:4}}).extract({left:3,top:2,width:7,height:6}).rotate(90).png().toBuffer()
  const rotationData={frames:{'rotated.png':{frame:{x:0,y:0,w:6,h:7},rotated:true,trimmed:true,sourceSize:{w:12,h:10},spriteSourceSize:{x:3,y:2,w:7,h:6}}},meta:{image:'rotated-sheet.png'}}
  await get('atlasClear').click()
  await get('atlasFiles').setInputFiles([{name:'rotated-sheet.png',mimeType:'image/png',buffer:rotated},{name:'rotated.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(rotationData))}])
  await page.waitForFunction(()=>document.getElementById('atlasName').textContent==='rotated.png')
  assert.deepEqual(await sharp((await download(get('atlasSave'))).buffer).ensureAlpha().raw().toBuffer(),pixels)
  console.log('PASS rotated atlas extraction preserves asymmetric sprite pixels')

  await route('tween')
  await testTween(page)
  await get('tweenDuration').fill('1')
  await get('tweenLoop').check()
  await page.locator('[data-tween-preset="6"]').click()
  await get('tweenSeek').evaluate(el=>{el.value=700;el.dispatchEvent(new Event('input',{bubbles:true}))})
  assert.ok(parseFloat(await get('tweenOutputValue').textContent())>100)
  await get('tweenMode').selectOption('fade')
  assert.match(await get('tweenCode').textContent(),/UIOpacity/)
  await get('tweenCssTab').click()
  assert.match(await get('tweenCode').textContent(),/cubic-bezier\(0.175, 0.885, 0.32, 1.275\)/)
  assert.match((await download(get('tweenDownload'))).buffer.toString(),/@keyframes/)
  await get('tweenPlay').click()
  await page.waitForFunction(()=>document.getElementById('tweenPlay').textContent.includes('暂停'))
  await route('texturepacker')
  assert.equal(await get('packCount').textContent(),'2')
  await route('tween')
  assert.match(await get('tweenPlay').textContent(),/播放/)
  assert.equal(await get('tweenMode').inputValue(),'fade')
  console.log('PASS Tween overshoot, property preview, CSS/Cocos export and unmount playback cleanup')

  await route('bmfont')
  await page.waitForSelector('#bmExport:enabled')
  await get('bmChars').fill(' AAgj游戏😀')
  await get('bmFamily').fill('Arial')
  await get('bmSize').fill('40')
  await get('bmAtlasSize').selectOption('256')
  await get('bmGenerate').click()
  await page.waitForSelector('#bmExport:enabled')
  await get('bmName').fill('test-font')
  const fontArchive=(await download(get('bmExport'))).buffer
  const fontRecords=readZipRecords(fontArchive)
  const compressedFont=fontRecords.find(record=>record.name==='test-font.fnt')
  assert.equal(compressedFont.method,8,'Browser BMFont ZIP compresses the FNT descriptor with DEFLATE')
  assert.ok(compressedFont.compressedSize<compressedFont.uncompressedSize)
  const fontZip=zipEntries(fontArchive)
  const fnt=fontZip.get('test-font.fnt').toString()
  assert.match(fnt,/page id=0 file="test-font.png"/)
  assert.match(fnt,/chars count=7/)
  assert.match(fnt,/char id=128512 /)
  assert.match(fnt,/char id=32 .*width=0 height=0 .*xadvance=[1-9]/)
  const fontImage=await sharp(fontZip.get('test-font.png')).metadata()
  assert.deepEqual([fontImage.width,fontImage.height,fontImage.hasAlpha],[256,256,true])
  const raw=await sharp(fontZip.get('test-font.png')).ensureAlpha().raw().toBuffer()
  assert.ok(raw.some((v,i)=>i%4===3&&v>0))
  await get('bmSample').fill('Ag游戏😀')
  const visible=await get('bmTextPreview').evaluate(c=>Array.from(c.getContext('2d').getImageData(0,0,c.width,c.height).data).some((v,i)=>i%4===3&&v>0))
  assert.ok(visible)
  const localFont='C:/Windows/Fonts/arial.ttf'
  if(existsSync(localFont)) {
    await get('bmFontFile').setInputFiles(localFont)
    await page.waitForFunction(()=>document.getElementById('bmFontSource').textContent.includes('已导入'))
    await get('bmGenerate').click()
    await page.waitForSelector('#bmExport:enabled')
    assert.match((await download(get('bmFnt'))).buffer.toString(),/info face="arial"/i)
  }
  await route('home')
  await route('bmfont')
  assert.equal(await get('bmSize').inputValue(),'40')
  assert.ok(await get('bmExport').isEnabled())
  console.log('PASS BMFont glyph generation, Unicode FNT metrics, PNG/ZIP export, rendered text and state retention')
  await testBMFontImages(page)

  await fs.mkdir('.data',{recursive:true})
  for(const id of ['atlas','tween','texturepacker','bmfont']) {
    await route(id)
    await page.screenshot({path:'.data/'+id+'-desktop.png',fullPage:true})
  }
  await page.setViewportSize({width:390,height:844})
  for(const id of ['home','atlas','tween','texturepacker','bmfont']) {
    await route(id)
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),id+' mobile page overflows')
    if(id!=='home')assert.ok(await page.evaluate(()=>{const p=document.getElementById('toolPage');return p.scrollWidth<=p.clientWidth+1}),id+' mobile content overflows')
    await page.screenshot({path:'.data/'+id+'-mobile.png',fullPage:true})
  }
  await page.keyboard.press('Alt+6')
  await page.waitForSelector('#tab-texturepacker[aria-current=page]')
  await page.reload()
  await get('packAdd').waitFor()
  assert.deepEqual(errors,[])
  console.log('PASS responsive pages, tool keyboard navigation, direct links and no browser exceptions')
} finally {
  await browser?.close()
  server.kill()
}
