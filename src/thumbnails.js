const limit = 144

function thumbnail(source, width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = 144
  canvas.height = 80
  const scale = Math.min(canvas.width / width, canvas.height / height)
  const w = width * scale, h = height * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  try { ctx.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h) }
  catch { return null } // A lost decoder or canvas must not interrupt playback.
  return canvas
}

export function createThumbnails(player) {
  const video = document.createElement('video')
  video.muted = video.playsInline = true
  video.preload = 'auto'
  const cache = new Map()
  let pending = new Set(), notify, active, rate = player.stepRate, disposed = false
  let preview, streaming = !!(window.VideoFrame && video.requestVideoFrameCallback)

  function deliver(index, canvas) {
    cache.delete(index)
    cache.set(index, canvas)
    if (cache.size > limit) cache.delete(cache.keys().next().value)
    if (pending.delete(index)) notify(index, canvas)
  }

  // Reuse frames already decoded during playback when the browser can give us
  // their actual timestamps. The media clock alone can be several frames off.
  function capture(source) {
    if (rate || source.paused || source.seeking || !streaming) return
    let frame
    try { frame = new VideoFrame(source) }
    catch { return } // A presented frame may not be available yet.
    try {
      const index = player.frameAt(frame.timestamp / 1e6)
      if (cache.has(index) || Math.abs(player.frameStart(index) * 1e6 - frame.timestamp) > 1) return
      const canvas = thumbnail(frame, player.width, player.height)
      if (canvas) deliver(index, canvas)
    } finally { frame.close() }
  }

  // While playing, decode ahead sequentially. Seeking each frame separately
  // would repeatedly decode the same long run from the preceding keyframe.
  function stopPreview() {
    if (preview != null) video.cancelVideoFrameCallback(preview)
    preview = null
    video.pause()
  }
  function previewFrame() {
    preview = null
    capture(video)
    pump()
  }
  function readAhead() {
    const current = player.frameAt(player.video.currentTime)
    const lead = player.frameAt(video.currentTime) - current
    if (lead < -3 || lead > 36 || video.ended) return false
    if (lead >= 24) {
      stopPreview()
      return true
    }
    const speed = player.video.playbackRate * (lead < 12 ? 1.5 : 1)
    if (video.playbackRate !== speed) video.playbackRate = speed
    if (video.paused) video.play().catch(error => {
      if (!disposed && error.name !== 'AbortError') {
        streaming = false
        pump()
      }
    })
    if (preview == null) preview = video.requestVideoFrameCallback(previewFrame)
    return true
  }

  // Let one seek finish even when the visible range changes continuously.
  // The next seek always takes the highest priority frame in the latest range.
  function pump() {
    if (disposed || active || video.error || video.readyState < video.HAVE_CURRENT_DATA) return
    if (streaming && !rate && !player.video.paused && (pending.size || !video.paused) && readAhead()) return
    stopPreview()
    if (!pending.size) return
    const index = pending.values().next().value
    const start = player.frameStart(index)
    active = {index, rate}
    video.currentTime = start + Math.min(0.001, (player.frameStart(index + 1) - start) / 2)
  }
  video.onloadeddata = pump
  player.video.addEventListener('pause', pump)
  video.onseeked = () => {
    if (!active || video.seeking) return
    const job = active
    active = null
    if (job.rate === rate && !cache.has(job.index)) {
      const canvas = thumbnail(video, video.videoWidth, video.videoHeight)
      if (canvas) deliver(job.index, canvas)
      else pending.delete(job.index)
    }
    pump()
  }
  video.src = player.video.src

  function request(indices, onReady) {
    if (disposed) return
    if (rate !== player.stepRate) {
      rate = player.stepRate
      cache.clear()
    }
    notify = onReady
    pending = new Set(indices)
    if (!pending.size) return stopPreview()
    for (const index of pending) {
      if (!Number.isInteger(index) || index < 0 || index >= player.frameCount) pending.delete(index)
      else if (cache.has(index)) deliver(index, cache.get(index))
    }
    if (pending.size) capture(player.video)
    pump()
  }
  function destroy() {
    disposed = true
    player.video.removeEventListener('pause', pump)
    stopPreview()
    pending.clear()
    cache.clear()
    notify = active = null
    video.onloadeddata = video.onseeked = null
    video.removeAttribute('src')
    video.load()
  }
  return {request, destroy}
}
