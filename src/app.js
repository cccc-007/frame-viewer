import { droppedFiles, openStill, pathOf, resources } from "./files.js";
import { openWebP } from "./webp.js";
import { viewport, fillSlider, changeIcon } from "./viewport.js";
import { navigation, tools } from "./home.js";
import { spineControls } from "./spine-controls.js";

const $ = (id) => document.getElementById(id);
const view = viewport();
const spine = spineControls(jump, clock, frameAt);
const seek = $("seek"),
    speed = $("speed"),
    loop = $("loop");
let current,
    media,
    load,
    frame = 0,
    frameCount = 0,
    duration = 0,
    time = 0;
let playing = false,
    lastTick = 0,
    request = 0;
let group,
    strip,
    videoItems = [];
const maxVideos = 4;
const libraries = new Map(
    tools
        .filter((t) => t.types)
        .map((tool) => [
            tool,
            {
                items: [],
                speed: 1,
                loop: true,
                viewport: view.snapshot(),
            },
        ])
);
let active,
    items = [];

function report(error) {
    $("error").hidden = !error;
    $("error").querySelector("span").textContent = error?.message || error || "";
}
$("dismiss").onclick = () => report();

function clock(t, digits = 2) {
    const pad = (n) => String(n).padStart(2, "0");
    const units = 10 ** digits;
    // Spine timestamps are float32. A key at 0.70 can arrive as 0.699999988.
    const ticks = Math.floor(t * units + (media?.version ? 1e-4 : 1e-6));
    return (
        pad(Math.floor(ticks / units / 60)) +
        ":" +
        pad(Math.floor(ticks / units) % 60) +
        "." +
        String(ticks % units).padStart(digits, "0")
    );
}
function frameStart(i) {
    if (group) return media.frameStart(i);
    if (i >= frameCount) return duration;
    return media.frameTimes?.[i] ?? i / 60;
}
function frameAt(t) {
    if (group) return media.frameAt(group.sourceTime(media, t));
    const times = media?.frameTimes;
    if (!times) return Math.min(frameCount - 1, Math.floor(t * 60 + 1e-5));
    let low = 0,
        high = times.length;
    while (high > low + 1) {
        const mid = (high + low) >>> 1;
        if (times[mid] <= t) low = mid;
        else high = mid;
    }
    return low;
}
function position(seconds, force = false) {
    time = Math.max(0, Math.min(seconds, duration));
    const next = frameAt(time);
    if (force || (!media?.video && (next !== frame || !media?.frameTimes))) view.render(time);
    frame = next;
    if (media?.video) {
        strip.update(time, media);
        const start = frameStart(frame);
        $("frameNumber").placeholder = frame + 1;
        $("frameTime").textContent = clock(start, 3);
        $("frameSpan").textContent =
            Math.round((frameStart(frame + 1) - start) * 100000) / 100 + " ms";
    }
    $("time").textContent = clock(time);
    $("frame").textContent = frame + 1;
    seek.value = time;
    seek.setAttribute("aria-valuetext", clock(time));
    fillSlider(seek);
}
function tick(now) {
    if (!playing) return;
    const next = time + (Math.max(0, now - lastTick) * speed.valueAsNumber) / 1000;
    lastTick = now;
    try {
        if (next >= duration && !loop.checked) {
            spine.advance(time, duration, false);
            position(duration);
            play(false);
        } else {
            spine.advance(time, next % duration, next >= duration);
            position(next % duration);
            request = requestAnimationFrame(tick);
        }
    } catch (error) {
        play(false);
        report(error);
    }
}
function play(want) {
    if (want && group?.picking) return alignAndPlay();
    if (want && group?.aligned && time >= duration) return jump(0, () => play(true));
    cancelAnimationFrame(request);
    playing = want && duration > 0;
    if (playing && time >= duration) position(0);
    if (group) {
        if (playing) group.play(time);
        else group.pause();
    } else if (playing) {
        spine.resume(time);
        lastTick = performance.now();
        request = requestAnimationFrame(tick);
    }
    changeIcon($("play"), playing ? "pause" : "play", playing ? "暂停 (空格)" : "播放 (空格)");
    $("state").classList.toggle("playing", playing);
    $("state").textContent = !media
        ? ""
        : playing
          ? "播放中"
          : !duration
            ? "静态"
            : time >= duration
              ? "已结束"
              : "已暂停";
}
function jump(t, afterSeek) {
    if (!duration) return;
    if (group?.picking) t = group.pick(media, t);
    position(t);
    spine.seek(frame);
    play(false);
    if (group) {
        $("saveFrame").disabled = true;
        group.seek(time, () => {
            view.render(time);
            $("saveFrame").disabled = false;
            if (!playing) afterSeek?.();
        });
    }
}
function step(by) {
    if (group) return jump(group.step(media, time, by));
    const i = frame + by;
    if (i < 0) return jump(loop.checked ? frameStart(frameCount - 1) : 0);
    if (i >= frameCount) return jump(loop.checked ? 0 : duration);
    jump(frameStart(i));
}
$("play").onclick = () => (playing && media.video ? jump(time) : play(!playing));
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
seek.oninput = () => jump(seek.valueAsNumber);
loop.onchange = () => {
    $("repeat").setAttribute("aria-pressed", loop.checked);
    group?.setLoop(loop.checked);
};
$("repeat").onclick = () => {
    loop.checked = !loop.checked;
    loop.onchange();
};
const presets = document.querySelectorAll("[data-speed]");
speed.oninput = () => {
    group?.setSpeed(speed.valueAsNumber);
    $("speedValue").value = speed.valueAsNumber.toFixed(2) + "×";
    fillSlider(speed);
    for (const el of presets)
        el.setAttribute("aria-pressed", Number(el.dataset.speed) === speed.valueAsNumber);
};
for (const el of presets)
    el.onclick = () => {
        speed.value = el.dataset.speed;
        speed.oninput();
    };
