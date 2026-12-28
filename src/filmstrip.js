import { createThumbnails } from './thumbnails.js'

// Adjacent cells always represent frames from that source. The highlighted
// column shows either each track's independent choice or a shared instant.
export function filmstrip(group, activate, jump) {
  const { players } = group
  const root = document.getElementById('filmstrip')
  let time = 0, active, slots = 0

  function rowFor(player, track) {
    const decoder = createThumbnails(player)
    const row = document.createElement('div')
    row.className = 'filmRow'
    row.dataset.track = track
    row.innerHTML = '<button class="trackName"><b></b><span></span><small></small></button>' +
      '<input type="number" min="1" step="1" inputmode="numeric" hidden><div class="filmFrames"></div>'
    const name = row.querySelector('.trackName'), frames = row.lastElementChild
    const input = row.querySelector('input')
    input.setAttribute('aria-label', 'ABCD'[track] + ' 路起始帧')
    const currentIndex = () => player.frameAt(group.sourceTime(player, time))
    name.querySelector('b').textContent = 'ABCD'[track]
    name.querySelector('span').textContent = player.item.file.name
    name.title = '选择 ' + player.item.file.name + ' 作为逐帧分析对象'
    name.onclick = () => activate(player)
    frames.title = '点击定位，拖动或滚轮逐帧查看'
    root.append(row)

    function visit(index) {
      activate(player)
      const frame = Math.max(group.firstFrame(player), Math.min(player.frameCount - 1, index))
      jump(group.elapsedTime(player, player.frameStart(frame)))
    }
    input.onfocus = () => {
      activate(player)
      input.select()
    }
    input.oninput = () => {
      if (input.value && input.validity.valid) visit(input.valueAsNumber - 1)
    }
    input.onblur = () => { input.value = currentIndex() + 1 }
    input.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault()
        if (input.reportValidity()) input.blur()
      }
    }
    frames.onwheel = e => {
      e.preventDefault()
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      visit(currentIndex() + Math.sign(delta))
    }
    let drag
    frames.onpointerdown = e => {
      if (e.button || drag) return
      frames.setPointerCapture(e.pointerId)
      drag = { x:e.clientX, index:currentIndex(), hit:e.target.closest('[data-frame]')?.dataset.frame }
    }
    frames.onpointermove = e => {
      if (!drag || !frames.hasPointerCapture(e.pointerId)) return
      const by = Math.round((drag.x - e.clientX) * slots / frames.clientWidth)
      if (by === (drag.by || 0)) return
      drag.by = by
      visit(drag.index + by)
    }
    frames.onpointerup = e => {
      if (drag?.hit && drag.by === undefined && frames.hasPointerCapture(e.pointerId)) visit(drag.hit - 1)
      drag = null
    }
    frames.onpointercancel = frames.onlostpointercapture = () => { drag = null }
    frames.onclick = e => {
      const hit = e.target.closest('[data-frame]')
      if (!e.detail && hit) visit(hit.dataset.frame - 1)
    }

    const cells = new Map()
    let last, oldRate
    function paint(i, canvas) {
      const cell = cells.get(i)
      if (cell && cell.firstChild !== canvas) cell.replaceChildren(canvas)
    }
    function render(index, anchor) {
      name.setAttribute('aria-pressed', player === active)
      const first = group.firstFrame(player)
      const key = [index, anchor, slots, first, group.picking, group.aligned].join('/')
      if (key === last && player.stepRate === oldRate) return
      last = key
      input.hidden = !group.picking
      input.max = player.frameCount
      if (group.picking && document.activeElement !== input) input.value = index + 1
      name.querySelector('small').textContent = (player.stepRate ? '≈' : '') + (index + 1) + ' / ' + player.frameCount
      const start = index - anchor, end = Math.min(start + slots, player.frameCount)
      for (const [i, cell] of cells) {
        if (i < Math.max(first, start) || i >= end || oldRate !== player.stepRate) {
          cell.remove()
          cells.delete(i)
        }
      }
      oldRate = player.stepRate
      const visible = []
      for (let i = Math.max(first, start); i < end; i++) {
        let cell = cells.get(i)
        if (!cell) {
          cell = document.createElement('button')
          cell.dataset.frame = i + 1
          const title = '第 ' + (i + 1) + ' 帧 · ' + player.frameStart(i).toFixed(3) + ' s'
          cell.title = title
          cell.setAttribute('aria-label', title)
          frames.insertBefore(cell, frames.children[visible.length] || null)
          cells.set(i, cell)
        }
        cell.style.gridColumn = i - start + 1
        cell.setAttribute('aria-current', i === index)
        cell.classList.toggle('alignedStart', !group.picking && group.aligned && i === first)
        cell.tabIndex = i === index ? 0 : -1
        visible.push(i)
      }
      visible.sort((a,b) => Math.abs(a-index) - Math.abs(b-index))
      for (let i = end; i < Math.min(end + 4, player.frameCount); i++) visible.push(i)
      decoder.request(visible, paint)
    }
    function hide() {
      last = null
      decoder.request([])
    }
    return { frames, render, hide, destroy:decoder.destroy }
  }
  const rows = players.map(rowFor)
  function update(seconds, selected) {
    time = seconds
    active = selected
    if (!slots || root.hidden) return
    const indices = players.map(p => p.frameAt(group.sourceTime(p, time)))
    const remaining = Math.max(...players.map((p,i) => p.frameCount - 1 - indices[i]))
    const past = Math.max(...players.map((p,i) => indices[i] - group.firstFrame(p)))
    const anchor = Math.min(past, Math.max(Math.floor(slots / 2), slots - 1 - remaining))
    rows.forEach((row,i) => row.render(indices[i], anchor))
  }
  const resize = new ResizeObserver(() => {
    if (root.hidden) {
      for (const row of rows) row.hide()
      return
    }
    const {clientWidth, clientHeight} = rows[0].frames
    slots = Math.max(1, Math.round(clientWidth / Math.max(56, clientHeight * 1.78)))
    root.style.setProperty('--slots', slots)
    update(time, active)
  })
  resize.observe(rows[0].frames)
  function destroy() {
    resize.disconnect()
    for (const row of rows) row.destroy()
    root.replaceChildren()
  }
  return { update, destroy }
}
