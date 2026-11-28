---
title: 窗边研究小屋：实现与验证
---

# 窗边研究小屋

首页向外的连续路线现已延伸至河谷上游，首屏保持原窗景，深入时逐渐展开树林与基岩河道，不显示移动提示。项目小屋、原机位及详情交互沿用；集成方式与本轮生产回归见[首页河谷接入](home-scene.md#首屏保留与连续河谷接入2026-11-28)。

## 首页实体空间修正（2026-11-24）

首页从第一帧起由同一场景里的实体窗墙、窗洞、山岸和反射水面渲染，不再在起步时从整屏贴图切换到三维。后墙落在原侧墙末端 `z=1.85`，保留原模型坐标、原地板和项目机位；18cm 窗洞与 12cm 窗台沿用原浅木照片作材质，窗框不随进度淡出。转身改为一段连续旋转，画布宽度不再随进度变化。实现细节及物理近似边界见[首页实体窗墙与反射水面](home-scene.md#首页实体窗墙与反射水面2026-11-24)。

几何测试覆盖整个往返路径中的对象稳定、窗墙深度写入、水面水平、岸线衔接及相机碰撞；相机测试检查旧转向分段处不再停顿。浏览器回归继续覆盖同一画布、原项目取景、详情、输入保护、历史恢复、减少动态与失败回退。

## 历史：恢复原首页与清空窗前（2026-11-24）

开场以 `c966422` 的浅木大窗首页为基线，恢复完整原室内照片、湖景取景、侧栏与音乐。撤销 #118 用自制超广角窗前取景替换首页的做法。项目页继续使用原宽／窄桌面机位、47° FOV 和 0.05/35 裁剪面；中段及自由查看的远裁剪设为 700，保留窗外远景。

共享场景只加载一套 `study.glb`，不加房子外景、连接房间或镜像工作台。蓝色阅读椅与落地灯合并在 `room` 网格中，只筛掉它们的三角形索引；在建立 BVH 前执行，桌面、原木地板、热点及模型节点身份保持不变。GLB 文件未重写，独立项目页路径仍使用完整原模型。

首页静止时，同一个 renderer 输出原合成器。任意非零滚动位置都停止整屏首页合成器，窗框／墙面按独立 alpha 层投影到后侧，窗外只绘制一份不透明摄影场景。远岸和水平水面共享边界，使用原谱场公式与水色；原图外的视野由特征配准的周边补图提供。上滑仅在原房间内后退与转身，下滑通过同一窗洞前进；URL 切换继续保留同一场景和相机。

验证入口：

```powershell
npm test
npm run lint
npm run build -- --webpack
python scripts/projects-preview.py --url http://localhost:3185 --connection-only --browser 'C:\Program Files\Google\Chrome\Application\chrome.exe' --output .sync/tmp-unified-world/restored-home-production
```

自动化除端点外，还检查 ±0.01、±0.03、±0.06、转身、穿窗和湖面等中间位置：同一画布保留，原整屏首页程序不再绘制，并保存实际截图。首页 GPU 与原公式逐通道对照，项目端点与同尺寸原独立 RoomScene 对照；几何测试检查移除椅灯、保留桌面、水平水面和远岸接缝。

本轮 Node 22.23.4 下 148 项测试、TypeScript 与 247 页生产构建通过，ESLint 0 错误／3 条既有警告。生产 Chrome 的 26 组连接检查通过，页面异常为 0。首页 1440×900 的原公式像素对照最大通道差为 1、平均差约 0.00009；项目 1430×900 的原独立画布对照差异为 0。报告及中段截图保存在 `.sync/tmp-unified-world/restored-home-production/`。本地音轨延长至 120 秒，防止完整路径检查尚未结束时夹具自然播完；播放状态和同一 audio 身份断言保持不变。

当前截图：[原首页](../images/unified-world/window.png)、[后退](../images/unified-world/backtrack.png)、[转身](../images/unified-world/turn.png)、[项目页](../images/unified-world/desk.png)、[穿窗初段](../images/unified-world/window-departure.png)、[湖面](../images/unified-world/lake.png)。

水体保留摄影倒影，周边与山体是有限深度近似，不能称为完整地形或真实反射模拟。音乐验证使用本地音轨，不代表外部服务验收。Safari、真实手机、人工视觉验收与生产发布均不包含在本轮自动检查中。

## 历史：原房间后侧直接落地窗与原项目取景（2026-11-24）

落地窗直接位于原 `study.glb` 地板的后侧边界 `z=2.4`，宽 4.44m、高 3.15m，下沿到地面。删除 #116 仍保留的近 6m 地面、灰色侧墙、天花和连接段。整个房间仍只有原模型和一套家具，后侧只补四条细窗框与窗外景观。

首页镜头贴近落地窗，家具位于身后；后退到桌前并转身，随后从同一个窗洞退到项目页原机位。相机轨迹可在任意位置反向，URL 切换保留同一画布与场景。首页采用窗前取景，山湖摄影素材、云、枝叶和谱场公式沿用原版；旧室内照片层关闭，窗框及地板由真实几何承载。

项目模型保持原坐标。宽桌面原机位 `(-0.62,1.9,2.72)`、窄桌面原机位 `(-0.75,2.3,4.8)`、目标 `(0.08,1.06,-0.5)`、47° FOV、0.05/35 裁剪面均恢复原值。共享画布使用原容器宽度，扣除滚动条，不再强制 `100vw`。原热点的背景与字体变量恢复；透视景观层不阻挡项目拾取和标签。

自动验证命令：

```powershell
npm test
npm run lint
npm run build -- --webpack
python scripts/projects-preview.py --url http://localhost:3185 --connection-only --browser 'C:\Program Files\Google\Chrome\Application\chrome.exe' --output .sync/tmp-unified-world/direct-window-production
```

原项目取景除了核对机位，还使用原独立 RoomScene 在同样桌面尺寸下实际渲染，与共享场景的项目端点做画布像素比较，报告为 `project-camera-comparison.json`。浏览器检查需要 Python Playwright/Pillow。几何测试确认地面没有新增连接空间、落地窗到地面、原模型未改位、只有一套物件，以及往返轨迹无碰撞。

本分支 Node 22.23.4 下 134 项测试、TypeScript 与 247 页生产构建通过，ESLint 0 错误、3 条既有警告。生产 Chrome 的 25 组连接检查通过，页面脚本异常为 0；1430×900 的原项目画布对照最大通道差与平均差均为 0。宽窄桌面机位、可逆往返、详情、音乐、历史／刷新／resize、减少动态与失败回退均已覆盖。

当前截图：[窗前首页](../images/unified-world/window.png)、[后退](../images/unified-world/backtrack.png)、[转身](../images/unified-world/turn.png)、[项目页](../images/unified-world/desk.png)、[原独立项目页对照](../images/unified-world/original-projects.png)、[回看落地窗](../images/unified-world/rear-view.png)。

音乐检查使用本地音轨，番剧请求固定失败回退，不作为外部服务验证；Safari 与真实手机未验收。截图用于核对实际机位与空间，外观仍需人工审阅，未执行生产发布。

以下为历史连接记录；#113 的房屋全景及 #115/#116 的额外房间或延伸空间均已撤销。

## 首页与项目页连接（2026-11-18）

以 `main@7ac92f2` 为基线，接入窗前／房间／湖景状态与既有素材显示切换。房间 GLB、默认镜头、原图片及材质沿用 main；不进行房间几何重建或同一三维空间内的连续镜头转场。

桌面使用 `5H` 原生轨道：首页窗前在 `2H`（进度 0），项目房间在 0（进度 -1），湖景状态在 `4H`（进度 +1）。滚动端点使用 replace 更新语义路由，普通链接保持正常导航；返回、前进、刷新及 resize 恢复归一化检查点。主动开启右下角「自由查看」后暂停轨道、允许缩放；结束或 Esc 先沿用原相机复位，再经返回状态回到窗前。详情打开时 Esc 优先关闭详情，返程可由新的滚动输入取消。

导航预览、论文窗口、项目详情、目录和自由查看期间暂停轨道滚动；播放器操作不推进轨道。页面共享原根级 MusicProvider/audio，场景仍分别加载与释放。模型失败时原静态图和六项目录保留。手机、平板继续使用 main 的点击导航及项目触控规则。桌面按与首页一致的设备判定启用，不再限制窗口尺寸或减少动态设置；减少动态仍保留原静态首页及相机减动规则。窄于 768px 的桌面预览也显式使用内部滚动容器，离开这两个页面后恢复原滚动样式。

针对本连接的复验入口：

```powershell
python scripts/projects-preview.py --connection-only --url http://127.0.0.1:3211 --browser <Chrome路径> --output .sync/tmp-main-project-scroll-fix/production
```

本轮仅接入窗前／房间／湖景状态、输入归属及返回恢复。原图片、模型、材质、默认构图不变；首页合成器只接状态显隐和既有纹理取景；湖景状态仅用已有山湖图切换为全屏、隐藏现有窗框和首页控件；返回窗前恢复原样。静态／减少动态同样复用原两张图，没有新增覆盖素材。该显示切换不代表同一三维房间中的连续镜头。

报告记录状态、路由与功能证据，不作为连续空间、人工视觉验收或生产发布证明。

原连接版本的验证记录：Node 22.23.5 下改动代码 ESLint、12 项首页/项目契约测试、TypeScript 与 247 页生产构建通过。Chrome 157 生产构建的 13 组连接检查通过，覆盖 600×600、800×600、1280×600、1440×900、减少动态桌面、详情、自由查看、音乐、历史、失败回退和手机分流，页面脚本异常为 0。报告位于 `.sync/tmp-main-project-scroll-fix/production/connection-report.json`。音乐使用浏览器本地 WAV/接口夹具，场景和素材未替换；远端音乐服务、Safari 与真实手机未验证。尚未部署。

本轮状态验证：Node 22.23.3 下 127 项测试、类型检查和 247 页生产构建通过；生产 Chrome 的 17 组状态／输入检查通过，页面脚本异常为 0。包括八种指定桌面尺寸、减少动态、三状态／反向滚动、可中断返程、六项目详情、Esc 优先级、播放器拖动与音频连续性、历史／刷新／resize、模型失败及手机分流。报告：`.sync/tmp-state-flow/production/connection-report.json`。图片、GLB、材质、房间渲染器和默认构图与 main 保持一致；未进行生产发布。

显示切换专项：1440×900 的实际 WebGL 输出与原窗前片元着色器使用同一纹理及 uniform 逐通道对照，差异为 0。记录：`.sync/tmp-state-flow/final/window-shader-comparison.json`。

> 2026-11-13：小屋与全站统一为固定浅色／窗光外观，主题按钮和夜间下载、解码、换贴图路径已删除。下文日夜对照与双贴图预算属于历史制作和验收记录，当前只预热自包含 GLB。历史资产与建模源保留。

`/projects` 将六个项目放进可环绕的研究工作间，延续首页「研究、构建，也持续记录」的表达。当前版本按真实尺度建模：74 cm 高、2.05 m 宽的胡桃木桌面，薄边框屏幕、键鼠、纸张和桌侧耳机架。左右副屏分别向中央内倾 15° / 17°，面板另有 6° / 5° 后仰；中央电脑的外壳、显示面和摄像头一起沿铰链后仰 12°。

照片只提供生活线索，空间布局重新设计：取消绿帘、厚地台和微缩比例，在后墙增加窗户与研究白板；左侧设阅读书架，右侧设资料柜与软木记录板，身后设阅读座椅和落地灯。家具背面完整，三面墙按观察方向淡出，环绕时可以看到各方向的内容。原始私人照片没有进入仓库或网页。

页面移除独立的大圆角舞台，以共享背景、宋体、靛蓝控件和半透明阅读层接入全站。初始视角从桌前自然俯看工作面；外围背景适度虚化，减少图案与文字对场景的干扰。
获奖案例、奖项层级与制作方法的原始证据仍在 [3D 研究文档](projects-3d-research.md)。本文记录实现结果，研究文档中的历史研究状态不代表当前实现状态。

## 2026-11-28 物件、物理材质与真实工作内容

研究椅、侧柜和台灯采用 Poly Haven 的 CC0 模型，保留木构架、皮革褶皱、抽屉、支臂、弹簧与铰链，按真实尺寸摆放并对柜体与台灯减面。自制小物补齐杯子内壁与杯唇、鼠标曲面与滚轮、中空耳垫、曲面页束、承托桌架和书柜板件；柜顶书本按实际顶面高度放置。来源与校验和见 [NOTICE](../../design/projects-room/polyhaven/NOTICE.md)。

参考实际加载的 [Three.js Sheen Chair](https://threejs.org/examples/webgl_loader_gltf_sheen.html) 与 [Khronos 木／皮革／织物沙发](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/SheenWoodLeatherSofa)，把物体颜色与光照分开。基础色、法线、粗糙度、金属度、局部遮蔽和自发光分别保留。胡桃木与地板采用有实际尺度的照片纹理；陶瓷、纸张、皮革和金属具有不同表面响应。三个 LCD 单独显示自发光像素，避免环境反射冲淡代码。

网页使用 `RoomEnvironment` / PMREM 环境照明、方向窗光与 VSM 软阴影。环境属于通用室内近似，不是本房间的实时光线追踪；没有增加全屏后处理。阴影与纹理增加 GPU 占用，真机性能仍需人工验收。Blender 源材质审阅图与最终网页截图分别留存，静态回退海报由实际 WebGL 渲染器抓取。

白板、屏幕与草稿纸使用真实工作资料摘录，不伪造运行结果：

| 位置               | 内容与来源                                                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 白板、打开的笔记本 | `homology-operator-lab` README 与 `formalization/HomologyProjections/Construction.lean` 中的 F₂ 构造：`AD = 0`、`AGA = A`、`R = I + GA`、`DUD = D`、`P = (I + DU)R` 及投影关系 |
| Iris 工作区        | 同一 Lean 文件的 `cycleRetraction` 定义；逐命题核对论文假设的工作项，保留“整篇形式化尚未完成”的状态                                                                            |
| Topp 竖屏          | [README Quick start](https://github.com/proffitteoy/Topp#quick-start) 的真实数组与批量距离 API；README blob `9b5df3751d91f33f3978c8e7f57bb48c8cd92194`                         |
| 竞赛平台横屏       | Web README 中的图片预算、分页、缓存和缩略图开发计划，保留“待实现”状态                                                                                                          |
| 桌前草稿纸         | 传播树仓库 `topology/README.md` 的点云、复形、持续同调流程和实际 Python 文件名                                                                                                 |

这些是重新排版的资料摘录，不宣称为应用实时截图。出处记录在 [细节清单](../../design/projects-room/study-details.json)；曲面页上的文字随页形弯曲，白板、屏幕、纸张与书脊使用独立高清区域。颜色回归直接比较最终纹理与原稿，防止重复 sRGB 转换冲淡字迹。

UV 重打包显式选择全部网格和 UV，避免墙面与地板串色。回归读取实际压缩 GLB，先解码，再检查三角形内部重叠、屏幕坐标及 BVH 拾取，不绕开压缩资产验证。前一错误资产在重叠测试中检出 982 个采样点，修复后为零。

本轮 Node 22 本地验证：183 项测试通过，改动文件 ESLint 通过。真实 GLB 检查包含自包含资源、重复地板 UV、材质通道、屏幕坐标、印刷颜色、零重叠图块与所有 primitive 的 BVH 对照。桌面六项目详情、仓库链接、Esc／焦点恢复、环绕与失败目录回退通过；窄屏仿真保留既有 7 个可见入口，无页面异常。

共享场景回归的核心转场、同一画布、返回／历史、六项目与 8 组桌面尺寸通过，项目机位独立画布像素差为零；完整矩阵后续被开发模式的 PageTransition hydration 浮层挡住，未宣称全矩阵通过。本地生产 webpack 编译通过，类型阶段被既有 `/api/papers` 可选 `Request` 参数错误阻塞；该文件与基线的 blob 均为 `c9a1dd76ac61c5e0e26b36433d0c4a625bb3c8ac`。本轮没有修改论文接口，未合并主分支；真实感仍待人工看图确认。

Cloudflare 分支预览已构建并部署；在线复查能打开 3D 和项目详情。首次冷加载还复现了慢网故障：禁用浏览器缓存、限制下载为 350,000 bytes/s 时，原 20 秒上限会产生 `TimeoutError: signal timed out` 并回退静态图。下载窗口改为 60 秒，保留期间可读的海报与项目目录。[分支预览](https://feat-projects-room-realism-20261128-nothing-new.84025375.workers.dev/projects)随 PR 更新，不代表主站已发布。

![实际浏览器画面](../images/projects-room-pbr/desktop.webp)

![实际浏览器环绕近景](../images/projects-room-pbr/closeup.webp)

## 上一轮：2026-11-28 建模与光色修订（#144）

保留工作台布局、九个物件入口与现有项目内容，调整几何和烘焙材质：

- 后墙改成围绕原窗洞的连续封闭网格，消除四块倒角墙板在窗台高度形成的贯穿接缝。窗洞位置、尺寸和交互分组不变。
- 地板改用连续地面与 18 cm 宽、1.5 m 长的错缝木纹，细缝直接烘焙进入材质，避免薄倒角和独立 UV 岛在远处形成点状锯齿。
- 工作椅向桌侧后移，降低椅背并改用蓝灰织物；右侧资料柜后移 60 cm，减少近景家具对桌面与项目物件的遮挡。
- 墙面、纸张、键帽和柜体采用中性白与浅蓝灰；胡桃木与浅橡木降低饱和度，窗光接近中性日光，室内补光采用淡冷白。

通过现有 `build-project-room.py`、`encode-project-room.mjs` 同步重建 Blender 源文件、光照图集、自包含 GLB 和响应式静态预览。本轮使用 `ROOM_BAKE_SAMPLES=64`；脚本默认仍为 32。运行时继续直接显示离线烘焙结果，无新增实时灯光、滤镜或后处理。

最终 GLB 为 **2,493,720 bytes（2.38 MiB）**，全部几何 **52,723 个三角形 / 13 个 primitive**；连同保留的历史夜间图集为 **3,356,914 bytes（3.20 MiB）**。运行时仍只加载固定窗光 GLB，纹理分辨率保持 4096²。

本轮验证使用 Node 22.23.3、Blender 4.5.9 LTS 与 Windows Chrome：资源及预热的 7 项现有测试通过，覆盖自包含纹理、资源预算、九入口锚点、屏幕 UV、键位／书目和真实模型 BVH 拾取。修改的编码脚本通过 ESLint，文档与编码脚本通过 Prettier，两个 Python 脚本通过语法检查。验收脚本中两处展开状态检查改为明确定位「项目目录」，避免与独立的「操作说明」控件产生歧义。

最终资产在修改前工作区的独立 RoomScene 中，以 1440×1000 与 390×844、系统浅色与深色偏好共四种条件通过既有浏览器验收：九入口、六项目详情与目录、仓库链接、Esc／焦点恢复、环绕／复位、触屏旋转、静态切换、GLB 失败、context loss 与重试均通过，未捕获页面异常。音乐使用浏览器内夹具检查唯一 audio、跨页续播与进度更新不重绘场景，不代表外部音乐服务验收；这组结果不作为当前 main 沉浸式外壳的完整验收。

当前线上页面外壳另以浏览器内资源替换方式检查新模型，未部署：1440px 桌面可见九个热点，六项目详情、仓库链接、Esc 与焦点恢复通过；390px 触屏仿真中原模型和新模型均可见七个热点、无横向溢出，另外两个入口仍受原有相机构图裁切。本轮未调整该线上外壳的相机和响应式布局。截图、对照和报告保留在本机 `.sync/tmp-project-room-20261128/`；[当前静态预览](../../public/projects-room/day.webp) 与 GLB 同步更新。

PR 交付以 `main@abb8059` 为基线，独立工作树中 180 项完整测试通过。最新页面另行通过桌面六项目详情、仓库链接、Esc／焦点恢复、自由查看缩放、返回首页、390px 七热点构图及 GLB 失败后的六项目目录检查，无页面异常；证据保存在该工作树的 `.sync/tmp-pr-room-delivery/`。

完整生产构建已尝试：webpack 编译成功，但类型检查被主分支现有 `app/api/papers/route.ts` 的 `GET(request?: Request)` 阻塞，生成路由类型报告 TS2344（`Request | undefined` 不满足 `Request | NextRequest`）。该文件与基线的 Git blob 均为 `c9a1dd76ac61c5e0e26b36433d0c4a625bb3c8ac`，本 PR 未改动它。未部署，未进行手机真机验收。

## 内容与交互

| 物件       | 内容                        | 行为                         |
| ---------- | --------------------------- | ---------------------------- |
| 手稿       | early-rumor-propagation-tda | 轻抬纸张，传播树节点依次亮起 |
| 竖屏       | Topp                        | 持久图配对示意，选择时提亮   |
| 中央电脑   | Iris-Terminal               | 本地工作区示意，选择时提亮   |
| 横屏       | 学院竞赛平台                | 赛事信息示意，选择时提亮     |
| 算法档案册 | GUDHI 贡献                  | 档案册轻微抽出               |
| 识别档案盒 | animeko 贡献                | 档案盒轻微抽出               |
| 独立笔记本 | 笔记                        | 进入已有 `/blog` 路由        |
| 相框       | 番剧                        | 进入已有 `/anime` 路由       |
| 耳机       | 桌边音乐                    | 打开控制面板，复用全站播放器 |

六个项目的说明、仓库和论文状态从原页迁移，GUDHI/animeko 明确属于开源贡献。屏幕和纸上的图形是原创解释性示意，不是项目截图、实测数据或已发表成果。显示器包含薄边框、后壳、散热口、连接口和支架铰链；三块 LCD 分别使用学院竞赛后台、Iris 工作区与 Topp 配对笔记的清晰界面示意。

项目目录“音乐”和 3D 耳机热点都在本页打开共享播放器面板，不再跳转到退役的 `/music`。目录按钮支持键盘 Enter，关闭面板后焦点返回目录开关。首次打开才初始化歌单，等待时显示连接提示，空歌单/失败时可重试；加载后根 Provider 继续持有唯一 audio，切到笔记等页面时不中断播放。分批整改与本地浏览器验证范围见[架构审计](codebase-architecture-audit-2026-11-12.md)。

外接键盘按 19.05 mm 键距建立 87 键 ANSI 布局，包含错位字母行、功能区、独立方向区、6.25u 空格、不同宽度修饰键、键帽斜裙与浅凹顶面、F/J 定位条及字印。笔记本使用独立的低矮键盘、铰链、触控板和扬声器孔。

两侧与右后方共放置 36 本书：每本都有封皮、书脊、内缩纸页和学科标题，按书挡成组竖放，并搭配横放书堆、少量倾斜和前后错落。GUDHI 档案册另有封皮和纸芯；animeko 仍保留原有档案盒归属。书脊是自制学科标识，没有使用真实出版物封面。

桌面拖动环绕；启用首页连接时滚轮返回首页，「自由查看」中滚轮缩放，其他视口保持原缩放规则。相机有俯仰与距离限制，近侧墙面淡出。物件与 HTML 热点都能单次打开详情，详情开启时暂停场景操作，Esc/关闭恢复焦点。入口命中区域至少 44×44 CSS px，投影相邻时错开并用细线指回物件，遮挡检测隐藏不可见入口。main 的沉浸式布局隐藏了旧工具栏，本文下方涉及「回到桌前」「显示入口」等按钮的验收属于历史版本。

手机默认保留纵向页面滚动，主动点「旋转」才启用环绕及双指缩放。项目目录包含原生展开控件、说明与真实仓库链接，预渲染后即存在；模型失败、WebGL 不可用或用户选择静态浏览时仍可访问全部内容。

## 全站接入与资源生命周期

- 标题继承站内宋体，背景、导航、圆角半透明阅读面板和悬浮播放器延续现有样式。
- 外观固定使用 GLB 内嵌窗光贴图；音乐只使用 `MusicProvider`，没有第二套音频播放实例。
- 沿用桌面 `app-scroll-root` 与移动端文档滚动，不在 window 上接管滚轮。
- 3D 就绪时设置临时 `data-project-room-active`；Field 保留后景，前景粒子与交互波纹停止绘制，静态浏览或离开页面立即恢复。
- Three.js 与 GLTFLoader 在客户端边界加载，使用 three-mesh-bvh 建立拾取索引。静止时停止场景 RAF，页面后台暂停；卸载释放几何、材质、纹理、监听器和 WebGL renderer。
- React Strict Mode 会复用 canvas，只有 canvas 实际脱离文档后才强制释放 context，避免旧实例的异步 context-loss 事件杀死替代实例。
- GLB 请求有 20 秒超时，可切静态或重试；context loss 进入同一可读降级状态。

## 可编辑资产与重建

房间布局、项目映射、资料排版、小幅插画与多数小物由本项目制作；研究椅、侧柜、台灯、胡桃木和地板纹理使用上述 CC0 资产。参考案例的模型没有复制进小屋。外部许可见 [NOTICE](../../design/projects-room/polyhaven/NOTICE.md)。保留 [Blender 源文件](../../design/projects-room/study.blend)、[基础色图集](../../design/projects-room/study-atlas.png)、[细节原图](../../design/projects-room/study-details.png)、[内容与坐标](../../design/projects-room/study-details.json) 及 [建模脚本](../../scripts/build-project-room.py)。

工具版本：Blender **4.5.9 LTS**，Node **22.23.3**，可选 Python Playwright 与本机 Chrome。依赖按 lockfile 安装。表面属性转移使用 16 samples，局部 AO 半径 16 cm，不再生成日夜漫反射光照图。`ROOM_PREVIEW_ONLY` 可只生成 Blender 源材质图，文字清晰度不靠提高采样。

```powershell
node scripts/encode-project-room.mjs --surfaces
blender -b --python scripts/build-project-room.py
node scripts/encode-project-room.mjs --model
# 启动本地开发服务器后：
python scripts/projects-preview.py --url http://127.0.0.1:3168 --posters --output public/projects-room --browser "C:\Program Files\Google\Chrome\Application\chrome.exe"
node scripts/encode-project-room.mjs
```

脚本生成真实尺度的工作间、完整家具背面、九个交互组及 `anchor_*`，统一 UV 后转移表面属性。自制物件的基础色与自发光图为 4096²，法线为 2048²，局部 ORM 为 768²。家具保留原始 UV 与独立 PBR 材质；地板按 1.7 m 重复铺贴，颜色贴图至多 1024²，小家具的数值贴图为 512²，地板法线为 768²。显示器保留实体外壳与 LCD 两个 primitive，房间也按材质导出多个子网格，窗前清理、悬停、拾取和资源释放均遍历子网格。

`--model` 使用 Meshopt 无损压缩几何，逐字节核对所有缓冲的往返，保留坐标、法线与 UV 精度。基础色和自发光使用 WebP，法线与 ORM 使用无损 WebP。解码器随客户端代码打包，无解码 CDN。浏览器只下载自包含 `study.glb`，不请求 Poly Haven 或内容来源仓库。

`--posters` 从实际网页生成日间、近景、移动构图，最后一条命令编码为 WebP。旧夜间文件只作历史保留；当前页面仍是固定日间。源文件由 `preloadRoomAssets` 在标签页内复用；每次场景挂载独立解析模型、贴图与 BVH，并在卸载时释放模型、ImageBitmap、环境贴图、阴影图与监听器。

PBR 资源预算为 **8 MiB**，几何少于 **100k** 三角形，primitive 少于 **80**。原 4 MiB 预算因保留法线、独立家具材质与重复铺贴纹理而提高，本轮 GLB 约 **7.50 MiB**；该预算不等于网络或帧率验收。每次重建后核对真实资产、颜色、UV、拾取、六项目入口、环绕和失败回退。

## 首版历史验证（PR #37）

日期：2026-09-27。Node 22.23.3 / Windows；浏览器为 Headless Chrome **154**，GPU 为 **Intel Arc / ANGLE Direct3D11**。手机项目表示同一机器上的窄屏仿真，不能替代真机结果。

| 检查                                | 结果                                                                      |
| ----------------------------------- | ------------------------------------------------------------------------- |
| 类型检查、改动文件 ESLint、Prettier | 通过                                                                      |
| Node 测试                           | 70 项通过，包含 GLB 契约及前后景独立暂停断言                              |
| 完整生产构建                        | 通过，245 个静态页面；保留原有 KaTeX 中文数学警告                         |
| 六个项目与详情                      | 全部可打开，仓库链接和贡献归属正确                                        |
| 键盘/减少动态                       | 焦点进入详情、Esc 返回入口；减少动态仍可操作                              |
| 环绕与 resize                       | 拖动到房间背后，近侧墙面隐藏；恢复桌前、桌面切换手机视口通过              |
| 手机布局                            | 390×844 下九个热点无重叠，无横向页面溢出；旋转开关恢复 pan-y              |
| 音乐                                | 耳机打开共享控制面板；页面只有一个 audio 实例                             |
| 模型请求失败                        | 阻断 GLB 后显示静态图与六项目录，解除阻断可重试                           |
| WebGL context loss                  | 模拟丢失后降级，重试恢复 3D                                               |
| 重复挂载                            | 连续三轮静态/3D 切换，每次卸载后无残留场景 canvas                         |
| Field 共存                          | 小屋中前景/交互层非透明像素均为 0，后景继续；进入笔记后前景恢复且场景卸载 |
| 桌面滚动                            | 进入笔记后文档 scrollY 仍为 0，使用原有内部滚动                           |

生产版本在 1440×1000、DPR 1、normal 模式下，通过持续微幅滚轮缩放触发渲染，预热 0.5 秒后采样 3 秒。以场景实际提交绘制后的 DOM 诊断更新采集间隔：109 次绘制，约 **36.2 fps**，间隔 P50 **29.5 ms**、P95 **36.3 ms**、最大 **39.8 ms**。静止 0.6 秒观察到 **0 次额外绘制**；默认视角为 **44,584 三角形 / 12 draw calls**。

**桌面 60 fps 目标尚未达到。** 此记录是一次本机生产版本采样，不是全设备性能保证；没有将窄屏仿真写成真实手机 30 fps 验收。真实移动端 Safari、其他 GPU、冷缓存网络传输与后台恢复仍需补充实机验证。静态入口始终可用。本地构建没有 Blob 凭据，构建脚本按既有规则跳过图片上传。

## 写实空间修订验证（PR #38）

日期：2026-09-27；Node 22.23.3 / Windows，生产构建，Headless Chrome 154 / Intel Arc ANGLE Direct3D11。新版资源为 GLB **3,037,792 bytes** + 夜间 JPG **520,411 bytes**，合计 **3,558,203 bytes（3.39 MiB）**；默认视角 **45,473 三角形 / 13 draw calls**，日间预览 **65,026 bytes**。

| 检查                         | 当前结果                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| ESLint、Prettier、TypeScript | 通过；完整生产构建含 245 个静态页面                                                 |
| Node 测试                    | 70 项通过；预算合计两种光照，断言 GLB 使用无光照材质                                |
| 六个物件入口与目录           | 六项详情、真实仓库链接、暂停场景、Esc 与逐项焦点恢复通过                            |
| 环绕                         | 已观察桌前、侧面、家具背面与侧后方区域；近侧墙面退出遮挡                            |
| 窄屏                         | 390×844 下九个入口无碰撞、无横向溢出；旋转时 none，退出恢复 pan-y                   |
| 加载失败                     | 浏览器内分别注入 GLB / 夜间贴图 fetch 拒绝，展开六项目录，卸载 canvas；恢复后可重试 |
| context loss / 重复挂载      | 模拟丢失后进入可读降级；三轮静态/3D 切换分别为 0/1 个场景 canvas                    |
| 音乐                         | 保持一个共享 audio 实例                                                             |

桌面 1440×1000、DPR 1、默认 normal 模式：持续微幅滚轮缩放，预热 0.5 秒后取约 3 秒样本。实际提交绘制 **177 次，59.3 fps**；帧间隔 P50 **16.7 ms**、P95 **17.5 ms**、最大 **33.7 ms**。静止 0.6 秒 **0 次额外绘制**。窄屏 390×844、DPR 1、主动旋转模式、同机同浏览器下，测得 **30.0 fps**，P50 **33.3 ms**、P95 **33.9 ms**。

当前桌面表现接近 60 fps，样本中仍有超过一帧预算的间隔。手机数值来自桌面窄屏仿真，不能替代真机验收；真实手机横竖屏、Safari、其他 GPU、冷缓存传输和完整显存回收仍需实机复核。触控横屏在代码中保留旋转开关，并在纵横构图切换时重置相机；本机仿真没有可靠改变 primary pointer 的 coarse 媒体查询，未把它写成真机通过。

## 物件细节修订验证

日期：2026-09-27。最终 GLB **2,491,332 bytes** + 夜间贴图 **844,512 bytes**，合计 **3,335,844 bytes（3.18 MiB）**；默认画面 **55,055 三角形 / 13 draw calls**。下载体积仍低于 4 MiB；4096² 日夜图集比上一版占用更多 GPU 纹理内存，不能以下载体积减少推断显存也减少。

- 修改脚本/测试 ESLint、Prettier、TypeScript 与生产构建通过（245 页）；7 项小屋相关测试通过，覆盖预算、三块屏幕的高清 UV、外壳光照 UV、87 键布局、资源预热和真实模型 BVH 命中。没有把历史的全站测试结果计入本轮。
- 生产浏览器核对日间、夜间、最近缩放、侧后方环绕与显示器背面；更新下方页面截图。六项目详情、仓库链接、Esc 关闭与焦点恢复全部通过。
- 两轮静态/3D 切换均从 0 个场景 canvas 恢复为 1 个；手机 390×844 无横向溢出，旋转时 `touch-action: none`，退出恢复 `pan-y`。浏览器错误列表为空。
- Windows / Headless Chrome 154 / DPR 1，默认 Field 模式，持续轻微缩放并观察实际绘制提交：桌面 1440×1000 样本 **51.7 fps**，P50 **17.9 ms**、P95 **35.3 ms**、最大 **52.2 ms**；桌面窄屏仿真 **30.0 fps**，P50 **33.3 ms**、P95 **34.3 ms**。两者静止 0.6 秒均无额外绘制。桌面样本未达到稳定 60 fps，窄屏结果不等于真实手机验收；也不与上一节 normal 模式样本直接比较。

## 交付画面

日间：

![日间小屋](../images/projects-3d-research/implementation-day.webp)

夜间：

![夜间小屋](../images/projects-3d-research/implementation-night.webp)

项目详情：

![项目详情](../images/projects-3d-research/implementation-detail.webp)

手机：

![手机构图](../images/projects-3d-research/implementation-mobile.webp)

侧后方环绕：

![侧后方环绕](../images/projects-3d-research/implementation-orbit.webp)

近景：

![屏幕、键帽与书本近景](../images/projects-3d-research/implementation-closeup.webp)

## 界面整理（#52）

依据本地 `frontend refactoring.md` 的 §2、§3.3、§8.1、§9，以及 `interaction research.md` 对中心视觉与外围控件的区分。后者是本地研究原稿，本次不上传。首页的人物、斜切侧栏和时间周期属于首页任务，不移植到项目页。

### 视觉规则

- 日间直接采用原方案 `#F8F7F3 / #252936 / #747985 / #7470C8 / #E8A8B5 / #DDDDE2`；夜间采用 `#141923 / #E9EAF0 / #A1A7B5 / #A4A0EE / #D68EA9 / #343A48`。移除项目页原有的 slate 灰色蒙层，配色限定在本页 CSS 模块。
- 研究小屋继续是主视觉，不增加场景外框。标题与长说明采用宋体／Newsreader 回退，操作与元信息使用原方案的 Inter／思源黑体回退；不请求外部字体。
- 工具栏使用细线、文字与可辨认的状态反馈，避免大面积实心强调色。热点保留编号、命中区域与避让逻辑，标签采用同一日夜表面与樱花粉细线。
- 项目档案按编号、物件、项目状态、标题、正文、技术信息、真实仓库链接分层。静态曲线复用既有 `sampleSpectralFamily` 的低阶采样，只在模块初始化时生成 SVG 路径，没有第二套 Canvas 或持续动画循环。
- 控件悬停 180ms、档案入场 300ms；减少动态效果仍可使用全部操作。手机保留文档滚动，平板粗指针布局单独预留桌面导航的 72px 空间。

### 隔离预览与复现

独立分支 `feat/projects-room-52`。本地预览不需要 Blob、Bangumi 或 GitHub Token；外部番剧预热不可用不影响小屋和项目档案。

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3152
```

打开 <http://127.0.0.1:3152/projects>。保持服务器运行，在具备可选 Python Playwright 的第二个终端执行：

```powershell
python -m venv .sync/tmp-projects-tools
.\.sync\tmp-projects-tools\Scripts\Activate.ps1
python -m pip install playwright
python -m playwright install chromium
npm.cmd run test:projects
# 可使用本机 Chromium；--case 可单独复现一个尺寸。
npm.cmd run test:projects -- --browser "C:\Program Files\Google\Chrome\Application\chrome.exe" --case 390x844
```

脚本仅将截图和 `report.json` 写入忽略目录 `.sync/tmp-projects-52-evidence/`；`--output` 可指定其他目录。音乐 API 与支持 Range 的 WAV 只在测试浏览器中拦截，运行真实根 Provider 与 HTMLAudioElement，不代表外部音乐服务验收。3D 模型、贴图、项目内容、热点、旋转、焦点返回和静态回退继续使用原实现。

### 桌面画面与本轮验证

2026-11-05，Node 22.23.3、Windows、Chrome 无头生产预览：

- ESLint 0 errors（4 条既有 warning）、Next 类型生成与 TypeScript、83 项现有测试、Prettier 和完整生产构建通过；构建生成 247 个页面，保留既有 KaTeX 中文警告和 GitHub 贡献接口超时回退。
- 1440×1000、960×800 日夜模式下，六项目均能由热点及目录打开；真实仓库链接、Escape／关闭与焦点返回、热点标签、拖动环绕与回到桌前均通过。
- 共享 ThemeProvider 切换、耳机打开音乐面板、真实单一 audio 的播放／暂停、静态／3D 切换、GLB 请求失败及 WebGL context loss 后降级／重试通过。正常浏览器路径未捕获 pageerror；故障检查主动制造资源错误。
- 顺带完成 Chromium 的 768×1024、390×844、320×568、844×390 日夜仿真；按本次用户收尾要求，手机不作为本轮视觉交付和继续打磨范围，也不代表实机验收。
- 模型、贴图、项目数据及 RoomScene 交互代码与 main 一致。没有运行外部图片上传、修改生产配置或合并 main。音乐使用本地 WAV 夹具，外部音乐服务、Safari 与真机未据此声明通过。

以下为最终生产构建的原始浏览器截图，仅压缩为 WebP；完整 PNG 和报告保留在本机 `.sync/tmp-projects-52-final/`。

![桌面日间](../images/projects-room-renewal/desktop-day.webp)

![桌面夜间](../images/projects-room-renewal/desktop-night.webp)

![项目档案](../images/projects-room-renewal/project-archive.webp)

![热点标签](../images/projects-room-renewal/hotspot-labels.webp)

人工视觉验收仍待进行。保持 Draft，不合并 main，不修改生产部署配置。
