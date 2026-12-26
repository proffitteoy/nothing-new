---
title: 第三方代码与授权说明
---

# 第三方代码与授权说明

本仓库整体采用 GPL-3.0-only。下列第三方代码继续保留其原始版权声明与许可证文本。

## 观景窗和书房的自然声与互动音效

- 六段自然声与十一段互动音效均由 OpenAI Sound 根据文字描述生成，使用 FFmpeg 与 NumPy 剪辑、混音、均衡并调整峰值。自然声为首尾交叉淡化的 32 秒立体声循环，互动音效以单声道存储，由 Web Audio 调整左右声像。所有 MP3 随站点提供，播放时无需访问声音生成服务。
- 随景模式下，晴日听[风过林梢](../../public/home-window/leaves.mp3)，五月至九月的晴夜听[夏夜蛙鸣](../../public/home-window/night.mp3)。小雨、较强降雨和雪天分别使用[细雨敲窗](../../public/home-window/drizzle.mp3)、[檐雨远雷](../../public/home-window/rain.mp3)与[雪落松林](../../public/home-window/snow.mp3)。越接近河谷，[山涧流水](../../public/home-window/brook.mp3)越清晰。走回书桌时，窗外的高频和音量一起减弱。
- 观景窗的[拨水](../../public/home-window/water.mp3)与[水滴](../../public/home-window/ripple.mp3)、[鸟鸣](../../public/home-window/bird.mp3)与[啁啾](../../public/home-window/warble.mp3)分别轮换播放。轻触[玻璃风铃](../../public/home-window/chime.mp3)可敲响它。随景模式下，停在窗前时风也会偶尔轻轻吹响它，播放音乐、关闭互动音效或静音时不会自动敲响。
- 书房有[台灯开关](../../public/projects-room/lamp.mp3)、[倒咖啡](../../public/projects-room/coffee.mp3)、[取书](../../public/projects-room/book.mp3)、[翻阅](../../public/projects-room/page.mp3)、[白板笔](../../public/projects-room/pen.mp3)和[板擦](../../public/projects-room/eraser.mp3)。书写声随笔迹起停，不同物件的声音可以同时听到。
- 浏览器允许播放后，首次交互会带出场景声。左下角可以静音场景、固定自然声、分别调节自然声与互动音效音量，或试听水声、鸟鸣和风铃。音乐可用时，面板会显示单独的音乐音量。偏好保存在当前浏览器。播放音乐时，场景声自动降低，音乐暂停、缓冲或调至零音量时恢复。

## 夏日观景窗与书房周边（2026-12-19）

