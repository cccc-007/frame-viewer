import assert from 'node:assert/strict'

export async function testTabs(page) {
  const get = id => page.locator('#' + id)
  async function route(name) {
    await page.waitForURL(url => url.hash === '#' + name)
    // A hash change can be visible before the corresponding library is restored.
    await page.waitForSelector('#tab-' + name + '[aria-current=page]')
  }
  const selected = page.locator('#list .selected .filename')

  // Enter the other tool on mobile, then reload its direct link.
  await get('tab-home').click()
  await get('home').waitFor()
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await get('launch-video').click()
  await route('video')
  await page.reload()
  await get('empty').waitFor()
  assert.ok(await get('home').isHidden())
  await page.setViewportSize({width:1440, height:900})
  await get('files').setInputFiles('tests/fixtures/colors.mp4')
  await page.waitForSelector('#state.playing')
  await page.locator('[data-speed="0.5"]').click()
  await get('repeat').click()
  await get('frameNumber').fill('4')
  await get('frameNumber').press('Enter')
  await page.waitForSelector('#saveFrame:enabled')
  await get('zoom').evaluate(el => { el.value = 175; el.dispatchEvent(new Event('input')) })
  await get('axis').click()

  // Each tab must own its file selection, playhead and playback settings.
  await get('tab-animation').click()
  await route('animation')
  await page.waitForSelector('#state.playing')
  assert.equal(await get('speed').inputValue(), '1')
  assert.ok(await get('loop').isChecked())
  assert.equal(await get('zoom').inputValue(), '100')
  assert.ok(await get('guides').isHidden())
  assert.ok(await get('filmstrip').isHidden())
  await get('seek').evaluate(el => { el.value = 1.25; el.dispatchEvent(new Event('input')) })
  assert.equal(await get('frame').textContent(), '26')

  await page.goBack()
  await route('video')
  await page.waitForSelector('#saveFrame:enabled')
  assert.equal(await selected.textContent(), 'colors.mp4')
  assert.equal(await get('state').textContent(), '已暂停')
  assert.equal(await get('frame').textContent(), '4')
  assert.equal(await get('speed').inputValue(), '0.5')
  assert.equal(await get('zoom').inputValue(), '175')
  assert.ok(await get('guides').isVisible())
  assert.ok(!await get('loop').isChecked())
  await get('clear').click()
  await get('tab-animation').click()
  await page.waitForFunction(() => document.getElementById('state').textContent === '已暂停')
  assert.equal(await get('frame').textContent(), '26')
  assert.equal(await get('count').textContent(), '1')
  await get('clear').click()

  // A single import from home can supply both viewers.
  await get('tab-home').click()
  await get('home').waitFor()
  await get('files').setInputFiles(['public/fox.webp', 'tests/fixtures/second.mp4'])
  await page.waitForSelector('#list .selected .filename')
  for (const [tool, file] of [['animation','fox.webp'], ['video','second.mp4']]) {
    await get('tab-' + tool).click()
    await route(tool)
    await selected.waitFor()
    assert.equal(await selected.textContent(), file)
    assert.equal(await get('count').textContent(), '1')
  }
  await page.keyboard.press('Alt+0')
  await get('home').waitFor()
  await page.keyboard.press('Alt+2')
  await route('video')
  await selected.waitFor()
  assert.equal(await selected.textContent(), 'second.mp4')
  console.log('PASS mobile home, direct links, browser navigation, per-viewer state and mixed import')
}
