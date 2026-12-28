import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

// H.264 with B frames and variable presentation times: 0, .1, .5, .8, 1.1, 1.2, 1.5, 1.7 s.
const colors = [
  [255,0,0], [0,255,0], [0,0,255], [255,255,0],
  [0,255,255], [255,0,255], [128,128,128], [255,255,255]
]

export async function testVideo(page) {
  const get = id => page.locator('#' + id)
  async function checkFrame(number) {
    // A seek is asynchronous. Check the decoded picture as well as the frame counter.
    await page.waitForFunction(({number, color}) => {
      const canvas = document.getElementById('canvas')
      const pixel = canvas.getContext('2d').getImageData(canvas.width/2, canvas.height/2, 1, 1).data
      return Number(document.getElementById('frame').textContent) === number &&
        color.every((channel, i) => Math.abs(channel - pixel[i]) < 12)
    }, {number, color:colors[number-1]})
  }

  await get('files').setInputFiles('tests/fixtures/colors.mp4')
  await page.waitForSelector('#state.playing')
  assert.equal(await get('total').textContent(), '8')
  assert.equal(await get('size').textContent(), '64 × 48')
  await page.waitForFunction(() => document.getElementById('state').textContent === '已结束')
  await checkFrame(8)
  await page.keyboard.press('Home')
  await checkFrame(1)
  await get('repeat').click()
  await get('prev').click()
  await checkFrame(8)
  await get('next').click()
  await checkFrame(1)
  await get('repeat').click()
  await get('next').click()
  await checkFrame(2)
  assert.equal(await get('frameTime').textContent(), '00:00.100')
  assert.equal(await get('frameSpan').textContent(), '400 ms')
  await page.keyboard.press('ArrowRight')
  await checkFrame(3)
  await page.keyboard.press('ArrowLeft')
  await checkFrame(2)
  await page.keyboard.press('End')
  await checkFrame(8)
  await get('prev').click()
  await checkFrame(7)

  await get('seek').evaluate(seek => {
    seek.value = 0.16 // Frame 2, unlike the first frame at a uniform 8 / 1.8 FPS.
    seek.dispatchEvent(new Event('input'))
  })
  await checkFrame(2)
  await get('next').evaluate(next => { for (let i = 0; i < 3; i++) next.click() })
  await checkFrame(5)
  assert.equal(await get('state').textContent(), '已暂停')
  await get('frameNumber').fill('4')
  await get('frameNumber').press('Enter')
  await checkFrame(4)
  const pending = page.waitForEvent('download')
  await get('saveFrame').click()
  const download = await pending
  assert.equal(download.suggestedFilename(), 'colors-4.png')
  const png = await readFile(await download.path())
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [64,48])
  // During playback the decoder may be ahead of the last presented frame.
  await get('repeat').click()
  await page.locator('[data-speed="2"]').click()
  await get('play').click()
  const saving = page.waitForEvent('download')
  await get('saveFrame').click()
  const captured = await saving
  const number = Number(await get('frame').textContent())
  assert.equal(captured.suggestedFilename(), 'colors-' + number + '.png')
  assert.equal(await get('state').textContent(), '已暂停')
  const pixel = await page.evaluate(async src => {
    const img = new Image()
    img.src = src
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')
    ctx.drawImage(img, 0, 0)
    return Array.from(ctx.getImageData(32,24,1,1).data)
  }, 'data:image/png;base64,' + (await readFile(await captured.path())).toString('base64'))
  assert.ok(colors[number-1].every((channel, i) => Math.abs(channel - pixel[i]) < 12))
  await get('speedReset').click()
  await get('repeat').click()
  await page.keyboard.press('Home')
  await checkFrame(1)
  await get('play').click()
  await page.waitForSelector('#state.playing')
  await get('clear').click()
  assert.ok(await get('empty').isVisible())
  assert.ok(await get('videoSettings').isHidden())

  await get('files').setInputFiles({name:'broken.mp4',mimeType:'video/mp4',buffer:Buffer.from('broken')})
  await get('error').waitFor()
  assert.match(await get('error').textContent(), /MP4|视频/)
  assert.ok(await get('play').isDisabled())
  await get('clear').click()
  console.log('PASS MP4 playback, variable-rate frame pixels, rapid stepping, seek, PNG export and invalid files')
}
