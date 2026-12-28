// Run with node tests/spine.smoke.mjs. Set CHROME_PATH for a custom executable.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { spinePathFix } from '../spine-build.mjs';

const executablePath = process.env.CHROME_PATH || [
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
const bundle = await build({
  entryPoints: ['src/spine.js'], bundle: true, format: 'iife', globalName: 'viewer', write: false,
  plugins: [spinePathFix],
});
const browser = await chromium.launch({ executablePath, headless: true, args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', error => { throw error; });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const { results, paths, poses, errors } = await page.evaluate(async () => {
    const image = document.createElement('canvas');
    image.width = image.height = 16;
    image.getContext('2d').fillRect(0, 0, 16, 16);
    const texture = new File([await new Promise(resolve => image.toBlob(resolve, 'image/webp'))], 'test.webp');
    const atlas = new File(['test.png\nsize: 16,16\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nbox\n rotate: false\n xy: 0,0\n size: 16,16\n orig: 16,16\n offset: 0,0\n index: -1\n'], 'demo.atlas.txt');
    const attachments = { slot: { box: { width: 16, height: 16 } } };
    const results = [];
    for (const spine of ['3.7.94', '3.8.99', '4.0.64', '4.1.24']) {
      const data = {
        skeleton: { spine },
        bones: [{ name: 'root' }, { name: 'child', parent: 'root', length: 8 }],
        slots: [{ name: 'slot', bone: 'child', attachment: 'box' }],
        skins: spine.startsWith('3.7') ? { default: attachments } : [{ name: 'default', attachments }],
        events: { spark: {}, unused: {}, hit: {}, start: {} },
        animations: {
          move: {
            bones: { child: { translate: [{ time: 0 }, { time: 1, x: 60 }] } },
            events: [
              { time: 0, name: 'start' },
              { time: 0.5, name: 'hit' }, { time: 0.5, name: 'spark' },
              { time: 1, name: 'hit' },
            ],
          },
          still: {},
        },
      };
      const file = new File([JSON.stringify(data)], 'demo.json');
      const player = await viewer.openSpine(file, [file, atlas, texture]);
      const canvas = document.createElement('canvas');
      canvas.width = player.width;
      canvas.height = player.height;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      function center(t, debug) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        player.draw(ctx, t, debug);
        const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let total = 0, count = 0;
        for (let i = 3; i < rgba.length; i += 4) {
          if (rgba[i] >= 128) {
            total += (i >> 2) % canvas.width;
            count++;
          }
        }
        return total / count;
      }
      const duration = player.duration;
      const positions = [center(0), center(1), center(0.5)];
      center(0.5, { bones: true, mesh: true, slots: true });
      const events = structuredClone(player.events);
      player.setAnimation('still');
      const stillEvents = structuredClone(player.events);
      player.setSkin('default');
      const still = center(0), stillDuration = player.duration;
      player.setAnimation('move');
      results.push({ spine, duration, positions, still, stillDuration, events, stillEvents, restoredEvents: player.events });
      player.destroy();
    }
    // The long side of the marker should follow the arch, including on seek.
    const paths = [];
    for (const [spine, rotateMode] of [
      ['3.7.94', 'chain'], ['3.8.99', 'chainScale'], ['4.0.64', 'chain'], ['4.1.24', 'tangent'],
    ]) {
      const legacy = spine.startsWith('3.7');
      const pathAttachments = {
        guide: { arch: {
          type: 'path', vertexCount: 6, lengths: [180, 180],
          vertices: [0, -80, 0, 0, 0, 80, 100, 80, 100, 0, 100, -80],
        } },
        marker: { box: { width: 16, height: 4 } },
      };
      const key = (time, position) => ({ time, [spine.startsWith('3') ? 'position' : 'value']: position });
      const clip = (...position) => ({ [legacy ? 'paths' : 'path']: { follow: { position } } });
      const data = {
        skeleton: { spine },
        bones: [{ name: 'root' }, { name: 'tip', parent: 'root', length: 16 }],
        slots: [{ name: 'guide', bone: 'root', attachment: 'arch' }, { name: 'marker', bone: 'tip', attachment: 'box' }],
        path: [{ name: 'follow', bones: ['tip'], target: 'guide', rotateMode }],
        skins: legacy ? { default: pathAttachments } : [{ name: 'default', attachments: pathAttachments }],
        animations: {
          'travel/arch': clip(key(0, 0), key(1, 1)),
          fast: clip(key(0, 0), key(1 / 60, 0.5), key(2 / 60, 0), key(4, 0)),
        },
      };
      const file = new File([JSON.stringify(data)], 'demo.json');
      const player = await viewer.openSpine(file, [file, atlas, texture]);
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      function marker(time) {
        canvas.width = player.width;
        canvas.height = player.height;
        player.draw(ctx, time);
        const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const xs = [], ys = [];
        for (let i = 3; i < rgba.length; i += 4) {
          if (rgba[i] < 128) continue;
          xs.push((i >> 2) % canvas.width);
          ys.push(Math.floor((i >> 2) / canvas.width));
        }
        const w = Math.max(...xs) - Math.min(...xs) + 1;
        const h = Math.max(...ys) - Math.min(...ys) + 1;
        return { x: Math.min(...xs) + w / 2, y: Math.min(...ys) + h / 2, w, h, count: xs.length };
      }
      const start = marker(0), end = marker(1), mid = marker(0.5), rewind = marker(0);
      player.setAnimation('fast');
      paths.push({ spine, rotateMode, start, end, mid, rewind, peak: marker(1 / 60) });
      player.destroy();
    }
    // A root bone with one 16px region. Spine 3 and 4
    // have different hash layouts, and 4.1 adds a sequence flag to regions.
    const str = s => [s.length + 1, ...new TextEncoder().encode(s)];
    const floats = (...values) => {
      const bytes = new Uint8Array(values.length * 4);
      const view = new DataView(bytes.buffer);
      values.forEach((value, i) => view.setFloat32(i * 4, value));
      return bytes;
    };
    const white = [255, 255, 255, 255];
    const poses = [];
    for (const version of ['3.8.99', '4.0.64', '4.1.24']) {
      const skeleton = [
        ...(version.startsWith('3') ? str('test') : Array(8).fill(0)),
        ...str(version), ...floats(-8, -8, 16, 16), 0, 2, ...str('box'), ...str('hit'),
        1, ...str('root'), ...floats(0, 0, 0, 1, 1, 0, 0, 0), 0, 0,
        1, ...str('slot'), 0, ...white, ...white, 1, 0,
        0, 0, 0, 1, 0, 1, 1, 0, 0, 0, ...floats(0, 0, 0, 1, 1, 16, 16), ...white,
        ...(version.startsWith('4.1') ? [0] : []), 0,
      ];
      const file = new File([new Uint8Array([...skeleton, 0, 0])], 'demo.skel');
      const player = await viewer.openSpine(file, [file, atlas, texture]);
      const ctx = document.createElement('canvas').getContext('2d');
      player.draw(ctx, 0);
      const pose = { version, alpha: ctx.getImageData(8, 8, 1, 1).data[3], noEvents: player.events };
      player.destroy();

      const clip = new File([new Uint8Array([
        ...skeleton, 1, 2, 0, ...floats(0), 0, 0, // One event definition referencing the second string.
        1, ...str('attack'), ...(version.startsWith('4') ? [1] : []), // 4.x includes the timeline count.
        0, 0, 0, 0, 0, 0, 0, // Empty timelines up to draw order.
        1, ...floats(0.25), 0, 0, ...floats(0), 0,
      ])], 'demo.skel');
      const animated = await viewer.openSpine(clip, [clip, atlas, texture]);
      poses.push({ ...pose, events: animated.events });
      animated.destroy();
    }
    const errors = [];
    for (const [version, files] of [['4.2.00', [atlas, texture]], ['3.8.99', []], ['3.8.99', [atlas]]]) {
      const file = new File([JSON.stringify({ skeleton: { spine: version } })], 'demo.json');
      try {
        const player = await viewer.openSpine(file, [file, ...files]);
        player.destroy();
      } catch (error) {
        errors.push(error.message);
      }
    }
    return { results, paths, poses, errors };
  });
  for (const result of results) {
    const [start, end, middle] = result.positions;
    assert.equal(result.duration, 1);
    assert.ok(Math.abs(end - start - 60) < 1 && Math.abs(middle - start - 30) < 1, JSON.stringify(result));
    assert.equal(result.stillDuration, 0);
    assert.ok(Number.isFinite(result.still));
    assert.deepEqual(result.events, [
      { time: 0, name: 'start' },
      { time: 0.5, name: 'hit' }, { time: 0.5, name: 'spark' },
      { time: 1, name: 'hit' },
    ]);
    assert.deepEqual(result.stillEvents, []);
    assert.deepEqual(result.restoredEvents, result.events);
    console.log('PASS Spine JSON motion and animation events', result.spine);
  }
  for (const path of paths) {
    const { start, end, mid, rewind, peak } = path;
    assert.ok(start.h > start.w && mid.w > mid.h && end.h > end.w, JSON.stringify(path));
    assert.ok(Math.abs(end.x - start.x - 100) < 1 && Math.abs(start.y - mid.y - 60) < 1, JSON.stringify(path));
    assert.deepEqual(rewind, start);
    assert.ok(peak.count >= 56, JSON.stringify(path));
    console.log('PASS Spine path rotation, travel, seek and bounds', path.spine, path.rotateMode);
  }
  for (const pose of poses) {
    assert.equal(pose.alpha, 255);
    assert.deepEqual(pose.noEvents, []);
    assert.deepEqual(pose.events, [{ time: 0.25, name: 'hit' }]);
    console.log('PASS Spine SKEL pose and animation events', pose.version);
  }
  assert.match(errors[0], /暂不支持 Spine 4\.2\.00/);
  assert.match(errors[1], /配套的图集/);
  assert.match(errors[2], /缺少贴图 test\.png/);
  console.log('PASS unsupported version, missing atlas, missing texture');
} finally {
  await browser.close();
}
