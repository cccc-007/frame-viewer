import { droppedFiles, openStill, pathOf, resources } from './files.js'
import { openWebP } from './webp.js'
import { viewport, fillSlider, changeIcon } from './viewport.js'

const $ = id => document.getElementById(id)
const view = viewport()
const seek = $('seek'), speed = $('speed'), loop = $('loop')
let current, media, load, frame = 0, frameCount = 0, duration = 0, time = 0
let playing = false, lastTick = 0, request = 0
const items = []

function report(error) {
  $('error').hidden = !error
  $('error').querySelector('span').textContent = error?.message || error || ''
}
$('dismiss').onclick = () => report()

function clock(t) {
  const pad = n => String(n).padStart(2, '0')
  const cs = Math.floor(t * 100 + 1e-6)
  return pad(Math.floor(cs/6000)) + ':' + pad(Math.floor(cs/100)%60) + '.' + pad(cs%100)
}
function frameAt(t) {
  const times = media?.frameTimes
  if (!times) return Math.min(frameCount - 1, Math.floor(t * 60 + 1e-7))
  let low = 0, high = times.length
  while (high > low + 1) {
    const mid = (high + low) >>> 1
    if (times[mid] <= t) low = mid
    else high = mid
  }
  return low
}
function position(seconds, force = false) {
  time = Math.max(0, Math.min(seconds, duration))
  const next = frameAt(time)
  if (force || next !== frame || !media?.frameTimes) view.render(time)
  frame = next
  $('time').textContent = clock(time)
  $('frame').textContent = frame + 1
  seek.value = time
  seek.setAttribute('aria-valuetext', clock(time))
  fillSlider(seek)
}
function tick(now) {
  if (!playing) return
  const next = time + Math.max(0, now - lastTick) * speed.valueAsNumber / 1000
  lastTick = now
  try {
    if (next >= duration && !loop.checked) {
      position(duration)
      play(false)
    } else {
      position(next % duration)
      request = requestAnimationFrame(tick)
    }
  } catch (error) {
    play(false)
    report(error)
  }
}
function play(want) {
  cancelAnimationFrame(request)
  playing = want && duration > 0
  if (playing) {
    if (time >= duration) position(0)
    lastTick = performance.now()
    request = requestAnimationFrame(tick)
  }
  changeIcon($('play'), playing ? 'pause' : 'play', playing ? '暂停 (空格)' : '播放 (空格)')
  $('state').classList.toggle('playing', playing)
  $('state').textContent = playing ? '播放中' : !duration ? '静态' : time >= duration ? '已结束' : '已暂停'
}
function jump(t) {
  if (!duration) return
  position(t)
  play(false)
}
function step(by) {
  const i = frame + by
  if (i < 0) return jump(loop.checked ? media.frameTimes?.at(-1) ?? (frameCount-1)/60 : 0)
  if (i >= frameCount) return jump(loop.checked ? 0 : duration)
  jump(media.frameTimes?.[i] ?? i / 60)
}
$('play').onclick = () => play(!playing)
$('prev').onclick = () => step(-1)
$('next').onclick = () => step(1)
seek.oninput = () => jump(seek.valueAsNumber)
loop.onchange = () => $('repeat').setAttribute('aria-pressed', loop.checked)
$('repeat').onclick = () => { loop.checked = !loop.checked; loop.onchange() }
const presets = document.querySelectorAll('[data-speed]')
speed.oninput = () => {
  $('speedValue').value = speed.valueAsNumber.toFixed(2) + '×'
  fillSlider(speed)
  for (const el of presets) el.setAttribute('aria-pressed', Number(el.dataset.speed) === speed.valueAsNumber)
}
for (const el of presets) el.onclick = () => { speed.value = el.dataset.speed; speed.oninput() }
$('speedReset').onclick = () => { speed.value = 1; speed.oninput() }
speed.oninput()

