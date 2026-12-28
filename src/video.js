import { readFrameTimes } from './mp4-index.js'
export { videoGroup } from './video-group.js'
export { filmstrip } from './filmstrip.js'

const decodeError = () => new Error('MP4 无法解码，请检查文件是否完整，或尝试浏览器支持的 H.264 视频。')

// The browser handles decoding and audio. Keep only the presentation times in
// memory, so scrubbing a long clip doesn't require decoding every frame first.
export async function openVideo(file, signal, events = {}) {
  signal.throwIfAborted()
  const video = document.createElement('video')
  video.playsInline = true
  video.muted = true
  video.preload = 'auto'
  const url = URL.createObjectURL(file)
  let callback, seekReady, disposed = false
  function cancelFrame() {
    if (video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(callback)
    else cancelAnimationFrame(callback)
  }
  function pause() {
    video.pause()
    cancelFrame()
  }
  function destroy() {
    disposed = true
    pause()
    video.onloadeddata = video.onseeked = video.onpause = video.onended = video.onerror = null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }

  let frameTimes
  try {
    const ready = new Promise((resolve, reject) => {
      video.onloadeddata = resolve
      video.onerror = () => reject(decodeError())
      signal.addEventListener('abort', () => reject(signal.reason), {once:true})
      video.src = url
    })
    const [times] = await Promise.all([readFrameTimes(file, signal), ready])
    frameTimes = times
    signal.throwIfAborted()
    if (!video.videoWidth || !video.videoHeight || !Number.isFinite(video.duration) || video.duration <= 0 || video.error) {
      throw decodeError()
    }
  } catch (error) {
    destroy()
    throw error
  }
  video.onloadeddata = null
  video.onerror = () => events.onError?.(decodeError())
  video.onpause = () => { if (video.paused && !video.ended) events.onPause?.() }
  video.onended = () => { if (video.ended) events.onEnded?.() }
  video.onseeked = () => {
    if (video.seeking) return
    const ready = seekReady
    seekReady = null
    // Restarts can decode the first frame before the next frame callback.
    if (!video.paused) events.onFrame?.(video.currentTime, performance.now())
    ready?.()
  }

  function scheduleFrame() {
    callback = video.requestVideoFrameCallback
      ? video.requestVideoFrameCallback(present)
      : requestAnimationFrame(present)
  }
  function present(now, metadata) {
    if (disposed || video.paused) return
    if (!video.seeking) events.onFrame?.(metadata?.mediaTime ?? video.currentTime, now)
    if (!disposed && !video.paused) scheduleFrame()
  }
  function play() {
    cancelFrame()
    video.play().catch(error => {
      if (!disposed && error.name !== 'AbortError') events.onError?.(new Error('MP4 播放失败，请点击播放重试。'))
    })
    scheduleFrame()
  }
  function seek(time, start, end, ready) {
    // A new target supersedes any pending seek, including its export callback.
    seekReady = ready
    // Avoid rounding a frame boundary down to the previous sample. Seeking
    // directly to duration can also make a looping video restart at zero.
    const inset = Math.min(0.001, (end - start) / 2)
    video.currentTime = Math.min(end - inset, Math.max(start + inset, time))
  }
  function draw(ctx) {
    if (video.readyState >= video.HAVE_CURRENT_DATA) ctx.drawImage(video, 0, 0)
  }
  async function saveFrame(index) {
    if (video.seeking || video.readyState < video.HAVE_CURRENT_DATA) throw new Error('正在读取画面，请稍后重试。')
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    draw(canvas.getContext('2d'))
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'))
    if (disposed) return
    if (!blob) throw new Error('当前帧保存失败，请检查视频尺寸和可用内存。')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = file.name.replace(/\.mp4$/i, '') + '-' + (index + 1) + '.png'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  // A fragmented MP4 may be playable without an accessible sample table.
  if (!frameTimes?.length || frameTimes.at(-1) >= video.duration) frameTimes = null
  return {
    video, events, width:video.videoWidth, height:video.videoHeight, duration:video.duration,
    frameTimes, stepRate:frameTimes ? null : 30,
    get frameCount() { return frameTimes?.length ?? Math.ceil(this.duration * this.stepRate) },
    frameStart(index) {
      if (index < 0) return 0
      if (index >= this.frameCount) return this.duration
      return frameTimes?.[index] ?? index / this.stepRate
    },
    frameAt(time) {
      // Browsers round presentation timestamps to whole microseconds.
      const t = Math.max(0, time) + 1e-6
      if (!frameTimes) return Math.min(this.frameCount - 1, Math.floor(t * this.stepRate))
      let low = 0, high = frameTimes.length
      while (high > low + 1) {
        const mid = (high + low) >>> 1
        if (frameTimes[mid] <= t) low = mid
        else high = mid
      }
      return low
    },
    play, pause, seek, draw, saveFrame, destroy
  }
}
