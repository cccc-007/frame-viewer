// Launch with node tests/viewer.smoke.mjs [running viewer URL].
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { testVideo } from './video.smoke.mjs'
import { testCompare } from './compare.smoke.mjs'
import { testTabs } from './tabs.smoke.mjs'

const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(existsSync)
const target = process.argv[2] || 'http://127.0.0.1:18765/'
const browser = await chromium.launch({executablePath, headless:true,args:['--enable-unsafe-swiftshader','--no-proxy-server']})
let server
try {
  if (!process.argv[2]) {
    server = spawn(process.execPath,['server.mjs','--port','18765'],{stdio:['ignore','pipe','inherit']})
    await Promise.race([once(server.stdout,'data'), once(server,'exit').then(()=>{throw Error('Server unavailable')})])
  }
  const errors = [], requests = []
  const page = await browser.newPage({ viewport:{width:1440, height:900} })
  page.setDefaultTimeout(6500)
  page.on('pageerror',e=>errors.push(e.message))
  page.on('request',r => {
    if (!r.url().startsWith('blob:') && !r.url().startsWith('data:')) requests.push([r.method(),r.url()])
  })
  const get = id=>page.locator('#'+id)
  const read = id=>get(id).textContent()
  async function range(id,value) {
    await get(id).evaluate((el,value)=>{el.value=value;el.dispatchEvent(new Event('input'))},value)
  }
  await page.goto(target)
  await get('home').waitFor()
  assert.ok(await get('workspace').isHidden())
  await get('launch-animation').click()
  await page.waitForSelector('#state.playing')
  console.log('Connected to',target,'secure context',await page.evaluate(()=>isSecureContext))
  assert.equal(await read('total'),'60')
  assert.equal(await read('duration'),'00:03.00')
  await get('play').click()
  const paused = await read('time')
  await page.waitForTimeout(120)
  assert.equal(await read('time'), paused)
  await range('seek',1.25)
  assert.equal(await read('frame'),'26')
  const pixels = () => get('canvas').evaluate(canvas=>canvas.toDataURL())
  const first = await pixels()
  await get('next').click()
  assert.equal(await read('frame'),'27')
  assert.ok((await pixels()) !== first)
  await page.keyboard.press('ArrowLeft')
  assert.equal(await read('frame'),'26')
  assert.ok((await pixels()) === first)
  await get('repeat').click()
  assert.ok(!await get('loop').isChecked())
  await range('seek',2.92)
  await get('play').click()
  await page.waitForFunction(()=>document.getElementById('state').textContent==='已结束')
  assert.equal(await read('time'),'00:03.00')
  await get('play').click()
  await page.waitForSelector('#state.playing')
  await get('play').click()
  await page.locator('[data-speed="2"]').click()
  assert.equal(await get('speed').inputValue(),'2')
  await get('speedReset').click()
  await page.keyboard.press('Space')
  assert.equal(await read('state'),'播放中')
  await page.keyboard.press('Space')
  assert.equal(await read('state'),'已暂停')
  await range('opacity',30)
  await get('opacityReset').click()
  assert.equal(await get('opacity').inputValue(),'100')
  await range('zoom',170)
  assert.equal(await get('zoom').inputValue(),'170')
  await get('fit').click()
  assert.equal(await get('zoom').inputValue(),'100')
  await page.locator('button[data-bg="#ffffff"]').click()
  assert.equal(await get('stage').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)')
  await get('axis').click()
  assert.ok(await get('guides').isVisible())
  await get('fullscreen').click()
  await page.waitForFunction(()=>document.fullscreenElement||document.querySelector('main.expanded'))
  await get('fullscreen').click()
  await get('keyboard').click()
  assert.ok(await get('help').isVisible())
  await get('closeHelp').click()

  await get('files').setInputFiles('public/fox.webp')
  await page.waitForFunction(()=>document.querySelector('.filename')?.textContent==='fox.webp'&&document.querySelector('#state.playing'))
  assert.equal(await read('count'),'1')
  await page.evaluate(async () => {
    const blob = await (await fetch('fox.webp')).blob()
    const transfer = new DataTransfer()
    transfer.items.add(new File([blob], '拖放文件.webp', {type:'image/webp'}))
    document.dispatchEvent(new DragEvent('drop',{dataTransfer:transfer}))
  })
  await page.waitForFunction(()=>document.querySelector('.selected .filename')?.textContent==='拖放文件.webp'&&document.querySelector('#state.playing'))
  assert.equal(await read('count'),'2')
  const texture = Buffer.from(await page.evaluate(()=>{
    const c = document.createElement('canvas')
    c.width=c.height=16
    const ctx = c.getContext('2d')
    ctx.fillStyle='rgba(100,40,20,0.5)'
    ctx.fillRect(0,0,16,16)
    return c.toDataURL('image/webp').split(',')[1]
  }),'base64')
  const staticFile = {name:'test.webp',mimeType:'image/webp',buffer:texture}
  await get('files').setInputFiles(staticFile)
  await page.waitForFunction(()=>document.getElementById('state').textContent==='静态')
  assert.equal(await read('size'),'16 × 16')
  assert.ok(await get('play').isDisabled())
  await get('clear').click()
  assert.ok(await get('empty').isVisible())
  await get('files').setInputFiles({...staticFile,buffer: Buffer.from('broken')})
  await get('error').waitFor()
  assert.match(await read('error'),/WebP/)
  await get('clear').click()
  await get('tab-video').click()
  await page.waitForSelector('#tab-video[aria-current=page]')
  await get('empty').waitFor()
  assert.ok(await get('loop').isChecked())
  await get('repeat').click()
  await testVideo(page)
  await testCompare(page)
  await get('tab-animation').click()
  await page.waitForSelector('#tab-animation[aria-current=page]')
  await get('empty').waitFor()

  const atlas = 'test.png\nsize: 16,16\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nbox\n rotate: false\n xy: 0,0\n size: 16,16\n orig: 16,16\n offset: 0,0\n index: -1\n'
  const skeleton = {
    skeleton:{spine:'3.8.99'}, bones:[{name:'root'}],
    slots:[{name:'slot',bone:'root',attachment:'box'}],
    skins:[{name:'default',attachments:{slot:{box:{width:16,height:16}}}}],
    events:{start:{},hit:{},sound:{},end:{}},
    animations:{
      move:{bones:{root:{translate:[{time:0},{time:1,x:60}]}}},
      still:{},
      '角色/攻击_01':{events:[
        {time:0,name:'start'}, {time:0.5,name:'hit'}, {time:0.5,name:'sound'}, {time:1,name:'end'}
      ]}
    }
  }
  async function loadSpine(name, atlasText) {
    await get('files').setInputFiles([
      {name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(skeleton))},
      {name:name+'.atlas',mimeType:'text/plain',buffer:Buffer.from(atlasText)},staticFile])
    await page.waitForSelector('#spineSettings:not([hidden])')
  }
  await loadSpine('fox', atlas)
  assert.equal(await read('count'),'1')
  assert.equal(await read('fps'),'Spine 3.8.99')
  await range('seek',0.5)
  const centerPixel = () => get('canvas').evaluate(canvas =>
    Array.from(canvas.getContext('2d').getImageData(canvas.width/2,canvas.height/2,1,1).data))
  assert.ok(!await get('pma').isChecked())
  const straight = await centerPixel()
  assert.ok(Math.abs(straight[3]-128) <= 2, JSON.stringify(straight))
  await get('pma').check()
  const premultiplied = await centerPixel()
  assert.ok(Math.abs(premultiplied[0]-straight[0]*2) <= 4, JSON.stringify({straight,premultiplied}))
  assert.equal(premultiplied[3], straight[3])
  assert.equal(await read('time'),'00:00.50')
  assert.equal(await read('state'),'已暂停')
  await get('pma').uncheck()
  assert.deepEqual(await centerPixel(),straight)
  await get('bones').check()
  await get('mesh').check()
  await get('animation').selectOption('still')
  assert.equal(await read('state'),'静态')
  await get('pma').check()
  assert.equal(await get('animation').inputValue(),'still')
  assert.equal(await read('state'),'静态')
  await loadSpine('pma', atlas.replace('repeat: none','repeat: none\npma: true'))
  assert.ok(await get('pma').isChecked())
  await range('seek',0.5)
  await get('pma').uncheck()
  await get('bones').uncheck()
  await get('mesh').uncheck()
  assert.deepEqual(await centerPixel(),straight)
  for (const [name, checked] of [['fox.json',true],['pma.json',false]]) {
    await page.locator('.choose').filter({hasText:name}).click()
    await page.waitForSelector('#spineSettings:not([hidden])')
    assert.equal(await get('pma').isChecked(),checked)
  }
  console.log('PASS Spine PMA pixels, playback state and per-resource overrides')
  // Exercise both copy paths without writing to the user's system clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text => { window.copied = text }
    }})
  })
  await get('animation').selectOption('角色/攻击_01')
  await range('seek',0)
  const markers = page.locator('#eventMarkers button')
  assert.equal(await markers.count(),3)
  assert.match(await read('spineEvents'),/start/)
  await get('copyAnimation').click()
  assert.equal(await page.evaluate(()=>window.copied),'角色/攻击_01')
  assert.equal(await read('copyStatus'),'已复制')
  await markers.nth(1).click()
  assert.equal(await read('time'),'00:00.50')
  assert.equal(await read('state'),'已暂停')
  assert.match(await read('spineEvents'),/hit · sound/)
  await get('prev').click()
  assert.ok(await get('spineEvents').isHidden())
  await get('next').click()
  assert.match(await read('spineEvents'),/hit · sound/)
  await range('seek',0.39)
  assert.ok(await get('spineEvents').isHidden())
  if (!await get('loop').isChecked()) await get('repeat').click()
  await get('play').click()
  await page.waitForFunction(()=>document.querySelector('#spineEvents').textContent.includes('hit'))
  await page.waitForFunction(()=>/end.*start/.test(document.querySelector('#spineEvents').textContent))
  await get('animation').selectOption('still')
  assert.ok(await get('eventMarkers').isHidden())
  assert.ok(await get('spineEvents').isHidden())
  assert.equal(await read('copyStatus'),'')
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined})
    document.execCommand = cmd => {
      window.fallbackCopy = document.activeElement.value
      return cmd === 'copy'
    }
  })
  await get('copyAnimation').click()
  assert.equal(await page.evaluate(()=>window.fallbackCopy),'still')
  await page.evaluate(()=>{ delete navigator.clipboard; delete document.execCommand })
  console.log('PASS animation name copy, LAN fallback, simultaneous events, stepping, playback and loop')
  await get('clear').click()
  await get('sample').click()
  await page.waitForSelector('#state.playing')
  assert.ok(!await get('pma').isVisible())
  await page.setViewportSize({width:390,height:844})
  assert.ok(!await page.locator('aside').isVisible())
  await get('menu').click()
  assert.ok(await page.locator('aside').isVisible())
  await get('menu').click()
  assert.ok(!await page.locator('aside').isVisible())
  await testTabs(page)
  assert.deepEqual(errors,[])
  assert.ok(requests.every(([method,url])=>method==='GET' && url.startsWith(target)))
  console.log('Playback, seek, frame pixels, controls, import, static WebP, errors, Spine, mobile and local processing OK')
} finally {
  await browser.close()
  server?.kill()
}
