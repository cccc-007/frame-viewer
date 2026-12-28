// The comparison clock starts at zero. A track's source time starts at the
// presentation timestamp of its own chosen frame, even for variable-rate MP4.
export function videoGroup(players, { onFrame, onPause, onEnded, onError }, saved) {
  if (players.length === 1) saved = null
  const mapTracks = get => new Map(players.map(p => [p.item, get(p)]))
  const settled = new Map()
  let starts = saved?.starts && mapTracks(p => saved.starts.get(p.item) ?? 0)
  let picks = saved?.picks && mapTracks(p => saved.picks.get(p.item) ?? 0)
  let before = saved?.before ?? 0
  let playing = false, loop = false, position = 0, lastPaint = -1, lastSync = -Infinity
  let clock, duration, revision = 0
  const offset = p => starts?.get(p.item) ?? 0
  const remaining = p => p.duration - offset(p)
  const firstFrame = p => picks ? 0 : p.frameAt(offset(p))
  const sourceTime = (p, elapsed) => picks ? picks.get(p.item) : Math.min(p.duration, elapsed + offset(p))
  const elapsedTime = (p, source) => picks ? source : Math.max(0, source - offset(p))
  function setClock() {
    clock = players.reduce((a, b) => remaining(a) >= remaining(b) ? a : b)
    duration = remaining(clock)
  }
  setClock()

  function begin(elapsed) {
    before = elapsed
    picks = mapTracks(p => p.frameStart(p.frameAt(sourceTime(p, elapsed))))
  }
  function pick(p, seconds) {
    const selected = p.frameStart(p.frameAt(seconds))
    picks.set(p.item, selected)
    return selected
  }
  function cancel() {
    picks = null
    return before
  }
  function align() {
    starts = picks
    picks = null
    setClock()
  }
  function reset() {
    starts = picks = null
    setClock()
  }

  // At the end of a shorter track, keep stepping the longest remaining one.
  function step(p, elapsed, by) {
    const index = p.frameAt(sourceTime(p, elapsed))
    if (picks) return p.frameStart(Math.max(0, Math.min(p.frameCount - 1, index + by)))
    if (p !== clock && index === p.frameCount - 1) {
      const last = elapsedTime(p, p.frameStart(index))
      const next = clock.frameAt(sourceTime(clock, elapsed)) + by
      const target = elapsedTime(clock, clock.frameStart(next))
      if (by > 0 && next < clock.frameCount) return target
      if (by < 0 && elapsed > last + 1e-6) return Math.max(last, target)
    }
    if (index + by < firstFrame(p)) return loop ? elapsedTime(p, p.frameStart(p.frameCount - 1)) : 0
    if (index + by >= p.frameCount) return loop ? 0 : duration
    return elapsedTime(p, p.frameStart(index + by))
  }

  function play(time) {
    playing = true
    settled.clear()
    position = time
    lastSync = -Infinity
    lastPaint = -1
    for (const p of players) {
      if (time >= remaining(p)) continue
      if (!time && Math.abs(p.video.currentTime - offset(p)) > 0.002) p.video.currentTime = offset(p)
      p.play()
    }
  }
  function pause() {
    playing = false
    for (const p of players) p.pause()
  }
  function seek(time, ready) {
    const batch = ++revision
    let pending = players.length
    function loaded() {
      if (--pending === 0 && batch === revision) ready()
    }
    for (const p of players) {
      const t = sourceTime(p, time)
      // A completed paused seek is reusable. While picking, only a changed
      // track should ask its decoder to seek again.
      if (settled.get(p) === t && !p.video.seeking) {
        loaded()
        continue
      }
      settled.delete(p)
      const i = p.frameAt(t)
      p.seek(t, p.frameStart(i), p.frameStart(i + 1), () => {
        if (!playing && batch === revision) settled.set(p, t)
        loaded()
      })
    }
  }
  function present(p, timestamp, now) {
    if (!playing || clock.video.seeking) return
    if (players.length === 1) return onFrame(timestamp)
    // Frame callbacks and drift correction must both use the shared clock.
    const presented = timestamp - offset(p)
    if (lastPaint === now && presented <= position) return
    lastPaint = now
    const t = clock.video.currentTime - offset(clock)
    position = Math.max(position, t, presented - t <= 0.06 ? presented : 0)
    if (now - lastSync >= 250) {
      lastSync = now
      for (const other of players) {
        const { video } = other
        if (other === clock || video.seeking || video.paused || video.ended) continue
        const target = sourceTime(other, t)
        if (Math.abs(video.currentTime - target) > 0.06) video.currentTime = target
      }
    }
    onFrame(position)
  }
  for (const p of players) {
    p.events.onFrame = (timestamp, now) => present(p, timestamp, now)
    p.events.onError = onError
    p.events.onPause = () => {
      if (playing && !p.video.seeking && clock.video.currentTime - offset(clock) < remaining(p)) onPause()
    }
    p.events.onEnded = () => {
      if (!playing || p !== clock) return
      pause()
      if (players.length === 1) return onEnded()
      // All decoders must reach their own anchors before the next loop starts.
      if (loop) seek(0, () => { onFrame(0); play(0) })
      else seek(duration, onEnded)
    }
  }

  return {
    players, play, pause, seek, step, begin, pick, cancel, align, reset,
    sourceTime, elapsedTime, firstFrame,
    get picking() { return !!picks },
    get aligned() { return !!starts },
    get duration() { return duration },
    snapshot() { return { starts, picks, before } },
    setSpeed(rate) { for (const p of players) p.video.playbackRate = rate },
    setLoop(enabled) {
      loop = enabled
      for (const p of players) p.video.loop = enabled && players.length === 1
    },
    destroy() {
      playing = false
      revision++
      for (const p of players) p.destroy()
    }
  }
}
