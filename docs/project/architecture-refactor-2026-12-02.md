# 导航与渲染基础代码的职责治理

日期：2026-12-02。基线：`ab411551fe1911cc068fc0eacb3ed75dd1137d27`（远端 `main`）。

## 范围与完成条件

本轮用代码治理 MCP 的 `architecture_refactor` 流程组织，依次调查、比较目标结构、分批迁移、比较前后产物。原工作区有未提交工作，所有修改放在独立 worktree。没有修改其文件、认证配置或 Git 作者信息。

完成条件：全站导航与笔记实际入口各有一个规则来源；首页不再导入其他界面组件获取配置或预览；纯数学和 GLSL 不依赖 React 组件目录；全部实际调用方迁移且旧路径无引用；导航顺序、目标、预览图片及渲染公式保持不变。现行周报页面、API、存储和阅读样式继续工作。

三个可独立验证的单元，约涉及二十个源码、测试和说明文件。检查强度采用固定基线、源码依赖核对、同条件行为产物比较、全量测试、类型检查、ESLint、生产构建和浏览器冒烟。不更换依赖、不修改公共 URL、不部署。

## 现状与目标

| 现状 | 目标与所有者 | 验收条件 |
| --- | --- | --- |
| `Navbar` 导出导航；首页、启动层依赖该界面模块，三处重复替换笔记地址 | 既有 `siteConfig.ts` 持有导航和一个地址解析函数；三个界面仅负责呈现或预取 | 三个调用方直接读取配置，只有一个 `/blog` 地址解析规则 |
| 首页将导航、图标、截图按数组下标拼接；论文入口另写一份名称和地址 | 首页按稳定 href 关联图标与预览，分栏仍保持左四项、右三项加联系 | 调整配置顺序不能让截图跟到错误页面；七个名称、顺序、URL 与基线一致 |
| 首页为一个预览元素导入已退役的 `PaperMonitor`，后者仍含独立请求和弹窗状态 | 单调用方预览内联首页；现行论文页拥有阅读样式；删除无消费者的旧状态实现 | 首页无旧周报 fetch/dialog 路径，`PaperLibrary` 的阅读和样式保留 |
| `lib/cabin-world.ts`、项目页和脚本从组件目录读取纯数学/GLSL | `lib/spectral-field.ts`、`lib/home-window-shader.ts` 持有纯计算和材质源码；React runtime 消费它们 | 所有消费者直达 `lib`，常量、数值样本和 GLSL 哈希与基线一致 |

比较过两种结构：新增 navigation service、preview wrapper、渲染 facade，或将配置归回现有配置文件、把单调用方元素内联、直接迁移纯模块。选择后者；不增加状态层、Provider 或兼容转发文件。`laziness-protocol` 原则在这里使改动收敛到真实所有者和直接依赖。

状态所有权保持：根音乐 Provider 持有唯一 audio；场景导航器持有空间进度；Three runtime 持有 renderer 和释放动作；论文客户端缓存与现行 `PaperLibrary` 持有报告加载/阅读状态。删除的仅为已经没有消费者的旧弹窗状态。

## 迁移顺序和行为合同

1. 固定未修改代码的测试、生产构建、导航与渲染产物。基线测试为 191/191。
2. 迁移导航配置和地址解析，首页以 href 关联显示资料；扩展现有启动回归验证真实预取目标。运行定向回归、类型检查和源码引用检查后再进入下一单元。
3. 将首页唯一预览原样内联，移走仍使用的阅读 CSS，删除退役组件。核对全部消费者和预览几何，运行现行论文/启动回归。
4. 整体迁移纯数学与 shader，更新项目页、runtime、参考脚本和测试。比较实际数值/GLSL 产物，运行现有物理场景和谱线回归。
5. 运行全套检查、生产构建与真实浏览器冒烟，记录最终调用方、差异和限制。

各单元在本地独立修改，可通过仅还原本轮 diff 撤销。没有公共兼容路径需要下线；旧内部模块路径在消费者迁移后删除。现有参考脚本仍保留，不因属于历史实验而被删除。

导航的名称、次序、桌面左右分栏、移动菜单、预取次序、笔记实际地址与 sitemap 的 canonical 排除规则保持。预览继续在开场期间挂载、`loading="eager"`，尺寸和圆角不变。光谱常量、公式、时间倍率、GLSL 和 renderer 生命周期不变。本轮不包含产品行为变更。

## 证据与限制

本地证据目录：`.sync/tmp-governance-architecture/`。规范决策日志为该目录的 `decisions.tsv`，前后原始产物与命令日志也保存在此。MCP 的工作流回执是调用方报告核对，不是服务独立执行证明。

当前只有 OpenAI 模型，无法完成 `show-me-your-work` 要求的跨厂商审计；不把同厂商子代理检查称为该审计。前后比较使用同一 Node 24.11.1、Next 16.4.5 和 Chrome；依赖通过锁文件 SHA-256 一致的现有安装复用，没有运行干净安装。另用忽略目录内的 Node 22.23.5 完成 192 项测试、类型检查和生产构建。未验证真实外部存储、音乐/Bangumi 服务、Safari、移动真机或部署。

