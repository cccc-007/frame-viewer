import assert from 'node:assert/strict'
import { test } from 'node:test'
import { droppedFiles, resources } from '../src/files.js'

function file(path, data='') {
  const f = new File([data], path.split('/').at(-1))
  f.relativePath = path
  return f
}

test('distinguishes standalone animations from adjacent Spine texture pages', async () => {
  const list = await resources([
    file('actor/data.json', '{"skeleton":{"spine":"3.8.99"}}'),
    file('actor/data.atlas.txt', 'img.PNG\r\nsize: 64,64\r\nfilter: Linear,Linear'),
    file('actor/img.webp'), file('actor/img.MP4'), file('other/img.webp'), file('settings.json','{}'),
  ])
  assert.deepEqual(list.map(x=>[x.type, x.file.relativePath]), [['Spine','actor/data.json'], ['MP4','actor/img.MP4'], ['WebP','other/img.webp']])
})

test('reads all batches of nested directory entries and ignores unrelated files', async () => {
  const batches = [
    [{isFile:true, name:'a.webp', fullPath:'/demo/a.webp', file:cb=>cb(file('a.webp'))}],
    [{isFile:true, name:'b.png', fullPath:'/demo/b.png', file:cb=>cb(file('b.png'))},{isFile:true, name:'thing.meta'},
      {isFile:true, name:'c.mp4', fullPath:'/demo/c.mp4', file:cb=>cb(file('c.mp4'))}],
    []
  ]
  const entry = {isDirectory:true, createReader:()=>({readEntries:cb=>cb(batches.shift())})}
  const result = await droppedFiles({items:[{kind:'file', webkitGetAsEntry:()=>entry, getAsFile:()=>null}]})
  assert.deepEqual(result.map(f=>f.relativePath),['demo/a.webp','demo/b.png','demo/c.mp4'])
})
