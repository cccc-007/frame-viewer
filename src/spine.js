import { ALPHA_MODES, BaseTexture, Renderer } from 'pixi.js';
import { BinaryInput, Spine, SpineDebugRenderer, TextureAtlas } from 'pixi-spine';
import * as spine37 from '@pixi-spine/runtime-3.7';
import * as spine38 from '@pixi-spine/runtime-3.8';
import * as spine41 from '@pixi-spine/runtime-4.1';

function normalize(path) {
  const parts = [];
  for (const part of path.replaceAll('\\', '/').toLowerCase().split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

const pathOf = file => normalize(file.relativePath || file.webkitRelativePath || file.name);
const folderOf = file => pathOf(file).replace(/[^/]+$/, '');
const imageExtension = /\.(png|webp|jpe?g)$/i;

// Prefer a sibling file. A unique basename also works with the multi-file picker,
// where the browser strips directory names.
function matchFile(files, folder, names) {
  for (const name of names) {
    const path = normalize(folder + name);
    const match = files.find(file => pathOf(file) === path);
    if (match) return match;
  }
  for (const name of names) {
    const base = normalize(name).split('/').pop();
    const candidates = files.filter(file => file.name.toLowerCase() === base);
    if (candidates.length === 1) return candidates[0];
  }
}

function findAtlas(file, files) {
  const stem = file.name.replace(/\.(json|skel)$/i, '');
  const folder = folderOf(file);
  const named = matchFile(files, folder, [stem + '.atlas', stem + '.atlas.txt', stem + '.txt']);
  if (named) return named;
  const nearby = files.filter(f => folderOf(f) === folder && /\.(atlas|txt)$/i.test(f.name));
  if (nearby.length === 1) return nearby[0];
  throw new Error(`缺少与 ${file.name} 配套的图集，请同时选择 .atlas 或 .txt 文件及贴图。`);
}

async function loadPage(atlasFile, files, name) {
  const stem = name.replace(imageExtension, '');
  const image = matchFile(files, folderOf(atlasFile), [name, stem + '.webp', stem + '.png']);
  if (!image || !imageExtension.test(image.name)) {
    throw new Error(`图集 ${atlasFile.name} 缺少贴图 ${name}，请导入完整的资源目录。`);
  }
  const src = URL.createObjectURL(image);
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    return new BaseTexture(img);
  } catch {
    throw new Error(`无法解码贴图 ${image.name}，请检查图片格式。`);
  } finally {
    URL.revokeObjectURL(src);
  }
}

async function loadAtlas(file, files, textures) {
  const contents = (await file.text()).trim();
  if (!contents) throw new Error(`图集 ${file.name} 是空文件。`);
  return new Promise((resolve, reject) => {
    new TextureAtlas(contents, (page, done) => {
      loadPage(file, files, page).then(texture => {
        textures.push(texture);
        done(texture);
      }).catch(reject);
    }, resolve);
  });
}

function binaryVersion(bytes) {
  // Spine 4 has a fixed 8-byte hash. Spine 3 stores it as a length-prefixed string.
  // Only inspect the header when trying both formats. Random hash bytes can
  // otherwise look like a huge length prefix on a malformed or newer file.
  const header = bytes.slice(0, 256);
  for (const offset of [8, 0]) {
    try {
      const input = new BinaryInput(header, [], offset);
      if (!offset) input.readString();
      const version = input.readString();
      if (/^\d+\.\d+([.-]|$)/.test(version)) return version;
    } catch {
      // The other header layout may still match.
    }
  }
  throw new Error('无法识别 .skel 文件，请确认是 Spine 导出的二进制骨骼。');
}

async function readSkeleton(file) {
  const binary = /\.skel$/i.test(file.name);
  let input;
  try {
    input = binary ? new Uint8Array(await file.arrayBuffer()) : JSON.parse(await file.text());
  } catch {
    throw new Error(`无法读取 ${file.name}，请检查文件是否完整。`);
  }
  const version = binary ? binaryVersion(input) : input?.skeleton?.spine;
  if (typeof version !== 'string') throw new Error('未找到 Spine 骨骼版本，请选择 Spine 导出的 JSON 文件。');
  const family = version.split('.').slice(0, 2).join('.');
  // The 4.1 parser handles both 4.0 and 4.1 exports, as does pixi-spine's loader.
  const runtime = { '3.7': spine37, '3.8': spine38, '4.0': spine41, '4.1': spine41 }[family];
  if (!runtime || (binary && family === '3.7')) {
    throw new Error(`暂不支持 Spine ${version} 的 ${binary ? 'SKEL' : 'JSON'}。支持 3.8、4.0、4.1 和 3.7 JSON。`);
  }
  return atlas => {
    const Parser = binary ? runtime.SkeletonBinary : runtime.SkeletonJson;
    const parser = new Parser(new runtime.AtlasAttachmentLoader(atlas));
    return parser.readSkeletonData(input);
  };
}

function pose(spine, entry, seconds) {
  if (entry) entry.trackTime = seconds;
  spine.update(0);
}

function sampleTimes(spine, entry, duration) {
  const times = new Set([0]);
  const steps = Math.min(90, Math.ceil(duration * 30));
  for (let i = 1; i <= steps; i++) times.add(duration * i / steps);

  // Uniform samples can skip a short movement entirely. Include keys for
  // path motion, deformation and the bones driving the path, plus midpoints
  // for arcs whose endpoints are close together. Bound the extra pose work.
  if (entry && spine.skeleton.pathConstraints.length) {
    const keys = new Set();
    for (const timeline of entry.animation.timelines) {
      const count = timeline.getFrameCount();
      const stride = timeline.frames.length / count;
      for (let i = 0; i < count; i++) {
        const t = timeline.frames[i * stride];
        if (t >= 0 && t <= duration) keys.add(t);
      }
    }
    const sorted = [...keys].sort((a, b) => a - b);
    const skip = Math.max(1, Math.ceil(sorted.length / 120));
    for (let i = 0; i < sorted.length; i += skip) {
      times.add(sorted[i]);
      if (i > 0 && skip === 1) times.add((sorted[i - 1] + sorted[i]) / 2);
    }
  }
  return [...times].sort((a, b) => a - b);
}

// Use a fixed viewport for each clip. Sampling only the first frame crops
// travelling animations and misses effects that begin with an empty pose.
function measure(spine, entry, duration) {
  spine.debug = null;
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const time of sampleTimes(spine, entry, duration)) {
    pose(spine, entry, time);
    const b = spine.getLocalBounds();
    if (!(b.width > 0 && b.height > 0) || !Number.isFinite(b.x + b.y + b.right + b.bottom)) continue;
    left = Math.min(left, b.x);
    top = Math.min(top, b.y);
    right = Math.max(right, b.right);
    bottom = Math.max(bottom, b.bottom);
  }
  spine.skeleton.setToSetupPose();
  pose(spine, entry, 0);
  if (!Number.isFinite(right - left + bottom - top)) {
    const { x = 0, y = 0, width, height } = spine.spineData;
    return { x, y: -y - (height || 256), width: width || 256, height: height || 256 };
  }
  const pad = Math.ceil(Math.max(right - left, bottom - top) * 0.04);
  return {
    x: left - pad, y: top - pad,
    width: Math.ceil(right - left) + 2 * pad, height: Math.ceil(bottom - top) + 2 * pad,
  };
}

