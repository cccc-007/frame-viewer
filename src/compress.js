import { droppedFiles } from './files.js'
import { bytes, previewImage } from './image-preview.js'
import { customSize } from './image-size.js'

const supported = /\.(png|jpe?g|webp|avif)$/i
const icon = name => `<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`

async function api(path, options) {
  const response = await fetch('/api/' + path, options)
  const body = await response.json().catch(() => null)
  if (!body) throw new Error('未找到图片压缩服务，请重启星匣的 Node.js 服务。')
  if (!response.ok) throw new Error(body.error || '操作失败，请重试。')
  return body
}

function percent(before, after) {
  return (after > before ? '增加 ' : '节省 ') + (Math.abs(after - before) / before * 100).toFixed(1) + '%'
}

function createRow(item, remove) {
  const row = document.createElement('div')
  row.className = 'compressRow'
  row.innerHTML = `
    <button data-preview><img loading="lazy" alt=""><span><strong></strong><small></small><small class="targetSize" hidden></small></span></button>
    <div class="fileChange"><span></span><small></small></div>
    <button class="iconbtn" data-remove title="移除图片" aria-label="移除图片">${icon('x')}</button>`
  row.querySelector('img').src = '/api/thumb/' + item.id
  row.querySelector('strong').textContent = item.name
  row.querySelector('small').textContent = `${item.format.toUpperCase()} · ${item.width} × ${item.height} · ${bytes(item.size)}`
  const button = row.querySelector('[data-preview]')
  const change = row.querySelector('.fileChange')
  const del = row.querySelector('[data-remove]')
  del.onclick = () => remove(item.id)
  let last
  function update(data, busy) {
    del.disabled = busy
    const { result, state, error } = data
    const key = result?.jobId || state
    if (key === last) return
    last = key
    row.dataset.state = state
    button.title = item.name + (result ? ' · 对比压缩前后' : ' · 预览原图')
    button.onclick = () => previewImage(data)
    row.querySelector('a')?.remove()
    const [size, detail] = change.children
    if (!result) {
      size.textContent = error ? '失败' : state === 'working' ? '压缩中…' : '待压缩'
      detail.textContent = error || ''
      detail.title = error || ''
      return
    }
    size.textContent = `${result.format.toUpperCase()} · ${bytes(result.size)}`
    const dimensions = `${result.width} × ${result.height}`
    detail.textContent = dimensions + ' · ' + (result.retained ? '保留原图' : percent(data.size, result.size))
    detail.title = dimensions
    detail.className = result.saved < 0 ? 'larger' : ''
    const link = document.createElement('a')
    link.className = 'iconbtn'
    link.title = '下载 ' + result.name
    link.setAttribute('aria-label', link.title)
    link.href = '/api/download/' + data.id
    link.download = result.name
    link.innerHTML = icon('download')
    del.before(link)
  }
  return { row, update, target: row.querySelector('.targetSize') }
}

