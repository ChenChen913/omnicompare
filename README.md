# OmniCompare（灵动对比）

[![CI](https://github.com/ChenChen913/omnicompare/actions/workflows/ci.yml/badge.svg)](https://github.com/ChenChen913/omnicompare/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

OmniCompare（灵动对比）：把多个 AI 模型产出的视频、图片与 HTML 页面放进同一矩阵并行对比的对比工作台。

**简体中文** | [English](./README_EN.md)

https://github.com/user-attachments/assets/493778a3-f190-48c1-88e6-edefe79b1bf2

> 25 秒录屏，点开播放（含背景音乐）。

启动后的真实现场（本地实跑输出）：

```text
$ bun run dev

▲ Next.js 16.1.3 (Turbopack)
- Local:         http://localhost:3000
✓ Starting...
✓ Ready in 665ms
```

## 目录

- [为什么做这个项目](#为什么做这个项目)
- [功能特性](#功能特性)
- [快速开始](#快速开始)
- [用法](#用法)
- [配置](#配置)
- [部署](#部署)
- [项目结构](#项目结构)
- [开发](#开发)
- [常见问题](#常见问题)
- [已知限制](#已知限制)
- [如何贡献](#如何贡献)
- [许可证](#许可证)

## 为什么做这个项目

把同一个 Prompt 喂给多个模型之后，产出散落在各自的标签页、下载目录和聊天窗口里，横向比较只能靠来回切换窗口。OmniCompare 把这些产出收进同一个页面矩阵：视频、图片、HTML 页面各占一格，同屏播放、同屏滚动、同屏对照。

它不是视频网站，也不是文件管理器，定位是 AI 输出对比与人工评测工作台（AI Output Comparison & Evaluation Workbench）：除了并排看，还能记录每个结果的 Prompt、模型、耗时、成本与人工评分，回答「哪个模型更好、更符合预期、更划算」。项目由前代「视频墙 Video Wall」演进而来，服务端持久化、矩阵布局、批量播放与上传链路全部继承；展示对象从视频扩展到图片与 HTML 页面之后更名为 OmniCompare。

## 功能特性

- **三类内容同矩阵**：视频（MP4 / MOV / WebM 等）、图片（PNG / JPG / GIF / WebP / SVG / BMP / AVIF）、HTML 页面；HTML 支持单文件（≤10MB）与 zip 页面包（≤50MB）。
- **矩阵可调**：内容位 1–12 个，行 × 列任意组合，可在「自动排列」与手动矩阵之间切换；导入文件数超过内容位时自动扩位。
- **多项目**：项目按「进行中 / 草稿 / 已归档」分组，内容、布局与设置互相隔离；顶栏切换，另有「库」视图总览。
- **人工评测（轻量）**：每条内容可记录 Prompt、模型与版本、生成时间、耗时、成本、1–5 星评分、优缺点、备注与标签；未填写的内容保持原样显示。侧栏「评测汇总」按模型统计平均分/平均耗时/总成本，标出最佳结果，可导出 CSV，也能按评分一键重排。
- **项目导出 / 导入**：单项目导出为 ZIP（清单 + 全部内容、图标、BGM、页面包资产），在另一台实例导入即可还原；导入会重新生成项目 id 与文件名，**只新增、不覆盖**。另有整实例备份与「新增式」恢复。
- **访问密码（可选）**：设置 `OMNI_ACCESS_PASSWORD` 后，页面与全部写接口都要求登录（HttpOnly + SameSite=Lax 会话 Cookie、登录限流、同源校验）；不设置则保持单机零门槛。
- **三种导入方式**：点击空位选择、整页拖拽、一键多选，另支持直接粘贴剪贴板图片（Ctrl/Cmd+V）。上传进度按文件显示百分比；上传时标题为空、而文件名里认得出模型，就只把模型名填进标题（`Kimi飞机发动机.mp4` → `Kimi`），文件名里的作品名等其余文字不会进标题。
- **标题自动匹配模型图标**：内置 17 家厂商的模型图标（DeepSeek、ChatGPT、Claude、Gemini、通义千问、Kimi、豆包、腾讯混元、文心一言、小米 MiMo、智谱 GLM、MiniMax、阶跃星辰、讯飞星火、Mistral、Meta Llama、Grok）。标题写好即自动填到卡片标题左侧，改标题换了模型会跟着换图；中文名、英文名、系列名、社区俗称（如「大肥鱼」「羊驼」）都认，大小写 / 空格 / 各式横杠 / 全角字符 / 标点 emoji 一律不敏感。手动上传或手动移除的图标不会被自动覆盖，点头像 →「根据标题自动匹配」可随时重算。
- **批量播放控制**：同时播放 / 暂停 / 循环 / 全局静音 / 倍速。纯 HTML 项目没有播放语义，主动作自动变为「刷新全部」。专注模式下空格 / F 键一键切换：视频与背景音乐从头同步起播 ⇄ 全部暂停，录屏全程无需鼠标入镜。「播放」菜单另提供「全部归零并暂停 / 全部归零并播放」：视频进度归零、网页重新载入、背景音乐归零（专注模式下 R 键 = 归零并暂停）。
- **背景音乐**：项目级单轨 BGM，支持 MP3 / WAV / FLAC / M4A / AAC / OGG（单个 ≤50MB）；顶栏「音乐」按钮直接上传（已设置时带状态圆点，点击即更换），音量与移除收在顶栏「播放」面板的背景音乐区，随项目保存。专注模式右下角还有一键「从头循环播放」：视频与背景音乐同步归零起播并循环，适配录屏场景。
- **自动适配视口**：矩阵模式下整墙高度超出视口时自动等比缩小到恰好同屏（截图 / 录屏全入镜），专注模式恒定生效；逐个视频模式使用与矩阵一致的项目画框比例，画框高度吃满可用视口、宽度按比例反推（无固定宽度上限，2K/4K 屏不会再被 1280px 截断），所有视频同尺寸，按当前「黑边填充」设置留黑边或模糊填充，模型标识固定在画框左上角（含填充区，白底黑字），控制条固定在画框下方；进入时默认暂停，点播放 / 按空格开始，底部动效菜单提供横向滑入 / 纵向滑入 / 缩放 / 淡入 / 关闭，旁边的速度按钮可用滑块在 0.5×–2× 之间调快慢（默认 0.75×），不做矩阵测量。
- **视频剪辑工作台（新）**：专注模式右下角剪刀按钮打开。直接读取项目里的原始视频，按模型顺序拼接、设置每段入点/出点、生成四宫格静态片头、添加模型名称/版本/成本/耗时/评分/备注文字层与片段进度指示器，支持无转场/淡入淡出/缩放/滑动转场和全局或单片段样式。成片由**服务端 FFmpeg** 合成，输出 MP4（H.264、1920×1080、30fps、AAC 或静音），不需要 OBS 二次录屏。配置随项目保存，旧项目无剪辑配置时自动按现有视频初始化。详见 [`docs/VIDEO-EDITOR.md`](./docs/VIDEO-EDITOR.md)。
- **专注模式两种展陈**：默认矩阵同时看多个结果；右下角「逐个」让视频按当前矩阵顺序逐个播放，进入时默认暂停，支持点画面 / 播放键或空格开始、自动连播、手动上一个 / 下一个、暂停 / 继续、序号与连播开关。播放队列直接由当前矩阵顺序派生，只收视频；原始文件直连播放，不转码、不合成，最后一个播完停在结束帧不循环。播放被浏览器拦截时会给出「点击播放」入口。适合用外部录屏软件逐个录制大画面。
- **录制尺寸建议**：同一项目四路视频尽量统一尺寸。横屏 16:9 首选 **1920×1080**（也可 2560×1440 / 3840×2160）；超宽 21:9 用 2560×1080 或 3440×1440；竖屏 9:16 用 1080×1920，4:5 用 1080×1350，1:1 用 1080×1080。混用比例时会按当前填充设置补边，不会拉伸画面。
- **顶栏设置弹窗连续调参**：布局、播放、标题、填充、水印统一为居中弹窗，同一时间只开一个；右上角叉号或点击四周遮罩空白处关闭，Esc 也可关闭。改开关、字号、字重、颜色、倍速、音量等不会自动关闭。窄屏弹窗限制在视口内，内容区可滚动。
- **隐式控件**：视频的进度条与播放键默认隐藏，鼠标悬停到某张卡片上才显示该卡的控件；专注模式播放中即使悬停也不出现，录屏画面始终干净。
- **提示词与署名**：矩阵下方可显示提示词框与署名行（测评博主 / @账号 / #标签），点击即编辑、失焦自动保存，随项目持久化；显隐收在「标题」菜单，录屏时可一并入镜。
- **防伪水印**：顶栏「水印」按钮集中全部设置——文字、字号、字体形式、颜色深浅（跟随主题 / 白 / 黑）、不透明度、加粗与巡游速度（慢 / 标准 / 快）。蒙版实时对齐视频墙的实际边界：单个视频只在单卡上巡游，多个视频沿整墙巡游；水印浮在视频上层做屏保式匀速巡游防搬运，设置随项目保存。
- **顶栏随内容自动适配**：导入什么内容，顶栏就长出什么控件，不需要手动选模式。
- **Studio / Focus 双模式 + 暗 / 亮双主题**。
- **品牌一致性**：顶栏左上角的蓝色场记板图标同时作为浏览器标签页 favicon（`/brand-icon.svg`）；开发态隐藏 Next.js 左下角 “N” 调试指示器，截图与录屏更干净。
- **安全沙箱**：HTML 与 SVG 一律经 iframe `sandbox="allow-scripts"` 与服务端 CSP 沙箱双重隔离。
- **服务端持久化**：内容与设置按项目存在服务器上，换设备打开不丢；视频流支持 HTTP Range 分段播放。

## 快速开始

前置要求：Node.js ≥ 20.9（或 Bun ≥ 1.1）。

```sh
bun install
bun run dev
```

打开 <http://localhost:3000>，把视频、图片或 HTML 文件拖进页面即可开始对比。默认不启用访问密码；要体验登录流程就用 `OMNI_ACCESS_PASSWORD=your-pass bun run dev`。

`bun run dev` 不会自动打开浏览器。不想自己去敲地址就用 `bun run dev:open`：它会在服务真正能连上之后自动用默认浏览器打开 <http://localhost:3000>，并在终端打出一段醒目的访问地址提示（这段同时写进 `dev.log`，终端万一没刷出来也能去日志里查）。

不想装环境时，仓库根目录的 `standalone.html` 是零依赖单页精简版：把它与 `video1.mp4` ~ `video6.mp4` 放在同一目录，用浏览器直接打开，即可得到 3 × 2 视频矩阵与同步起播。它只播放视频、标题存在浏览器本地，与主应用互不依赖。

## 用法

1. **建项目**：顶栏项目切换器里选「新建项目」；侧栏项目卡的「管理」可改名、改状态、删除（默认项目不可删）。
2. **选内容位与矩阵**：点顶栏「布局」，上半区选内容位个数（1–12），下半区选几行几列；标注「补」的矩阵不整除，末尾留空格子。
3. **导入内容**：点任意空位选文件，或把文件直接拖进页面，或点「一键导入」多选。文件多于空位时自动扩位；拖到已占用的卡片上不会覆盖，会自动落入下一个空位。
4. **写标题**：每格下方可填标题（通常写模型名），失焦后自动保存，最多 100 字。标题写成「DeepSeek V3.2」「小米 MiMo-V2.6」「通义千问」这类模型名时，卡片标题左侧的图标会自动填上对应厂商图标（「内容上方」标题位置可见）；手动上传/移除过的图标不会被覆盖。
5. **对比播放**：含视频的项目点「同时播放」会把所有视频归零后一起起播；循环、静音、倍速与背景音乐收在顶栏「播放」菜单，标题与属性显隐收在「标题」菜单，状态保存在服务端。要配乐时点顶栏「音乐」按钮上传一首（≤50MB），音量在「播放」面板的背景音乐区调。专注模式下按空格或 F 即可一键播放 / 暂停（视频、背景音乐与网页同步）：含网页的项目进入专注会先卸载页面显示黑场，按空格或右下角 ▶ 才加载并同帧起播，R 重新备场（详见 `docs/FOCUS-MODE.md`）；也可用「播放」菜单的「全部归零并暂停 / 全部归零并播放」，矩阵下方可按需显示提示词与署名（「标题」菜单开关）。需要防伪水印时点顶栏「水印」按钮开启，文字、巡游速度与颜色深浅都在同一面板里调。纯 HTML 或混合项目另有「同步开始 / 暂停·继续 / 重来」：同步开始会先把所有页面重载到备场帧，收齐后同帧起跑；暂停只冻结时间，滚动叙事仍可滚动。要直接出片时点顶栏「录制」进入录制舞台：16:9 / 9:16 / 1:1 无间隙、模型标签可开关、只录舞台的 1:1 物理像素、H.264/AAC 高码率、3-2-1 倒计时后视频与页面同帧开演；会先请求捕获当前标签页，倒计时归零自动开录，空格暂停（默认把停顿从成片里剪掉），`Esc` 停止并下载 MP4（拒绝授权也能进入舞台，用 OBS 录）。详见 `docs/RECORD-STAGE.md`。
6. **调整顺序**：抓住卡片左上角的序号拖动即可重排。
7. **单卡比例**：内容信息行上的比例按钮可让某一张卡片覆盖全局比例，「跟随」表示恢复。
8. **移除**：卡片右下角垃圾桶删单个；顶栏垃圾桶清空全部（需确认，不可恢复）。
9. **记评测**：点卡片信息行的星标按钮，填 Prompt / 模型 / 评分 / 优缺点等；侧栏「评测汇总」看平均分与最佳结果，可导出 CSV 或按评分重排。
10. **备份与迁移**：侧栏「管理 → 导出项目 ZIP」导出单个项目；「库」视图右上角可下载整实例备份、导入备份（导入只新增，不覆盖现有项目）。
11. **直接出对比片**：进入专注模式 → 右下角剪刀 → 在右侧调整片段顺序/入出点/转场/片头/文字 → 点「导出完整视频」。导出在服务端 FFmpeg 完成，左侧预览用 DOM 近似，文字/四宫格/转场在成片中都会真正烧录；预览与导出存在字体度量和转场细节差异，以导出为准。详见 [`docs/VIDEO-EDITOR.md`](./docs/VIDEO-EDITOR.md)。

zip 页面包的要求：包内根级必须有 `index.html`，页面内请用相对路径引用资源（绝对路径 `/x` 会落到主站而不是包内），资产扩展名走白名单，解压后总量 ≤120MB、文件数 ≤300。

## 配置

服务端读取以下环境变量（全部可选，未设置时行为与旧版本一致）：

| 环境变量 | 必填 | 默认值 | 说明 |
|---|---|---|---|
| `OMNI_ACCESS_PASSWORD` | 否 | 空（关闭鉴权） | 访问密码。设置后页面与全部写接口要求登录；公网部署必须设置 |
| `OMNI_SESSION_SECRET` | 否 | 空 | 额外的会话签名材料。会话密钥 = H(访问密码 + 该值)，**任一变化都会让全部旧会话与旧内容令牌立即失效** |
| `OMNI_SESSION_DAYS` | 否 | `30` | 会话与内容令牌有效期（1–365 天） |
| `OMNI_TRUST_PROXY` | 否 | `0`（不信任转发头） | 反向代理层数：`1` = 前面有 1 层代理（Nginx/Caddy），`2` = 两层（Cloudflare + Nginx）。只有设置后登录限流才按真实 IP 分桶，详见下文 |
| `OMNI_DATA_DIR` | 否 | `<项目根>/data` | 数据目录；Docker 中默认 `/app/data` |
| `OMNI_FFMPEG_PATH` | 否 | `ffmpeg`（PATH） | 剪辑导出使用的 ffmpeg 可执行文件；Docker 镜像已内置 |
| `OMNI_FFPROBE_PATH` | 否 | `ffprobe`（PATH） | 读取视频时长/分辨率/音轨；Docker 镜像已内置 |
| `OMNI_EDIT_FONT` | 否 | 自动探测系统 CJK 字体 | 文字图层/片头字体文件路径；Docker 镜像使用 Noto Sans CJK |
| `OMNI_EDIT_THREADS` | 否 | `2` | 单次导出允许 ffmpeg 使用的线程数；用于限制容器 CPU 争抢 |
| `OMNI_IMPORT_MAX_BYTES` | 否 | `4294967296`（4GB） | 导入备份包体积上限；反向代理的 `client_max_body_size` 要不小于它 |
| `PORT` | 否 | `3000` | 生产监听端口 |
| `NODE_ENV` | 否 | `production` | 由 `bun run start` 注入 |
| `HOSTNAME` | 否 | `0.0.0.0` | 容器内监听地址 |
| `TZ` | 否 | `Asia/Shanghai` | 容器时区 |
| `KEEP` | 否 | `14` | `scripts/backup-data.sh` 的备份保留份数 |
| `DEST` | 否 | `<仓库>/backups` | `scripts/backup-data.sh` 的输出目录 |

完整示例见 [`.env.example`](./.env.example)。本地开发不设置任何变量即可直接 `bun run dev`。

上传与容量上限写在 `src/lib/types.ts`，前后端共用同一份常量：

| 常量 | 值 | 含义 |
|---|---|---|
| `MAX_FILE_SIZE` | 200MB | 单个视频 |
| `MAX_IMAGE_SIZE` | 20MB | 单张图片 |
| `MAX_HTML_SIZE` | 10MB | 单个 HTML 文件 |
| `MAX_AUDIO_SIZE` | 50MB | 单个背景音乐文件（MP3 / WAV / FLAC / M4A / AAC / OGG） |
| `MAX_BUNDLE_SIZE` | 50MB | zip 页面包（压缩后） |
| `MAX_BUNDLE_UNCOMPRESSED` | 120MB | zip 页面包（解压后总量） |
| `MAX_BUNDLE_FILES` | 300 | zip 页面包内文件数 |
| `SLOT_MAX` | 12 | 内容位个数，同时也是 v2 接口的条目数上限 |

数据全部落在 `data/` 一个目录里（已 gitignore）：

```text
data/
├── projects/<项目 id>/
│   ├── manifest.json     # 项目清单（标题、顺序、布局、设置、评测信息、剪辑配置）
│   └── files/            # 视频、图片、HTML、图标、BGM、zip 页面包目录
├── exports/<任务 id>/   # 剪辑导出产物：out.mp4 + meta.json（24 小时后清理）
└── uploads/              # v1 遗留目录（迁移后仅剩 .bak，不建议依赖）
```

**备份与恢复**（三种方式，按粒度选择）：

1. **单项目导出/导入**（推荐日常迁移）：侧栏「管理 → 导出项目 ZIP」→ 另一台实例「库 → 导入备份」。
2. **整实例备份/恢复**：「库 → 整实例备份」下载全部项目；恢复时同样走「导入备份」，每个项目都会生成新 id 后新增，**绝不覆盖或删除现有项目**。确认无误后再手动删除旧项目。
3. **文件级冷备**：停服后复制整个 `data/` 目录；或用脚本：

```sh
bash scripts/backup-data.sh          # 打包到 backups/，默认保留 14 份
KEEP=30 bash scripts/backup-data.sh  # 自定义保留份数
```

导出的 ZIP 是普通压缩包，结构见 `src/lib/backup.ts` 文件头：`backup.json` + `projects/<id>/manifest.json` + `projects/<id>/files/**`。导入前会校验清单结构、文件是否齐全、路径是否越界，任何一项不通过都整体拒绝，不会留下半残项目。

## 部署

推荐用仓库自带的 Docker 三件套，数据挂在宿主机 `./data`：

```sh
docker compose up -d --build     # 构建镜像并启动，监听 3000
docker compose logs -f
```

镜像为多阶段构建，运行时是 `node:24-slim` 加 standalone 产物，不含源码与依赖。健康检查每 30s 探测 `/api`（公开的只读健康端点；不要改成 `/api/videos`，启用密码后它会 401）。

**剪辑导出的额外依赖**：运行镜像已安装 `ffmpeg` 与 `fonts-noto-cjk`（四宫格片头、中文模型名和文字层需要 CJK 字体），因此镜像会比纯 Node 版大一些（本机构建实测约 1.29GB）。国内网络构建可以加 `--build-arg APT_MIRROR=mirrors.aliyun.com` 使用阿里云 Debian 源；默认仍用官方源以适配 CI。没有 Docker 的裸机部署需要自行安装 FFmpeg，或通过 `OMNI_FFMPEG_PATH` / `OMNI_FFPROBE_PATH` 指向可执行文件；缺少工具时导出接口会返回明确错误，不会静默产出空文件。

不用 Docker 时：

```sh
bun run build
bun run start                    # 生产模式，端口取 PORT，默认 3000
```

`bun run build` 除了 `next build`，还会把 `.next/static` 与 `public` 拷进 `.next/standalone`，并在拷贝后自检——少了这些文件，服务会返回 200 的首页却在浏览器里显示空白。

### 公网部署：设置访问密码

```sh
OMNI_ACCESS_PASSWORD='一个至少 12 位的随机串' docker compose up -d --build
```

启用后：

- 页面未登录会 302 到 `/login`；业务 API 返回 401（**服务端校验**，不靠前端隐藏按钮）。
- 会话 Cookie 为 `HttpOnly` + `SameSite=Lax` + `Path=/`，HTTPS 下自动加 `Secure`；默认 30 天有效。
- 登录失败限流（10 分钟 8 次）；跨站 `Origin` 的写请求直接 403。
- **改密码 = 全部下线**：会话与内容令牌的签名密钥同时混入访问密码与 `OMNI_SESSION_SECRET`，改任意一个都会让所有旧会话、旧内容 URL 立即失效（本轮令牌版本从 v1 升到 v2，升级后需重新登录一次）。
- 退出登录在顶栏右上角（仅启用密码时出现）。

**安全模型边界（请知悉）**：

- 这是单用户工具，不是多租户系统：登录后即拥有全部数据权限。
- `/api/files/*` 与 `/api/bundles/*` 也受保护：会话 Cookie 或 URL 内容令牌（`?ct=` / `/_c/<token>/`）任一有效才可读取。令牌由服务端签发、有效期与会话一致、只能读内容，不能调用任何写接口（有反向测试）；沙箱 iframe 拿不到 Cookie，所以媒体/资源包 URL 必须带令牌。**带令牌的 URL 等同于只读凭证，不要公开分享**。
- 内容令牌是 JS 可读的（`omnicompare_content` Cookie），用于拼媒体 URL；它不替代会话。改密码或改 `OMNI_SESSION_SECRET` 会让它立即失效。
- 令牌出现在 URL 里，可能进入浏览器历史/代理日志；响应已加 `Referrer-Policy: no-referrer`，避免再通过 Referer 二次泄露。
- 登出只清除浏览器 Cookie（无状态令牌，没有服务端会话表）：已被复制出去的 Cookie/URL 在有效期内仍可用，需要立即吊销就改密码或改 Secret。
- 反向代理的 `client_max_body_size` 需 ≥ 200MB（单视频上限）且 ≥ `OMNI_IMPORT_MAX_BYTES`（备份导入）。
- 仍然建议在反向代理层再加一层 HTTPS 与 IP 白名单/限速（纵深防御）。`public/robots.txt` 默认 `Disallow: /`。

### 反向代理：客户端 IP 与限流

`X-Forwarded-For` / `X-Real-IP` 都是**客户端可以自己发的头**。本项目不猜，由部署者声明信任边界：

| 部署方式 | 设置 | 限流行为 |
|---|---|---|
| `bun run start` / docker 直接暴露端口 | 不设（默认） | 不信任任何转发头，所有请求共用一个桶：伪造 XFF 换不出新配额 |
| Nginx / Caddy 反代一层 | `OMNI_TRUST_PROXY=1` | 取 XFF **倒数第 1 段**（代理追加的真实对端地址），左侧伪造段忽略 |
| Cloudflare + Nginx 两层 | `OMNI_TRUST_PROXY=2` | 取倒数第 2 段 |

注意两点：

1. 不要用「最左段」：Nginx 默认 `$proxy_add_x_forwarded_for` 会原样保留客户端自带的 XFF，最左段一定是用户可控的。本项目取的是从右往左第 N 段。
2. 层数要和真实链路一致；层数填多了会取到攻击者伪造的段，填少了会把所有用户算成代理的 IP。
3. 设了 `OMNI_TRUST_PROXY>0` 就**不要**再把应用端口直接暴露到公网：攻击者绕过代理直连时能伪造整套 XFF。容器部署请只把端口映射到 `127.0.0.1`，由同机代理转发。

Nginx 最简配置（转发真实 IP + 关闭缓冲以支持大文件与 Range）：

```nginx
location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 5g;
}
```

### 生产启动自检

生产模式下未设置 `OMNI_ACCESS_PASSWORD` 时，启动日志会打印醒目的安全警告（监听地址、风险、修复方式）；密码短于 8 位也会提示。本地开发（`NODE_ENV=development`）不会打扰。

## 项目结构

```text
src/
├── app/
│   ├── layout.tsx                # 根布局：字体、主题 Provider、全局 Toaster
│   ├── globals.css               # 主题令牌（@theme inline）、扫描源、防抖动规则
│   ├── page.tsx                  # 首页：服务端鉴权门禁 + <VideoWall />
│   ├── login/                    # 访问密码登录页（仅在启用 OMNI_ACCESS_PASSWORD 时可达）
│   └── api/
│       ├── auth/                 # 登录 / 登出 / 鉴权状态
│       ├── videos/               # v1 视图端点（默认项目 / ?project=id）
│       ├── projects/             # schema v2 端点 + 项目导出 / 导入
│       ├── backup/               # 整实例备份与恢复
│       ├── files/[name]/         # 内容文件流（Range 206；HTML/SVG 强制沙箱头）
│       └── bundles/[name]/[[...path]]/  # zip 包内资产
├── components/
│   ├── video/video-wall.tsx      # 主组件（状态协调中枢）：清单加载、上传分发、拖拽排序、批量播放
│   ├── video/video-card.tsx      # 单格卡片：object-contain、拖拽上传、iframe 沙箱（memo 化）
│   ├── video/wall/               # 主组件拆分：顶栏/侧栏/项目库/提示词栏/水印层/弹窗 + 域 hooks
│   │   ├── top-bar.tsx           # 顶栏（品牌行 + 功能行：布局/播放/标题/填充/水印菜单）
│   │   ├── settings-popover.tsx  # 顶栏统一设置弹窗（居中 + 右上角关闭 + 遮罩关闭 + 单面板互斥）
│   │   ├── focus-single-player.tsx # 专注模式逐个视频播放器（固定画框、手动起播、自动连播）
│   │   ├── video-editor.tsx      # 剪辑工作台（片段/片头/文字/转场/导出）
│   │   ├── video-edit-preview.tsx # 成片 DOM 预览（按需挂载当前片段）
│   │   ├── sidebar.tsx           # 侧栏（项目卡/管理/导出/视图导航/窗格列表/评测汇总入口）
│   │   ├── eval-dialog.tsx       # 人工评测编辑弹窗
│   │   ├── eval-summary-dialog.tsx # 评测汇总（按模型统计 / CSV 导出 / 按评分排序）
│   │   ├── auth-badge.tsx        # 顶栏退出登录（仅启用鉴权时出现）
│   │   ├── use-wall-settings.ts  # 设置域：单一 state 对象 + 乐观更新 + 快照回滚
│   │   ├── use-projects.ts       # 项目域：列表/切换/新建/改名/删除
│   │   └── use-autofit.ts        # autoFit 不动点求解器 + 提示词栏宽/水印层对齐
│   └── ui/                       # shadcn/ui 组件（只保留实际用到的，其余用 CLI 按需添加）
└── lib/
    ├── types.ts                  # 前后端共享常量、类型与纯函数
    ├── auth.ts                   # 单用户访问控制：会话签名、Cookie、限流、同源校验
    ├── backup.ts                 # 项目/实例备份：流式 ZIP 导出、校验式导入、id 与文件名重映射
    ├── backup-http.ts            # 导入请求的 HTTP 适配（raw zip / multipart）
    ├── eval.ts                   # 评测字段校验、归一化、合并
    ├── settings-schema.ts        # settings 字段规格表：v1/v2 路由与归一化共用的唯一判据
    ├── project-store.ts          # v2 存储核心：项目锁、原子写、zip 流式解包、流式落盘
    ├── video-store.ts            # v1 兼容门面
    ├── v1-project-param.ts       # v1 的 ?project= 解析（含鉴权）
    ├── v2-project-param.ts       # v2 的 [id] 解析（含鉴权）
    └── video-edit/               # 剪辑：types/normalize/timeline/project/ffmpeg/jobs
scripts/                          # 构建辅助、死代码扫描、测试、备份
data/                             # 运行时数据（gitignore）
standalone.html                   # 免部署单页精简版
```

架构决策、数据流、API 参考与二次开发约束见 [PROJECT.md](./PROJECT.md)；产品演进蓝图见 [docs/BLUEPRINT.md](./docs/BLUEPRINT.md)；待办与排期见 [ROADMAP.md](./ROADMAP.md)；踩坑记录见 [docs/LESSONS-LEARNED.md](./docs/LESSONS-LEARNED.md)；录制画质基线与测量方法见 [docs/RECORDING-QUALITY.md](./docs/RECORDING-QUALITY.md)；剪辑工作台用法、架构与限制见 [docs/VIDEO-EDITOR.md](./docs/VIDEO-EDITOR.md)。

## 开发

```sh
bun run dev          # 开发服务器，日志同时写终端与 dev.log
bun run dev:open     # 同上，并在服务就绪后自动打开浏览器
bun run typecheck    # tsc --noEmit
bun run lint         # eslint .
bun run build        # 生产构建（含 standalone 拷贝自检）

# 启动服务后跑接口回归（零外部依赖，67 项断言）
# ⚠️ 脚本收尾会清空默认项目的全部内容（all=1），只在开发/测试实例跑；
#    建议用 OMNI_DATA_DIR 指向临时目录：OMNI_DATA_DIR=/tmp/omni-test bun run dev
node scripts/api-regression-test.mjs

# 剪辑纯逻辑（归一化/时间轴/转场/项目同步；31 项）
bun scripts/video-edit-unit-test.mjs

# 剪辑 FFmpeg 合成端到端（真实生成媒体，需要 ffmpeg/ffprobe；28 项）
OMNI_FFMPEG_PATH=/path/to/ffmpeg OMNI_FFPROBE_PATH=/path/to/ffprobe bun scripts/video-edit-export-test.mjs

# 剪辑 API 端到端（需先启动服务；32 项，包含导出/取消/失效引用）
OMNI_DATA_DIR=/tmp/omni-test bun scripts/video-edit-api-test.mjs http://localhost:3000

# 剪辑工作台 UI 冒烟（Edge/Chromium；需要一个含 4 个视频的测试项目）
OMNI_EDIT_UI_PROJECT=test-edit bun scripts/video-editor-ui-test.mjs http://127.0.0.1:3210

# 备份 / 恢复 / 数据一致性（37 项，含剪辑配置随项目还原）；需要能直接访问测试实例的数据目录
OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://localhost:3000

# 评测汇总统计口径（36 项，纯函数；Node 不能直接 import .ts，用 bun 跑）
bun scripts/eval-stats-test.mjs

# 限流用的 IP 解析（18 项）：默认不采信转发头、伪造左段被忽略、代理层数解析
bun scripts/client-ip-test.mjs

# 访问控制（46 项）：需另起一个启用密码的实例；--trust-proxy 要与服务端 OMNI_TRUST_PROXY 一致
OMNI_ACCESS_PASSWORD=test-pass-12345 OMNI_TRUST_PROXY=1 OMNI_DATA_DIR=/tmp/omni-auth PORT=3101 node .next/standalone/server.js
node scripts/api-auth-test.mjs http://127.0.0.1:3101 test-pass-12345 --trust-proxy=1

# 改密码 / 改 Secret 后旧会话与内容令牌必须失效（17 项；自起停实例，需先 bun run build）
node scripts/api-session-rotation-test.mjs

# UI 冒烟（97 项）：设置弹窗、矩阵与逐个视频、评测汇总统计、大屏画框、动效菜单与速度滑块、移动端；需要 Edge/Chrome
node scripts/ui-smoke-test.mjs http://127.0.0.1:3101 test-pass-12345

# 死代码体检：按 import 图列出不可达模块
bun run scripts/find-dead-code.mjs
```

`scripts/api-adversarial-test.sh`（v1 兼容层）与 `scripts/api-v2-smoke-test.sh`（v2）是更早的对抗测试，需要额外装 `curl`、`jq`、`python3`，缺 `jq` 会直接失败。

改动前请先读 [PROJECT.md](./PROJECT.md) §11 的「给 AI 编码助手的快速上下文」，那里列着不能违反的数据层不变量。往 `src/components/ui/` 加组件用 `npx shadcn@latest add <组件名>`（`components.json` 已配好）。

### 更新首页演示素材

README 顶部是 GitHub 附件视频——Markdown 渲染器会直接删掉 `<video>` / `<iframe>` 标签，唯一能内嵌播放的途径是 `user-attachments` 附件链接（≤10MB）。录好新的演示视频后：

```sh
node scripts/make-demo-media.mjs 你的录制.mp4 --keep-mp4
```

脚本把原片压成一份体积可控的 `docs/demo.mp4`（900px、H.264、faststart）。然后取附件链接：随便开一个 issue，把这份 MP4 拖进评论框，复制生成的 `https://github.com/user-attachments/assets/…` 链接，替换 README 顶部的链接，草稿 issue 随手删掉（链接依然有效）。附件链接只能在 GitHub 网页端拖拽上传时生成，不受 git 版本控制。

## 常见问题

**Q：`npm run dev` 报 `EADDRINUSE: address already in use :::3000`，起不来？**
A：端口被占了，多半是上一次的开发服务器没关干净（关掉终端窗口不会自动停掉它）。当前脚本会在启动前预检端口，直接告诉你**占用进程的 PID** 和三种处置方式：

```
✗ 端口 3000 已被占用，服务没能启动。
  占用它的进程 PID：34712
  三种处置方式：
    1) 关掉它（多半是上一次没关干净的开发服务器）：
         taskkill /PID 34712 /F
    2) 换个端口启动：
         set PORT=3001 && bun run dev
    3) 查看占用情况：
         netstat -ano | findstr :3000
```

**Q：`bun run dev` 起来了，但 `dev.log` 是空的？**
A：确认用的是仓库当前的 dev 脚本。它通过 `scripts/run-with-log.mjs` 双写日志；早期版本写作 `... | tee dev.log`，在 Windows 上 `tee` 不可用，日志会一直是 0 字节。

**Q：做完 `bun run build` 后启动，首页能打开但一片空白？**
A：检查 `.next/standalone/.next/static` 是否存在。构建脚本的拷贝步骤失败时会留下这种「HTML 返回 200、静态资源全部 404」的状态；当前脚本在拷贝后会自检并以非零退出码报错。

**Q：启动报 `Unable to acquire lock at .next/dev/lock`？**
A：这个项目已经有一个 dev 实例在跑（Next 的单实例锁）。关掉旧实例即可；确认没有旧实例时，删掉 `.next/dev/lock` 后重试。脚本检测到该文件时会提前提示。

**Q：上传 zip 页面包提示「根目录缺少 index.html」？**
A：入口文件必须正好在包根目录，不能在子目录里。

**Q：视频不自动播放？**
A：浏览器会拦截非静音的自动播放。项目默认全局静音，播放动作都发生在你点击之后。

**Q：想换端口？**
A：开发用 `PORT=3001 bun run dev`（脚本会明确提示"端口取自环境变量"，不会静默漂移）；生产用 `PORT=8080 bun run start`。

## 已知限制

- **单实例部署**：存储层是「本地文件 + 进程内 Promise 锁」，多进程/多副本共享同一 `data/` 会破坏一致性。项目明确只支持单实例；需要横向扩展得先换文件锁或数据库，这不是当前目标。
- **单用户**：只有一层访问密码，没有多用户、角色与按项目隔离。邀请他人使用请自行评估。
- **内容直链需要凭证**：`/api/files/*`、`/api/bundles/*` 在启用密码后要求会话 Cookie 或内容令牌（`?ct=` / `/_c/<token>/`）。文件名为随机 UUID，但**带令牌的 URL 本身就是只读凭证**，分享出去等于分享内容。
- **无状态令牌无法即时吊销**：没有服务端会话表，登出只清 Cookie；要立即让已泄露的链接失效，改密码或改 `OMNI_SESSION_SECRET`。
- **上传不支持秒传与断点续传**：FormData 整包上传，超大视频受服务器 body 上限约束（Next 默认无限制，反向代理常有限制，如 nginx 的 `client_max_body_size`）。
- **未实现「通过 URL 导入」**：需要处理 SSRF、内网地址、恶意重定向与超大文件，安全成本高于收益，暂不做。
- **未做跨浏览器测试矩阵**：界面用到 `aspect-ratio`、`scrollbar-gutter`、`100dvh` 等较新的 CSS 特性，建议使用近期版本的 Chrome / Edge / Safari / Firefox。
- **zip 包内资源走文件系统顺序读取**，没有做视频级资产的 Range 支持；包内不要塞大视频。
- **评测能力刻意保持轻量**：只有人工评分与汇总，没有自动评测、模型计费对账或跨项目统计。
- **剪辑导出不是“全场景无损”**：四宫格、文字、转场、统一分辨率/帧率都会触发重新编码；只有完全同编码参数且无需合成时才存在 Stream Copy 的可能，当前 UI 固定走一次高质量 H.264 重编码（CRF 18）。输出固定 1920×1080 / 30fps / MP4 / H.264，4K、60fps、H.265 与自定义码率尚未开放，请求这些参数会明确报错而不是静默降级。
- **剪辑预览是 DOM/CSS 近似**：左侧预览用浏览器 `<video>` 和 CSS 近似文字、转场、四宫格；最终成片由 FFmpeg 的字体度量和 xfade 生成，两者不保证逐像素一致，以导出文件为准。
- **剪辑导出单实例单并发**：任务队列在进程内（最多 3 个等待 + 1 个处理），服务重启会丢失进行中的任务；没有 Redis/数据库/分布式队列。超过 24 小时的成片会被清理，需要及时下载。
- **剪辑解码没有沙箱**：ffmpeg/ffprobe 直接读取用户上传文件，畸形媒体仍是解码器攻击面；对外部署请使用容器/低权限进程，并限制 CPU、内存和磁盘（`OMNI_EDIT_THREADS` 只限制线程数，不是 cgroup）。

## 如何贡献

欢迎提 [Issue](https://github.com/ChenChen913/omnicompare/issues) 和 PR。提交前请确认：

```sh
bun run typecheck && bun run lint && bun run build
node scripts/api-regression-test.mjs
node scripts/api-backup-test.mjs
```

五件套全绿再提 PR。改动涉及访问控制、清单写入、上传校验、沙箱响应头时，请一并在 PR 说明里指出对应的安全边界或 [PROJECT.md](./PROJECT.md) §4.2 的哪条不变量。

## 许可证

[MIT](LICENSE) © 2026 ChenChen913

第三方依赖（Next.js、React、Tailwind CSS、shadcn/ui 等）各自遵循其原始许可证，本项目的 MIT 许可证不改变它们的授权条款。
