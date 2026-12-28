import { download, toolIcon } from './tool-utils.js'
import { normalizePoints, cubicBezier, cssTimingFunction, cocosTweenCode, cssAnimationCode, easingPresets } from './tween-curve.js'

const clamp = (value, low, high) => Math.max(low, Math.min(high, value))
const clean = value => String(Number(value.toFixed(4)))
const uiPoints = values => normalizePoints(values).map((value, index) => Number((index % 2 ? clamp(value, -10, 10) : value).toFixed(4)))
const svgNS = 'http://www.w3.org/2000/svg'
const plot = { left:62, top:32, width:436, height:324 }

function editor() {
  const page = document.createElement('div')
  page.className = 'devTool tweenEditor'
  page.innerHTML = `
    <div class="devHeading tweenHeading">
      <div><span class="tweenEyebrow">MOTION DESIGN</span><h1>Tween 曲线编辑器</h1><p>调整缓动节奏，实时预览动画并导出代码</p></div>
      <button type="button" id="tweenReset">${toolIcon('reset')}重置曲线</button>
    </div>
    <div class="tweenWorkspace">
      <section class="devPanel tweenCurvePanel" aria-label="缓动曲线">
        <div class="tweenSectionTitle"><h2>${toolIcon('curve')}贝塞尔曲线</h2><span id="tweenPresetName">Ease Out</span></div>
        <svg id="tweenGraph" viewBox="0 0 560 412" aria-label="缓动曲线，拖动两个控制点进行调整">
          <defs><linearGradient id="tweenCurveGradient" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#77e8db"/><stop offset="1" stop-color="#9eaaff"/></linearGradient></defs>
          <g id="tweenGrid"></g>
          <path id="tweenGuide1" class="tweenGuide"/><path id="tweenGuide2" class="tweenGuide"/>
          <path id="tweenCurve" fill="none" stroke="url(#tweenCurveGradient)" stroke-width="4"/>
          <g id="tweenEnds"><circle r="5"/><circle r="5"/></g>
          <path id="tweenCrosshair"/>
          <circle id="tweenMarker" r="6"/>
          <circle id="tweenHandle1" class="tweenHandle" r="9" tabindex="0" role="slider" aria-label="第一个控制点"/>
          <circle id="tweenHandle2" class="tweenHandle" r="9" tabindex="0" role="slider" aria-label="第二个控制点"/>
          <text x="280" y="402" text-anchor="middle" class="tweenAxis">时间进度</text>
          <text x="17" y="192" text-anchor="middle" transform="rotate(-90 17 192)" class="tweenAxis">动画进度</text>
        </svg>
        <div class="tweenPoints">
          <fieldset><legend><span class="tweenPointDot first"></span>控制点 1</legend><label>X<input id="tweenX1" aria-label="控制点 1 X" type="number" value="0" min="0" max="1" step="0.0001"></label><label>Y<input id="tweenY1" aria-label="控制点 1 Y" type="number" value="0" min="-10" max="10" step="0.0001"></label></fieldset>
          <fieldset><legend><span class="tweenPointDot second"></span>控制点 2</legend><label>X<input id="tweenX2" aria-label="控制点 2 X" type="number" value="0.58" min="0" max="1" step="0.0001"></label><label>Y<input id="tweenY2" aria-label="控制点 2 Y" type="number" value="1" min="-10" max="10" step="0.0001"></label></fieldset>
        </div>
        <div class="tweenTiming"><code id="tweenTiming"></code><button id="tweenCopyTiming" aria-label="复制 cubic-bezier" title="复制 cubic-bezier">${toolIcon('copy')}</button></div>
        <p class="tweenHelp">拖动圆点或用方向键微调。Y 可超出 0–1，制作回弹效果。</p>
      </section>
      <div class="tweenRight">
        <section class="devPanel tweenPresetsPanel">
          <div class="tweenSectionTitle"><h2>常用缓动</h2><span>点击应用</span></div>
          <div class="tweenPresets" role="group" aria-label="缓动预设"></div>
        </section>
        <section class="devPanel tweenPreviewPanel">
          <div class="tweenSectionTitle"><h2>${toolIcon('play')}动画预览</h2><label class="tweenLoop"><input id="tweenLoop" type="checkbox" checked>循环</label></div>
          <div id="tweenScene" data-mode="move" aria-label="动画效果预览">
            <div class="tweenRail"><i></i><i></i></div>
            <div class="tweenActor" aria-hidden="true"><span>✦</span></div>
            <div class="tweenSceneLabels"><span>起点</span><span>终点</span></div>
            <span class="tweenSceneMode">位移</span>
          </div>
          <div class="tweenPreviewOptions">
            <label for="tweenMode">动画属性<select id="tweenMode"><option value="move">位移</option><option value="scale">缩放</option><option value="rotate">旋转</option><option value="fade">透明度</option></select></label>
            <label for="tweenDuration">动画时长 <span><input id="tweenDuration" type="number" min="0.05" max="60" step="0.05" value="1"> 秒</span></label>
          </div>
          <div class="tweenTransport"><button id="tweenPlay" class="primary">${toolIcon('play')}播放</button><button id="tweenRestart" title="从起点重新播放">${toolIcon('reset')}</button><input id="tweenSeek" type="range" min="0" max="1000" step="1" value="0" aria-label="动画时间进度"><output id="tweenTime">0.00 / 1.00 s</output></div>
          <div class="tweenReadings"><span>时间进度 <output id="tweenInputValue">0%</output></span><span>动画进度 <output id="tweenOutputValue">0%</output></span></div>
        </section>
      </div>
    </div>
    <section class="devPanel tweenCodePanel">
      <div class="tweenSectionTitle"><div class="tweenCodeTabs" role="group" aria-label="代码类型"><button id="tweenCocosTab" aria-pressed="true">Cocos Creator 3.x</button><button id="tweenCssTab" aria-pressed="false">CSS</button></div><div class="devActions"><button id="tweenDownload">${toolIcon('download')}下载代码</button><button id="tweenCopyCode">${toolIcon('copy')}复制代码</button></div></div>
      <pre tabindex="0" aria-label="生成的动画代码"><code id="tweenCode"></code></pre>
      <p class="tweenHelp" id="tweenCodeHint">将代码用于 Cocos Creator 3.x，调用 playTween(node) 即可播放。回弹曲线的透明度会受到 0–255 范围限制。</p>
    </section>
    <div id="tweenNotice" class="devNotice" role="status" hidden></div>`

  const $ = id => page.querySelector('#' + id)
  const inputs = ['tweenX1', 'tweenY1', 'tweenX2', 'tweenY2'].map($)
  const graph = $('tweenGraph'), actor = page.querySelector('.tweenActor')
  let points = [0, 0, 0.58, 1], seconds = 1, mode = 'move', codeType = 'cocos'
  let progress = 0, playing = false, request = 0, previous = 0, drag, domain
  let noticeTimer, mounted = false

  function notice(message) {
    clearTimeout(noticeTimer)
    $('tweenNotice').hidden = !message
    $('tweenNotice').textContent = message || ''
    if (message) noticeTimer = setTimeout(() => notice(), 3000)
  }

  function getDomain() {
    const low = Math.min(0, points[1], points[3]), high = Math.max(1, points[1], points[3])
    return { low:low - (high - low) * 0.18, high:high + (high - low) * 0.18 }
  }
  function xy(x, y) {
    return [plot.left + x * plot.width, plot.top + (domain.high - y) / (domain.high - domain.low) * plot.height]
  }
  function pointAttribute(element, x, y) {
    const [cx, cy] = xy(x, y)
    element.setAttribute('cx', cx)
    element.setAttribute('cy', cy)
  }
  function line(x1, y1, x2, y2) {
    return `M${xy(x1, y1).join(',')}L${xy(x2, y2).join(',')}`
  }
  function grid() {
    const root = $('tweenGrid')
    root.replaceChildren()
    for (let i = 0; i <= 4; i++) {
      const x = i / 4, [px] = xy(x, 0)
      const path = document.createElementNS(svgNS, 'path')
      path.setAttribute('d', `M${px},${plot.top}v${plot.height}`)
      root.append(path)
      const text = document.createElementNS(svgNS, 'text')
      text.setAttribute('x', px)
      text.setAttribute('y', plot.top + plot.height + 22)
      text.setAttribute('text-anchor', 'middle')
      text.textContent = clean(x)
      root.append(text)
    }
    const step = (domain.high - domain.low) > 3 ? Math.ceil((domain.high - domain.low) / 5) : 0.25
    for (let y = Math.ceil(domain.low / step) * step; y <= domain.high; y += step) {
      const [, py] = xy(0, y)
      const path = document.createElementNS(svgNS, 'path')
      path.setAttribute('d', `M${plot.left},${py}h${plot.width}`)
      if (Math.abs(y) < 0.0001 || Math.abs(y - 1) < 0.0001) path.classList.add('tweenMainAxis')
      root.append(path)
      const text = document.createElementNS(svgNS, 'text')
      text.setAttribute('x', plot.left - 12)
      text.setAttribute('y', py + 4)
      text.setAttribute('text-anchor', 'end')
      text.textContent = clean(y)
      root.append(text)
    }
  }
  function code() {
    $('tweenTiming').textContent = cssTimingFunction(points)
    $('tweenCode').textContent = codeType === 'cocos' ? cocosTweenCode(points, seconds, mode) : cssAnimationCode(points, seconds, mode)
    $('tweenCocosTab').setAttribute('aria-pressed', codeType === 'cocos')
    $('tweenCssTab').setAttribute('aria-pressed', codeType === 'css')
    $('tweenCodeHint').textContent = codeType === 'cocos'
      ? '将代码用于 Cocos Creator 3.x，调用 playTween(node) 即可播放。回弹曲线的透明度会受到 0–255 范围限制。'
      : '将 .target 应用到页面元素。导出的动画播放一次并保留结束状态。'
  }
  function paint() {
    const value = cubicBezier(progress, points)
    pointAttribute($('tweenMarker'), progress, value)
    $('tweenCrosshair').setAttribute('d', line(progress, 0, progress, value) + line(0, value, progress, value))
    $('tweenSeek').value = Math.round(progress * 1000)
    $('tweenSeek').style.setProperty('--progress', `${progress * 100}%`)
    $('tweenTime').value = `${(progress * seconds).toFixed(2)} / ${seconds.toFixed(2)} s`
    $('tweenInputValue').value = `${(progress * 100).toFixed(1)}%`
    $('tweenOutputValue').value = `${(value * 100).toFixed(1)}%`
    actor.style.opacity = mode === 'fade' ? clamp(value, 0, 1) : 1
    actor.style.transform = mode === 'move' ? `translateX(${value * Math.max(0, $('tweenScene').clientWidth - 160)}px)`
      : mode === 'scale' ? `translateX(-50%) scale(${0.4 + value * 0.85})`
      : mode === 'rotate' ? `translateX(-50%) rotate(${value * 360}deg)` : 'translateX(-50%)'
  }
  function curve(syncInputs = true) {
    domain = drag?.domain || getDomain()
    grid()
    const [x1, y1, x2, y2] = points
    $('tweenCurve').setAttribute('d', `M${xy(0, 0).join(',')}C${xy(x1, y1).join(',')} ${xy(x2, y2).join(',')} ${xy(1, 1).join(',')}`)
    $('tweenGuide1').setAttribute('d', line(0, 0, x1, y1))
    $('tweenGuide2').setAttribute('d', line(1, 1, x2, y2))
    pointAttribute($('tweenHandle1'), x1, y1)
    pointAttribute($('tweenHandle2'), x2, y2)
    pointAttribute($('tweenEnds').children[0], 0, 0)
    pointAttribute($('tweenEnds').children[1], 1, 1)
    for (let i = 0; i < 2; i++) $('tweenHandle' + (i + 1)).setAttribute('aria-valuetext', `X ${clean(points[i * 2])}, Y ${clean(points[i * 2 + 1])}`)
    if (syncInputs) inputs.forEach((input, index) => { input.value = clean(points[index]) })
    let selected
    page.querySelectorAll('[data-tween-preset]').forEach(button => {
      const preset = easingPresets[Number(button.dataset.tweenPreset)]
      const matches = preset.points.every((v, i) => Math.abs(v - points[i]) < 0.00005)
      button.setAttribute('aria-pressed', matches)
      if (matches) selected = preset.name
    })
    $('tweenPresetName').textContent = selected || '自定义曲线'
    code()
    paint()
  }
  function stop() {
    playing = false
    cancelAnimationFrame(request)
    request = previous = 0
    $('tweenPlay').innerHTML = toolIcon('play') + '播放'
    $('tweenPlay').setAttribute('aria-label', '播放动画')
  }
  function tick(now) {
    if (!playing || !mounted) return
    if (previous) progress += (now - previous) / (seconds * 1000)
    previous = now
    if (progress >= 1) {
      if ($('tweenLoop').checked) progress %= 1
      else { progress = 1; stop() }
    }
    paint()
    if (playing) request = requestAnimationFrame(tick)
  }
  function start() {
    if (!mounted) return
    if (progress >= 1) progress = 0
    playing = true
    previous = 0
    $('tweenPlay').innerHTML = toolIcon('pause') + '暂停'
    $('tweenPlay').setAttribute('aria-label', '暂停动画')
    cancelAnimationFrame(request)
    request = requestAnimationFrame(tick)
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      notice('已复制到剪贴板')
    } catch {
      const fallback = document.createElement('textarea')
      fallback.value = text
      fallback.style.cssText = 'position:fixed;left:-10000px'
      page.append(fallback)
      fallback.select()
      const copied = document.execCommand('copy')
      fallback.remove()
      notice(copied ? '已复制到剪贴板' : '复制失败，请在代码区域选中并复制')
    }
  }

  easingPresets.forEach((preset, index) => {
    const button = document.createElement('button')
    button.dataset.tweenPreset = index
    const [x1, y1, x2, y2] = preset.points
    button.innerHTML = `<svg viewBox="0 0 52 42" aria-hidden="true"><path d="M4 35H48M4 35V7"/><path d="M4,35 C${4 + x1 * 44},${35 - y1 * 28} ${4 + x2 * 44},${35 - y2 * 28} 48,7"/></svg><span></span>`
    button.querySelector('span').textContent = preset.name
    button.onclick = () => { points = [...preset.points]; curve() }
    page.querySelector('.tweenPresets').append(button)
  })
  inputs.forEach((input, index) => {
    input.oninput = () => {
      if (input.value === '' || !Number.isFinite(input.valueAsNumber)) return
      const candidate = [...points]
      candidate[index] = input.valueAsNumber
      points = uiPoints(candidate)
      curve(false)
    }
    input.onchange = () => {
      if (index % 2 && Math.abs(input.valueAsNumber) > 10) notice('Y 控制点已限制在 -10 到 10 之间')
      curve()
    }
  })
  for (let index = 0; index < 2; index++) {
    const handle = $('tweenHandle' + (index + 1))
    handle.onpointerdown = event => {
      event.preventDefault()
      handle.focus()
      drag = { index, domain:getDomain(), pointer:event.pointerId }
      graph.setPointerCapture(event.pointerId)
    }
    handle.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const amount = event.shiftKey ? 0.1 : 0.01
      const component = index * 2 + (['ArrowUp', 'ArrowDown'].includes(event.key) ? 1 : 0)
      const candidate = [...points]
      candidate[component] += ['ArrowLeft', 'ArrowDown'].includes(event.key) ? -amount : amount
      points = uiPoints(candidate)
      curve()
    }
  }
  graph.onpointermove = event => {
    if (!drag || drag.pointer !== event.pointerId) return
    const matrix = graph.getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const candidate = [...points]
    candidate[drag.index * 2] = clamp((point.x - plot.left) / plot.width, 0, 1)
    candidate[drag.index * 2 + 1] = clamp(drag.domain.high - (point.y - plot.top) / plot.height * (drag.domain.high - drag.domain.low), drag.domain.low, drag.domain.high)
    points = uiPoints(candidate)
    curve()
  }
  function finishDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointer)) return
    const pointer = drag.pointer
    drag = undefined
    if (graph.hasPointerCapture(pointer)) graph.releasePointerCapture(pointer)
    curve()
  }
  graph.onpointerup = finishDrag
  graph.onpointercancel = finishDrag
  graph.onlostpointercapture = finishDrag
  $('tweenPlay').onclick = () => playing ? stop() : start()
  $('tweenRestart').onclick = () => { progress = 0; paint(); start() }
  $('tweenSeek').oninput = () => { stop(); progress = Number($('tweenSeek').value) / 1000; paint() }
  $('tweenDuration').oninput = () => {
    const value = $('tweenDuration').valueAsNumber
    if (!Number.isFinite(value) || value < 0.05 || value > 60) return
    seconds = value
    code()
    paint()
  }
  $('tweenDuration').onchange = () => { $('tweenDuration').value = seconds }
  $('tweenMode').onchange = () => {
    mode = $('tweenMode').value
    $('tweenScene').dataset.mode = mode
    page.querySelector('.tweenSceneMode').textContent = $('tweenMode').selectedOptions[0].textContent
    code()
    paint()
  }
  $('tweenReset').onclick = () => { points = [0, 0, 0.58, 1]; curve() }
  $('tweenCocosTab').onclick = () => { codeType = 'cocos'; code() }
  $('tweenCssTab').onclick = () => { codeType = 'css'; code() }
  $('tweenCopyTiming').onclick = () => copy(cssTimingFunction(points))
  $('tweenCopyCode').onclick = () => copy($('tweenCode').textContent)
  $('tweenDownload').onclick = () => download(new Blob([$('tweenCode').textContent], { type:'text/plain;charset=utf-8' }), codeType === 'cocos' ? 'starkit-tween.ts' : 'starkit-tween.css')

  return root => {
    root.append(page)
    mounted = true
    curve()
    const resize = new ResizeObserver(paint)
    resize.observe($('tweenScene'))
    return () => {
      stop()
      finishDrag()
      mounted = false
      resize.disconnect()
      notice()
    }
  }
}

let mount
export function mountTween(root) {
  mount ??= editor()
  return mount(root)
}