$("speedReset").onclick = () => {
    speed.value = 1;
    speed.oninput();
};
speed.oninput();

function updateFrames() {
    frameCount = media ? media.frameCount || Math.max(1, Math.ceil(duration * 60)) : 0;
    $("total").textContent = frameCount;
    $("frame").style.setProperty("--digits", String(frameCount).length + "ch");
    document.querySelector(".framecount").classList.toggle("estimated", !!media?.stepRate);
    if (!media) return;
    const fps = media.duration && Math.round((frameCount / media.duration) * 100) / 100;
    $("fps").textContent = media.version
        ? "Spine " + media.version
        : duration
          ? fps + " FPS"
          : current.type;
    $("fps").title = media.version ? "Spine 按每秒 60 帧步进" : "平均帧率";
    if (media.video) {
        const track = group.players.indexOf(media);
        $("activeTrack").hidden = group.players.length === 1;
        $("activeTrack").dataset.track = track;
        $("activeTrack").textContent = "ABCD"[track];
        $("frameLimit").textContent = "/ " + frameCount;
        $("frameNumber").min = group.firstFrame(media) + 1;
        $("frameNumber").max = frameCount;
        $("frameNumber").value = "";
        $("estimate").hidden = !!media.frameTimes;
        if (media.stepRate) {
            $("stepRate").value = media.stepRate;
            $("fps").textContent = "≈" + media.stepRate + " FPS";
            $("fps").title = "估算帧率，可在逐帧分析中调整";
        }
    }
}
function updateTimeline() {
    duration = group?.picking ? media.duration : group?.duration || media?.duration || 0;
    updateFrames();
    $("duration").textContent = clock(duration);
    seek.max = duration || 1;
    for (const id of ["seek", "play", "prev", "next"]) $(id).disabled = !duration;
    $("alignBar").hidden = !group || group.players.length < 2;
    $("showFrames").disabled = !!group?.picking;
    if ($("alignBar").hidden) return;
    const { picking, aligned } = group;
    $("pickFrames").hidden = picking;
    $("cancelPick").hidden = $("alignPlay").hidden = !picking;
    $("resetAlignment").hidden = $("alignHome").hidden = picking || !aligned;
    $("alignStatus").textContent = picking ? "独立选帧" : aligned ? "已对齐" : "同步对照";
    $("alignHint").textContent = picking
        ? "逐路输入帧号或点击缩略图，进度条只调整当前视频"
        : aligned
          ? group.players.map((p, i) => "ABCD"[i] + " #" + (group.firstFrame(p) + 1)).join("　")
          : "选择不同起始帧，让各路动作同时开始";
    if (picking) {
        $("showFrames").setAttribute("aria-pressed", "true");
        $("filmstrip").hidden = false;
    }
}
function updateClip(restore) {
    spine.reset(media);
    updateTimeline();
    $("status").hidden = !media;
    $("videoSettings").hidden = !media?.video;
    $("showFrames").hidden = !group;
    $("filmstrip").hidden = !group || $("showFrames").getAttribute("aria-pressed") === "false";
    document.querySelector("main").classList.toggle("video", !!media?.video);
    if (media?.video) {
        group.setLoop(loop.checked);
        group.setSpeed(speed.valueAsNumber);
        $("sound").checked = !!restore?.sound;
        updateAudio();
        $("saveFrame").disabled = false;
    }
    if (media) {
        $("size").textContent = media.width + " × " + media.height;
        if (!group) describe(current, media);
    }
    view.set(media, group, activateVideo);
    frame = -1;
    if (restore) {
        if (restore.viewport) view.restore(restore.viewport);
        if (group)
            jump(group.picking ? group.sourceTime(media) : restore.time, () => {
                if (restore.playing) play(true);
            });
        else {
            position(restore.time);
            if (!restore.playing) spine.seek(frame);
            play(restore.playing);
        }
        return;
    }
    position(0);
    if (!duration) spine.seek(frame);
    play(true);
}

