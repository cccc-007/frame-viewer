let background = "checker";

export function bytes(value) {
    if (Math.abs(value) < 1024) return `${value} B`;
    if (Math.abs(value) < 1024 ** 2) return `${(value / 1024).toFixed(1)} KB`;
    return `${(value / 1024 ** 2).toFixed(2)} MB`;
}

export function previewImage(item) {
    const { result, width, height } = item;
    const id = encodeURIComponent(item.id);
    const dialog = document.createElement("dialog");
    dialog.id = "imagePreview";
    dialog.setAttribute("aria-labelledby", "previewName");
    dialog.innerHTML = `
        <div class="preview-heading">
            <strong id="previewName"></strong>
            <button class="iconbtn" aria-label="关闭预览" autofocus>
                <svg class="icon" aria-hidden="true"><use href="/icons.svg#x"/></svg>
            </button>
        </div>
        <div class="preview-controls">
            <div role="group" aria-label="预览背景">
                <span>预览背景</span>
                <button data-bg="checker">棋盘格</button>
                <button data-bg="white">白色</button>
                <button data-bg="gray">灰色</button>
                <button data-bg="black">黑色</button>
            </div>
            <div role="group" aria-label="预览缩放">
                <button aria-label="缩小图片">−</button>
                <output aria-label="相对全图缩放比例">100%</output>
                <button aria-label="放大图片">+</button>
                <button class="preview-fit">显示全图</button>
            </div>
        </div>
        <div class="preview-pair"></div>
        <div class="preview-footer">
            <span>${result ? "两图同步拖动" : "拖动平移"} · 滚轮缩放 · 双击恢复全图<br>预览最长边 1800 px</span>
        </div>`;
    const find = (selector) => dialog.querySelector(selector);
    find("#previewName").textContent = item.name;
    find(".iconbtn").onclick = () => dialog.close();
    dialog.onclick = (event) => {
        if (event.target === dialog) dialog.close();
    };
    dialog.onclose = () => dialog.remove();

    const pair = find(".preview-pair");
    pair.classList.toggle("single", !result);
    pair.classList.toggle("stacked", !!result && width >= height);
    pair.style.setProperty("--image-width", `${width}px`);
    pair.style.setProperty("--image-height", `${height}px`);
    const swatches = dialog.querySelectorAll("[data-bg]");
    function setBackground(value) {
        background = pair.dataset.background = value;
        for (const button of swatches) button.setAttribute("aria-pressed", button.dataset.bg === value);
    }
    for (const button of swatches) button.onclick = () => setBackground(button.dataset.bg);
    setBackground(background);

    const minus = find('[aria-label="缩小图片"]');
    const plus = find('[aria-label="放大图片"]');
    const output = find("output");
    let zoom = 1, x = 0, y = 0, drag;
    function render() {
        pair.style.setProperty("--picture-transform", `translate(${x}px, ${y}px) scale(${zoom})`);
        output.value = `${Math.round(zoom * 100)}%`;
        minus.disabled = zoom === 1;
        plus.disabled = zoom === 12;
    }
    function setZoom(value, anchorX = 0, anchorY = 0) {
        const next = Math.max(1, Math.min(12, value));
        // Keep the point under the mouse stationary in both panes.
        x = next === 1 ? 0 : anchorX + (x - anchorX) * next / zoom;
        y = next === 1 ? 0 : anchorY + (y - anchorY) * next / zoom;
        zoom = next;
        render();
    }
    minus.onclick = () => setZoom(zoom / 1.25);
    plus.onclick = () => setZoom(zoom * 1.25);
    find(".preview-fit").onclick = () => setZoom(1);
    dialog.onkeydown = (event) => {
        event.stopPropagation();
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        switch (event.key) {
            case "ArrowLeft": x -= 24; break;
            case "ArrowRight": x += 24; break;
            case "ArrowUp": y -= 24; break;
            case "ArrowDown": y += 24; break;
            default: return;
        }
        event.preventDefault();
        render();
    };

    function addPane(label, data, path) {
        const pane = document.createElement("section");
        pane.className = "preview-pane";
        pane.setAttribute("aria-label", label);
        pane.innerHTML = `
            <div class="preview-meta"><b>${label}</b><span></span></div>
            <div class="preview-viewport"><img alt="${label}" draggable="false"></div>`;
        pane.querySelector("span").textContent = `${data.width} × ${data.height} · ${bytes(data.size)}`;
        const viewport = pane.querySelector(".preview-viewport");
        const image = pane.querySelector("img");
        image.onerror = () => {
            const message = document.createElement("span");
            message.setAttribute("role", "alert");
            message.textContent = `${label}加载失败，请重新打开预览`;
            image.replaceWith(message);
        };
        image.src = `/api/preview/${id}/${path}`;
        viewport.onwheel = (event) => {
            event.preventDefault();
            const rect = viewport.getBoundingClientRect();
            setZoom(
                zoom * Math.exp(-event.deltaY * 0.002),
                event.clientX - rect.left - rect.width / 2,
                event.clientY - rect.top - rect.height / 2
            );
        };
        viewport.ondblclick = () => setZoom(1);
        viewport.onpointerdown = (event) => {
            if (!event.isPrimary || event.button !== 0 || drag) return;
            viewport.setPointerCapture(event.pointerId);
            drag = { id: event.pointerId, dx: event.clientX - x, dy: event.clientY - y };
        };
        viewport.onpointermove = (event) => {
            if (event.pointerId !== drag?.id) return;
            x = event.clientX - drag.dx;
            y = event.clientY - drag.dy;
            render();
        };
        viewport.onlostpointercapture = () => { drag = null; };
        pair.append(pane);
    }
    addPane("原图", item, "before");
    if (result) {
        addPane("压缩后", result, `after?v=${encodeURIComponent(result.jobId)}`);
        const download = document.createElement("a");
        download.textContent = "下载压缩图片";
        download.href = `/api/download/${id}`;
        download.download = result.name;
        find(".preview-footer").append(download);
    }
    render();
    document.getElementById("toolPage").append(dialog);
    dialog.showModal();
}