function createPlayer(spine, renderer, textures, destroy) {
  const data = spine.spineData;
  const debug = new SpineDebugRenderer();
  debug.drawBoundingBoxes = debug.drawClipping = debug.drawPaths = false;
  let entry;
  const player = {
    version: data.version,
    animations: data.animations.map(a => a.name),
    skins: data.skins.map(s => s.name),
    animation: '', skin: '', duration: 0,
    setPma(enabled) {
      // PMA pages already contain premultiplied RGB. Never multiply them
      // again on upload. NPM uses straight alpha and its matching blend mode.
      const mode = enabled ? ALPHA_MODES.PMA : ALPHA_MODES.NPM;
      for (const texture of textures) {
        if (texture.alphaMode === mode) continue;
        texture.alphaMode = mode;
        texture.update();
      }
      player.pma = enabled;
    },
    setAnimation(name) {
      spine.state.clearTracks();
      spine.skeleton.setToSetupPose();
      entry = name ? spine.state.setAnimation(0, name, false) : null;
      player.animation = name;
      // Read the parsed keys, not runtime callbacks. Measuring the clip and
      // rendering thumbnails also advance the skeleton outside playback.
      player.events = (entry?.animation.timelines ?? [])
        .flatMap(timeline => timeline.events ?? [])
        .map(event => ({ time: event.time, name: event.data.name }))
        .sort((a, b) => a.time - b.time);
      const duration = entry?.animation.duration;
      player.duration = Number.isFinite(duration) && duration > 0 ? duration : 0;
      const { x, y, width, height } = measure(spine, entry, player.duration);
      player.width = width;
      player.height = height;
      // Bound GPU memory, keeping intrinsic coordinates for the host canvas.
      const scale = Math.min(1, 4096 / Math.max(width, height), Math.sqrt(4194304 / (width * height)));
      spine.scale.set(scale);
      spine.position.set(-x * scale, -y * scale);
      renderer.resize(Math.ceil(width * scale), Math.ceil(height * scale));
    },
    setSkin(name) {
      if (name) spine.skeleton.setSkinByName(name);
      player.skin = name;
      player.setAnimation(player.animation);
    },
    draw(ctx, seconds, { bones, slots, mesh } = {}) {
      debug.drawBones = !!bones;
      debug.drawRegionAttachments = !!slots;
      debug.drawMeshHull = debug.drawMeshTriangles = !!mesh;
      spine.debug = bones || slots || mesh ? debug : null;
      if (entry && seconds < entry.trackTime) spine.skeleton.setToSetupPose();
      pose(spine, entry, Math.max(0, Math.min(seconds, player.duration)));
      renderer.render(spine);
      ctx.drawImage(renderer.view, 0, 0, player.width, player.height);
    },
    destroy,
  };
  player.animation = player.animations[0] || '';
  player.setSkin(data.defaultSkin?.name || player.skins[0] || '');
  return player;
}

