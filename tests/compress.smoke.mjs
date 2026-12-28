import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'
import sharp from 'sharp'

const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
].find(existsSync)
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'starkit-compress-'))
const server = spawn(process.execPath, ['server.mjs', '--port', '19764'], {
  env: { ...process.env, STARKIT_IMAGE_ROOT: root }, stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true
})
let browser
try {
  await Promise.race([
    once(server.stdout, 'data'),
    once(server, 'exit').then(() => { throw Error('Compression test server unavailable') })
  ])
  browser = await chromium.launch({ executablePath, headless: true, args: ['--no-proxy-server'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', error => errors.push(error.stack || error.message))
  const get = id => page.locator('#' + id)
  const rows = page.locator('#compressList .compressRow')
  const downloads = rows.locator('a[download]')
  async function download(link) {
    const [file] = await Promise.all([page.waitForEvent('download'), link.click()])
    return fs.readFile(await file.path())
  }

  await page.goto('http://127.0.0.1:19764/')
  await get('launch-compress').click()
  await page.waitForURL('**/#compress')
  const buffer = await sharp({
    create: { width: 320, height: 180, channels: 4, background: '#2683ee80' }
  }).png().toBuffer()
  const image = { name: '透明贴图.png', mimeType: 'image/png', buffer }
  const fox = { name: 'fox.webp', mimeType: 'image/webp', buffer: await fs.readFile('public/fox.webp') }
  await page.waitForSelector('#compressAdd:enabled')
  await get('compressFiles').setInputFiles([image, image, fox])
  await rows.nth(1).waitFor()
  assert.equal(await rows.count(), 2)
  assert.match(await get('compressMessage').textContent(), /动画/)
  await get('compressFormat').selectOption('webp')
  await get('compressEdge').fill('160')
  await get('compressStart').click()
  await downloads.nth(1).waitFor()

  await rows.first().locator('button[data-preview]').click()
  const dialog = get('imagePreview')
  await dialog.waitFor()
  const dimensions = await dialog.locator('.preview-viewport img').evaluateAll(images =>
    Promise.all(images.map(async img => {
      await img.decode()
      return [img.naturalWidth, img.naturalHeight]
    }))
  )
  assert.deepEqual(dimensions, [[320, 180], [160, 90]])
  await dialog.locator('[aria-label="关闭预览"]').click()
  const meta = await sharp(await download(downloads.first())).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height, meta.hasAlpha], ['webp', 160, 90, true])
  const zip = await download(get('compressZip'))
  assert.equal(zip.subarray(0, 2).toString(), 'PK')
  const names = await downloads.evaluateAll(links => links.map(link => link.download))
  assert.equal(new Set(names).size, 2)
  for (const name of names) assert.ok(zip.includes(name))

  await get('tab-video').click()
  await page.waitForURL('**/#video')
  await get('tab-compress').click()
  await downloads.nth(1).waitFor()
  assert.deepEqual(await downloads.evaluateAll(links => links.map(link => link.download)), names)
  assert.equal(await get('compressFormat').inputValue(), 'webp')
  assert.equal(await get('compressEdge').inputValue(), '160')
  await get('sizeCustom').check()
  assert.ok(await get('compressStart').isDisabled())
  await get('compressWidth').fill('480')
  assert.match(await rows.first().locator('.targetSize').textContent(), /480 × 270/)
  await get('compressHeight').fill('20000')
  assert.ok(await get('compressStart').isDisabled(), 'WebP has a 16383 px edge limit')
  await get('compressHeight').fill('240')
  await get('compressFit').selectOption('cover')
  await get('compressStart').click()
  await rows.nth(1).locator('.fileChange small').filter({hasText:'480 × 240'}).waitFor()
  const resized = await sharp(await download(downloads.first())).metadata()
  assert.deepEqual([resized.format, resized.width, resized.height], ['webp', 480, 240])
  await rows.first().locator('button[data-preview]').click()
  await dialog.waitFor()
  assert.match(await dialog.locator('.preview-meta').last().textContent(), /480 × 240/)
  await dialog.locator('[aria-label="关闭预览"]').click()
  await page.setViewportSize({ width: 390, height: 844 })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const [width, contentWidth] = await get('toolPage').evaluate(el => [el.clientWidth, el.scrollWidth])
  assert.ok(contentWidth <= width, `Tool contents ${contentWidth}px exceed available ${width}px`)
  await get('compressWidth').fill('')
  assert.match(await rows.first().locator('.targetSize').textContent(), /427 × 240/)
  await page.locator('.compressOptions button[type=reset]').click()
  await get('compressEdge').waitFor()
  assert.ok(await get('sizeEdge').isChecked())
  assert.equal(await get('compressEdge').inputValue(), '')
  assert.ok(await get('customOptions').isHidden())
  assert.ok(await rows.first().locator('.targetSize').isHidden())
  assert.ok(await get('compressStart').isEnabled())
  await rows.last().locator('[data-remove]').click()
  await rows.nth(1).waitFor({ state: 'detached' })
  assert.equal(await rows.count(), 1)
  await get('compressClear').click()
  await rows.first().waitFor({ state: 'detached' })
  assert.ok(await get('compressStart').isDisabled())
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    return new Promise(resolve => canvas.toBlob(blob => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(new File([blob], 'dropped.png', { type:'image/png' }))
      document.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles:true, cancelable:true }))
      resolve()
    }))
  })
  await rows.first().waitFor()
  assert.match(await rows.first().textContent(), /dropped\.png/)
  assert.equal(new URL(page.url()).hash, '#compress')
  await get('compressClear').click()
  await rows.first().waitFor({ state:'detached' })
  assert.deepEqual(errors, [])
  console.log('PASS image import, longest edge and custom size, comparison, downloads, tab state and mobile queue')
} finally {
  await browser?.close()
  if (server.exitCode === null && server.kill()) await once(server, 'exit')
  await fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
}