## 实施与结构验收

| 单元 | 实际调用方与旧路径核对 | 本地结果 |
| --- | --- | --- |
| 导航 | `Navbar`、`HomeScene`、`SplashScreen` 直接依赖 `siteConfig`；`sitemap` 从同一配置取静态页面并继续排除 `/blog`；Navbar 不再导出配置 | 启动回归 16/16，覆盖七个实际预取目标、首选文章和移动根路径不预取；类型与定向 ESLint 通过 |
| 退役界面 | 首页内联唯一预览元素；`PaperLibrary` 改为导入自己目录的阅读 CSS；源码已无 `PaperMonitor` 或 `SidebarPreview` 引用 | 现行论文库、客户端加载、API 与启动定向回归 30/30 |
| 渲染基础 | `cabin-world`、`RoomScene`、`ProjectsBoard`、两个 field runtime、测试和两个参考脚本均迁移到 `lib`；无旧文件路径引用 | 现有谱线、shader、小屋、河谷与相机回归 23/23；448 份光谱样本、140 份方向样本及三份 GLSL 哈希完全一致 |

ESLint 新增 `lib` 不得导入 `components` 的边界检查。新规则对真实旧版 `cabin-world.ts` 的两处反向依赖报错，迁移后通过。类型检查也会拒绝首页预览表遗漏导航 href 的情况。没有新增 service、facade、Provider 或旧路径转发文件。

保留 `SpectralTracerLayer` 已有的 `spectralDirectionAt` 转导出，其参考脚本和测试仍有真实消费者；该模块从 `lib` 读取同一个函数，不持有重复数学实现。阅读 CSS 仅迁移归属并移走首页预览规则，没有趁本轮批量清理其历史类名。

源码调查覆盖根 layout、设备分流、空间导航器、唯一 audio、Quartz 产物读取和动态数据写入链。没有改动这些状态所有者。主要入口为 `app/layout.tsx`、`components/HomeProjectNavigation.tsx`、`components/MusicProvider.tsx`、`quartz/plugins/emitters/nextContent.ts`、`lib/notes/server.ts`、`lib/paper-reports-server.ts` 和 `cloudflare-worker.mjs`。

前后构建均使用本 worktree 的完整依赖树。最初的目录 junction 被 Turbopack 的工作区边界拒绝，随后在本地建立与同锁文件安装对应的文件硬链接树，原安装未修改。基线和处理后都使用同一依赖与 Node 版本，没有为此改变 `next.config.ts`。

浏览器基线在未修改的生产构建中发现 Three.js 异常 `Cannot read properties of undefined (reading 'isReady')`，堆栈对应 WebGL 的异步编译轮询。等待场景 ready 后重试仍出现，属于本轮前已有的失败。已保存原始堆栈，浏览器对比要求不得新增错误；本轮不宣称消除此故障。导航、预览、笔记软跳转、手机菜单焦点和周报显示的断言在该基线中通过。

## 最终验证

- Node 24：`npm test` 192/192；`npm run lint` 零错误，保留基线的三条 warning；`npm run typecheck`、`npm run build` 和 `git diff --check` 通过。
- Node 22.23.5：同一源码的 192 项测试、类型检查和完整生产构建通过。仅对本次命令设置 PATH，没有切换系统 Node 或修改项目依赖。
- 同一生产 Chrome：桌面导航、手机导航、首页链接、七个预览的图片地址与计算样式、实际笔记地址、期数、两个周报 API 的内容与缓存头、Sitemap canonical 集合均与基线一致。两个版本各出现一次相同 `isReady` 异常，没有新增异常；对比结论只覆盖这些明确条件。
- 阅读样式的当前产品冒烟：1440×900 和 390×844 均可打开真实论文、显示正文、容纳窗口、自动聚焦关闭按钮，并通过 Escape 关闭和返回触发按钮。两例均无页面错误；这是处理后补验，没有旧阅读弹窗截图基线。
- 另一个同厂商只读子代理核对了实际 diff、纯模块和 CSS 字节、消费者及原始日志，没有发现新增缺陷。完整跨厂商审计仍缺项。

前后原始数据分别位于证据目录的 `baseline/`、`treatment/`，汇总为 `browser-comparison.json`、`contracts-comparison.json`、`reading-smoke.json`。`refactor.patch` 包含新增文件和重命名后的完整差异。本轮启动的生产服务和浏览器均已停止。

变更在 `refactor/governance-architecture-20261202` 的隔离工作区实施，交付按导航、退役界面、渲染基础和治理说明拆分提交。主账号核验为 `proffitteoy`，Git 作者配置保持原值，未使用 AI 小号。原工作区已有修改不纳入本分支；本轮不涉及合并或部署。上述原始工件保存在本地忽略目录，不随 PR 上传。

治理 MCP 已接收具名产物和证据引用，回执为 `capability_required`。唯一阻塞的方法为 `figure-it-out` 的跨厂商审计；其他四个步骤的产物无缺项。完整回执保存于证据目录的 `governance-final-response.json`，请求和 checkpoint 保存于 `governance-final-request.json`。这一区分保留了本地实现已验证、完整上游审计未完成的实际状态。