function updateClip() {
  duration = media?.duration || 0
  frameCount = media ? media.frameCount || Math.max(1, Math.ceil(duration * 60)) : 0
  $('duration').textContent = clock(duration)
  $('total').textContent = frameCount
  $('frame').style.setProperty('--digits', String(frameCount).length + 'ch')
  seek.max = duration || 1
  for (const id of ['seek','play','prev','next']) $(id).disabled = !duration
  $('status').hidden = !media
  if (media) {
    $('size').textContent = media.width + ' × ' + media.height
    const fps = Math.round(frameCount / duration * 100) / 100
    $('fps').textContent = media.version ? 'Spine ' + media.version : (duration ? fps + ' FPS' : current.type)
    $('fps').title = media.version ? 'Spine 按每秒 60 帧步进' : '平均帧率'
    current.row.querySelector('small').textContent = current.type + '  ·  ' + $('size').textContent + (duration ? '  ·  ' + clock(duration) : '')
  }
  view.set(media)
  frame = -1
  position(0)
  play(true)
}
function selectOptions(id, names, value, placeholder) {
  const el = $(id)
  el.replaceChildren(...(names.length ? names.map(name => new Option(name, name)) : [new Option(placeholder, '')]))
  el.disabled = !names.length
  el.value = value
}
for (const id of ['skin', 'animation']) $(id).onchange = e => {
  if (!media?.version) return
  try {
    if (id === 'animation') media.setAnimation(e.target.value)
    else media.setSkin(e.target.value)
    report()
    updateClip()
  } catch (error) { play(false); report(error) }
}
$('pma').onchange = () => {
  if (!media?.version) return
  current.pma = $('pma').checked
  media.setPma(current.pma)
  thumbnail(current)
  view.render()
}

function thumbnail(item) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const ctx = canvas.getContext('2d')
  const scale = 96 / Math.max(media.width, media.height)
  ctx.translate((96 - media.width * scale)/2, (96 - media.height * scale)/2)
  ctx.scale(scale,scale)
  media.draw(ctx,0)
  const img = new Image()
  img.alt = ''
  img.src = canvas.toDataURL('image/png')
  item.row.querySelector('.thumb').replaceChildren(img)
}
async function select(item) {
  load?.abort()
  load = new AbortController()
  const signal = load.signal
  report()
  play(false)
  media?.destroy()
  media = null
  current = item
  for (const other of items) {
    other.row.classList.toggle('selected', other === current)
    other.row.querySelector('.choose').setAttribute('aria-pressed', other === current)
  }
  $('spineSettings').hidden = true
  $('empty').hidden = !!item
  $('loading').hidden = !item
  updateClip()
  if (!item) return
  item.row.scrollIntoView({block:'nearest'})
  try {
    let player
    if (item.type === 'WebP') player = await openWebP(item.file, signal)
    else if (item.type === 'Spine') {
      const {openSpine} = await import('./spine.js')
      signal.throwIfAborted()
      player = await openSpine(item.file, item.files, item.pma)
    } else player = await openStill(item.file)
    if (signal.aborted) return player.destroy()
    media = player
    if (media.version) {
      $('spineSettings').hidden = false
      $('pma').checked = media.pma
      selectOptions('animation', media.animations, media.animation, '初始姿势')
      selectOptions('skin', media.skins, media.skin, '默认')
    }
    thumbnail(item)
    updateClip()
  } catch (error) {
    if (signal.aborted) return
    media?.destroy()
    media = null
    updateClip()
    $('spineSettings').hidden = true
    $('empty').hidden = false
    item.row.querySelector('small').textContent = '加载失败 · 点击重试'
    report(error)
  } finally {
    if (!signal.aborted) $('loading').hidden = true
  }
}