$("pickFrames").onclick = () => {
    play(false);
    group.begin(time);
    updateTimeline();
    jump(group.sourceTime(media));
};
$("cancelPick").onclick = () => {
    const previous = group.cancel();
    updateTimeline();
    jump(previous);
};
function alignAndPlay() {
    group.align();
    updateTimeline();
    jump(0, () => play(true));
}
$("alignPlay").onclick = alignAndPlay;
$("alignHome").onclick = () => jump(0);
$("resetAlignment").onclick = () => {
    group.reset();
    updateTimeline();
    jump(0);
};

function updateAudio() {
    for (const p of group.players) p.video.muted = p !== media || !$("sound").checked;
}
$("sound").onchange = updateAudio;
$("showFrames").onclick = () => {
    $("filmstrip").hidden = !$("filmstrip").hidden;
    $("showFrames").setAttribute("aria-pressed", !$("filmstrip").hidden);
};
function activateVideo(player) {
    if (player === media) return;
    current = player.item;
    media = player;
    updateSelection();
    updateTimeline();
    updateAudio();
    $("size").textContent = media.width + " × " + media.height;
    view.activate(player);
    position(group.picking ? group.sourceTime(media) : time, true);
}
$("goFrame").onsubmit = (e) => {
    e.preventDefault();
    const input = $("frameNumber");
    jump(input.value ? group.elapsedTime(media, frameStart(input.valueAsNumber - 1)) : time);
    input.value = "";
    input.blur();
    drawer(false);
};
$("stepRate").onchange = (e) => {
    if (!e.target.value || !e.target.validity.valid) {
        e.target.value = media.stepRate;
        return;
    }
    media.stepRate = e.target.valueAsNumber;
    current.stepRate = media.stepRate;
    updateTimeline();
    jump(time);
};
$("saveFrame").onclick = () => {
    // At high playback rates the decoder can already be ahead of the canvas.
    const target = media,
        index = frame;
    const saveCurrentFrame = () => target.saveFrame(index).catch(report);
    if (playing) jump(time, saveCurrentFrame);
    else saveCurrentFrame();
};

function selectOptions(id, names, value, placeholder) {
    const el = $(id);
    el.replaceChildren(
        ...(names.length
            ? names.map((name) => new Option(name, name))
            : [new Option(placeholder, "")])
    );
    el.disabled = !names.length;
    el.value = value;
}
for (const id of ["skin", "animation"])
    $(id).onchange = (e) => {
        if (!media?.version) return;
        try {
            if (id === "animation") media.setAnimation(e.target.value);
            else media.setSkin(e.target.value);
            report();
            updateClip();
        } catch (error) {
            play(false);
            report(error);
        }
    };
$("pma").onchange = () => {
    if (!media?.version) return;
    current.pma = $("pma").checked;
    media.setPma(current.pma);
    thumbnail(current);
    view.render();
};

