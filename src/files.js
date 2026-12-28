// Read the entries now. The browser clears the drag data store after the drop event.
export async function droppedFiles(transfer, filter = supported) {
  const files = [], pending = []
  for (const item of transfer.items) {
    if (item.kind !== 'file') continue
    const entry = item.webkitGetAsEntry?.()
    const file = item.getAsFile()
    if (entry) pending.push(entry)
    else if (file) files.push(file)
  }
  if (!pending.length && !files.length) return Array.from(transfer.files)
  for (const entry of pending) {
    if (entry.isFile) {
      if (!filter.test(entry.name)) continue
      const file = await new Promise((ok, fail) => entry.file(ok, fail))
      file.relativePath = entry.fullPath.slice(1)
      files.push(file)
    } else if (entry.isDirectory) {
      const reader = entry.createReader()
      // Chromium returns at most 100 entries per call.
      while (true) {
        const batch = await new Promise((ok, fail) => reader.readEntries(ok, fail))
        if (!batch.length) break
        pending.push(...batch)
      }
    }
  }
  return files
}

const supported = /\.(mp4|webp|png|jpe?g|json|skel|atlas|txt)$/i
export const pathOf = file => file.relativePath || file.webkitRelativePath || file.name

export async function resources(input) {
  const files = [...input].filter(file => supported.test(file.name))
  const main = [], previews = [], sheets = new Set()
  for (const file of files) {
    const ext = file.name.split('.').pop().toLowerCase()
    if (ext === 'json' || ext === 'skel') {
      // Project folders often contain unrelated JSON configuration.
      if (ext === 'json' && files.length > 1 && !/"spine"\s*:/.test(await file.slice(0, 8192).text())) continue
      main.push({ file, files, type:'Spine' })
    } else if (ext === 'mp4') {
      previews.push({file, type:'MP4'})
    } else if (ext === 'atlas' || ext === 'txt') {
      if (file.size > 8 * 1024 * 1024) continue
      const names = (await file.text()).matchAll(/^([^\r\n]+?)\.(?:png|webp|jpe?g)\s*\r?\n\s*(?:size|format|filter|pma|repeat):/gim)
      for (const [,name] of names) {
        const relative = pathOf(file).replace(/[^/]+$/, '') + name.trim()
        sheets.add(relative.toLowerCase().replaceAll('\\','/'))
      }
    } else {
      const type = ext === 'webp' ? 'WebP' : ext === 'png' ? 'PNG' : 'JPG'
      previews.push({file, type})
    }
  }
  // The texture page is already represented by its Spine animation.
  return main.concat(previews.filter(({file, type}) => type === 'MP4' || !main.length || !sheets.has(pathOf(file).toLowerCase().replace(/\.[^.]+$/, ''))))
}

export async function openStill(file) {
  const src = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = src
    await image.decode()
  } catch {
    throw new Error('图片无法解码，请检查原始文件。')
  } finally {
    URL.revokeObjectURL(src)
  }
  return {
    width:image.naturalWidth, height:image.naturalHeight,
    duration:0, frameCount:1, frameTimes:[0],
    draw(ctx) { ctx.drawImage(image, 0, 0) },
    destroy() { image.removeAttribute('src') }
  }
}