function refresh() {
  $('count').textContent = items.length
  $('clear').disabled = !items.length
  $('sample').hidden = items.length > 0
}
function remove(item) {
  const index = items.indexOf(item)
  item.row.remove()
  items.splice(index,1)
  refresh()
  if (item === current) select(items[index] || items.at(-1))
}
function clear() {
  items.length = 0
  $('list').replaceChildren()
  refresh()
  select(null)
}
$('clear').onclick = () => { ++importing; clear() }
function add(item) {
  const row = document.createElement('div')
  row.className = 'item'
  row.innerHTML = '<button class="choose"><span class="thumb checker"><svg class="icon"><use href="icons.svg#image"/></svg></span><span class="description"><span class="info"><span class="filename"></span></span><small></small></span></button><button class="iconbtn remove" title="移除" aria-label="移除"><svg class="icon"><use href="icons.svg#x"/></svg></button>'
  const name = item.file.name
  row.querySelector('.filename').textContent = name
  row.querySelector('small').textContent = item.type
  if (item.demo) row.querySelector('.info').insertAdjacentHTML('beforeend','<span class="tag">示例</span>')
  const choose = row.querySelector('.choose')
  choose.title = pathOf(item.file)
  choose.onclick = () => { drawer(false); select(item) }
  row.querySelector('.remove').onclick = () => remove(item)
  item.row = row
  items.push(item)
  $('list').append(row)
}
let importing = 0
async function importFiles(input, demo = false) {
  const task = ++importing
  try {
    const files = await input
    const list = await resources(files)
    if (task !== importing) return
    if (!list.length) throw new Error('未找到可预览的文件。Spine 需同时导入骨骼、图集和贴图。')
    if (current?.demo) clear()
    for (const item of list) add({ ...item, demo })
    drawer(false)
    refresh()
    await select(items[items.length - list.length])
  } catch (error) {
    if (task === importing) report(error)
  }
}
async function sample() {
  const response = await fetch('fox.webp')
  if (!response.ok) throw new Error('示例动画加载失败，请导入本地资源。')
  return [new File([await response.blob()], '小狐狸.webp', { type:'image/webp' })]
}
$('sample').onclick = () => importFiles(sample(), true)
$('open').onclick = $('drop').onclick = $('browse').onclick = () => $('files').click()
$('openFolder').onclick = () => $('folders').click()
for (const id of ['files','folders']) $(id).onchange = e => {
  if (e.target.files.length) importFiles([...e.target.files])
  e.target.value = ''
}

document.ondragover = e => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  e.dataTransfer.dropEffect = 'copy'
  $('overlay').hidden = false
}
document.ondragleave = e => { if (!e.relatedTarget) $('overlay').hidden = true }
document.ondrop = e => {
  e.preventDefault()
  $('overlay').hidden = true
  importFiles(droppedFiles(e.dataTransfer))
}
function drawer(open) {
  document.body.classList.toggle('drawer', open)
  $('menu').setAttribute('aria-expanded', open)
  $('veil').hidden = !open
}
$('menu').onclick = () => drawer(!document.body.classList.contains('drawer'))
$('veil').onclick = () => drawer(false)
matchMedia('(max-width:940px)').onchange = () => drawer(false)
$('keyboard').onclick = () => $('help').showModal()
$('help').onclick = e => { if (e.target === $('help')) $('help').close() }
$('closeHelp').onclick = () => $('help').close()
let keyboardFocus = false
document.addEventListener('pointerdown', () => { keyboardFocus = false }, true)
document.addEventListener('keydown', e => {
  if (e.key === 'Tab') keyboardFocus = true
  const key = e.key.toLowerCase()
  if ($('help').open) {
    if (key === '?') $('help').close()
    return
  }
  if (key === 'escape') {
    drawer(false)
    if (document.querySelector('main.expanded')) $('fullscreen').click()
    return
  }
  if ((e.ctrlKey || e.metaKey) && key === 'o') {
    e.preventDefault()
    $('open').click()
    return
  }
  if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches('select')) return
  if (keyboardFocus && e.target.matches('input[type=range]:not(#seek)') && ['arrowleft','arrowright','home','end'].includes(key)) return
  if (key === ' ' && keyboardFocus && e.target.matches('button,summary,input[type=checkbox]')) return
  const actions = {
    ' ': () => $('play').click(), arrowleft: () => $('prev').click(), arrowright: () => $('next').click(),
    home: () => jump(0), end: () => jump(duration), l: () => $('repeat').click(),
    h: () => $('hand').click(), g: () => $('axis').click(), f: () => view.fit(), '0': () => view.fit(true),
    '?': () => $('keyboard').click()
  }
  if (Object.hasOwn(actions,key)) {
    e.preventDefault()
    if (!e.repeat || key.startsWith('arrow')) actions[key]()
  }
})
clear()
$('sample').click()