- `public/home-window/summer-lake.webp` 由[宽幅湖景](../../public/home-window/NOTICE-periphery.txt)改绘，保留雪山与湖岸的视角，重绘积云、树林与水面。原摄为 TheDailyNathan 的 [Convict Lake at night](https://commons.wikimedia.org/wiki/File:Convict_Lake_at_night_fixed.jpg)，Hike395 校正镜头畸变。`summer-window.webp` 由[原透明窗框](../../public/home-window/NOTICE-observation-room-open.txt)改绘，增加浅木纹与树影。两张图由内置 imagegen 生成，使用 sharp 转码，继续按 [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) 提供，详见[景观来源](../../public/home-river/NOTICE.txt)。
- 窗台的 `studio-print.webp` 由内置 imagegen 根据本站 `public/profile-studio.png` 改绘。静态窗景的小鸟复用下文的 `journal-xuanlingque.webp`。
- 书房两幅挂布 `public/projects-room/wall-scrolls.webp` 和两张色纸 `shikishi.webp` 为内置 imagegen 绘制的同人插图，取材于[《葬送的芙莉莲》](https://bgm.tv/subject/400602)、[《86 -不存在的战区- 第2部分》](https://bgm.tv/subject/331887)、[《莉兹与青鸟》](https://bgm.tv/subject/216371)和[《终将成为你》](https://bgm.tv/subject/243981)。[《幸运星》](https://bgm.tv/subject/276)的泉此方手办和[《CLANNAD》](https://bgm.tv/subject/51)的团子摆件用 Three.js 建模。以上周边均为非官方创作，作品和角色权利归原权利人所有。仓库的代码及景观许可不授予这些权利。

## 研究小屋的相框和书架（2026-12-19）

- 相框复用[本站番剧库中《终将成为你》的封面](https://nothing-new.cn/anime/blob/covers/243981-a9995ad20c29.jpg)，对应 [Bangumi 条目 243981](https://bgm.tv/subject/243981)。[本地副本](../../public/projects-room/243981-a9995ad20c29.jpg) 沿用 540 × 765 的原始 JPEG，保留完整画幅和片名。原作及动画图像权利归原权利人所有，参见[动画官网](https://yagakimi.com/)。此图片不适用仓库代码许可证。
- 书脊和封面的版式及曲线由 [books.ts](../../app/projects/books.ts) 绘制。36 个书位按书名与作者对应，书目手工整理自站主提供的教材清单及 21 条 Zotero 图书记录。书架不附原书封面、正文、读书批注或阅读状态。

## 河谷与书房插画（2026-12-15）

- `public/journal-river.webp` 和 `public/journal-sketches.webp` 由内置 imagegen 根据本站河谷、书房及栏目主题生成，转码为 WebP 后随站点提供。
- 前者用于杂谈页，后者包括数学手稿、书本与正二十面体、信箱及放映机。插画为虚构场景，手稿仅作装饰。
- 页眉和首页联系卡片使用的 `public/journal-xuanlingque.webp` 由内置 imagegen 在本站窗台小鸟插画的基础上重绘，羽色和尾羽参考《鸣潮》3.5 版[「铃坊与玄翎雀」](https://wuwa.huijiwiki.com/wiki/玄翎雀#/media/文件:3.5CG-3.jpg)。游戏原画版权归库洛游戏所有，仓库未收录原画。
- 首页和书房窗沿的小鸟按上述插画用 Three.js 几何体和顶点色建模，未使用游戏模型或贴图。
- 页眉山湖线稿沿用开场的 `data/opening-contours.json`，在岸线下增加了山脊倒影。线稿的摄影来源及 CC BY-SA 3.0 许可见下文「日间观景窗审阅候选」及[原图说明](../../public/home-window/NOTICE-day-study.txt)。

## 研究小屋家具与木纹理（2026-11-28）

- 来源：Poly Haven 的 [Modern Arm Chair 01](https://polyhaven.com/a/modern_arm_chair_01)（Vibrant Nordic）、[Drawer Cabinet](https://polyhaven.com/a/drawer_cabinet)（Ulan Cabanilla）、[Desk Lamp Arm 01](https://polyhaven.com/a/desk_lamp_arm_01)（Kuutti Siitonen / Yann Kervran）和 [American Walnut Veneer](https://polyhaven.com/a/american_walnut_veneer)（Jenelle van Heerden）。
- 授权：[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)，[官方资产许可](https://polyhaven.com/license)。
- 可编辑源保存在 `design/projects-room/polyhaven/`，来源、下载校验和及改动说明见该目录的 [NOTICE](../../design/projects-room/polyhaven/NOTICE.md)。
- 地板：[Laminate Floor 02](https://polyhaven.com/a/laminate_floor_02)，Charlotte Baglioni（摄影）、Dario Barresi（处理），官方尺度 1.7 m × 1.7 m，沿用同一 CC0 许可。
- 修改：官方 1K glTF 封装为自包含 GLB；家具在离线构建时定比例摆放、冻结姿态，并对台灯与柜体减面。木纹使用官方 2K 色彩图和粗糙度图。最终保留 PBR 材质通道，以 Meshopt / WebP 压缩进项目页 GLB，不在浏览器请求 Poly Haven。
- 这些家具与纹理不再宣称为本站原创。由本站在打包时生成的耳机与支架、房间布局、项目映射、其他自制物件及原创屏幕示意继续由本站维护。
- `public/projects-room/light-r184.bin` 是由 [Three.js r184 的 RoomEnvironment](https://github.com/mrdoob/three.js/blob/r184/examples/jsm/environments/RoomEnvironment.js)（MIT）生成的中性环境光数据。可用 `node scripts/encode-project-room.mjs --lighting` 配合 Playwright 和 Chromium 重新烘焙。

## 首页连续河谷与独立 WebGPU 作者场景（2026-11-28）

- 书房侧窗与后窗共用 `public/home-window/wooded-cove.webp`。原图由内置 imagegen 根据文字生成，夏日版以原构图和 `summer-lake.webp` 的配色重绘白桦林、湖湾和小径。枝叶簇 `boughs.webp` 同样由内置 imagegen 生成。近岸岩石、地表和树冠使用程序着色，已移除原岩面图 `outcrops.webp` 及两张岩石和地表颜色贴图。保留的高度图及模型来源见下文。
- 代码来源：[Noniv/abyssal-garden](https://github.com/Noniv/abyssal-garden)，固定提交 `a596354eff400d458bc2aeb9bdf5e0a9734b2bcf`，MIT，Copyright (c) 2026 Maksymilian Dendura。`scripts/home-lake-webgpu-scene.mjs` 适配 `source/src/math.js` 的 surface nets 与三线性密度采样；岩体密度、布局与空气雾色参考 `world.js`、`shaders.js`，场景改为地上基岩河谷。完整许可见 [Abyssal-Garden-MIT.txt](../licenses/Abyssal-Garden-MIT.txt)。没有移植其音频。
- 模型与材质来源：[Poly Haven](https://polyhaven.com/license)，[CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/)：`fir_sapling_medium`、`rock_moss_set_01`、`boulder_01`、`rocky_terrain_02`、`forrest_ground_01`，各来源为 `https://polyhaven.com/a/<id>`。源模型与高模树缓存保留在忽略目录；选定的压缩导出、树冠图集和地表纹理位于 `public/home-river/`，由现有首页渲染器使用。
- 修改：meshoptimizer 减面、WebP 转码、从单独遮罩恢复枝叶 alpha；完整树模型离线烘焙固定视角远树图集；实例与密度地形导出为压缩 GLB，实际数目通过解码检查。准备脚本保存源文件校验及处理结果的 SHA-256 清单和来源链接。源模型是艺术资产，不代表真实地形测绘。
- `docs/images/home-river-mountain/*.webp` 为正式渲染器的审阅截图，摄影衍生部分沿用 CC BY-SA 3.0，下述署名与许可同样适用。
- 摄影远山继续沿用下述 TheDailyNathan / Hike395 的 CC BY-SA 3.0 派生图；其许可与新模型的 CC0 独立保留。正式首页及预览页提供两类素材的来源入口，`public/home-river/NOTICE.txt` 保留 MIT 正文、CC0 来源和摄影署名。正式站代码仍采用仓库既有 GPL-3.0-only。

## 观景窗山湖夜景

- 来源：[Convict Lake at night fixed](https://commons.wikimedia.org/wiki/File:Convict_Lake_at_night_fixed.jpg)，原摄影 TheDailyNathan，镜头畸变校正 Hike395。
- 授权：[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/)，图片及其衍生作品单独沿用此许可。
- 使用位置：`public/home-window/convict-lake-night.webp`；首页窗台的「景观来源」链接提供公开署名及许可。
- 修改：以原摄影为编辑目标，使用内置 imagegen 制作克制的午夜数字绘景，保留山体、湖岸和观察位置；随后裁去顶部 156px 并编码 WebP。没有混入其他摄影或网站截图。
- 公开署名台账与提示词摘要：`public/home-window/NOTICE.txt`；完整编辑提示词见[观景窗方案第 11 节](Nothing_New_观景窗首页_视觉与开发方案_2026-11-17.md)。官方 3840px 源图和未压缩编辑结果保存在工作树忽略目录 `.sync/tmp-night-window/`，不随首屏下载。
- Late Shift 等未明确授权的参考代码没有复制到本项目。

## 日间观景窗审阅候选（2026-11-17）

- 使用同一份 TheDailyNathan / Hike395 授权摄影原稿，经内置 imagegen 重新制作冷晨天空、山体日照与湖面倒影；不以午夜成品提亮，也未拼入旅游网站摄影。
- 候选为 `public/home-window/convict-lake-day-study.webp`，1672×877，272,712 bytes；衍生图片继续采用 CC BY-SA 3.0。它是 AI 辅助绘景，不声称为实拍日景或精确地形测绘。
- 完整来源、修改过程与实际提示词见 `public/home-window/NOTICE-day-study.txt`；未压缩生成图保存在忽略目录 `.sync/tmp-day-window/day-source.png`。
- 2026-11-27 版开场线稿 `data/opening-contours.json` 从该日景及其天空遮罩提取并筛选轮廓，沿用同一 CC BY-SA 3.0 来源与许可；它是艺术插画，不是地理测绘。
- 夏日版首页使用上文的 `summer-lake.webp`，开场和页眉保留原版线稿及其署名和许可。

## 室内透明前景（2026-11-18）

- 当前审阅稿使用 `public/home-window/observation-room-open.webp`：1585×992、910,632 bytes，由原室内前景经内置 imagegen 调整窗洞、浅木材质与自然受光，无损编码并保留 alpha。完整实际提示词、源资产与许可见 `public/home-window/NOTICE-observation-room-open.txt`；此衍生物继续 CC BY-SA 3.0。
- `public/home-window/observation-room.webp`：内置 imagegen 生成的完整室内前景，1586×992，1,064,508 bytes，窗洞保留 alpha；无损编码 WebP。
- 以原授权日景确定光线/视口，另参考室内摄影与交互站的空间组织，不把网站截图作为运行时纹理或复制其代码。
- 生成过程、参考角色和提示摘要见 `public/home-window/NOTICE-observation-room.txt`。该前景与湖景分别加载，此素材采用 CC BY-SA 3.0；站点代码继续 GPL-3.0-only。

## 薄云、枝叶与室内受光派生素材（2026-11-18）

- `ambient-sky.webp`、`ambient-clouds.webp`、`ambient-branch.webp` 来自当前授权日景，经内置 imagegen 提取／重建和天空补全；保留原日景及室内文件，采用 CC BY-SA 3.0。透明云层和枝叶只做尺寸规范化、裁切与无损编码。
- `ambient-sky-region.png` 是原图颜色与保护边界生成的数值天空遮罩；`ambient-room-light.png` 是针对当前房间手工编写的接收面投影和直射贡献图。它们不代表摄影深度、反照率或真实光照烘焙。
- 来源、许可、实际完整提示词、离线导出方法及失败候选见 [NOTICE-ambient.txt](../../public/home-window/NOTICE-ambient.txt)。原始生成 PNG 保留在本地忽略目录 `.sync/tmp-ambient-window/source/`。
- **倒影配准未通过，运行时保持关闭**：生成清理底图改变了原水纹，合成后出现局部蓝块；不发布该候选，不声称已清除旧云倒影或实现同步倒影。

## Quartz

- 来源：`jackyzha0/quartz`
- 上游仓库：https://github.com/jackyzha0/quartz
- 授权：MIT
- 本仓库使用位置：`quartz/`、`quartz.config.ts`、`components/notes/` 及 `lib/notes/` 内容渲染代码
- MIT 文本：`docs/licenses/Quartz-MIT.txt`

## MmzMing 文件夹关系图

- 来源：[MmzMing/my-blog](https://github.com/MmzMing/my-blog)，经本站友链的[图谱页](https://tblog.mmzhiku.xyz/categories/)定位。
- 固定版本：`524fd989bd332c7480033aef6983f8423ced63cc`，上游 `src/utils/graph/` 与图谱数据类型。
- 授权：MIT；原许可保留 saicaca、CuteLeaf 署名，图谱实现归属 MmzMing。
- 使用位置：`app/papers/graph/`，由 `PaperFolderGraph.tsx` 接入 Zotero 文件夹和已读论文。
- 修改：移除 Astro／Swup 导航，接入本站论文预览与固定色板；适配真实文件夹层级、分支框选、标签字号及文字避让。不复制原站文章或图片。
- 许可文本：`docs/licenses/MmzMing-Graph-MIT.txt`。

## Mineradio 音乐链路与历史粒子视觉

- 来源：`XxHuberrr/Mineradio`
- 上游仓库：https://github.com/XxHuberrr/Mineradio
- 授权：GPL-3.0
- 当前音乐链路：`app/api/music/_mineradio.ts` 的按 ID 歌曲详情与歌词获取；历史 `MineradioParticleField` 和独立音乐页已退役
- GPL 文本：`docs/licenses/Mineradio-GPL-3.0.txt`

历史说明：音乐页的粒子舞台曾在用户确认接受 GPL-3.0 授权影响后，移植并改造 Mineradio `public/index.html` 中的封面粒子、壁纸粒子与 bloom Shader 分支。相关组件现已删除，来源及授权记录继续保留；2026-11-12 清理的天气/搜索分支不影响现行按 ID 获取歌曲与歌词。

## XHBlogs 杂谈卡片与活动热力图

- 来源：heiehiehi/XinghuisamaBlogs
- 上游仓库：https://github.com/heiehiehi/XinghuisamaBlogs
- 授权：[CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/)
- 当前使用位置：`components/ChatterBoard.tsx`；历史关于页活动热力图已在三章节重构中删除
- 修改说明：杂谈页保留搜索与封面卡片的交互思路，并将卡片精简为封面和标题；历史活动热力图曾借鉴其布局表现。未复制上游个人内容与图片，退役实现的来源与授权记录继续保留。

本节 XHBlogs 改编内容仅可用于非商业用途，使用与再发布时需保留原作者、上游链接、修改说明和 CC BY-NC 4.0 许可声明。

## 湖景周边补全（2026-11-24）

- `public/home-window/lake-periphery-v1.webp`：2172×724、430,274 bytes；以现有授权湖景经内置 imagegen 扩展视野，采用 CC BY-SA 3.0。原首页资产保留不变。
- 转场中通过 SIFT／RANSAC 特征配准的 UV 使用完整连续宽景，水面仍为实际水平几何。生成结果属于艺术近似，不声称精确地形或像素保真的摄影扩展。
- 来源、实际两次提示词、配准矩阵及工具说明见 [NOTICE-periphery.txt](../../public/home-window/NOTICE-periphery.txt)。PNG 只进行 WebP 编码；原生成文件保留在本地 Codex 生成目录。
