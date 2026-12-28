const $ = id => document.getElementById(id)

async function writeName(name) {
  try {
    await navigator.clipboard.writeText(name)
    return true
  } catch {
    // Clipboard API is unavailable on ordinary HTTP LAN addresses.
    const field = document.createElement('textarea')
    field.value = name
    field.readOnly = true
    field.style.cssText = 'position:fixed;left:-9999px;top:0'
    const focus = document.activeElement
    document.body.append(field)
    try {
      field.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      field.remove()
      focus?.focus({ preventScroll:true })
    }
  }
}

export function spineControls(jump, clock, frameAt) {
  const copy = $('copyAnimation'), status = $('copyStatus')
  const markers = $('eventMarkers'), overlay = $('spineEvents')
  let keys = [], copyTimer, clip = 0
  const timers = new Map()

  function resetCopy() {
    clearTimeout(copyTimer)
    status.textContent = ''
    copy.querySelector('use').setAttribute('href', 'icons.svg#copy')
  }
  copy.onclick = async () => {
    const name = $('animation').value
    if (!name || copy.disabled) return
    const request = clip
    const copied = await writeName(name)
    if (request !== clip) return
    resetCopy()
    if (copied) copy.querySelector('use').setAttribute('href', 'icons.svg#check')
    status.textContent = copied ? '已复制' : '复制失败，请检查剪贴板权限'
    copyTimer = setTimeout(resetCopy, copied ? 1500 : 3500)
  }

  function remove(row) {
    clearTimeout(timers.get(row))
    timers.delete(row)
    row.remove()
    overlay.hidden = !overlay.childElementCount
  }
  function clear() {
    while (overlay.firstElementChild) remove(overlay.firstElementChild)
  }
  function expire(row) {
    clearTimeout(timers.get(row))
    timers.set(row, setTimeout(() => remove(row), 1200))
  }
  function show(key, live = false) {
    // A short loop may hit the same event while its badge is still visible.
    const row = key.row
    overlay.append(row)
    if (overlay.childElementCount > 3) remove(overlay.firstElementChild)
    overlay.hidden = false
    if (live) {
      expire(row)
      row.animate([{ backgroundColor:'#206459' }, { backgroundColor:'#101823f5' }], 360)
    }
  }

  function reset(player) {
    clip++
    resetCopy()
    copy.disabled = !player?.animation
    $('animation').title = player?.animation || ''
    clear()
    keys = []
    markers.replaceChildren()
    markers.hidden = true
    if (!player?.events?.length) return
    for (const { time, name } of player.events) {
      const last = keys.at(-1)
      if (last && last.time === time) last.names.push(name)
      else keys.push({ time, names:[name] })
    }
    for (const key of keys) {
      const label = clock(Math.round(key.time * 1000) / 1000, 3)
      const names = key.names.join(' · ')
      const row = key.row = document.createElement('div')
      row.innerHTML = '<span>事件</span><strong></strong><small></small>'
      row.querySelector('strong').textContent = names
      row.querySelector('small').textContent = label
      if (!player.duration) continue
      const button = document.createElement('button')
      button.style.left = key.time / player.duration * 100 + '%'
      button.title = label + '  ' + names
      button.setAttribute('aria-label', '定位事件 ' + button.title)
      button.onclick = () => jump(key.time)
      markers.append(button)
    }
    markers.hidden = !markers.childElementCount
  }

  // A seek inspects just the destination frame. Never fire everything the
  // playhead skipped while the user was dragging it or stepping backwards.
  function seek(frame) {
    if (!keys.length) return
    clear()
    for (const key of keys) if (frameAt(key.time) === frame) show(key)
  }

  // Playback uses the actual time interval, including keys between renders.
  function crossed(from, through) {
    let low = 0, high = keys.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (keys[mid].time <= from) low = mid + 1
      else high = mid
    }
    for (let i = low; i < keys.length && keys[i].time <= through; i++) {
      show(keys[i], true)
    }
  }
  function advance(from, through, wrapped) {
    if (!keys.length) return
    if (wrapped) crossed(from, Infinity)
    crossed(wrapped ? -1 : from, through)
  }

  function resume(time) {
    if (time === 0) {
      clear()
      crossed(-1, 0)
    } else {
      for (const row of overlay.children) expire(row)
    }
  }

  return { reset, seek, advance, resume }
}