function compressor() {
  const page = document.createElement('div')
  page.className = 'compressor'
  page.innerHTML = `
    <section class="compressPanel compressQueue">
      <div class="compressHeading">
        <h2>${icon('image')}图片队列 <span id="compressCount">0</span></h2>
        <button id="compressClear" title="清空队列，已输出的文件会保留">${icon('trash')}清空</button>
      </div>
      <div id="compressDrop">
        <img src="art-compress.svg" alt="">
        <div><strong>拖入图片或文件夹</strong><small>静态 PNG、JPG、WebP、AVIF · 单张 ≤ 50 MB</small></div>
        <div class="compressActions">
          <button id="compressAdd">${icon('plus')}添加图片</button>
          <button id="compressFolder">${icon('folder')}选择文件夹</button>
        </div>
        <input type="file" id="compressFiles" multiple accept=".png,.jpg,.jpeg,.webp,.avif" hidden>
        <input type="file" id="compressDir" multiple webkitdirectory hidden>
      </div>
      <div class="compressNotice" hidden><span id="compressMessage" role="alert"></span>
        <button id="compressRetry">重新连接</button>
        <button id="dismissNotice" class="iconbtn" aria-label="关闭提示">${icon('x')}</button>
      </div>
      <div class="compressSummary" hidden>
        <span id="compressStats" role="status"></span>
        <div class="compressActions">
          <button id="compressOutput" title="打开结果文件夹">${icon('folder')}结果目录</button>
          <a id="compressZip" href="/api/download-all" download>${icon('download')}下载 ZIP</a>
        </div>
      </div>
      <div id="compressList"></div>
      <small id="compressHint">${icon('shield')}由本机服务处理，原始文件不会被覆盖</small>
    </section>
    <form class="compressPanel compressOptions">
      <div class="compressHeading">
        <h2>${icon('sliders')}压缩设置</h2>
        <button type="reset">${icon('reset')}重置</button>
      </div>
      <fieldset>
        <div class="compressQuality"><label for="compressQuality">压缩质量</label>
          <span><output for="compressQuality"></output> / 100</span>
        </div>
        <input id="compressQuality" type="range" min="1" max="100" value="80">
        <div class="compressPresets">
          <button type="button" data-quality="60">体积优先</button>
          <button type="button" data-quality="80">均衡推荐</button>
          <button type="button" data-quality="95">画质优先</button>
        </div>
        <label for="compressFormat">输出格式</label>
        <select id="compressFormat">
          <option value="original">保持原格式</option>
          <option value="webp">WebP</option><option value="avif">AVIF</option>
          <option value="png">PNG</option><option value="jpeg">JPG（透明区域填白）</option>
        </select>
        <div class="sizeLine">
          <span>输出尺寸 <small>px</small></span>
          <div class="sizeTabs" role="group" aria-label="输出尺寸模式">
            <label><input type="radio" name="sizeMode" id="sizeEdge" checked>最长边</label>
            <label><input type="radio" name="sizeMode" id="sizeCustom">自定义</label>
          </div>
        </div>
        <div id="edgeOptions">
          <input id="compressEdge" type="number" min="0" max="20000" aria-label="最长边" placeholder="保持原尺寸" list="edgeValues">
          <datalist id="edgeValues">${[3840, 2560, 1920, 1280, 800, 512].map(n => `<option value="${n}">`).join('')}</datalist>
          <small>等比缩小，不放大小图。留空或填 0 保持原尺寸。</small>
        </div>
        <div id="customOptions" hidden>
          <div class="sizePair">
            <label>宽<input id="compressWidth" type="number" min="1" max="20000" inputmode="numeric" placeholder="自动"></label>
            <span>×</span>
            <label>高<input id="compressHeight" type="number" min="1" max="20000" inputmode="numeric" placeholder="自动"></label>
          </div>
          <select id="compressFit" aria-label="尺寸适配方式" hidden>
            <option value="contain">等比补边 · 保留完整画面</option>
            <option value="cover">居中裁剪 · 铺满画面</option>
            <option value="fill">拉伸 · 强制匹配宽高</option>
          </select>
          <small id="sizeHelp" aria-live="polite"></small>
        </div>
        <label class="compressKeep">
          <span>避免文件变大<small>同格式且无需缩放时，保留较小的版本</small></span>
          <input id="compressKeep" type="checkbox" checked>
        </label>
      </fieldset>
      <progress id="compressProgress" hidden></progress>
      <button id="compressStart" type="submit" disabled>${icon('compress')}<span>开始压缩</span></button>
      <button id="compressStop" type="button" hidden>停止压缩</button>
    </form>`

  const find = selector => page.querySelector(selector)
  const $ = id => find('#' + id)
  const form = find('form')
  const quality = $('compressQuality')
  const width = $('compressWidth'), height = $('compressHeight'), fit = $('compressFit')
  const list = $('compressList')
  const rows = new Map()
  let items = [], job, editing = false, busy = false, online = false, timer, version = 0
  const local = ['localhost', '127.0.0.1'].includes(location.hostname)

  function notice(text = '') {
    $('compressMessage').textContent = text
    find('.compressNotice').hidden = !text
    $('compressRetry').hidden = online || !local
    $('dismissNotice').hidden = !online
  }

  function settings() {
    find('output').value = quality.value
    quality.style.setProperty('--progress', (quality.value - 1) / 99 * 100 + '%')
    for (const button of page.querySelectorAll('[data-quality]')) {
      button.setAttribute('aria-pressed', button.dataset.quality === quality.value)
    }
  }
  for (const button of page.querySelectorAll('[data-quality]')) {
    button.onclick = () => { quality.value = button.dataset.quality; settings() }
  }
  function outputOptions() {
    const format = $('compressFormat').value
    return $('sizeCustom').checked ? {
      format, width: width.value ? width.valueAsNumber : undefined,
      height: height.value ? height.valueAsNumber : undefined, fit: fit.value
    } : { format, maxEdge: Number($('compressEdge').value) }
  }

  function updateSize() {
    const custom = $('sizeCustom').checked
    $('edgeOptions').hidden = $('compressEdge').disabled = custom
    $('customOptions').hidden = width.disabled = height.disabled = !custom
    fit.hidden = fit.disabled = !custom || !width.value || !height.value
    const options = outputOptions()
    let error = ''
    if (custom && (!width.validity.valid || !height.validity.valid)) error = '宽高需填写 1–20000 的整数'
    for (const item of items) {
      const target = rows.get(item.id).target
      target.hidden = true
      if (!custom || error) continue
      try {
        const size = customSize(item, options)
        if (!size || (item.result?.width === size.width && item.result.height === size.height)) continue
        target.textContent = `预计输出 ${size.width} × ${size.height}`
        target.hidden = false
      } catch (e) {
        error = e.message
      }
    }
    const help = $('sizeHelp')
    help.classList.toggle('invalid', !!error)
    help.textContent = error || (fit.hidden ? '至少填写一边，另一边自动等比计算，可放大。'
      : { contain:'居中显示，空白区域填透明，JPG 填白。', cover:'保持比例，裁去超出目标尺寸的部分。', fill:'按指定宽高输出，画面比例可能改变。' }[fit.value])
    $('compressStart').disabled = busy || editing || job?.state === 'running' || !online ||
      !items.length || !!error || (custom && !width.value && !height.value)
  }
  for (const input of [$('sizeEdge'), $('sizeCustom'), width, height, fit, $('compressFormat')]) {
    input.oninput = updateSize
  }
  // The native reset event fires before the browser restores control values.
  form.onreset = () => setTimeout(() => { settings(); updateSize() }, 0)
  quality.oninput = settings
  settings()

  function render() {
    const running = job?.state === 'running'
    const locked = busy || editing || running || !online
    const count = items.length
    page.classList.toggle('hasImages', !!count)
    $('compressAdd').disabled = $('compressFolder').disabled = locked
    $('compressCount').textContent = count
    $('compressClear').disabled = locked || !count
    find('fieldset').disabled = find('[type=reset]').disabled = locked
    find('#compressStart span').textContent = running ? `已处理 ${job.processed} / ${job.total}`
      : busy || editing ? '处理中…' : count ? `开始压缩 · ${count} 张` : '开始压缩'
    $('compressStop').hidden = $('compressProgress').hidden = !running
    if (running) {
      $('compressProgress').max = job.total
      $('compressProgress').value = job.processed
      $('compressStop').disabled = busy || job.cancel
      $('compressStop').textContent = job.cancel ? '当前图片完成后停止' : '停止压缩'
    }

    let before = 0, after = 0, done = 0, total = 0
    const ids = new Set()
    for (const item of items) {
      total += item.size
      if (item.result) {
        before += item.size
        after += item.result.size
        done++
      }
      ids.add(item.id)
      if (!rows.has(item.id)) {
        const entry = createRow(item, id => perform(() => api('items/' + id, { method:'DELETE' })))
        rows.set(item.id, entry)
        list.append(entry.row)
      }
      rows.get(item.id).update(item, locked)
    }
    for (const [id, entry] of rows) {
      if (!ids.has(id)) { entry.row.remove(); rows.delete(id) }
    }
    updateSize()
    find('.compressSummary').hidden = !count
    find('.compressSummary .compressActions').hidden = !done || running
    const stats = done ? `${done} 张 · ${bytes(before)} → ${bytes(after)} · ${percent(before, after)}`
      : `共 ${bytes(total)} · 点击缩略图预览${running ? '' : '原图'}`
    $('compressStats').textContent = (job?.state === 'cancelled' ? '已停止 · ' : '') + stats
    $('compressHint').lastChild.textContent = done ? '点击图片对比压缩前后，清空队列会保留结果文件' : '由本机服务处理，原始文件不会被覆盖'
  }

  async function refresh() {
    clearTimeout(timer)
    if (busy || !page.isConnected) return
    const request = ++version
    try {
      const state = await api('state')
      if (request !== version) return
      if (!online) notice()
      online = true
      items = state.items
      job = state.job
      editing = state.editing
      if (job?.state === 'running' || editing) timer = setTimeout(refresh, 400)
    } catch (error) {
      if (request !== version) return
      online = false
      notice(error.message)
    }
    render()
  }

  async function perform(action) {
    if (busy || !online) return
    ++version
    busy = true
    notice()
    render()
    try { await action() }
    catch (error) { notice(error.message) }
    finally {
      busy = false
      await refresh()
    }
  }

  async function addFiles(input) {
    const files = Array.from(await input).filter(file => supported.test(file.name))
    if (!files.length) throw new Error('未找到支持的图片，请选择静态 PNG、JPG、WebP 或 AVIF。')
    const errors = []
    const valid = files.filter(file => {
      if (file.size <= 50 * 1024 * 1024) return true
      errors.push(file.name + ' 超过 50 MB')
      return false
    })
    const batch = valid.slice(0, 500 - items.length)
    if (valid.length > batch.length) errors.push('队列上限为 500 张，超出部分已跳过')
    for (let i = 0; i < batch.length; i += 200) {
      const body = new FormData()
      for (const file of batch.slice(i, i + 200)) body.append('files', file, file.name)
      const response = await api('upload', { method:'POST', body })
      errors.push(...response.errors)
    }
    if (errors.length) notice(errors.slice(0, 3).join('；') + (errors.length > 3 ? `（共 ${errors.length} 项）` : ''))
  }

  for (const id of ['compressFiles', 'compressDir']) {
    $(id).onchange = event => {
      const files = [...event.target.files]
      event.target.value = ''
      if (files.length) perform(() => addFiles(files))
    }
  }
  $('dismissNotice').onclick = () => notice()
  $('compressRetry').onclick = refresh
  $('compressAdd').onclick = () => $('compressFiles').click()
  $('compressFolder').onclick = () => $('compressDir').click()
  $('compressClear').onclick = () => perform(() => api('items', { method:'DELETE' }))
  $('compressStop').onclick = () => perform(() => api('cancel', { method:'POST' }))
  $('compressOutput').onclick = () => perform(async () => {
    const { directory } = await api('open-output', { method:'POST' })
    notice('结果目录 ' + directory)
  })
  form.onsubmit = event => {
    event.preventDefault()
    if ($('compressStart').disabled) return
    const body = JSON.stringify({
      quality: Number(quality.value), ...outputOptions(), keepSmaller: $('compressKeep').checked
    })
    perform(() => api('jobs', { method:'POST', headers:{ 'Content-Type':'application/json' }, body }))
  }

  return root => {
    root.append(page)
    render()
    if (!local) {
      notice(`图片压缩仅限本机使用，请在运行星匣的电脑上打开 http://127.0.0.1:${location.port || '80'}/#compress`)
      return
    }
    refresh()
    const controller = new AbortController()
    const { signal } = controller
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        $('compressAdd').click()
      }
    }, { signal })
    document.addEventListener('dragover', e => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      const enabled = !$('compressAdd').disabled && !document.querySelector('dialog[open]')
      e.dataTransfer.dropEffect = enabled ? 'copy' : 'none'
      page.classList.toggle('dragging', enabled)
    }, { signal })
    document.addEventListener('dragleave', e => {
      if (!e.relatedTarget) page.classList.remove('dragging')
    }, { signal })
    document.addEventListener('drop', e => {
      e.preventDefault()
      page.classList.remove('dragging')
      if (!$('compressAdd').disabled && !document.querySelector('dialog[open]')) {
        perform(() => addFiles(droppedFiles(e.dataTransfer, supported)))
      }
    }, { signal })
    window.addEventListener('focus', refresh, { signal })
    return () => {
      ++version
      clearTimeout(timer)
      controller.abort()
      page.classList.remove('dragging')
      document.getElementById('imagePreview')?.close()
    }
  }
}

// Keep the user's options while away. The service owns the queue and any running job.
let mount
export function mountCompressor(root) {
  mount ??= compressor()
  return mount(root)
}
