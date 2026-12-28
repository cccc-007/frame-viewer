import { spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const portArg = args.findIndex(arg => arg === '--port' || arg.startsWith('--port='));
const value = portArg < 0 ? process.env.PORT || '8765'
  : args[portArg] === '--port' ? args[portArg + 1] : args[portArg].slice(7);
const port = Number(value);
if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
  console.error('端口应为 1 到 65535 之间的整数，例如 node server.mjs --port 8765');
  process.exit(1);
}

const root = await realpath(new URL('./public/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
};

// The viewers are available over LAN. Only loopback connections may reach
// the local image queue, downloads or the command that opens Explorer.
let imageApp;
async function serveImages(req, res) {
  const reject = (code, error) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
    .end(JSON.stringify({ error }));
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
    return reject(403, '图片压缩仅限本机使用，请在运行星匣的电脑上打开 ' + local + '#compress');
  }
  try {
    imageApp ??= import('./server/images.js').then(({ createApp }) =>
      createApp(process.env.STARKIT_IMAGE_ROOT || fileURLToPath(new URL('.', import.meta.url))));
    const app = await imageApp;
    app(req, res);
  } catch (error) {
    console.error('图片压缩服务启动失败', error);
    reject(503, '图片压缩服务启动失败，请检查 Node.js 版本及目录写入权限，执行 npm ci 后重启星匣。');
  }
}

const server = createServer(async (req, res) => {
  if (req.url.startsWith('/api/')) return serveImages(req, res);
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  }
  let path;
  try {
    path = decodeURIComponent(req.url.split('?')[0]);
  } catch {
    return res.writeHead(400).end();
  }
  if (path === '/') path = '/index.html';
  if (!path.startsWith('/') || /[\\:\0]/.test(path) || path.split('/').some(part => part.startsWith('.'))) {
    return res.writeHead(404).end();
  }
  try {
    const file = await realpath(join(root, path));
    if (!file.startsWith(root + sep)) return res.writeHead(404).end();
    const info = await stat(file);
    if (!info.isFile()) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Viewer': 'StarKit',
    });
    if (req.method === 'HEAD') return res.end();
    const stream = createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  } catch {
    res.writeHead(404).end();
  }
});

const url = host => 'http://' + host + ':' + port + '/';
const local = url('127.0.0.1');

function openBrowser() {
  const [cmd, ...params] = process.platform === 'win32'
    ? ['cmd.exe', '/d', '/c', 'start', local]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', local];
  spawn(cmd, params, { stdio: 'ignore', windowsHide: true })
    .on('error', () => console.log('请在浏览器手动打开 ' + local));
}

server.on('error', async error => {
  if (error.code === 'EADDRINUSE' && args.includes('--open')) {
    const existing = await fetch(local, {method:'HEAD', redirect:'error', signal:AbortSignal.timeout(1500)}).catch(() => null);
    if (['StarKit', 'FrameView'].includes(existing?.headers.get('X-Viewer'))) return openBrowser();
  }
  console.error(error.code === 'EADDRINUSE'
    ? '端口 ' + port + ' 已被占用，请用 node server.mjs --port 指定其他端口。'
    : '服务启动失败，' + error.message);
  process.exitCode = 1;
});

server.listen(port, '0.0.0.0', () => {
  console.log('\n星匣 StarKit 已启动\n本机访问    ' + local);
  for (const addr of Object.values(networkInterfaces()).flat()) {
    if (addr.family === 'IPv4' && !addr.internal) console.log('局域网访问  ' + url(addr.address));
  }
  console.log('\n请保持此窗口开启，按 Ctrl+C 停止服务。');
  if (args.includes('--open')) openBrowser();
});