function describe(item, player) {
    const size = player.width + "×" + player.height;
    item.row.querySelector("small").textContent =
        item.type + "  ·  " + size + (player.duration ? "  ·  " + clock(player.duration) : "");
}
function thumbnail(item, player = media) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 96;
    const ctx = canvas.getContext("2d");
    const scale = 96 / Math.max(player.width, player.height);
    ctx.translate((96 - player.width * scale) / 2, (96 - player.height * scale) / 2);
    ctx.scale(scale, scale);
    player.draw(ctx, 0);
    const img = new Image();
    img.alt = "";
    img.src = canvas.toDataURL("image/png");
    item.row.querySelector(".thumb").replaceChildren(img);
}
function updateSelection() {
    const multiple = items.filter((item) => item.type === "MP4").length > 1;
    $("compareBar").hidden = !multiple;
    $("lanes").textContent = videoItems.length;
    $("solo").hidden = videoItems.length < 2;
    for (const other of items) {
        other.row.classList.toggle("selected", other === current);
        other.row.querySelector(".choose").setAttribute("aria-pressed", other === current);
        if (!other.check) continue;
        const checked = videoItems.includes(other);
        other.check.hidden = !multiple;
        other.check.checked = checked;
        other.check.disabled = checked ? videoItems.length === 1 : videoItems.length >= maxVideos;
    }
}
function changeVideos(list) {
    const restore = group && { time, playing, sound: $("sound").checked, alignment:group.snapshot() };
    if (group && list.length === 1) {
        const player = group.players.find(p => p.item === list[0]);
        if (player) restore.time = group.sourceTime(player, time);
    }
    select(list.includes(current) ? current : list[0], list, restore);
}
$("solo").onclick = () => changeVideos([current]);

function disposeMedia() {
    play(false);
    strip?.destroy();
    if (group) group.destroy();
    else media?.destroy();
    strip = group = media = null;
}
async function loadVideos(signal, restore) {
    const { openVideo, videoGroup, filmstrip } = await import("./video.js");
    signal.throwIfAborted();
    const requested = videoItems;
    const results = await Promise.allSettled(requested.map((item) => openVideo(item.file, signal)));
    const players = [],
        failed = [];
    results.forEach((result, i) => {
        const item = requested[i];
        if (result.status === "fulfilled") {
            const player = result.value;
            if (signal.aborted) return player.destroy();
            player.item = item;
            if (!player.frameTimes && item.stepRate) player.stepRate = item.stepRate;
            players.push(player);
        } else if (!signal.aborted) {
            item.row.querySelector("small").textContent = "加载失败 · 点击重试";
            failed.push(item.file.name);
        }
    });
    signal.throwIfAborted();
    if (!players.length) throw results[0].reason;
    videoItems = players.map((p) => p.item);
    media = players.find((p) => p.item === current) || players[0];
    current = media.item;
    group = videoGroup(players, {
        onFrame: (t) => position(t, true),
        onPause() {
            if (playing) jump(time);
        },
        onEnded() {
            position(duration, true);
            play(false);
        },
        onError(error) {
            play(false);
            report(error);
        },
    }, restore?.alignment);
    strip = filmstrip(group, activateVideo, jump);
    for (const player of players) {
        describe(player.item, player);
        thumbnail(player.item, player);
    }
    updateSelection();
    if (failed.length) report("以下 MP4 无法解码，已跳过 " + failed.join("、"));
}
async function select(item, videos = item?.type === "MP4" ? [item] : [], restore) {
    load?.abort();
    load = new AbortController();
    const signal = load.signal;
    report();
    disposeMedia();
    current = item;
    videoItems = videos;
    updateSelection();
    $("spineSettings").hidden = true;
    $("empty").hidden = !!item;
    $("loading").hidden = !item;
    updateClip();
    if (!item) return;
    item.row.scrollIntoView({ block: "nearest" });
    try {
        if (item.type === "MP4") {
            await loadVideos(signal, restore);
            if (!signal.aborted) updateClip(restore);
            return;
        }
        let player;
        if (item.type === "WebP") player = await openWebP(item.file, signal);
        else if (item.type === "Spine") {
            const { openSpine } = await import("./spine.js");
            signal.throwIfAborted();
            player = await openSpine(item.file, item.files, item.pma);
        } else player = await openStill(item.file);
        if (signal.aborted) return player.destroy();
        media = player;
        if (media.version) {
            if (restore?.skin && restore.skin !== media.skin) media.setSkin(restore.skin);
            if (restore?.animation && restore.animation !== media.animation)
                media.setAnimation(restore.animation);
            $("spineSettings").hidden = false;
            $("pma").checked = media.pma;
            selectOptions("animation", media.animations, media.animation, "初始姿势");
            selectOptions("skin", media.skins, media.skin, "默认");
        }
        thumbnail(item);
        updateClip(restore);
    } catch (error) {
        if (signal.aborted) return;
        disposeMedia();
        videoItems = [];
        updateSelection();
        updateClip();
        $("spineSettings").hidden = true;
        $("empty").hidden = false;
        item.row.querySelector("small").textContent = "加载失败 · 点击重试";
        report(error);
    } finally {
        if (!signal.aborted) $("loading").hidden = true;
    }
}

