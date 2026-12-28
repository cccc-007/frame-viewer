import { droppedFiles, pathOf } from './files.js'
import { parseAtlas, extractionPlan, drawAtlasFrame } from './atlas-format.js'
import { download, canvasBlob, zipDownload, loadImage, toolIcon as icon } from './tool-utils.js'

const supported = /\.(json|plist|atlas|txt|png|jpe?g|webp)$/i
const imageExtension = /\.(png|jpe?g|webp)$/i
const normalize = value => value.replaceAll('\\', '/').replace(/^\.\//, '').toLowerCase()
const basename = value => normalize(value).split('/').at(-1)
const outputBasename = value => value.replaceAll('\\', '/').split('/').at(-1)
const pngName = entry => (entry.name.replace(/\.[^/.]+$/, '') + (entry.index >= 0 ? `_${entry.index}` : '') + '.png')

function atlasTool() {
  const page = document.createElement('section')
  page.className = 'devTool atlasTool'
  page.innerHTML = `
    <div class="devHeading"><div><h1>图集查看与拆分</h1><p>查看精灵区域，还原旋转与透明边缘，导出独立 PNG。</p></div>
      <div class="devActions"><button id="atlasDemo">${icon('play')}加载示例</button><button id="atlasClear">${icon('trash')}清空</button></div>
    </div>
    <div class="devColumns atlasColumns">
      <section class="devPanel">
        <h2>${icon('layers')}图集资源</h2>
        <div id="atlasDrop"><strong>拖入图集与对应贴图</strong><small>TexturePacker JSON · Cocos plist · Spine atlas<br>贴图支持 PNG、JPG、WebP</small>
          <div class="devActions"><button id="atlasAdd" class="primary">${icon('plus')}选择文件</button><button id="atlasFolder">${icon('folder')}文件夹</button></div>
        </div>
        <input id="atlasFiles" type="file" multiple accept=".json,.plist,.atlas,.txt,.png,.jpg,.jpeg,.webp" hidden>
        <input id="atlasDir" type="file" multiple webkitdirectory hidden>
        <label class="devField atlasResourceLabel">数据文件<select id="atlasData" aria-label="图集数据文件"></select></label>
        <label class="devField">当前精灵的贴图<select id="atlasTexture" aria-label="当前精灵的贴图"></select></label>
        <small>可分次添加文件。贴图名称不一致时，可手动选择对应贴图。</small>
        <label class="devField atlasSearch">搜索精灵<input type="search" id="atlasSearch" placeholder="输入精灵名称" aria-label="搜索精灵"></label>
        <div class="devMeta" id="atlasCount">尚未导入图集</div>
        <div class="devList" id="atlasList" aria-label="精灵列表"></div>
        <label class="devCheck"><input id="atlasRestore" type="checkbox" checked>还原裁剪前尺寸与偏移</label>
        <div class="devActions"><button id="atlasSave">${icon('download')}当前 PNG</button><button id="atlasZip">${icon('download')}导出筛选结果 ZIP</button></div>
      </section>
      <section class="devPanel atlasWorkspace">
        <div class="atlasViewHeading"><h2 id="atlasName">精灵预览</h2><div class="devActions"><button id="atlasSpriteView" aria-pressed="true">精灵</button><button id="atlasSheetView" aria-pressed="false">整张图集</button></div></div>
        <div id="atlasNotice" class="devNotice" role="status" hidden></div>
        <div class="devPreview atlasPreview"><canvas id="atlasCanvas" aria-label="图集精灵预览" hidden></canvas><div class="devEmpty" id="atlasEmpty">选择图集数据文件和贴图<br>也可以加载示例查看拆分效果</div></div>
        <p id="atlasInfo" class="devMeta"></p>
        <small class="atlasHelp">支持矩形精灵与多页贴图。整张图集中点击区域可选中精灵。多边形网格图集暂不支持。</small>
      </section>
    </div>`
  const $ = id => page.querySelector('#' + id)
  const documents = new Map(), textures = new Map(), overrides = new Map()
  const canvas = $('atlasCanvas'), ctx = canvas.getContext('2d')
  let current = '', selected = 0, sheetView = false, busy = false
  const active = () => documents.get(current)
  const chosen = () => active()?.frames[selected]
  const filtered = () => (active()?.frames || []).map((entry,index) => ({entry,index})).filter(({entry}) => entry.name.toLowerCase().includes($('atlasSearch').value.trim().toLowerCase()))
  const overrideKey = entry => current + '\n' + (entry?.page || '')

  function notice(message = '', error = false) {
    $('atlasNotice').hidden = !message
    $('atlasNotice').textContent = message
    $('atlasNotice').dataset.error = String(error)
  }
  function imageFor(entry) {
    if (!entry) return
    const override = overrides.get(overrideKey(entry))
    if (textures.has(override)) return textures.get(override)
    const directory = current.replace(/[^/]+$/, '')
    const exact = textures.get(normalize(directory + entry.page)) || textures.get(normalize(entry.page))
    if (exact) return exact
    const matching = [...textures.values()].filter(texture => basename(texture.path) === basename(entry.page))
    if (matching.length === 1) return matching[0]
    if (!entry.page && textures.size === 1) return textures.values().next().value
  }
  function extracted(entry) {
    const texture = imageFor(entry)
    if (!texture) throw new Error(`缺少贴图 ${entry.page || '（数据文件未声明名称）'}，请添加或手动选择对应贴图`)
    const output = document.createElement('canvas')
    const plan = extractionPlan(entry, $('atlasRestore').checked)
    output.width = plan.width
    output.height = plan.height
    const context = output.getContext('2d')
    drawAtlasFrame(context, texture.image, entry, $('atlasRestore').checked)
    if (entry.pma) {
      const pixels = context.getImageData(0, 0, output.width, output.height)
      for (let i = 0; i < pixels.data.length; i += 4) {
        const alpha = pixels.data[i + 3]
        if (alpha > 0 && alpha < 255) for (let channel = 0; channel < 3; ++channel) pixels.data[i + channel] = Math.min(255, Math.round(pixels.data[i + channel] * 255 / alpha))
      }
      context.putImageData(pixels, 0, 0)
    }
    return output
  }
  function draw() {
    const entry = chosen(), texture = imageFor(entry)
    $('atlasName').textContent = entry?.name || '精灵预览'
    $('atlasInfo').textContent = ''
    canvas.hidden = !entry || !texture
    $('atlasEmpty').hidden = !canvas.hidden
    if (!entry) { $('atlasEmpty').innerHTML = '选择图集数据文件和贴图<br>也可以加载示例查看拆分效果'; return }
    if (!texture) { $('atlasEmpty').textContent = `尚未找到贴图 ${entry.page || '（未声明名称）'}，请添加或手动选择对应贴图`; return }
    try {
      const output = extracted(entry)
      if (sheetView) {
        const image = texture.image
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        ctx.drawImage(image, 0, 0)
        const frames = active().frames.filter(item => imageFor(item) === texture)
        ctx.lineWidth = Math.max(1, canvas.width / 850)
        for (const item of frames) {
          ctx.strokeStyle = item === entry ? '#81f9dc' : '#e6ecff66'
          ctx.strokeRect(item.x, item.y, item.w, item.h)
        }
        ctx.fillStyle = '#81f9dc33'
        ctx.fillRect(entry.x, entry.y, entry.w, entry.h)
      } else {
        canvas.width = output.width
        canvas.height = output.height
        ctx.drawImage(output, 0, 0)
      }
      $('atlasInfo').textContent = `${active().format} · 裁剪 ${entry.width} × ${entry.height} · 原始 ${entry.sourceWidth} × ${entry.sourceHeight} · 偏移 (${entry.offsetX}, ${entry.offsetY}) · ${entry.rotation ? '已还原旋转 · ' : ''}${texture.name}${entry.pma ? ' · 已还原预乘 Alpha' : ''}`
    } catch (error) {
      canvas.hidden = true
      $('atlasEmpty').hidden = false
      $('atlasEmpty').textContent = error.message
    }
  }
  function renderTextures() {
    const select = $('atlasTexture'), texture = imageFor(chosen())
    select.replaceChildren(new Option('自动匹配贴图', ''))
    for (const [key,item] of textures) select.add(new Option(item.path, key))
    select.value = texture ? normalize(texture.path) : ''
    select.disabled = busy || !chosen() || !textures.size
  }
  function renderList() {
    const list = $('atlasList'), matches = filtered()
    list.replaceChildren()
    if (matches.length && !matches.some(item => item.index === selected)) selected = matches[0].index
    const visible = matches.slice(0, 1500)
    for (const {entry,index} of visible) {
      const button = document.createElement('button')
      button.type = 'button'
      button.dataset.frame = index
      button.setAttribute('aria-pressed', String(index === selected))
      const name = document.createElement('span'), dimensions = document.createElement('small')
      name.textContent = entry.name + (entry.index >= 0 ? ` [${entry.index}]` : '')
      dimensions.textContent = `${entry.width} × ${entry.height}`
      button.append(name, dimensions)
      button.onclick = () => { selected = index; notice(); updateSelection() }
      list.append(button)
    }
    $('atlasCount').textContent = active() ? `${matches.length} / ${active().frames.length} 个精灵 · ${active().pages.length} 页` + (matches.length > 1500 ? ' · 列表显示前 1500 项，请搜索筛选' : '') : `${textures.size} 张贴图 · 尚未导入图集数据`
  }
  function updateSelection() {
    for (const button of $('atlasList').children) button.setAttribute('aria-pressed', String(Number(button.dataset.frame) === selected))
    renderTextures()
    draw()
    controls()
  }
  function controls() {
    for (const id of ['atlasAdd', 'atlasFolder', 'atlasDemo', 'atlasClear', 'atlasData', 'atlasFiles', 'atlasDir']) $(id).disabled = busy
    $('atlasSave').disabled = busy || !imageFor(chosen())
    $('atlasZip').disabled = busy || !filtered().length || filtered().some(({entry}) => !imageFor(entry))
    $('atlasRestore').disabled = busy
  }
  function render() {
    $('atlasData').replaceChildren()
    for (const [key,data] of documents) $('atlasData').add(new Option(data.name, key))
    if (!documents.size) $('atlasData').add(new Option('未导入数据文件', ''))
    $('atlasData').value = current
    $('atlasSpriteView').setAttribute('aria-pressed', String(!sheetView))
    $('atlasSheetView').setAttribute('aria-pressed', String(sheetView))
    renderList()
    updateSelection()
  }
  async function perform(action) {
    if (busy) return
    busy = true
    notice()
    controls()
    try { await action() } catch (error) { notice(error.message, true) }
    finally { busy = false; render() }
  }
  async function addFiles(input) {
    const files = [...await input].filter(file => supported.test(file.name))
    if (!files.length) throw new Error('请选择 JSON、plist、atlas 数据文件与 PNG、JPG 或 WebP 贴图')
    const errors = []
    for (const file of files) {
      try {
        const path = normalize(pathOf(file))
        if (imageExtension.test(file.name)) {
          const image = await loadImage(file)
          textures.set(path, {name:file.name, path:pathOf(file), image})
        } else {
          if (file.size > 8 * 1024 * 1024) throw new Error('数据文件超过 8 MB')
          const data = parseAtlas(await file.text(), file.name)
          documents.set(path, {...data, name:pathOf(file)})
          current = path
          selected = 0
        }
      } catch (error) { errors.push(`${file.name} ${error.message}`) }
    }
    if (errors.length) notice(errors.slice(0, 3).join(' / '), true)
  }
  for (const id of ['atlasFiles', 'atlasDir']) $(id).onchange = event => {
    const files = [...event.target.files]
    event.target.value = ''
    if (files.length) perform(() => addFiles(files))
  }
  $('atlasAdd').onclick = () => $('atlasFiles').click()
  $('atlasFolder').onclick = () => $('atlasDir').click()
  $('atlasClear').onclick = () => {
    documents.clear(); textures.clear(); overrides.clear(); current = ''; selected = 0
    $('atlasSearch').value = ''; notice(); render()
  }
  $('atlasData').onchange = () => { current = $('atlasData').value; selected = 0; notice(); render() }
  $('atlasTexture').onchange = () => {
    if ($('atlasTexture').value) overrides.set(overrideKey(chosen()), $('atlasTexture').value)
    else overrides.delete(overrideKey(chosen()))
    notice(); render()
  }
  $('atlasSearch').oninput = () => { renderList(); updateSelection() }
  $('atlasRestore').onchange = () => draw()
  $('atlasSpriteView').onclick = () => { sheetView = false; render() }
  $('atlasSheetView').onclick = () => { sheetView = true; render() }
  $('atlasSave').onclick = () => perform(async () => {
    const entry = chosen()
    download(await canvasBlob(extracted(entry)), outputBasename(pngName(entry)))
    notice('已导出当前精灵 PNG')
  })
  $('atlasZip').onclick = () => perform(async () => {
    const entries = [], names = new Set(), matches = filtered()
    for (let i = 0; i < matches.length; i++) {
      const {entry} = matches[i]
      let name = pngName(entry), suffix = 1
      // Preserve subfolders while keeping repeated Spine names and aliases.
      name = name.replaceAll('\\', '/').split('/').filter(part => part && part !== '.' && part !== '..').join('/')
      const original = name
      while (names.has(name.toLowerCase())) name = original.replace(/\.png$/, `_${suffix++}.png`)
      names.add(name.toLowerCase())
      entries.push({name, data:await canvasBlob(extracted(entry))})
      if (i % 20 === 0) { notice(`正在导出 ${i + 1} / ${matches.length}`); await new Promise(resolve => requestAnimationFrame(resolve)) }
    }
    await zipDownload(entries, outputBasename(active().name).replace(/\.[^.]+$/, '') + '-sprites.zip')
    notice(`已导出 ${entries.length} 个精灵`)
  })
  canvas.onclick = event => {
    if (!sheetView || !chosen()) return
    const rect = canvas.getBoundingClientRect(), x = (event.clientX - rect.left) / rect.width * canvas.width, y = (event.clientY - rect.top) / rect.height * canvas.height
    const texture = imageFor(chosen())
    const index = active().frames.findIndex(entry => imageFor(entry) === texture && x >= entry.x && x < entry.x + entry.w && y >= entry.y && y < entry.y + entry.h)
    if (index >= 0) { selected = index; notice(); updateSelection(); $('atlasList').querySelector(`[data-frame="${index}"]`)?.scrollIntoView({block:'nearest'}) }
  }
  $('atlasDemo').onclick = () => perform(async () => {
    const sample = document.createElement('canvas')
    sample.width = 160; sample.height = 96
    const context = sample.getContext('2d')
    context.fillStyle = '#8ae9d6'; context.fillRect(4, 4, 48, 48)
    context.fillStyle = '#263e59'; context.fillRect(14, 16, 9, 9); context.fillRect(34, 16, 9, 9); context.fillRect(23, 33, 12, 5)
    context.fillStyle = '#baa1ff'; context.beginPath(); context.arc(94, 30, 25, 0, Math.PI * 2); context.fill()
    context.fillStyle = '#ffd187'; context.fillRect(8, 66, 128, 20)
    const metadata = {frames:{'robot.png':{frame:{x:4,y:4,w:48,h:48},sourceSize:{w:64,h:64},spriteSourceSize:{x:8,y:8}},
      'orb.png':{frame:{x:68,y:4,w:52,h:52}},'button.png':{frame:{x:8,y:66,w:128,h:20}}},meta:{image:'atlas-demo.png'}}
    await addFiles([new File([await canvasBlob(sample)], 'atlas-demo.png', {type:'image/png'}), new File([JSON.stringify(metadata)], 'atlas-demo.json', {type:'application/json'})])
  })
  return root => {
    root.append(page)
    render()
    const controller = new AbortController(), {signal} = controller
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o' && !document.querySelector('dialog[open]')) {
        event.preventDefault(); if (!busy) $('atlasAdd').click()
      }
    }, {signal})
    document.addEventListener('dragover', event => {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
      page.classList.toggle('dragging', !busy)
    }, {signal})
    document.addEventListener('dragleave', event => { if (!event.relatedTarget) page.classList.remove('dragging') }, {signal})
    document.addEventListener('drop', event => {
      event.preventDefault()
      page.classList.remove('dragging')
      if (!busy && !document.querySelector('dialog[open]')) perform(() => addFiles(droppedFiles(event.dataTransfer, supported)))
    }, {signal})
    return () => { controller.abort(); page.classList.remove('dragging') }
  }
}

let mount
export function mountAtlas(root) {
  mount ??= atlasTool()
  return mount(root)
}
