# Scripts

本目录存放仓库自动化脚本。除特别说明外，脚本都假设从仓库根目录运行。

## 目录说明

- `home-scene-preview.py`：保留多代首页验收和实验模式。`coupled-window`、`navigation`、`matrix` 仍依赖已退役的论文摘要与双层 dialog，不能作为现行首页整套通过的证据。`preload`、`preview`、`snapshots` 保留原用途，但本轮未复验；`snapshots` 会更新 `public/page-previews/`，本地番剧不可用时会读取正式站公开快照和封面。其他证据默认写入 `.sync/tmp-home-scene-evidence/`。实际已验证范围见[清理与治理记录](../docs/project/code-cleanup-2026-12-04.md)。
- `celestial-preview.py`：已退役的 #49 入口，旧选项明确报停，不再生成或清理 Next 路由；历史来源与当前替代检查见[日月记录](../docs/project/home-mode-panels.md)。
- `profile-preview.py`：#47 首页个人信息退场与联系操作测试，详见[个人区调整](../docs/project/profile-renewal.md)。
- `home-music-preview.py`：#48 音乐控制与舞台歌词测试，详见[音乐](../docs/project/home-music-renewal.md)。
- `projects-preview.py`：#52 研究小屋与六项目交互测试；`--connection-only` 检查窗前／房间／河谷状态、随深度渐显与返回、无移动提示、窗框材质中的控件墨迹及其投影点击区域、自由查看返程、输入归属、音乐、历史／刷新／resize、八种桌面尺寸及退化。`--loading-only` 扣住首页及项目页的河谷模型／纹理，检查小屋先交互、同画布及同机位像素、失败恢复和迟到资源清理（需要可选 Python Playwright 与 Pillow）。不运行依赖旧工具栏的历史矩阵；报告和截图只写入指定证据目录，不修改生产资产。详见[项目页](../docs/project/projects-room.md)。
- `home-river-profile.py`：主站连续河谷的 40 秒滚轮往返性能跟踪。对本地生产服务运行 `python scripts/home-river-profile.py --url http://127.0.0.1:3191 --label current`，等待河谷后台准备完成后，用实际 WebGL 绘制、GPU timer query、长任务和着色器链接计数采样，记录缓冲比例及截图。`--valley-only` 只采样完整入谷后的路线，`--no-gpu-timers --no-snapshots` 排除 GPU 查询诊断和截图读回，便于独立测量帧间隔；不同采样范围不能直接比较。仅写忽略目录 `.sync/tmp-home-river-profile/<label>/`；需要可选 Python Playwright 和本机 Chrome，建议单独运行，避免其他 GPU 测试干扰。统计范围和当前结果见[山脚过渡修正](../docs/project/home-scene.md#原山脚处的河谷过渡修正2026-11-29)。
- `about-preview.py`：关于页三章节、索引与滚动定位的响应式检查，详见[关于页结构](../docs/project/about-restructure.md)。
- `chatter-preview.py`：#55 杂谈图版、搜索和跳转测试；`npm run test:chatter`，详见[杂谈](../docs/project/chatter-magazine.md)。

- `friends-preview.py`：#57 的可选 Python Playwright 验收，`npm run test:friends` 检查原位覆盖、按需加载、全部友链与申请操作。默认只写忽略目录 `.sync/tmp-friends-evidence/`；显式加 `--capture-homepages` 才会访问公开友链并更新 `public/friends-previews/` 的首页快照及来源清单。[使用说明](../docs/project/friends-preview.md)。

- `paper-monitor-preview.py`：旧周报封面、目录和双层阅读的验收参考，仍依赖 `#tda-issue-dialog` 与 `#tda-paper-dialog`。`npm run test:papers` 仍指向该旧脚本，尚未适配现行 `/papers`，不能据此声称当前论文页通过。原始记录写入 `.sync/tmp-paper-monitor/`；`--compare` 会更新两张入库对照图，不修改业务数据或线上状态。本轮真实论文页与焦点检查见[治理记录](../docs/project/code-cleanup-2026-12-04.md)。

- `navigation-preview.py`：使用可选的 Python Playwright 截取八个栏目，并检查桌面／手机导航；运行 `npm run test:navigation` 前先按[导航验收说明](../docs/project/navigation-renewal.md)安装浏览器依赖。仅在本地写入已被 Git 忽略的 `docs/images/navigation-renewal/` 截图，不改业务数据或线上环境。

- assign-chatter-covers.mjs：为 content/misc/ 杂谈分配并固定封面；正文有图片时使用第一张，否则从 public/chatter-covers/ 补充分配。
- `obsidian-sync.mjs`：把 Obsidian 源目录中的已批准内容同步到 `content/`。
- `zotero-sync.mjs`：从获批 Zotero Collections 和启用的未分类入口读取书目、文件夹层级与阅读状态，原子更新 `data/paper-library.json`；`--dry-run`／`--check` 不写文件，`--review` 把逐篇决定写入本地 `.sync/zotero-sync-decisions.json`。不修改 Zotero、不复制 PDF、笔记或批注。配置和上线流程见[论文系统](../docs/project/paper-library.md)。
- `../同步博客.bat`：Windows 双击入口，等价于在根目录运行 `npm.cmd run sync:obsidian`。
- `../审阅未决笔记.bat`：Windows 双击入口，等价于在根目录运行 `npm.cmd run sync:obsidian:review`。
- `../上传.bat`：旧的一键提交/推送入口，会执行 `git add .`、`git commit`、`git push origin main`，使用前先检查变更。

## npm 入口

正式首页已接入连续河谷：首屏保留原窗景，穿窗深入后逐渐展开三维树林与基岩河道，无移动提示浮层。主站加载已入库的 `public/home-river/` 压缩资产，正常 `dev` / `build` 不运行作者工具或下载高模。

`npm run build:river-assets` 将 `.sync/tmp-home-river-export/river.raw.glb` 压缩为正式 GLB 与 WebP，写入 `public/home-river/` 及哈希／许可清单。原稿来自运行独立预览后的 `python scripts/home-lake-webgpu-check.py --export-assets --output .sync/tmp-home-river-export`；需要可选 Playwright / Chrome，作者预览本身先用以下 prepare 命令准备。提交前只保留清单引用的生成文件，原始 GLB 与高模不入库。

`npm run prepare:lake-webgpu` 下载并处理 CC0 Poly Haven 树木、扫描岩石及 PBR 地表材质，只写入忽略的 `.sync/tmp-home-river-assets/` 和 `.sync/tmp-home-lake-webgpu/nature/`；首次需要联网，使用 `sharp` 与开发依赖 `meshoptimizer`。完整源树只用于初始化烘焙，随后释放，本地试作仍有较大的首次载荷。许可及哈希保存在缓存清单。

`npm run preview:lake-webgpu` 构建独立的窗前—基岩河谷—高山上游 WebGPU 试作，在 `http://127.0.0.1:3187` 预览；`-- --port 3188` 更换端口，`-- --build-only` 只构建，`-- --help` 查看说明。Three/TSL 场景适配 Abyssal Garden 的 surface nets、密度采样与布局方法，保留 MIT 许可；没有移植其音频或整个原生 WebGPU 渲染器。不改变正式首页、内容或线上状态。`?backend=webgl` 使用同景 WebGL 2 对照，默认回退也会明确标注。运行与验证边界见[河谷试作](../docs/project/home-scene.md#独立-webgpu-河谷试作2026-11-28)。

预览服务运行后，使用安装了 Playwright 和 Pillow 的 Python 执行 `python scripts/home-lake-webgpu-check.py`（或在相同 Python 环境下执行 `npm run test:lake-webgpu`）。`--url`、`--browser`、`--output` 可指定服务、Chrome 和证据路径。检查真实 WebGPU 后端、一公里路线与远景差异、60 秒往返、同景 WebGL 对照、减少动态、resize、合成可见性暂停、素材失败、无图形后端及设备丢失；截图、连续 WebM 和 JSON 默认仅写入 `.sync/tmp-home-lake-webgpu-evidence/`。需要本机 Chrome 及 Playwright 的视频依赖；不自动安装依赖、不修改生产素材，不代表 Safari、真机或系统最小化验收。

```bash
npm run sync:obsidian
npm run sync:obsidian:dry
npm run sync:obsidian:check
npm run sync:obsidian:review
npm run sync:obsidian:review:all
npm run covers:assign
npm run covers:dry
npm run covers:check
```

运行 npm run sync:obsidian 时，会在同步成功后自动补全杂谈封面。已经分配且没有重复的目录封面保持不变；新文章、正文新增首图、失效封面和可被新图片消除的重复封面才会更新。分配结果写入各篇 Markdown 的顶部 frontmatter。图片数量不足时允许保留重复，后续向封面目录加入新图片再运行即可逐步替换。covers:dry 只预览变化，covers:check 只检查当前分配。

`npm run build` 依次执行 Quartz 内容构建和 Next 生产构建；Workers Builds 还会在 `postbuild` 打包 OpenNext。构建不上传图片或写入远端数据。公开站点图片使用 `public/` 和构建附件的静态/CDN 分发；番剧快照、镜像封面和周报使用 Cloudflare 的 `SITE_CONTENT` 绑定。旧 `sync-image-assets.mjs` 及 `images:*` 命令已退役，不能再用于上传到旧库。

`npm run build` 依次构建 Quartz 内容和 Next.js 生产版本；公开图片随构建产物静态分发，不再同步到外部对象存储。旧 `/assets/**` 兼容路由优先读取 Cloudflare 存量 `images/*`，找不到时读取构建中的同路径静态图片；`/avatar` 继续走 `/avatar.jpg`。

`npm run notes:build` 固定输出 `.quartz-cache/next/` 与 `public/quartz-assets/`。已取消无实际输出作用的 `-o/--output` 参数；`--directory`、`--verbose` 和 `--concurrency` 继续可用。

## 维护约定

- covers:assign 会按需修改 content/misc 下 Markdown 的 cover 字段；封面池只读取 public/chatter-covers/，不会复制或改动图片。
- 新增跨平台脚本放在 `scripts/` 根下，并在 `package.json` 暴露 npm 命令。
- 常用 Windows 双击包装脚本保留在仓库根目录，减少路径和编码问题。
- 脚本如果会写入 `content/`、`.sync/` 或 git 状态，文档里必须说明副作用。
- Windows 批处理脚本应先 `cd /d "%~dp0"` 回到仓库根目录，避免从其他目录运行失败。

## 首页动态回归

`home-scene-preview.py` 的默认模式仍为 `coupled-window`，但该模式及 `navigation`、`matrix` 的旧双层论文阅读断言已经与现行页面不符，不能直接用它们判定通过。场景连接和分阶段加载使用 `projects-preview.py --connection-only`、`--loading-only`，开场检查见下一节；本轮没有宣称这些完整矩阵、动态 GPU 或冷缓存预加载全部通过。历史模式依赖 Playwright、Pillow 和 Chrome，会向输出目录写入截图、视频和 JSON；其音乐/周报夹具不验证外部服务。当前实现背景见[首页说明](../docs/project/home-scene.md)，本轮实际验证见[治理记录](../docs/project/code-cleanup-2026-12-04.md)。

## 首页开场验收

`opening-preview.mjs` 检查当前同场显景开场的真实播放与交接：参考尺寸与五种桌面尺寸、窗口配准与署名不跳动、冷／热缓存、慢网、图片延迟／失败／重试、无 WebGL、鼠标／键盘跳过、减少动态、Save-Data／2G、SPA 取消与返回、手机分流、无 JavaScript。只写 `--output` 下的截图、WebM 和 JSON，不修改站点内容或线上状态；默认目录 `.sync/tmp-opening-rewrite/` 已忽略。音乐、番剧和论文 API 使用本地空响应，真实首页素材与模型照常加载。

需要 Node 22、Playwright 和本机 Chrome；Playwright 是可选验收工具，不加入生产依赖。已有工具运行时可将 `PLAYWRIGHT_MODULE` 设为其 ESM 入口的绝对路径或 file URL。也可以安装到本地忽略目录：

```powershell
npm.cmd install --prefix .sync/tmp-opening-tools --no-save playwright
$env:PLAYWRIGHT_MODULE = (Resolve-Path .sync/tmp-opening-tools/node_modules/playwright/index.mjs).Path
$env:PLAYWRIGHT_BROWSERS_PATH = (Resolve-Path .sync/tmp-opening-tools).Path
node .sync/tmp-opening-tools/node_modules/playwright/cli.js install ffmpeg
# 另一个终端运行 npm run start -- --port 3178 后：
npm.cmd run test:opening -- --url http://127.0.0.1:3178
```

`--browser` 可指定 Chrome 可执行文件；`--output` 指定证据目录；`--help` 查看参数。报告同时保留首帧、开始退场、可交互时刻、帧间隔与长任务，不能把 2.4 秒展示预算等同于真实启动总耗时，或把帧间隔分位数等同于全程无掉帧。生产首屏就绪的定义见 [全站启动](../docs/project/site-startup.md)。