function refresh() {
    $("count").textContent = items.length;
    $("clear").disabled = !items.length;
    $("sample").hidden = active?.id !== "animation" || items.length > 0;
}
function remove(item) {
    const index = items.indexOf(item);
    item.row.remove();
    items.splice(index, 1);
    refresh();
    if (videoItems.length > 1 && videoItems.includes(item))
        changeVideos(videoItems.filter((other) => other !== item));
    else if (item === current) select(items[index] || items.at(-1));
    else updateSelection();
}
function clear() {
    items.length = 0;
    $("list").replaceChildren();
    refresh();
    select(null);
}
$("clear").onclick = () => {
    ++importing;
    clear();
};
function makeItem(item) {
    const row = document.createElement("div");
    row.className = "item";
    row.innerHTML =
        '<button class="choose"><span class="thumb checker"><svg class="icon"><use href="icons.svg#image"/></svg></span><span class="description"><span class="info"><span class="filename"></span></span><small></small></span></button><button class="iconbtn remove" title="移除" aria-label="移除"><svg class="icon"><use href="icons.svg#x"/></svg></button>';
    const name = item.file.name;
    row.querySelector(".filename").textContent = name;
    row.querySelector("small").textContent = item.type;
    if (item.demo)
        row.querySelector(".info").insertAdjacentHTML("beforeend", '<span class="tag">示例</span>');
    const choose = row.querySelector(".choose");
    choose.title = pathOf(item.file);
    choose.onclick = () => {
        drawer(false);
        const player = group?.players.find((p) => p.item === item);
        if (player) activateVideo(player);
        else select(item);
    };
    if (item.type === "MP4") {
        const check = (item.check = document.createElement("input"));
        check.type = "checkbox";
        check.className = "compareCheck";
        check.title = "同步对照 " + item.file.name;
        check.setAttribute("aria-label", check.title);
        check.onchange = () => changeVideos(items.filter((other) => other.check?.checked));
        row.prepend(check);
    }
    row.querySelector(".remove").onclick = () => remove(item);
    item.row = row;
    return item;
}
let importing = 0;

