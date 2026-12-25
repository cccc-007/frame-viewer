# FrameView 动画查看器

一个可离线部署的网页查看器。动态 WebP 支持暂停、逐帧、拖动时间轴和调速，Spine 支持切换动作与皮肤。示例小狐狸是项目自带的透明 WebP，共 60 帧、3 秒。

![FrameView 桌面预览](docs/view1440.png)

[小屏桌面预览](docs/view1280.png) · [手机预览](docs/view390.png)

## 启动与停止

1. 服务端安装 Node.js 20 或更高版本。本项目已包含打包后的 `public/`，日常使用无需安装依赖。
2. Windows 双击 `start.bat`，或在本目录运行 `node server.mjs`。本机打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)。
3. 同一局域网的电脑或手机，在浏览器中打开终端打印的局域网地址。IP 会随网络变化。客户端只需要浏览器，推荐新版 Chrome 或 Edge。
4. 前台启动时保持终端开启，按 Ctrl+C 结束。Windows 后台启动或通过启动脚本运行的实例也可以双击 `stop.bat` 关闭。服务运行时再次双击 `start.bat` 可直接打开本机页面。

如端口已被占用，可运行 `node server.mjs --port 8766` 或 `start.bat --port 8766`。若其他设备无法访问，请核对 Wi-Fi、IP 和端口，检查是否开启了访客网络隔离，以及 Windows 防火墙是否允许 Node.js 在专用网络中接受连接。

服务默认监听所有 IPv4 接口，仅提供 `public/` 内的静态文件，没有登录和上传接口。请在可信局域网内运行。每台设备自行选择本地文件，资源不会上传给服务器，也不会在设备间同步。刷新后会重置列表。

## 查看动画

- **WebP** 可单选、多选、拖放文件或导入目录。按文件帧时长还原透明和局部更新，支持普通 HTTP。预览默认循环，关闭循环后播放到末帧。列表也支持静态 WebP、PNG 和 JPG。
- **Spine** 请一次选择骨骼 `.json` 或 `.skel`、图集 `.atlas`、`.atlas.txt` 或 `.txt` 和全部贴图。多页图集或子文件夹建议直接导入完整目录。图集记录为 `hero.png` 时也能匹配 `hero.webp`。支持 3.7 JSON，以及 3.8、4.0、4.1 的 JSON 和 SKEL，需浏览器支持 WebGL。只预览单个动作，按每秒 60 帧步进。可切换动作和皮肤，显示骨骼、插槽与网格。
- **贴图预乘（PMA）** 在「Spine 设置」里，已预乘 Alpha 的贴图请勾选，普通贴图请取消勾选。首次打开时，图集所有页面都标记为 `pma: true` 才会自动勾选。手动切换会即时更新预览，保留播放进度，并在当前资源列表中分别记住每个资源的选择。
- **画布** 用鼠标滚轮或双指缩放，拖动画面，双击进入全屏。可切换棋盘格和纯色背景，以及调整不透明度。手机点左上角的设置图标展开资源列表与控制栏。
- **快捷键** 空格播放或暂停，左右方向键逐帧切换，Home 和 End 跳到首尾，L 开关循环，F 适应窗口，0 原始大小并居中，G 开关中心线，问号打开快捷键列表。

单个 WebP 的读取上限为 256 MiB、10000 帧，单边最大 16384 像素，总像素不超过 33554432。大文件解码会占用浏览器内存。

## 开发与验证

```powershell
npm ci
npm run build
npm test
npm run smoke
```

- `src/` 是网页源码，`public/index.html`、`style.css` 和 SVG 为直接使用的静态文件。修改 JS 后需重新打包。Spine 相关代码只在打开骨骼文件时加载。
- `spine-build.mjs` 在打包和测试时修正 pixi-spine 4.0.6 中 Spine 3.7 和 3.8 的链式路径旋转。升级运行库后可用路径测试确认是否仍需要这项修正。
- `npm run smoke` 会调用本机 Chrome 或 Edge，可用 `CHROME_PATH` 指定路径。测试会临时使用端口 18765，也可执行 `node tests/viewer.smoke.mjs http://127.0.0.1:8765/` 验证已运行的实例。
- `node demo.mjs` 使用 FFmpeg 从像素绘制代码重新生成示例。启动查看器和导入动画无需 FFmpeg。
- 第三方组件和 Spine 运行库的授权说明见 [THIRD_PARTY.txt](public/THIRD_PARTY.txt) 和 [SPINE-LICENSE.txt](public/SPINE-LICENSE.txt)。
