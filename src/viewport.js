const $ = id => document.getElementById(id)
export function fillSlider(slider) {
  const { value, min, max } = slider
  slider.style.setProperty('--progress', (value - min) * 100 / (max - min) + '%')
}
export function changeIcon(button, name, title) {
  button.querySelector('use').setAttribute('href', 'icons.svg#' + name)
  button.title = title
  button.setAttribute('aria-label', title)
}

export function viewport() {
  const stage = $('stage'), canvas = $('canvas'), ctx = canvas.getContext('2d')
  let media, time = 0, autoFit = true, scale = 1, x = 0, y = 0, dpr = 1
  const debug = {}
  const zoom = $('zoom'), opacity = $('opacity')
  const guides = $('guides')
  const panes = $('panes')
  let cells = []
  function layout() {
    if (!cells.length) return
    const gap = 8, w = panes.clientWidth, h = panes.clientHeight
    // Pick the grid which gives the clips the most usable picture area.
    let best = -1, columns, width, height
    for (let cols = 1; cols <= cells.length; cols++) {
      const rows = Math.ceil(cells.length / cols)
      const cw = (w + gap) / cols - gap, ch = (h + gap) / rows - gap
      let area = 0
      for (const {player} of cells) {
        const scale = Math.min(cw / player.width, ch / player.height)
        area += scale * scale * player.width * player.height
      }
      if (area > best) {
        best = area
        columns = cols
        width = cw
        height = ch
      }
    }
    cells.forEach((cell, i) => {
      const row = Math.floor(i / columns)
      const offset = Math.max(0, columns * (row + 1) - cells.length) / 2
      const left = (offset + i % columns) * (width + gap)
      const top = row * (height + gap)
      Object.assign(cell.el.style, {left:left+'px', top:top+'px', width:width+'px', height:height+'px'})
      cell.left = panes.offsetLeft + left
      cell.top = panes.offsetTop + top
      cell.width = width
      cell.height = height
      cell.fit = Math.min(width / cell.player.width, height / cell.player.height)
    })
  }
  function activate(player) {
    media = player
    for (const cell of cells) cell.label.setAttribute('aria-pressed', cell.player === player)
  }
  function set(value, group, choose) {
    const players = group?.players
    time = 0
    cells = []
    panes.replaceChildren()
    if (players?.length > 1) {
      players.forEach((player, i) => {
        const el = document.createElement('div')
        el.className = 'videoPane'
        el.dataset.track = i
        el.innerHTML = '<button class="videoLabel"><b></b><span></span><small></small></button>'
        const label = el.firstElementChild
        label.querySelector('b').textContent = 'ABCD'[i]
        label.querySelector('span').textContent = player.item.file.name
        label.title = '选择 ' + player.item.file.name + ' 作为逐帧分析对象'
        label.onclick = () => choose(player)
        cells.push({el, label, player, counter:label.lastElementChild, sourceTime:group.sourceTime})
        panes.append(el)
      })
    }
    activate(value)
    layout()
    fit()
  }
  function paint(player, centerX, centerY, ratio, cell) {
    ctx.save()
    try {
      if (cell) {
        ctx.beginPath()
        ctx.rect(cell.left * dpr, cell.top * dpr, cell.width * dpr, cell.height * dpr)
        ctx.clip()
      }
      ctx.translate(Math.round(dpr * (centerX - ratio * player.width / 2)),
                    Math.round(dpr * (centerY - ratio * player.height / 2)))
      ctx.scale(ratio * dpr, ratio * dpr)
      ctx.globalAlpha = opacity.valueAsNumber / 100
      ctx.imageSmoothingEnabled = ratio * dpr < 1 || !!player.version
      player.draw(ctx, time, debug)
    } finally { ctx.restore() }
  }
  function render(seconds = time) {
    time = seconds
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!media) return
    if (cells.length) {
      for (const cell of cells) {
        const {player, left, top, width, height, fit} = cell
        paint(player, left + width/2 + x, top + height/2 + y, fit * scale, cell)
        const local = cell.sourceTime(player, time)
        const count = (player.stepRate ? '≈' : '') + (player.frameAt(local) + 1)
        cell.counter.textContent = local >= player.duration ? '末帧' : '#' + count
        if (!guides.hidden) {
          cell.el.style.setProperty('--x', width/2 + x + 'px')
          cell.el.style.setProperty('--y', height/2 + y + 'px')
        }
      }
      return
    }
    const centerX = canvas.clientWidth / 2 + x, centerY = canvas.clientHeight / 2 + y
    paint(media, centerX, centerY, scale)
    if (!guides.hidden) {
      guides.style.setProperty('--x', centerX + 'px')
      guides.style.setProperty('--y', centerY + 'px')
    }
  }

  function magnify(value, px = 0, py = 0) {
    const next = Math.max(0.01, Math.min(5, value))
    x = px - (px - x) * next / scale
    y = py - (py - y) * next / scale
    scale = next
    zoom.value = Math.round(scale * 100)
    $('zoomValue').value = zoom.value + '%'
    fillSlider(zoom)
    render()
  }
  function fit(original = false) {
    x = y = 0
    autoFit = !original
    if (cells.length) return magnify(original ? 1 / cells.find(c => c.player === media).fit : 1)
    const w = stage.clientWidth, h = stage.clientHeight
    const margin = h > 440 ? 80 : 16
    const value = media && autoFit ? Math.min(1, (w-24) / media.width, (h-margin) / media.height) : 1
    magnify(value)
  }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(stage.clientWidth * dpr)
    canvas.height = Math.round(stage.clientHeight * dpr)
    layout()
    if (autoFit) fit()
    else render()
  }
  new ResizeObserver(resize).observe(stage)
  $('fit').onclick = () => fit()
  $('zoomReset').onclick = () => fit(true)
  zoom.oninput = () => { autoFit = false; magnify(zoom.valueAsNumber / 100) }
  opacity.oninput = () => {
    $('opacityValue').value = opacity.value + '%'
    fillSlider(opacity)
    render()
  }
  $('opacityReset').onclick = () => { opacity.value = 100; opacity.oninput() }
  opacity.oninput()

  function background(el, color) {
    stage.classList.toggle('checker', color === 'checker')
    stage.style.backgroundColor = color === 'checker' ? '' : color
    for (const swatch of $('swatches').children) swatch.setAttribute('aria-pressed', swatch === el)
  }
  for (const el of document.querySelectorAll('[data-bg]')) el.onclick = () => background(el, el.dataset.bg)
  $('custom').oninput = e => background(e.target.parentElement, e.target.value)
  for (const name of ['bones','slots','mesh']) {
    $(name).onchange = () => { debug[name] = $(name).checked; render() }
  }
  $('axis').onclick = () => {
    guides.hidden = !guides.hidden
    $('axis').setAttribute('aria-pressed', !guides.hidden)
    render()
  }
  canvas.classList.add('grab')
  $('hand').onclick = () => $('hand').setAttribute('aria-pressed', canvas.classList.toggle('grab'))

  function cellAt(px, py) {
    return cells.find(c => px >= c.left && px < c.left+c.width && py >= c.top && py < c.top+c.height)
  }
  function zoomAt(value, px, py) {
    const cell = cellAt(px, py)
    if (cell) magnify(value, px - cell.left - cell.width/2, py - cell.top - cell.height/2)
    else magnify(value, px - canvas.clientWidth/2, py - canvas.clientHeight/2)
  }
  canvas.onwheel = event => {
    event.preventDefault()
    if (!media) return
    autoFit = false
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1
    zoomAt(scale * Math.exp(-event.deltaY * unit * 0.0015), event.offsetX, event.offsetY)
  }
  const pointers = new Map()
  let tap
  function gesture() {
    const [a,b] = pointers.values()
    if (!b) return { x:a.x, y:a.y, distance:0 }
    return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y) }
  }
  canvas.onpointerdown = e => {
    if (!media || e.button !== 0 && e.button !== 1) return
    tap = pointers.size || e.button ? null : e
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
  }
  canvas.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return
    if (tap && Math.hypot(e.x - tap.x, e.y - tap.y) > 4) tap = null
    const start = gesture()
    pointers.set(e.pointerId, e)
    const end = gesture()
    if (!canvas.classList.contains('grab') && !start.distance && !(e.buttons & 4)) return
    autoFit = false
    x += end.x - start.x
    y += end.y - start.y
    if (start.distance) {
      const rect = canvas.getBoundingClientRect()
      zoomAt(scale * end.distance / start.distance, end.x-rect.left, end.y-rect.top)
    } else render()
  }
  canvas.onlostpointercapture = canvas.onpointercancel = e => pointers.delete(e.pointerId)
  canvas.onpointerup = e => {
    if (tap?.pointerId === e.pointerId) cellAt(e.offsetX, e.offsetY)?.label.click()
    tap = null
    pointers.delete(e.pointerId)
  }

  const main = document.querySelector('main')
  function updateFullscreen() {
    const full = !!document.fullscreenElement || main.classList.contains('expanded')
    changeIcon($('fullscreen'), full ? 'exit' : 'full', full ? '退出全屏 (Esc)' : '全屏预览 (双击画布)')
  }
  document.onfullscreenchange = updateFullscreen
  $('fullscreen').onclick = canvas.ondblclick = async () => {
    if (document.fullscreenElement) await document.exitFullscreen()
    else if (main.classList.contains('expanded')) main.classList.remove('expanded')
    else {
      try { await main.requestFullscreen() }
      catch { main.classList.add('expanded') }
    }
    updateFullscreen()
  }
  updateFullscreen()
  function snapshot() {
    return {
      autoFit, scale, x, y, opacity:opacity.value, guides:!guides.hidden,
      grab:canvas.classList.contains('grab'), custom:$('custom').value,
      swatch:[...$('swatches').children].findIndex(el => el.getAttribute('aria-pressed') === 'true')
    }
  }
  function restore(state) {
    const swatch = $('swatches').children[state.swatch]
    $('custom').value = state.custom
    background(swatch, swatch.dataset.bg || state.custom)
    guides.hidden = !state.guides
    $('axis').setAttribute('aria-pressed', state.guides)
    canvas.classList.toggle('grab', state.grab)
    $('hand').setAttribute('aria-pressed', state.grab)
    opacity.value = state.opacity
    opacity.oninput()
    if (!state.autoFit && media) {
      autoFit = false
      x = state.x
      y = state.y
      scale = state.scale
      magnify(scale)
    }
  }
  return { set, activate, render, fit, snapshot, restore }
}