// Keep File references and UI state per tool. Only the visible viewer owns
// decoders, frame caches and a live playback clock.
function saveLibrary() {
    const library = libraries.get(active);
    if (!library) return;
    library.viewport = view.snapshot();
    if (media) {
        library.restore = {
            time,
            playing,
            sound: $("sound").checked,
            viewport: library.viewport,
            alignment: group?.snapshot(),
            skin: media.skin,
            animation: media.animation,
        };
    } else if (library.current !== current) library.restore = null;
    Object.assign(library, { current, videos: videoItems, speed: speed.value, loop: loop.checked });
}
function showLibrary() {
    const library = libraries.get(active);
    items = library?.items || [];
    $("list").replaceChildren(...items.map((item) => item.row));
    refresh();
    select(library?.current, library?.videos, library?.restore);
    if (!library) return;
    view.restore(library.viewport);
    speed.value = library.speed;
    speed.oninput();
    loop.checked = library.loop;
    loop.onchange();
    if (!library.visited && active.id === "animation" && !items.length) $("sample").click();
    if (items.length) library.visited = true;
}
const nav = navigation((tool) => {
    ++importing;
    drawer(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    document.querySelector("main").classList.remove("expanded");
    saveLibrary();
    active = tool;
    showLibrary();
});

function importInto(library, list, demo) {
    const added = list.map((item) => makeItem({ ...item, demo }));
    if (library.current?.demo) library.items.length = 0;
    library.items.push(...added);
    if (
        added[0].type === "MP4" &&
        added.length === 1 &&
        library.videos?.length &&
        library.videos.length < maxVideos
    ) {
        library.videos = [...library.videos, added[0]];
    } else {
        library.current = added[0];
        library.videos = added[0].type === "MP4" ? added.slice(0, maxVideos) : [];
        library.restore = null;
    }
}
async function importFiles(input, demo = false) {
    const task = ++importing;
    try {
        const files = await input;
        const list = await resources(files);
        if (task !== importing) return;
        const batches = new Map();
        for (const item of list) {
            const tool = tools.find((t) => t.types?.includes(item.type));
            if (!tool) continue;
            if (!batches.has(tool)) batches.set(tool, []);
            batches.get(tool).push(item);
        }
        if (!batches.size)
            throw new Error("未找到可预览的文件。Spine 需同时导入骨骼、图集和贴图。");
        drawer(false);
        const target = batches.has(active) ? active : batches.keys().next().value;
        if (target === active) saveLibrary();
        for (const [tool, batch] of batches) importInto(libraries.get(tool), batch, demo);
        if (target === active) showLibrary();
        else nav.open(target);
    } catch (error) {
        if (task === importing) report(error);
    }
}
async function sample() {
    const response = await fetch("fox.webp");
    if (!response.ok) throw new Error("示例动画加载失败，请导入本地资源。");
    return [new File([await response.blob()], "小狐狸.webp", { type: "image/webp" })];
}
$("sample").onclick = () => importFiles(sample(), true);
$("open").onclick =
    $("drop").onclick =
    $("browse").onclick =
    $("homeDrop").onclick =
        () => $("files").click();
$("openFolder").onclick = () => $("folders").click();
for (const id of ["files", "folders"])
    $(id).onchange = (e) => {
        if (e.target.files.length) importFiles([...e.target.files]);
        e.target.value = "";
    };

document.ondragover = (e) => {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    if (active?.mount) return;
    e.dataTransfer.dropEffect = "copy";
    $("overlay").hidden = false;
};
document.ondragleave = (e) => {
    if (!e.relatedTarget) $("overlay").hidden = true;
};
document.ondrop = (e) => {
    e.preventDefault();
    $("overlay").hidden = true;
    if (active?.mount) return;
    importFiles(droppedFiles(e.dataTransfer));
};
function drawer(open) {
    document.body.classList.toggle("drawer", open);
    $("menu").setAttribute("aria-expanded", open);
    $("veil").hidden = !open;
}
$("menu").onclick = () => drawer(!document.body.classList.contains("drawer"));
$("veil").onclick = () => drawer(false);
matchMedia("(max-width:940px)").onchange = () => drawer(false);
$("keyboard").onclick = () => $("help").showModal();
$("help").onclick = (e) => {
    if (e.target === $("help")) $("help").close();
};
$("closeHelp").onclick = () => $("help").close();
let keyboardFocus = false;
document.addEventListener(
    "pointerdown",
    () => {
        keyboardFocus = false;
    },
    true
);
document.addEventListener("keydown", (e) => {
    if (e.key === "Tab") keyboardFocus = true;
    const key = e.key.toLowerCase();
    if ($("help").open) {
        if (key === "?") $("help").close();
        return;
    }
    if (active?.mount && (key !== "?" || e.target.isContentEditable || e.target.matches("input,textarea"))) return;
    if (key === "escape") {
        drawer(false);
        if (document.querySelector("main.expanded")) $("fullscreen").click();
        return;
    }
    if ((e.ctrlKey || e.metaKey) && key === "o") {
        e.preventDefault();
        $("open").click();
        return;
    }
    if (e.ctrlKey || e.altKey || e.metaKey || e.target.matches("select,input[type=number]")) return;
    if (!active?.types && key !== "?") return;
    if (
        keyboardFocus &&
        e.target.matches("input[type=range]:not(#seek)") &&
        ["arrowleft", "arrowright", "home", "end"].includes(key)
    )
        return;
    if (key === " " && keyboardFocus && e.target.matches("button,summary,input[type=checkbox]"))
        return;
    const actions = {
        " ": () => $("play").click(),
        arrowleft: () => $("prev").click(),
        arrowright: () => $("next").click(),
        home: () => jump(0),
        end: () => jump(duration),
        l: () => $("repeat").click(),
        h: () => $("hand").click(),
        g: () => $("axis").click(),
        f: () => view.fit(),
        0: () => view.fit(true),
        "?": () => $("keyboard").click(),
    };
    if (Object.hasOwn(actions, key)) {
        e.preventDefault();
        if (!e.repeat || key.startsWith("arrow")) actions[key]();
    }
});
nav.route();
