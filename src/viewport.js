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
  function render(seconds = time) {
    time = seconds
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!media) return
    const centerX = canvas.clientWidth / 2 + x, centerY = canvas.clientHeight / 2 + y
    ctx.save()
    try {
      ctx.translate(Math.round(dpr * (centerX - scale * media.width / 2)),
                    Math.round(dpr * (centerY - scale * media.height / 2)))
      ctx.scale(scale * dpr, scale * dpr)
      ctx.globalAlpha = opacity.valueAsNumber / 100
      ctx.imageSmoothingEnabled = scale * dpr < 1 || !!media.version
      media.draw(ctx, time, debug)
    } finally { ctx.restore() }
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
    const w = stage.clientWidth, h = stage.clientHeight
    const margin = h > 440 ? 80 : 16
    const value = media && autoFit ? Math.min(1, (w-24) / media.width, (h-margin) / media.height) : 1
    magnify(value)
  }
  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1)
    canvas.width = Math.round(stage.clientWidth * dpr)
    canvas.height = Math.round(stage.clientHeight * dpr)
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

  canvas.onwheel = event => {
    event.preventDefault()
    if (!media) return
    autoFit = false
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 200 : 1
    magnify(scale * Math.exp(-event.deltaY * unit * 0.0015), event.offsetX - canvas.clientWidth/2, event.offsetY - canvas.clientHeight/2)
  }
  const pointers = new Map()
  function gesture() {
    const [a,b] = pointers.values()
    if (!b) return { x:a.x, y:a.y, distance:0 }
    return { x:(a.x+b.x)/2, y:(a.y+b.y)/2, distance:Math.hypot(a.x-b.x,a.y-b.y) }
  }
  canvas.onpointerdown = e => {
    if (!media || e.button !== 0 && e.button !== 1) return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
  }
  canvas.onpointermove = e => {
    if (!pointers.has(e.pointerId)) return
    const start = gesture()
    pointers.set(e.pointerId, e)
    const end = gesture()
    if (!canvas.classList.contains('grab') && !start.distance && !(e.buttons & 4)) return
    autoFit = false
    x += end.x - start.x
    y += end.y - start.y
    if (start.distance) {
      const rect = canvas.getBoundingClientRect()
      magnify(scale * end.distance / start.distance, end.x-rect.left-rect.width/2, end.y-rect.top-rect.height/2)
    } else render()
  }
  canvas.onlostpointercapture = canvas.onpointercancel = canvas.onpointerup = e => pointers.delete(e.pointerId)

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
  return {
    set(value) { media = value; time = 0; fit() },
    render, fit
  }
}