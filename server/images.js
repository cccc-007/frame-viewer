import express from 'express'
import multer from 'multer'
import { ZipFile } from 'yazl'
import path from 'node:path'
import fs from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { inspect, compress, preview, normalizeOptions } from './engine.js'

function publicItem({ path, result, ...item }) {
  if (result) item.result = { ...result, path: undefined }
  return item
}

function outputName(item, format, names) {
  const ext = (format === 'original' ? item.format : format).replace('jpeg', 'jpg')
  let stem = path.parse(item.name).name.replace(/[ .]+$/, '') || 'image'
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem)) stem = '_' + stem
  let name = stem + '.' + ext, n = 1
  while (names.has(name.toLowerCase())) name = stem + ' (' + n++ + ').' + ext
  names.add(name.toLowerCase())
  return name
}

// Keep one encoder active at a time, and allow cancellation between files.
async function runJob(job, items, options) {
  const names = new Set()
  for (const item of items.values()) {
    if (job.cancel) break
    item.state = 'working'
    try {
      const name = outputName(item, options.format, names)
      const output = path.join(job.directory, name)
      const result = await compress(item.path, output, options)
      item.result = { ...result, name, path: output, jobId: job.id }
      item.state = 'done'
    } catch (error) {
      item.state = 'error'
      item.error = error.message
      job.failed++
    }
    job.processed++
  }
  job.state = job.cancel ? 'cancelled' : 'done'
}

export async function createApp(root) {
  const app = express()
  app.disable('x-powered-by')
  const data = path.join(root, '.data')
  const uploads = path.join(data, 'uploads')
  await fs.mkdir(uploads, { recursive: true })
  const items = new Map()
  let job = null, editing = false
  const upload = multer({
    dest: uploads,
    limits: { fileSize: 50 * 1024 * 1024, files: 200, fields: 0 }
  }).array('files')

  app.use((req, res, next) => {
    const { host, origin } = req.headers
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) {
      return res.status(403).json({ error: '请在本机使用 127.0.0.1 或 localhost 打开星匣' })
    }
    if ((origin && origin !== 'http://' + host) || req.headers['sec-fetch-site'] === 'cross-site') {
      return res.status(403).json({ error: '不允许跨域请求' })
    }
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    next()
  })
  app.use(express.json({ limit: '100kb' }))

  // Hold the queue lock across asynchronous disk operations, including mkdir.
  const edit = handler => async (req, res) => {
    if (job?.state === 'running' || editing) {
      return res.status(409).json({ error: '请等待当前操作完成' })
    }
    editing = true
    try { await handler(req, res) } finally { editing = false }
  }

  app.get('/api/state', (_, res) => res.json({ items: [...items.values()].map(publicItem), job, editing }))
  app.post('/api/upload', edit(async (req, res) => {
    await new Promise((resolve, reject) => upload(req, res, error => error ? reject(error) : resolve()))
    const added = [], errors = []
    for (const file of req.files || []) {
      // Browser multipart filenames arrive as UTF-8 bytes decoded as Latin-1.
      const decoded = Buffer.from(file.originalname, 'latin1').toString('utf8')
      const name = path.basename(decoded.includes('\uFFFD') ? file.originalname : decoded)
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '_')
      try {
        if (items.size >= 500) throw new Error('队列最多容纳 500 张图片，请清空后再添加')
        const info = await inspect(file.path)
        const item = { ...info, id: randomUUID(), name, path: file.path, state: 'ready' }
        items.set(item.id, item)
        added.push(publicItem(item))
      } catch (error) {
        errors.push(name + '：' + error.message)
        await fs.rm(file.path, { force: true })
      }
    }
    res.json({ added, errors })
  }))

  // Remove only working copies. A batch may already have been opened in Explorer.
  async function remove(item) {
    await fs.rm(item.path, { force: true })
    items.delete(item.id)
  }
  app.delete('/api/items/:id', edit(async (req, res) => {
    const item = items.get(req.params.id)
    if (item) await remove(item)
    if (!items.size) job = null
    res.json({ ok: true })
  }))
  app.delete('/api/items', edit(async (_, res) => {
    for (const item of items.values()) await remove(item)
    job = null
    res.json({ ok: true })
  }))

  app.post('/api/jobs', edit(async (req, res) => {
    if (!items.size) return res.status(400).json({ error: '请先添加图片' })
    const options = normalizeOptions(req.body)
    const id = randomUUID()
    const directory = path.join(data, 'results', id)
    await fs.mkdir(directory, { recursive: true })
    job = { id, directory, state: 'running', total: items.size, processed: 0, failed: 0, cancel: false }
    for (const item of items.values()) {
      item.state = 'ready'
      delete item.result
      delete item.error
    }
    res.json(job)
    void runJob(job, items, options)
  }))
  app.post('/api/cancel', (_, res) => {
    if (job?.state === 'running') job.cancel = true
    res.json({ ok: true })
  })

  app.get('/api/preview/:id/:side', async (req, res) => {
    const item = items.get(req.params.id)
    const file = req.params.side === 'after' ? item?.result?.path : item?.path
    if (!file) return res.status(404).json({ error: '图片不存在' })
    res.type('image/webp').send(await preview(file))
  })
  app.get('/api/thumb/:id', async (req, res) => {
    const item = items.get(req.params.id)
    if (!item) return res.status(404).end()
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.type('image/webp').send(await preview(item.path, 160))
  })
  app.get('/api/download/:id', (req, res) => {
    const result = items.get(req.params.id)?.result
    if (!result) return res.status(404).json({ error: '尚无压缩结果' })
    res.download(result.path, result.name, { dotfiles: 'allow' })
  })
  app.get('/api/download-all', (_, res) => {
    const results = [...items.values()].map(item => item.result).filter(Boolean)
    if (!results.length) return res.status(400).json({ error: '尚无压缩结果' })
    res.attachment('StarKit-results.zip')
    const archive = new ZipFile()
    archive.on('error', () => res.destroy())
    res.on('close', () => archive.outputStream.destroy())
    archive.outputStream.pipe(res)
    for (const result of results) archive.addFile(result.path, result.name, { compress: false })
    archive.end()
  })
  app.post('/api/open-output', async (_, res) => {
    if (!job) return res.status(400).json({ error: '请先压缩图片' })
    const directory = job.directory
    if (process.platform === 'win32') {
      const child = spawn('explorer.exe', [directory], { detached: true, stdio: 'ignore' })
      await new Promise((resolve, reject) => child.once('spawn', resolve).once('error', reject))
      child.unref()
    }
    res.json({ directory })
  })
  app.use('/api', (_, res) => res.status(404).json({ error: '接口不存在' }))
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    const messages = { LIMIT_FILE_SIZE: '单张图片不能超过 50 MB', LIMIT_FILE_COUNT: '每次最多导入 200 张图片' }
    res.status(400).json({ error: messages[error.code] || error.message })
  })
  return app
}
