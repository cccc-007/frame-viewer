import { build } from 'esbuild'
import { readFile, writeFile, copyFile } from 'node:fs/promises'
import { spinePathFix } from './spine-build.mjs'

const result = await build({
  entryPoints:['src/app.js'], outdir:'public', bundle:true, format:'esm',
  splitting:true, chunkNames:'[name]', target:'es2022', minify:true,
  legalComments:'inline', metafile:true, plugins:[spinePathFix]
})
const packages = new Set()
for (const path of Object.keys(result.metafile.inputs)) {
  const match = path.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//)
  if (match) packages.add(match[1])
}
const notices = []
for (const name of [...packages].sort()) {
  const dir = 'node_modules/' + name + '/'
  const {version, license} = JSON.parse(await readFile(dir + 'package.json', 'utf8'))
  let text = ''
  for (const file of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT', 'LICENSE-MIT.txt']) {
    try { text = await readFile(dir + file, 'utf8'); break } catch {}
  }
  notices.push(name + ' ' + version + ' (' + (license || 'see pixi-spine and SPINE-LICENSE.txt') + ')\n' + text.trim())
}
await writeFile('public/THIRD_PARTY.txt', notices.join('\n\n'))
await copyFile('node_modules/pixi-spine/SPINE-LICENSE', 'public/SPINE-LICENSE.txt')