export async function openSpine(file, files, pma) {
  const parse = await readSkeleton(file);
  const atlasFile = findAtlas(file, files);
  const textures = [];
  let spine, renderer;
  function destroy() {
    spine?.destroy({ children: true });
    spine = null;
    for (const texture of textures) texture.destroy();
    textures.length = 0;
    renderer?.destroy(true);
    renderer = null;
  }
  try {
    const atlas = await loadAtlas(atlasFile, files, textures);
    spine = new Spine(parse(atlas));
    spine.autoUpdate = false;
    try {
      renderer = new Renderer({ width: 1, height: 1, backgroundAlpha: 0, antialias: true });
    } catch {
      throw new Error('Spine 预览需要 WebGL，请开启浏览器硬件加速或更换浏览器。');
    }
    const player = createPlayer(spine, renderer, textures, destroy);
    player.setPma(pma ?? atlas.pages.every(page => page.pma));
    return player;
  } catch (error) {
    destroy();
    const region = /Region not found in atlas: (.*?) \(/.exec(error.message);
    const detail = region ? `图集中缺少区域“${region[1]}”，请确认骨骼与图集匹配。`
      : /[\u4e00-\u9fff]/.test(error.message) ? error.message
      : '请确认骨骼文件完整，图集与贴图尺寸匹配。';
    throw new Error(`Spine 加载失败，${detail}`, { cause: error });
  }
}
