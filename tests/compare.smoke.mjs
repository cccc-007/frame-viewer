import assert from 'node:assert/strict'

// colors.mp4 has variable frame times. second.mp4 has 10 gray frames at 4 FPS.
export async function testCompare(page) {
  const get = id => page.locator('#' + id)
  const rows = page.locator('#filmstrip .filmRow')
  const checks = page.locator('#list .compareCheck')
  const single = () => page.waitForFunction(() => document.querySelectorAll('#filmstrip .filmRow').length === 1)
  async function pictures(left, rightFrame) {
    const gray = 24 + 22 * (rightFrame - 1)
    // Wait for both video seeks to finish, independently of the displayed counters.
    await page.waitForFunction(colors => {
      const canvas = document.getElementById('canvas')
      const bounds = canvas.getBoundingClientRect()
      const panes = document.querySelectorAll('.videoPane')
      return panes.length === 2 && colors.every((rgb, i) => {
        const pane = panes[i].getBoundingClientRect()
        const x = (pane.left + pane.width / 2 - bounds.left) * canvas.width / bounds.width
        const y = (pane.top + pane.height / 2 - bounds.top) * canvas.height / bounds.height
        const pixel = canvas.getContext('2d').getImageData(x, y, 1, 1).data
        return rgb.every((value, j) => Math.abs(value - pixel[j]) < 10)
      })
    }, [left, [gray, gray, gray]])
  }

  await get('files').setInputFiles(['tests/fixtures/colors.mp4', 'tests/fixtures/second.mp4'])
  await page.waitForSelector('#state.playing')
  await page.keyboard.press('Home')
  await pictures([255,0,0], 1)
  assert.equal(await get('duration').textContent(), '00:02.50')
  assert.equal(await get('total').textContent(), '8')
  assert.equal(await rows.count(), 2)
  const film = await get('filmstrip').boundingBox()
  assert.ok(film.y + film.height <= (await get('seek').boundingBox()).y)
  await page.waitForFunction(() => {
    const canvas = document.querySelector('.filmRow button[data-frame="3"] canvas')
    if (!canvas) return false
    const [r,g,b] = canvas.getContext('2d').getImageData(canvas.width/2,canvas.height/2,1,1).data
    return r < 10 && g < 10 && b > 245
  })
  await rows.first().locator('button[data-frame="3"]').click()
  await pictures([0,0,255], 3) // 0.50 s
  await page.keyboard.press('ArrowRight')
  await pictures([255,255,0], 4) // 0.80 s
  await get('showFrames').click()
  assert.ok(await get('filmstrip').isHidden())
  await get('showFrames').click()
  await rows.first().locator('.filmFrames').hover()
  await page.mouse.wheel(0, -100)
  await pictures([0,0,255], 3)
  await rows.last().locator('button[data-frame="5"]').click()
  await pictures([255,255,0], 5) // 1.00 s, first video is still on its fourth frame.
  assert.equal(await get('total').textContent(), '10')
  await page.keyboard.press('ArrowRight')
  await pictures([255,0,255], 6) // 1.25 s
  await page.locator('.videoLabel').first().click()
  assert.equal(await get('frame').textContent(), '6')
  assert.equal(await get('total').textContent(), '8')
  await rows.last().locator('.trackName').click()
  assert.equal(await get('total').textContent(), '10')
  await page.locator('[data-speed="0.5"]').click()
  await get('play').click()
  await pictures([255,255,255], 9) // 2.00 s, first video ended at 1.80 s.
  await page.waitForFunction(() => document.getElementById('state').textContent === '已结束')
  await pictures([255,255,255], 10)
  await get('speedReset').click()
  await page.keyboard.press('ArrowLeft')
  await pictures([255,255,255], 9)

  // A is variable-rate. Its third frame starts at 0.50 s, B's second at 0.25 s.
  const pick = async (track, frame) => {
    const input = rows.nth(track).locator('input[type=number]')
    await input.fill(String(frame))
    await input.press('Enter')
  }
  await page.keyboard.press('Home')
  await pictures([255,0,0], 1)
  await get('pickFrames').click()
  await rows.first().locator('button[data-frame="3"]').click()
  await pictures([0,0,255], 1) // Picking A must leave B untouched.
  await pick(1, 2)
  await pictures([0,0,255], 2)
  assert.ok(!await page.locator('#state.playing').isVisible())
  await page.locator('[data-speed="0.5"]').click()
  await get('alignPlay').click()
  await page.waitForSelector('#state.playing')
  await pictures([255,255,0], 3) // 0.30–0.50 s after the independent starts.
  await get('alignHome').click()
  await pictures([0,0,255], 2)
  assert.equal(await get('time').textContent(), '00:00.00')
  assert.equal(await get('duration').textContent(), '00:02.25')
  await get('seek').evaluate(seek => {
    seek.value = 0.5
    seek.dispatchEvent(new Event('input'))
  })
  await pictures([255,255,0], 4)
  assert.deepEqual(await rows.locator('[data-frame][aria-current=true]').evaluateAll(
    cells => cells.map(cell => cell.dataset.frame)), ['4','4'])

  // Realign with only 0.50 s left on B. A must now drive the 1.70 s clock.
  await get('pickFrames').click()
  await pick(0, 2)
  await pictures([0,255,0], 4)
  await pick(1, 9)
  await pictures([0,255,0], 9)
  await get('alignPlay').click()
  await page.waitForSelector('#state.playing')
  assert.equal(await get('duration').textContent(), '00:01.70')
  await pictures([255,0,255], 10) // B holds its last picture as A continues.
  await page.waitForFunction(() => document.getElementById('state').textContent === '已结束')
  await pictures([255,255,255], 10)
  await get('speedReset').click()
  await get('resetAlignment').click()
  await pictures([255,0,0], 1)
  assert.equal(await get('duration').textContent(), '00:02.50')
  console.log('PASS independent track frames, aligned playback, seeking, clock change and reset')

  await checks.first().uncheck()
  await single()
  assert.equal(await get('total').textContent(), '10')
  await checks.first().check()
  await rows.nth(1).waitFor()
  await get('solo').click()
  await single()
  await get('clear').click()
  assert.ok(await get('filmstrip').isHidden())
  console.log('PASS MP4 comparison, thumbnails, synchronized seeks, unequal durations and track selection')
}
