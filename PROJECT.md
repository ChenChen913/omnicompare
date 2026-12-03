# OmniCompare（灵动对比）项目详解

> 本文档面向**后续接手开发的工程师与 AI 编码助手**，目标是让任何人和任何 AI 在 10 分钟内完整理解本项目的结构、运行方式与全部约束。快速上手请看 [README.md](./README.md)（中文）或 [README_EN.md](./README_EN.md)（English）。产品演进蓝图与已确认决策见 [docs/BLUEPRINT.md](./docs/BLUEPRINT.md)，后期方向与任务规划见 [ROADMAP.md](./ROADMAP.md)。

---

## 1. 项目简介

**OmniCompare（灵动对比）** 是一个**多内容并行对比与人工评测工作台**（AI Output Comparison & Evaluation Workbench）：把多个模型 / 工具对同一任务产出的内容——视频、图片、HTML 页面——放进同一个矩阵中并行展示，并记录 Prompt、模型、耗时、成本与人工评分，用于视觉对比与结果评估。它不是视频网站，也不是文件管理器。

项目由「视频墙 Video Wall」演进而来：前者的服务端持久化、矩阵布局、批量播放、上传链路全部继承，并在此基础上扩展出图片/HTML 内容类型、Studio/Focus 双模式、暗/亮双主题、多项目存储、单用户访问控制与项目级备份迁移。适合把同一 Prompt 喂给多个模型后，将各自的视频、图片或 HTML 产出放进矩阵里横向对比并打分。

核心能力一览：

- **三类内容**：视频（MP4 / MOV / WebM 等）+ 图片（PNG/JPG/GIF/WebP/SVG/BMP/AVIF）+ HTML 页面（单文件或 zip 包），HTML/SVG 经 iframe sandbox + 服务端安全响应头双重隔离
- **动态数量**：内容位数量 1–12 任意切换，单内容时自动满幅展示
- **矩阵布局**：任意「行 × 列」组合（整除矩阵按近方形排序；质数数量自动提供「补空位」矩阵选项）
- **批量导入**：点击空位上传、整页拖拽导入、一键多选、剪贴板粘贴图片；文件数超过当前位数时自动扩位并匹配矩阵
- **批量播放控制**：全部播放 / 暂停 / 重新开始 / 循环 / 全局静音，只作用于视频内容
- **人工评测**：每条内容可选记录 Prompt、模型/版本、生成时间、耗时、成本、1–5 星评分、优缺点、备注、标签；侧栏「评测汇总」按模型统计、标最佳、导出 CSV、按评分重排
- **访问控制（可选）**：设置 `OMNI_ACCESS_PASSWORD` 后页面与全部写接口要求登录；不设置则保持零门槛本地使用
- **备份与迁移**：单项目 ZIP 导出/导入、整实例备份/新增式恢复；导入校验结构、引用文件与路径，失败不落盘
- **标题介绍**：标题框（通常填模型名）位置三选一——内容下方 / 内容上方标题行（编号 + 头像 + 标题，无框贴边与卡片背景融为一体，不遮内容）/ 内容顶部叠加，全局同步；字重 100-900 滑杆自由调节、字号上限 96px；自动增高、防抖保存（600ms），刷新不丢
- **卡片图标**：内容上方标题带左侧可上传头像/图标（48~96px 随字号自适应，按原始宽高比完整显示不裁切；上传后零边框零底色，与卡片背景融为一体；PNG/JPG/WebP/SVG 等，≤5MB），点击替换或移除；图标依附内容条目持久化，替换内容不清除
- **标题自动匹配模型图标**：标题里写了模型名（「DeepSeek V3.2」「小米 MiMo-V2.6」「大肥鱼」「Ｑｗｅｎ３」……）就自动把对应厂商图标填到标题左侧——内置 17 家厂商的图库与关键词表（含中文名、系列名、产品线、社区俗称），全角/空格/各式横杠/标点/emoji 干扰一律抹平；上传文件时标题为空且文件名里认得出模型，就把标题填成模型名（`Kimi飞机发动机.mp4` → `Kimi`），文件名里的其余文字不进标题；手动上传/手动移除的图标永不自动覆盖，菜单里可一键「根据标题自动匹配」重新识别
- **Studio / Focus 双模式**：Studio 完整管理，Focus 极简演示，切换不丢内容、不打断播放
- **暗 / 亮双主题**：暗色默认，全界面语义化配色，一键切换
- **服务端多项目持久化**：内容文件与清单按项目存服务器，刷新页面、换设备打开均不丢失
- **缩减保护**：减少内容位数时，若会移除已有内容，弹出确认框明确告知将删除的数量
- **视频剪辑工作台**：专注模式右下角剪刀入口；按项目原始视频生成单模型顺序片，支持入/出点、四宫格静态片头、文字/模型信息、进度条、淡入淡出/缩放/滑入转场，由服务端 FFmpeg 编码 MP4；配置存 `Project.edit`，详见 [docs/VIDEO-EDITOR.md](./docs/VIDEO-EDITOR.md)

## 2. 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 框架 | Next.js 16（App Router）+ React 19 | 前端页面与 API Routes 同仓同进程 |
| 语言 | TypeScript 5（strict） | 全量类型覆盖 |
| 样式 | Tailwind CSS v4 + shadcn/ui（Radix 封装） | 暗色主题；组件在 `src/components/ui/` |
| 提示 | sonner（toast）+ 自定义 AlertDialog | toast 按通道固定 id 去重，位置 bottom-center |
| 图标 | lucide-react | |
| 存储 | **文件系统 + JSON 清单**（无数据库） | `data/projects/[id]/files/` 存内容文件，`data/projects/[id]/manifest.json` 存索引；进程内项目锁，**仅支持单实例** |
| 打包/解包 | fflate | zip 页面包解压、项目/实例备份的流式 ZIP 导出与导入 |
| 校验 | 手写纯函数（`eval.ts` / `settings-schema.ts`） | 不引入 zod 等运行时校验库，保持依赖面最小 |
| 包管理 | Bun（含 `bun.lock`） | npm/pnpm 亦可，但没有 lock 文件 |
| 流媒体 | 原生 `<video>` + 自实现 HTTP Range 206 | 见 `src/app/api/files/[name]/route.ts` |

> 注意：本项目**不使用数据库**（仓库内没有 `prisma/`），运行时配置全部来自环境变量（见 5.4）。
> Tailwind 走 CSS-first 配置：主题令牌与扫描源都在 `src/app/globals.css`
> （`@theme inline` + `@source`），**没有 `tailwind.config.ts`** —— 别去改一个不存在的文件。

## 3. 目录结构（关键文件地图）

```
src/
├── app/
│   ├── layout.tsx                # 根布局：字体、主题 Provider、全局 Toaster（bottom-center）
│   ├── globals.css               # 主题令牌（@theme inline）、扫描源、no-scrollbar、滚动条槽位常驻
│   ├── page.tsx                  # 首页：服务端鉴权门禁 + <VideoWall />
│   ├── login/                    # 登录页（page.tsx 服务端重定向 + login-form.tsx 客户端表单）
│   └── api/
│       ├── route.ts              # GET /api 健康探针（公开）
│       ├── auth/                 # login / logout / status（公开）
│       ├── backup/               # GET 整实例备份；POST /backup/restore 恢复
│       ├── videos/               # v1 视图（默认项目 / ?project=id）
│       │   ├── route.ts          # GET 清单 / PATCH 标题、单卡比例、评测 / DELETE 单个或全部
│       │   ├── upload/route.ts   # POST 上传（FormData: file + slot）
│       │   ├── layout/route.ts   # PATCH 数量与矩阵（缩减即删内容）
│       │   ├── reorder/route.ts  # PATCH 拖拽排序
│       │   ├── settings/route.ts # PATCH 项目级播放与展示设置
│       │   ├── icon/route.ts     # POST/DELETE 卡片图标（手动上传/移除）
│       │   └── icon/auto/route.ts # POST 按标题重新匹配内置模型图标
│       ├── projects/             # schema v2 接口（新 UI 与二次开发使用）
│       │   ├── route.ts          # GET 列表 / POST 新建
│       │   ├── import/route.ts   # POST 导入项目/实例备份（?dryRun=1 预览）
│       │   └── [id]/
│       │       ├── route.ts      # GET / PATCH（改名、状态）/ DELETE（默认项目受保护）
│       │       ├── export/route.ts # GET 导出单项目 ZIP
│       │       ├── layout/route.ts
│       │       ├── settings/route.ts
│       │       └── items/
│       │           ├── route.ts          # GET 条目数组
│       │           ├── upload/route.ts   # POST 上传条目（≤ SLOT_MAX 个）
│       │           ├── reorder/route.ts  # PATCH 按 id 批量排序
│       │           └── [itemId]/route.ts # PATCH（含 eval）/ DELETE 单条目
│       ├── files/[name]/route.ts           # 内容文件流（Range 206；HTML/SVG 强制沙箱头）
│       └── bundles/[name]/[[...path]]/route.ts # zip 包内资产（HTML/SVG 同样强制沙箱头）
├── components/
│   ├── video/
│   │   ├── video-wall.tsx        # 主组件：顶栏、网格、批量逻辑、多项目、剪贴板粘贴、全部 toast
│   │   ├── video-card.tsx        # 单格卡片：object-contain、拖拽上传、上传进度、评测徽标、iframe 沙箱
│   │   └── wall/                 # 从主组件拆出的 UI 与域 hooks
│   │       ├── top-bar.tsx       # 顶栏（品牌行 + 功能行 + 登录状态徽标）
│   │       ├── settings-popover.tsx # 顶栏统一设置弹窗（居中、右上角关闭、遮罩关闭、单面板互斥）
│   │       ├── focus-single-player.tsx # 专注模式逐个视频播放器（固定画框、画框级模型标识、手动起播、切换动效）
│   │       ├── sidebar.tsx       # 侧栏（项目卡/管理/导出/视图导航/评测汇总入口）
│   │       ├── project-library.tsx # 库视图（项目网格 + 实例备份/导入）
│   │       ├── eval-dialog.tsx   # 人工评测编辑弹窗
│   │       ├── eval-summary-dialog.tsx # 评测汇总（按模型统计 / CSV / 按评分排序）
│   │       ├── auth-badge.tsx    # 顶栏退出登录（仅启用鉴权时出现）
│   │       ├── use-wall-settings.ts / use-projects.ts / use-autofit.ts
│   └── ui/                       # shadcn/ui 基础组件（只保留实际用到的；其余用 CLI 按需再加）
├── hooks/                        # （当前为空：历史 toast 钩子已随死代码清理移除）
└── lib/
    ├── types.ts                  # 前后端共享常量、类型与纯函数（SLOT_MAX、ASPECT_RATIOS、aspectCss…）
    ├── auth.ts                   # 单用户访问控制：HMAC 会话、Cookie、登录限流、同源校验
    ├── client-ip.ts              # 登录限流用的 IP 解析：按 OMNI_TRUST_PROXY 声明的层数取 XFF 倒数第 N 段
    ├── backup.ts                 # 项目/实例备份：流式 ZIP 导出、校验式导入、id 与文件名重映射
    ├── backup-http.ts            # 导入请求适配：raw application/zip（首选）与 multipart
    ├── eval.ts                   # 评测字段校验、归一化、合并
    ├── eval-stats.ts             # 评测汇总统计口径（纯函数）：分模型分组、四项独立取样、CSV 生成与注入转义
    ├── api-error.ts              # 统一错误响应（含 MANIFEST_CORRUPT 映射）
    ├── project-store.ts          # schema v2 存储核心：多项目目录、迁移、项目锁、原子写、zip 解包
    ├── video-store.ts            # v1 兼容门面：旧 /api/videos* 语义适配到默认项目（v2）
    ├── v1-project-param.ts       # v1 路由的 ?project= 解析（鉴权 + 400/404 语义）
    ├── v2-project-param.ts       # v2 路由的 [id] 解析（鉴权 + 与 v1 同语义，防幽灵项目）
    ├── model-icon-rules.ts       # 模型图标识别规则：17 家厂商关键词表 + 归一化匹配 + 自动填充状态机
    ├── model-icon-store.ts       # 服务端：把 public/model-icons 的内置图复制进项目 files/ 并挂到条目
    └── utils.ts                  # cn() 工具
scripts/
├── run-with-log.mjs              # 跨平台「终端 + 日志文件」双写运行器（替代 Unix 的 tee）
├── copy-standalone.mjs           # 把 .next/static 与 public 拷进 standalone（替代 Unix 的 cp -r）
├── find-dead-code.mjs            # import 图可达性分析，列出不可达模块（死代码体检）
├── api-regression-test.mjs       # 现行主回归套件（67 项，零依赖 node 直跑）
├── api-backup-test.mjs           # 备份/恢复/数据一致性（41 项，零依赖）
├── api-auth-test.mjs             # 访问控制、内容令牌只读边界与转发头伪造（46 项，零依赖）
├── api-session-rotation-test.mjs # 改密码 / 改 Secret 后的会话与内容令牌失效矩阵（自起停实例）
├── eval-stats-test.mjs           # 评测汇总统计口径单元测试（bun 直跑 .ts，36 项）
├── client-ip-test.mjs            # 限流 IP 解析单元测试：伪造转发头 / 代理层数（18 项）
├── ui-smoke-test.mjs             # 本地/CI UI 冒烟（CDP 驱动 Edge/Chrome，97 项，不依赖 Playwright）
├── api-adversarial-test.sh       # v1 API 对抗测试（需 curl + jq + python3）
├── api-v2-smoke-test.sh          # v2 API 冒烟 + 对抗测试（需 curl + jq + python3）
├── backup-data.sh                # 数据备份（仅需 bash + tar + coreutils）
├── restore-demo-state.py         # 从 data-backup-before-step3 恢复演示状态
├── setup-demo-html-project.py    # 生成 HTML 演示项目
├── setup-demo-mixed.sh           # 生成混合类型演示项目
├── test-shrink.sh                # 弹层开合零位移验证（桩化 innerWidth）
├── repro-concurrent.sh           # 并发一致性复现脚本
├── test-model-icons.mjs          # 模型图标识别 + 文件名只取模型名回归测试（零依赖，node 直跑）
└── gen-test-videos.sh            # 用 ffmpeg 生成多规格测试视频（产物不入库）
public/model-icons/               # 17 家厂商的模型图标（PNG，自动匹配的选择池；加新模型=加图+加规则）
standalone.html                   # 免部署单页精简版（零依赖，与主应用互不依赖）
data/                             # 运行时数据（gitignore，不入库）
├── projects/[id]/manifest.json   # 项目清单（schema v2：items + layout + slotCount + settings + eval）
├── projects/[id]/files/          # 项目内容文件（uuid 命名；zip 包为 [uuid].html/ 目录）
├── projects/.import-* / .backup-* # 导入/导出暂存目录（启动后定时清理）
├── manifest.v1.bak.json          # v1 清单迁移备份
└── uploads.v1.bak/               # v1 上传目录迁移备份（文件已搬入项目 files/）
```

## 4. 架构与数据流

### 4.1 存储结构（schema v2，含 v1 自动迁移）

`data/projects/[id]/manifest.json` 是索引源（v1 的 `data/manifest.json` 在首次访问时自动迁移为默认项目并备份，一次性、幂等）：

```json
{
  "id": "default",
  "name": "默认项目",
  "status": "active",
  "items": [
    { "id": "uuid", "kind": "video", "title": "示例视频 1", "order": 0, "aspectRatio": null,
      "file": { "filename": "uuid.mp4", "originalName": "demo-01.mp4", "size": 104767, "mimeType": "video/mp4" },
      "eval": { "prompt": "一个红色方块", "model": "GPT-5", "modelVersion": "2026-05",
                "generatedAt": "2026-12-03T10:00:00.000Z", "durationMs": 4200, "costUSD": 0.12,
                "rating": 4, "pros": "构图干净", "cons": "细节少", "notes": "", "tags": ["html"] } }
  ],
  "layout": { "rows": 2, "cols": 3 },
  "slotCount": 6,
  "settings": { "aspectRatio": "original", "showTitles": true, "showInfo": true, "loop": false, "muted": true, "playbackRate": 1 }
}
```

- `items[].id`：全生命周期稳定锚点；`order` 决定矩阵位置，**恒为 0..n-1 紧凑无空洞**（任何增删后服务端重排）
- `items[].kind`：`video | image | html`；html 另有 `status` 加载状态字段，zip 包条目 `bundle: true`
- `items[].eval`：**全部可选**的人工评测信息。`rating` 为 1–5 整数；`prompt/pros/cons/notes` 各 ≤2000 字；`tags` ≤8 个、每个 ≤24 字；`model/modelVersion` ≤100 字；`durationMs` 为非负整数；`costUSD` 为有限非负数；`generatedAt` 为 ISO 时间。旧清单没有该字段时按「未评测」处理，读写均兼容
- 评测的三种写入语义（`Slot.eval`）：**undefined = 不修改**、**null = 清除**、**对象 = 合并写入**（`mergeEval` 只覆盖传入键，显式 `null` 值删键）。v1/v2 路由共用 `src/lib/eval.ts` 的 `parseEvalPatch` 做严格校验
- **汇总统计口径**（`src/lib/eval-stats.ts`，纯函数 + 单元测试）：四项统计各自独立取样，不允许「先按评分筛再统计」——平均分只对已评分条目求平均；平均耗时只对填写了 `durationMs` 的条目求平均；总成本只对填写了 `costUSD` 的条目求和；每项都带样本数。模型名按「NFKC + 小写 + 去空白/连字符/下划线/斜杠」归一后分组合并，展示名取组内最常见的原始写法，版本明细保留在组内；不引入模型库映射。平均分并列时，组内排序依次比较已评分数、内容数、名称；「最佳结果」同分取位置靠前者
- `slotCount`：可见窗格数（v1 count 的沿用，1–12）；`layout` 可为显式行列或 `"auto"`（近方形）
- `items[].icon / iconMode / iconPreset`：卡片图标三件套。`icon` 是文件元数据（缺省 = 未设置）；`iconMode` 记录来源——`auto`（系统按标题维护，标题换模型时跟着换）/ `manual`（用户手动上传，永不自动改）/ `off`（用户手动移除，改标题也不再自动填，允许没有 icon）；`iconPreset` 是当前自动图对应的模型 id（= `public/model-icons/[id].png` 的文件名）。三者随 v1 slot 视图透传，旧客户端可安全忽略
- v1 兼容：`/api/videos*` 仍以 slot 位置语义工作（slot i ↔ order i），由 `video-store.ts` 门面适配；Step 5 起 slot 视图携带扩展字段 `kind`（'video' | 'html'）与 `html`（HTML 条目的文件元数据）；Step 6 起清单携带 `layoutMode`（'auto' | 'manual'）；Step 7 起 slot 携带单卡比例覆盖 `aspectRatio`、清单携带 `settings`（播放与展示设置），旧客户端可安全忽略
- 旧清单/旧文件迁移后改名为 `manifest.v1.bak.json` / `uploads.v1.bak/`，确认无误后可删除

### 4.2 并发与一致性（重要不变量）

1. **原子写与损坏保护**：清单写盘一律先写临时文件（`<manifest>.tmp`）→ `fsync` → `rename`，再尽力 `fsync` 目录，杜绝半截 JSON（`project-store.ts: writeProject`）。失败路径会删掉临时文件；进程崩溃遗留的 `*.tmp` 由 `cleanupStaleFiles()` 在启动后定期清理（>1h）；导入/导出暂存目录 `.import-*` / `.backup-*` 过期（>24h）同样清理。
   **清单损坏绝不静默降级**：`readProject` 只有 `ENOENT` 才回落到空白默认项目；JSON 解析失败或结构非法会抛 `ManifestCorruptError` 并**保留原文件**，API 返回 500 `{ code: "MANIFEST_CORRUPT", file }`，项目列表标记 `broken: true`。绝不能用「空项目」覆盖用户的损坏清单——那会把可人工修复的数据变成永久丢失。
2. **进程内互斥锁（按项目维度）**：所有「读清单 → 改 → 写回」的临界区必须包在 `withProjectLock(projectId, fn)` 里（每项目一条 Promise 队列串行化），否则并发上传会互相覆盖（lost update）。v1 的 `withManifestLock()` 即默认项目锁。**新增改清单的 API 时必须同样包锁**。锁队列挂在 `globalThis` 上：Next dev 下模块会被重复求值（HMR、按路由独立打包），模块级 Map 会随实例重建而丢失、导致并发请求各自持锁
3. **上传严格校验**：v1 `slot` 参数必须是匹配 `/^\d{1,2}$/` 的字符串后才转数字（防 `Number(null) === 0` 静默落位 0）；v1/v2 上传 kind 均由服务端按 MIME + 扩展名双判（视频或单文件 HTML，HTML 限 ≤10MB）
4. **删条目必须删文件（集中式清理）**：v1 门面的 `writeManifest` 在写盘前对比新旧条目的文件引用差集，统一删除被移除/被替换的文件（含 v1 视图 `video=null` 看不见的 HTML 文件）；v2 删除条目先写清单再删文件。即使文件删除失败也不产生死链
5. **HTML / SVG 安全响应头**：`/api/files/[name]` 与 `/api/bundles/[name]/[...path]` 对 `.html` **和 `.svg`** 一律强制 `CSP: sandbox allow-scripts` + `nosniff` + `no-store` + `Content-Disposition: inline; filename="sandbox.*"`，绝不可去掉（蓝图 §11）；前端 iframe 同样仅给 `allow-scripts`（绝不 `allow-same-origin`）。
   - `.svg` 必须与 `.html` 同级对待：SVG 可内嵌 `<script>`，作为顶层文档直接打开会在**本站源**下执行脚本。早期只有 `files` 路由做了防护、`bundles` 路由漏了，等于给 zip 包留了一条绕过沙箱的存储型 XSS 通道。
6. **迁移不可被绕过**：所有数据读取路径（`readProject('default')`）会先跑一次幂等迁移。
   `readProject` 在清单缺失时会返回一份"空白默认项目"，任何 v2 写路径（PATCH settings/layout 等）都会把它落盘，从而提前占用迁移的幂等判据，让 v1 老数据**永远迁不进来**。把迁移挂在读取入口，任何调用路径都无法绕过。
7. **项目必须真实存在**：所有 v2 路由先用 `resolveProjectId(id)` 解析 —— 格式非法 400、默认项目走幂等迁移、其余不存在一律 **404**。绝不允许因为 `readProject` 的兜底默认值而凭空造出项目目录（幽灵项目会污染项目列表并占磁盘）。
8. **`slotCount ≥ items.length` 且 `items.length ≤ SLOT_MAX`**：v1 视图按 `slotCount` 输出槽位，一旦窗格数小于条目数，尾部条目在 v1 视图里不可见，就会被 v1 写路径当成"已删除内容"连文件一起清理掉。v2 上传会把 `slotCount` 抬到条目数，`readProject` 也会在读取时修正历史数据。
9. **v1 写路径默认不删"看不见的"条目**：`writeManifest(manifest, projectId, { allowTruncate })`。只有"缩减窗格数"与"清空全部"这两个语义明确的写路径才传 `allowTruncate: true`；其余路径保留视图寻址范围外的条目，而不是静默删除用户文件。
10. **清单先落盘、文件后删除**：所有写路径统一这个顺序。先删文件再写清单，一旦写清单失败就会留下引用已删文件的死链卡片。
11. **zip 必须流式解压**：见 4.5。
12. **JSON 响应显式声明 charset**：`Content-Type: application/json; charset=utf-8`，避免客户端按本地编码猜测导致中文乱码。
13. **鉴权在服务端统一入口**：所有业务路由先经过 `resolveProjectParam`（v1）或 `resolveProjectId(id, req)`（v2），二者内部调用 `requireAuth(req)`；新增业务路由**禁止**直接读文件而绕过这两个解析器。`/api`、`/api/auth/*` 是仅有的完全公开端点；`/api/files/*` 与 `/api/bundles/*` 需要会话 Cookie 或内容令牌（`?ct=` / `/_c/<token>/`），以兼容沙箱 iframe 与视频 Range。写请求还校验同源 `Origin`（跨站 403）
14. **导入只新增、不覆盖**：`importBackup` 为每个导入项目生成新 id，并为所有文件重新生成 UUID 文件名（保留扩展名）；重名项目追加「（导入）」。任何校验失败在落地前整体中止，不产生半个项目
15. **导入/导出的 ZIP 逐条过路径白名单**：只允许 `backup.json` 或 `projects/` 前缀，逐段拒绝 `..`、绝对路径、盘符、空字节与 Windows 保留设备名；重复路径、超限条目（数量/单文件/总量）直接拒绝
16. **评测字段只走 `eval.ts`**：`parseEvalPatch` 做严格校验，`normalizeEval` 做宽容归一化；不要在路由里手写字段判断，也不要让旧清单因缺失字段而报错
17. **备份格式有版本号**：ZIP 内 `backup.json` 的 `format/version` 必须校验；未来不兼容变更要提升 `version` 并提供迁移，而不是悄悄改结构

### 4.3 播放与同步

- 卡片使用 `object-contain`，任何分辨率的视频都**完整显示不裁切**；逐个专注播放器沿用同一项目画框比例，按 `letterboxFill` 留黑边 / 模糊填充 / 铺满裁切，所有视频画框同尺寸；模型标识固定在画框左上角（含填充区，白底黑字），控制条固定画框下方，进入默认暂停、点播放或按空格开始，底部动效菜单提供横向滑入 / 纵向滑入 / 缩放 / 淡入 / 关闭，旁边速度按钮的滑块可在 0.5×–2× 间调节快慢（默认 0.75×）。
- 「同时播放」流程：全部暂停并 `currentTime = 0` → 80ms 后统一 `play()`，实现近似同步起播
- 默认**静音**（`defaultSettings()`：`muted=true`、`loop=false`），以符合浏览器自动播放策略；`loop`/`muted` 直接写 DOM 属性（React 对这两个属性更新不可靠），设置值持久化到服务端 `Project.settings`
- **纯 HTML 项目没有播放语义**：当前项目只有 HTML 页面时，「同时播放 / 暂停」按钮整组隐藏，主动作变为「刷新全部」（重载全部 iframe 回到初始状态），「显示」菜单中循环/静音/速度三项禁用并附提示（2026-08-29 用户确认「没有播放按钮这一说」；D11 顶栏随内容自动适配）
- **顶栏固定两行恒定高度**：第一行品牌/项目切换/使用须知/主题，第二行功能按钮（不换行，窄屏横向滑动）；行高不随项目内容与按钮显隐变化，切换项目时主体内容零位移（D11 震动根治）
- **弹层零位移**：Radix modal 弹层默认会给 body 注入「滚动条宽度」的右边距补偿，与常驻滚动条策略叠加导致每次弹层开/关页面被压窄 15~17px；已按选择器优先级归零该补偿，下拉/对话框开合时页面宽度恒定（D12，无头环境是 overlay 滚动条无法自然复现，验证脚本 scripts/test-shrink.sh 桩化 innerWidth 模拟经典滚动条）

### 4.4 交互防抖动设计

- `html { overflow-y: scroll; scrollbar-gutter: stable }`：滚动条槽位常驻，切换数量导致页面高度跨过视口时视口宽度不变，导航栏零抖动
- 导航栏动态文字（「已放置 x/x」「行×列」）用 `tabular-nums` + `min-w-[Nch]` 定宽，数字位数变化不挤动相邻按钮
- **项目切换零跳动**：切换项目不再替换为骨架屏（骨架与真实卡片高度差导致两跳），改为保留旧内容进入 `switching` 过渡态（主区渐隐至 45% + 禁交互），新数据一次性替换后渐显；本地响应快时窗口极短无感，慢网络下平滑过渡

### 4.5 上传与 zip 解包（安全边界）

- **kind 双判**：服务端按 MIME + 扩展名双重判定，两者不一致时以"能明确识别的那个"为准并拒绝可疑组合
- **原文件名只入 JSON 不入磁盘**：落盘文件名恒为 `uuid + 扩展名`；`originalName` 经 `sanitizeOriginalName` 去掉路径分隔符与控制字符后才存清单
- **zip 流式解压 + 三层限额**（`project-store.ts: saveBundle`）：
  1. `onfile` 阶段用中央目录声明的 `originalSize` 预检总量与条目数 —— 典型 zip 炸弹在**没有付出任何解压成本**时就被拒绝；
  2. `ondata` 阶段累计**实际**解压字节数，声明值被伪造也能在越限瞬间中止（内存上界 = 限额本身）；
  3. 路径逐段校验（`..`、绝对路径、盘符、空字节、Windows 保留设备名），扩展名走白名单。
  全部通过后才落盘，失败不留半包。
- **越限中止的实现细节**：在 `ondata` 回调里抛错会被 fflate 用空 chunk 再次回调、噪音异常盖掉真实原因，所以先记录 `aborted` 再抛，由 `push` 之后的统一出口上报。

### 4.6 模型图标自动匹配（标题 → 图标）

- **图库**：`public/model-icons/[id].png`（17 家厂商）。命中后把 PNG **复制**进项目 `files/`（uuid 命名），挂成普通 `icon`，渲染、缓存、替换、孤儿清理全部复用既有链路；单张 7–60KB，不引入「外部图标」类型分支
- **规则表**：`src/lib/model-icon-rules.ts`（纯函数，无 Node API）。每家的 `aliases` 收品牌名、公司名、产品线、中文名、社区俗称（DeepSeek 的「大肥鱼」「鲸鱼」、Llama 的「羊驼」、讯飞「星火」、阶跃「跃问」……）；`strictAliases` 是需要词边界的短词（`meta` / `spark` / `wan` / `seed` / `hy3`），防止 metadata、sparkling、want 之类误判
- **归一化**：NFKC（全角→半角）+ 小写 + 只保留字母/数字/汉字。大小写、空格、`- ‐ ‑ ‒ – — ― −`、下划线、点号、斜杠、括号、中英文逗号顿号引号、emoji、零宽字符全部抹平；「Deep Seek」「deep-seek」「ＤｅｅｐＳｅｅｋ」「ＤＥＥＰＳＥＥＫ」「dEePsEeK」「🐳DeepSeek」全部等价
  （规则表里的别名统一写成小写，只是书写约定：匹配前标题和别名都会过同一次 `normalizeKey`，所以大小写、全角大写都不影响命中；展示用的 `label` 保留正常大小写）
- **选择**：命中多个别名时取**最长**（更具体），长度相同取标题里更早出现的；纯数字别名自带数字边界（`step3` 不命中 `step30`）
- **状态机**（`decideAutoIcon`）：无图 + 命中 → 填；`auto` 图 + 标题换了另一家 → 换图（旧图由 `writeManifest` 集中清理）；`manual` / `off` → 永不自动改；老数据有图但无 `iconMode` → 视为手动，保守不动。菜单「根据标题自动匹配」是显式动作，可覆盖 manual/off
- **触发点**：`PATCH /api/videos` 写标题后、`POST /api/videos/upload` 按文件名填标题后；都在 `withManifestLock` 内，新图标先落盘、写清单失败即删，不留孤儿
- **文件名 → 标题只取模型名**：`modelTitleFromFileName` 先剥扩展名再识别，命中就返回 `label`（`Kimi飞机发动机.mp4` → `Kimi`、`小米的MiMo飞机发动机.mov` → `小米 MiMo`）；认不出模型就保持空标题。**绝不把整串文件名塞进标题**——标题只该写模型名，作品名由用户自己写

### 4.7 访问控制（单用户，可选）

- **开关**：`OMNI_ACCESS_PASSWORD` 非空即启用；为空时所有鉴权代码短路，行为与旧版本完全一致（本地开发零门槛）
- **会话**：`v2.<iat>.<HMAC-SHA256>`，密钥 = `sha256("omnicompare-session-v2:secret=<OMNI_SESSION_SECRET>:password=<访问密码>")`。密码与 Secret **同时**进入密钥材料，任一变化即让全部旧会话失效；`OMNI_SESSION_DAYS`（1–365，默认 30）控制有效期。v1 → v2 升级会让旧会话全部需要重新登录一次
- **Cookie**：`HttpOnly; SameSite=Lax; Path=/`，HTTPS 下加 `Secure`；不做 refresh 滑动续期
- **服务端强制**：`requireAuth(req)` 被 `resolveProjectParam` / `resolveProjectId` 调用，覆盖全部业务路由；首页 `src/app/page.tsx` 是 async server component，未登录直接 `redirect('/login?next=…')`（`next` 只接受站内路径）
- **公开端点**：`/api`（健康）、`/api/auth/*`。`/api/files/*` 与 `/api/bundles/*` 不是完全公开：需要会话 Cookie 或内容令牌（`?ct=`；资源包用 `/_c/<token>/` 路径段，包内相对资源自动继承）。原因是 HTML 沙箱 iframe 内子资源请求不带 Cookie，视频 Range 也走同一路由；令牌只读、有效期与会话一致
- **内容令牌**：`omnicompare_content` Cookie，值 `c2.<exp>.<HMAC>`，JS 可读（前端拼 URL 需要），不参与写接口鉴权（有反向测试）；登录/会话补发时下发，登出清除，改密码或改 Secret 立即失效。旧会话首次访问 `/api/auth/status` 会自动补发并触发一次刷新
- **登录限流**：进程内 Map，10 分钟 8 次。默认（`OMNI_TRUST_PROXY` 未设）所有请求共用一个桶，**不采信任何转发头**；声明代理层数 N 后取 `X-Forwarded-For` 倒数第 N 段（客户端伪造的左段一律忽略），`X-Real-IP` 仅在 XFF 缺失时兜底。多实例部署时各实例独立计数
- **CSRF 纵深**：写请求额外校验 `Origin`，跨站直接 403；`SameSite=Lax` 是第一道防线
- **未做**：多用户、角色、按项目 ACL、OAuth、登出黑名单。这是单用户自托管工具的明确边界

### 4.8 备份格式与导入（v1）

- **结构**：ZIP 与 `data/` 同构——`backup.json`（`format: "omnicompare-backup"`、`version: 1`、`kind: project|instance`、`exportedAt`、`projects[]`、`missing[]`）、`projects/<原id>/manifest.json`、`projects/<原id>/files/<filename>`（bundle 目录递归展开）
- **导出**：fflate `Zip` + `ZipPassThrough` 流式写入 `data/projects/.backup-<uuid>/archive.zip`，响应结束后删除；不把整包读进内存
- **导入**：`Unzip` 流式解压到 `projects/.import-<uuid>`；逐条 `sanitizeZipEntryPath`，只允许 `backup.json` 或 `projects/` 前缀；限额 `MAX_IMPORT_FILES=20000`、单条 `MAX_IMPORT_ENTRY=512MB`、总量 `2 × OMNI_IMPORT_MAX_BYTES`；校验每个引用文件存在、单文件 ≤200MB、bundle 必须含 `index.html`
- **落地**：项目 id 与全部文件名重新生成 UUID，写清单后整体 `rename`；**永不覆盖已有项目**，重名追加「（导入）」；`?dryRun=1` 只返回预览不落盘
- **为什么不用 fflate 的同步 API**：4GB 级备份会直接把进程内存打满；流式是硬约束

## 5. 运行指南

### 5.1 环境要求

- Node.js ≥ 20.9（或 Bun ≥ 1.1）—— `dev`/`build`/`start` 三个脚本都通过 `node` 调用，Node 是硬要求
- 运行本身不需要其他依赖；以下是**可选**工具：
  - Docker（生产方式，见 5.4）；ffmpeg（仅生成测试视频用）
  - `curl` + `jq` + `python3`（跑 `scripts/api-*-test.sh` 对抗测试用；缺 `jq` 脚本会直接失败）
  - bash + tar + coreutils（跑 `scripts/backup-data.sh` 用，**刻意不依赖 ripgrep**）

### 5.2 安装与开发模式

```bash
bun install          # 或 npm install
bun run dev          # 或 npm run dev，监听 http://localhost:3000
bun run dev:open     # 同上，并在服务就绪后自动打开浏览器（--open）
```

开发模式会同时把日志写到终端与 `dev.log`，由 `scripts/run-with-log.mjs` 实现（该文件已 gitignore）。
该脚本还会**预检端口**并给出可执行的处置建议，见 5.6。`--open` 只在显式传入时生效：轮询
`127.0.0.1:<端口>` 直到能建立 TCP 连接，等 Next 打出 `Ready in` 后打印访问地址并调用系统默认浏览器
打开；不传 `--open` 时行为与原来完全一致。

> 历史坑：这三个脚本原先写作 `next dev -p 3000 2>&1 | tee dev.log` / `cp -r ...` / `NODE_ENV=production bun ...`，
> 全是 Unix 专有写法 —— Windows 上服务能起来但 `dev.log` 恒为 0 字节，`build` 会在 `next build` 成功之后
> 因 `cp -r` 失败而**静默产出不完整的 standalone 产物**（首页 200、静态资源全部 404，浏览器一片空白）。
> 现已全部换成 `node scripts/*.mjs`，Windows / macOS / Linux 行为一致。
>
> 另一个坑：Windows 下 `next` 是 `node_modules/.bin/next.cmd` 包装，spawn 必须经 shell，而
> `shell: true` 会触发 `DEP0190`（子进程参数只拼接、不转义）。现在改为用 `node` 直接执行
> `node_modules/next/dist/bin/next`，既避开 shell 也不丢参数 —— **不要再改回 shell: true**。

### 5.3 生产构建与启动

```bash
bun run build        # next build + 把 .next/static 与 public 拷进 standalone（含拷贝自检）
bun run start        # NODE_ENV=production PORT=3000 node .next/standalone/server.js
bun run typecheck    # tsc --noEmit
bun run lint         # eslint .
```

构建产物已通过完整验证：全部路由正确生成、standalone 启动后首页/清单 API 与静态资源均正常、`tsc --noEmit` 与 eslint 零错误（CI 中每次提交都会复验，见 `.github/workflows/ci.yml`）。

### 5.4 Docker 部署（推荐生产方式）

项目含服务端文件存储（`data/`），适合带持久卷的单机部署（VPS / 家用服务器），Docker 三件套已随仓库提供：

```bash
docker compose up -d --build     # 构建镜像并启动，监听 3000 端口
docker compose logs -f           # 查看日志
```

- **多阶段构建**（`Dockerfile`）：bun 安装依赖 → bun 构建 → node:24-slim 运行 standalone 产物，镜像内不含源码与依赖
- **数据持久化**（`docker-compose.yml`）：宿主机 `./data` 挂载到容器 `/app/data`，上传的视频/图片/HTML 与清单全部落在这里——**升级镜像不丢数据，删除容器不丢数据**
- **健康检查**：容器内每 30s 探测 `/api`（公开只读端点）；**不要**改回 `/api/videos`，启用密码后它会返回 401，容器会被误判为 unhealthy
- **鉴权与配置**：`docker-compose.yml` 透传 `OMNI_ACCESS_PASSWORD`、`OMNI_SESSION_SECRET`、`OMNI_SESSION_DAYS`、`OMNI_TRUST_PROXY`、`OMNI_DATA_DIR`、`OMNI_IMPORT_MAX_BYTES`；完整示例见 `.env.example`
- **启动自检**：`src/instrumentation.ts` 在生产模式且未设访问密码时打印安全警告（含监听地址与修复方式）；密码短于 8 位也提示。不阻断启动，保持本地零配置体验
- **代理信任边界**：`OMNI_TRUST_PROXY` 未设时登录限流不采信 `X-Forwarded-For` / `X-Real-IP`，所有请求共用一个桶；Nginx/Caddy 一层设 `1`（取 XFF 倒数第 1 段），Cloudflare + Nginx 设 `2`
- **单实例限制**：数据卷只能挂给一个容器；不要 `docker compose up --scale`，也不要让两个进程共享 `./data`
- 反向代理建议：生产环境建议在前面加一层 Nginx/Caddy 做 HTTPS 与 gzip（上传大文件注意调大 `client_max_body_size`，至少 200MB；备份导入要 ≥ `OMNI_IMPORT_MAX_BYTES`）

### 5.5 数据备份与恢复

```bash
bash scripts/backup-data.sh          # 打包 data/ 下的项目数据 → backups/，默认保留 14 份
KEEP=30 bash scripts/backup-data.sh  # 自定义保留份数
DEST=/var/backups bash scripts/backup-data.sh
```

- 备份为 tar.gz（含全部项目清单 + 文件），先写临时名再原子改名，不会产生半个包
- **同时覆盖尚未迁移的 v1 数据**：除 `projects/` 外，若存在 `data/manifest.json`、`data/uploads/`、
  `data/uploads.v1.bak/` 也会一并打包 —— "升级前先备份一次"恰恰是最需要它们的时刻
- 恢复：`tar -xzf <备份包> -C data/`（解出 `projects/` 等目录）后重启服务
- 建议用 crontab 每日定时备份：`0 3 * * * cd /path/to/omnicompare && KEEP=14 bash scripts/backup-data.sh`

**应用内备份（推荐日常使用）**：

| 粒度 | 入口 | 行为 |
|---|---|---|
| 单项目导出 | 侧栏「管理 → 导出项目 ZIP」→ `GET /api/projects/[id]/export` | 打包清单 + 全部引用文件（含图标、BGM、bundle） |
| 单项目/整实例导入 | 「库 → 导入备份」→ `POST /api/projects/import` | 校验后新增项目，id 与文件名全部重映射，不覆盖 |
| 整实例备份 | 「库 → 整实例备份」→ `GET /api/backup` | 非项目文件（如 `manifest.v1.bak.json`）记入 `missing[]` 并在响应头提示，不静默丢失 |
| 整实例恢复 | `POST /api/backup/restore` | 与导入同一套逻辑，只新增；恢复后需手动清理旧项目 |

导入失败不会改动现有数据：所有校验在临时目录完成，只有全部通过才 `rename` 落地。

### 5.6 修改端口

- 开发：`PORT=3001 bun run dev`（Windows 用 `set PORT=3001 && bun run dev`）
- 生产：`PORT=8080 bun run start`（standalone 读 `PORT` 环境变量）
- 两个脚本都通过 `--port <n>` 声明默认端口（3000），并**在启动前预检**：被占用时直接
  打印占用进程 PID 与三种处置方式，而不是把 `EADDRINUSE` 堆栈丢给用户
- 端口取值优先级：环境变量 `PORT` > 脚本默认值。**环境变量生效时脚本会明确提示**——
  本机 shell 里可能存在别的工具设的 `PORT`，静默沿用会造成"文档写 3000、实际起在别处"
  的端口漂移，比直接报错难查得多
- 注意 Next 的语义差异：用 `-p` 显式指定端口时不会自动换端口，用 `PORT` 环境变量同样
  绑定该端口不重试；只有**两者都不给**时才允许自动换端口。本项目刻意选择"确定即确定"，
  避免服务悄悄跑在别的端口上

### 5.7 如何关闭

| 场景 | 关闭方式 |
|---|---|
| 前台 dev / start | 终端里 `Ctrl + C` |
| 后台进程 | `kill <PID>`；或 `lsof -ti:3000 | xargs kill`（释放 3000 端口） |
| dev.log 持续增长 | 直接删除，不影响运行 |

## 6. 使用指南（用户视角）

1. **多项目管理**：顶栏项目切换器可新建/切换项目（按进行中/草稿/归档分组，条目右侧角标标明内容构成：视频数 / 网页数）；侧栏项目卡「管理」支持改名、切换状态、删除项目（默认项目不可删），卡片内显示「x 视频 · y 网页」构成；当前项目记住在本地，刷新后保持
2. **选数量与矩阵**：点「布局」→ 上半区选内容位个数（1–12），下半区选几行几列；标注「补」的矩阵不整除，末尾会留空格子。单内容（1 个）自动满幅
3. **上传**：点任意空位选文件；或把文件直接拖进页面；或点「一键导入」多选文件。文件多于空位时自动扩位
4. **写标题**：标题框（顶栏「标题」菜单可切下方/上方/叠加三种位置），点击输入，失焦后自动收折，600ms 防抖保存，最多 100 字；字重在「标题 → 标题粗细」滑杆 100-900 自由调节（含快捷档）
   「内容上方」模式下标题行呈排行榜式布局：位置编号 + 内容头像 + 标题；整行无框贴边（仅 6px 微边距，无底色无描边无圆角）与卡片背景融为一体，上传的图标零边框零底色（未上传时显示带框占位）；点击头像可上传/替换/移除图标（PNG/JPG/GIF/WebP/SVG/BMP/AVIF，≤5MB）
   标题写好会自动匹配模型图标：写「DeepSeek」「通义千问」「小米 MiMo」「羊驼」等都能认出来（大小写/空格/横杠/全角/标点不敏感），改标题换模型会跟着换图；手动上传或移除过的图标不会被自动覆盖，点头像 →「根据标题自动匹配」可随时重算
5. **播放与显示（顶栏随内容自动适配）**：含视频的项目显示「同时播放 / 暂停」；纯 HTML 项目没有播放概念，主动作自动变为「刷新全部」（重载全部页面回到初始状态）；混合项目两者并存（播放仅对视频生效）。循环/静音/播放速度/标题显隐/属性显隐统一收在顶栏「显示」菜单，状态保存在服务端随项目记住。无需手动选模式——导入什么内容，顶栏就长出什么控件
6. **专注模式（录屏模式）满幅自适应**：进入后顶栏/侧栏隐藏，视频墙满幅展开——容器解除 1800px 宽度上限，大屏（2K/4K）不再「聚在中间留大边」；autoFit 求解器改为双向：墙高于视口时等比缩到恰好同屏（录屏全入镜），视口变大时逐轮回涨至满宽（旧版「只缩不放」会把历史收缩值永久卡死在屏幕中央）。右下角两个悬浮按钮（从头循环/退出）由求解器预留空间——右侧避让（墙右缘退到按钮左缘外）与底部避让（墙底缘退到按钮顶缘外）两条路径取代价更小者，任何视频数量/比例/视口下均不重叠遮挡、按钮可点。退出入口在右下角圆形按钮
7. **使用须知**：顶栏项目切换器右侧的书本按钮可随时查看完整使用说明（弹窗形式，点空白处 / Esc / 关闭按钮均可关）
8. **删除**：卡片右下角垃圾桶删除单个；导航栏垃圾桶清空全部（需确认，不可恢复）
9. **缩减位数**：若被移除区间里有内容，会弹确认框告知删除数量，确认后文件同步删除
10. **记评测**：点卡片信息行的星标按钮（有评分时显示琥珀色数字），填 Prompt / 模型 / 版本 / 生成时间 / 耗时 / 成本 / 1–5 星 / 优缺点 / 备注 / 标签；未填写的卡片保持原样。侧栏「评测汇总」按模型统计平均分、平均耗时与总成本，标出最佳结果，可导出 CSV 或按评分重排矩阵
11. **备份与迁移**：侧栏「管理 → 导出项目 ZIP」导出单个项目；「库」视图可下载整实例备份或导入备份。导入只新增项目，失败不会破坏现有数据

## 7. API 参考

所有接口返回 JSON；错误统一 `{ "error": string }` + 4xx，损坏清单额外 `{ "code": "MANIFEST_CORRUPT", "file": string }`（500）。响应均带
`Cache-Control: no-store` 与 `Content-Type: application/json; charset=utf-8`（显式声明编码，避免客户端按本地编码猜测）。

**鉴权**：启用 `OMNI_ACCESS_PASSWORD` 后，除 `/api`、`/api/auth/*` 外的所有路由都要求有效会话；`/api/files/*` 与 `/api/bundles/*` 额外接受只读内容令牌（`?ct=` / `/_c/<token>/`）。否则 401（`Cache-Control: no-store`）；登录失败 401，限流 429，跨站写请求 403。下表的「鉴权」列省略，默认全部需要。

**鉴权端点（公开）：**

| 方法与路径 | 参数 | 成功返回 | 失败 |
|---|---|---|---|
| `GET /api/auth/status` | — | `{ enabled, authenticated }` | — |
| `POST /api/auth/login` | JSON：`{ password }` | 204 + `Set-Cookie` | 400 缺参 / 401 密码错误 / 429 限流 / 403 跨站 |
| `POST /api/auth/logout` | — | 204 + 过期 Cookie | 403 跨站 |

**备份端点：**

| 方法与路径 | 参数 | 成功返回 | 失败 |
|---|---|---|---|
| `GET /api/backup` | — | `application/zip` 附件（整实例） | 500 数据目录不可读 |
| `POST /api/backup/restore` | `application/zip` 原始 body（或 multipart `file`） | `{ imported: [{ oldId, newId, name }], missing }` | 400 非法包/限额/路径穿越 |
| `GET /api/projects/[id]/export` | — | `application/zip` 附件（单项目） | 400 / 404 / 500 |
| `POST /api/projects/import` | 同 restore；`?dryRun=1` 预览 | 预览：`{ kind, projects: [...], missing }`；正式：同 restore | 400 / 413 / 500 |

**多项目（Step 8）**：以下 v1 端点均支持可选查询参数 `?project=<项目id>`（缺省 = 默认项目，旧客户端零改动兼容）；指定不存在的项目返回 404，非法 id 返回 400。

| 方法与路径 | 参数 | 成功返回 | 失败 |
|---|---|---|---|
| `GET /api/videos` | — | 完整 Manifest | — |
| `POST /api/videos/upload` | FormData：`file`（视频 ≤200MB / 单文件 HTML ≤10MB / 图片 ≤20MB（PNG/JPG/GIF/WebP/SVG/BMP/AVIF）/ zip 包 ≤50MB，kind 服务端双判；zip 解压为 bundle 型 HTML 条目）、`slot`（0-based 数字字符串）；标题为空且文件名里认得出模型时，把标题填成模型名（其余文字不进标题）并按标题匹配图标 | 更新后的 Manifest（slots 带扩展字段 kind/html/image/bundle/icon/iconMode/iconPreset）；被替换条目的旧文件/旧包目录同步删除 | 400 缺参/类型/大小/位置非法/包校验失败 |
| `PATCH /api/videos` | JSON：`{ slot, title?, aspectRatio?, eval? }`（至少一项），标题 trim 后截断到 100 字；aspectRatio 为单卡比例覆盖（'16:9'/'9:16'/'1:1'/'original'/'custom' 或 null=恢复跟随全局，蓝图 §13）；`eval` 为 `undefined` 不改、`null` 清除、对象合并（字段校验见 `src/lib/eval.ts`，且该槽位必须有内容）；写标题后会按标题自动填充/切换模型图标（manual/off 不动） | 更新后的 Manifest（含 icon/iconMode/iconPreset/eval） | 400 |
| `DELETE /api/videos?slot=i` | 删除位置 i 的视频 | 更新后的 Manifest | 400/404 |
| `DELETE /api/videos?all=1` | 清空全部视频与标题，**保留**当前数量与矩阵 | 更新后的 Manifest | 400 |
| `PATCH /api/videos/layout` | JSON：`{ count(1-12), rows, cols }`，须满足 `rows*cols >= count`；缩减时删除被移除区间的文件 | 更新后的 Manifest | 400 非法参数/矩阵放不下 |
| `PATCH /api/videos/settings` | JSON：`{ aspectRatio?, showTitles?, showInfo?, loop?, muted?, playbackRate?(0.5/1/1.25/1.5/2), letterboxFill?(base/blur), titlePosition?(below/above/overlay), titleWeight?(100-900 步进 100，旧枚举 normal/medium/bold 自动迁移为 400/500/700), titleFontSize?(12-96) }` 全部可选，仅更新提供的字段（完整字段判据见 src/lib/settings-schema.ts 规格表） | 更新后的 Manifest（含 settings） | 400 |
| `POST /api/videos/icon?slot=n` | multipart：`file` = 卡片图标图片（PNG/JPG/GIF/WebP/SVG/BMP/AVIF，≤5MB；空位不可设置）；上传/替换该位置图标（`iconMode=manual`，此后改标题不再自动换图），旧图标文件同临界区清理 | 更新后的 Manifest | 201/400 |
| `DELETE /api/videos/icon?slot=n` | 移除该位置图标（连同文件），并记 `iconMode=off`（改标题也不会自动加回来）；幂等，未设置时直接返回清单 | 更新后的 Manifest | 400 |
| `POST /api/videos/icon/auto?slot=n` | 按当前标题重新匹配内置模型图标（显式覆盖 manual/off）；识别不到返回 `matched: null` 与未变更的清单 | 更新后的 Manifest + `matched`（模型 id 或 null）+ `label` | 400/500 |
| `GET /api/files/[name]` | `name` 为 uuid 文件名（跨项目解析）；鉴权启用时需会话 Cookie 或 `?ct=<内容令牌>`；支持 `Range` 请求头；`.html`/`.svg` 强制沙箱安全响应头且禁缓存 | 200 全量 / 206 分片流 | 401；404（含路径穿越 `..%2F`）；非法 Range 416 |
| `GET /api/bundles/[name]/[...path]` | zip 包内静态资产：`name` = 包目录名（[uuid].html），`path` = 包内相对路径，缺省 = `index.html`；鉴权启用时用 `/_c/<内容令牌>/...` 前缀（包内相对资源自动继承）或会话 Cookie；包内 `.html`/`.htm`/**`.svg`** 同样强制 CSP 沙箱 | 200 资产流 | 401；400/404（含穿越） |

**schema v2 接口（新 UI 与二次开发使用）：**

> 所有 v2 路由共用同一套 id 解析（`src/lib/v2-project-param.ts`）：**格式非法 → 400；默认项目 → 先跑幂等迁移；其余项目不存在 → 404**。
> 不存在的项目绝不会被"顺手创建"。

| 方法与路径 | 参数 | 成功返回 | 失败 |
|---|---|---|---|
| `GET /api/projects` | — | 项目数组；单个项目清单损坏时该项带 `broken: true` 且名称追加「（清单损坏）」，不影响其余项目 | — |
| `POST /api/projects` | JSON：`{ name? }` | 201 + 新项目（uuid id） | 400 |
| `GET /api/projects/[id]` | — | 项目全量（含 items） | 400 非法 id / 404 不存在 |
| `PATCH /api/projects/[id]` | JSON：`{ name?, status? }`，status ∈ active/draft/archived | 更新后的项目 | 400 / 404 |
| `DELETE /api/projects/[id]` | — | `{ ok: true }`；默认项目受保护 | 403 删默认项目 / 404 不存在 |
| `GET /api/projects/[id]/items` | — | 条目数组（order 紧凑） | 400 / 404 |
| `POST /api/projects/[id]/items/upload` | FormData：`file`（视频 ≤200MB / HTML ≤10MB / 图片 ≤20MB / zip ≤50MB，kind 服务端判定）、`order?`（插入位置，缺省追加）、`title?` | 201 + `{ item, items }`；`slotCount` 随条目数上调 | 400 类型/大小/缺参/包校验失败/**条目数已达 SLOT_MAX** / 404 |
| `PATCH /api/projects/[id]/items/[itemId]` | JSON：`{ title?, aspectRatio?(枚举或 null), order?, eval? }`（eval 语义同 v1：undefined 不改 / null 清 / 对象合并） | `{ item, items }` | 400/404 |
| `DELETE /api/projects/[id]/items/[itemId]` | — | `{ items }`（其余条目紧凑重排，文件同步删除） | 404 |
| `PATCH /api/projects/[id]/layout` | JSON：`{ mode: 'auto' }` 或 `{ rows, cols }`（容量 ≥ max(slotCount, 条目数)） | 更新后的项目 | 400 / 404 |
| `PATCH /api/projects/[id]/settings` | JSON：`{ aspectRatio?, customRatio?(null 清除，宽高需为 0-10000 的有限正数), showTitles?, showInfo?, loop?, muted?, playbackRate?(0.5/1/1.25/1.5/2), letterboxFill?(base/blur) }` | 更新后的项目 | 400 / 404 |
| `GET /api/projects/[id]/edit` | — | `{ config, missing, hasSavedConfig, videos }`；`videos` 含服务端 ffprobe 时长（单文件 20s 超时，并发 4），旧项目自动按视频初始化配置但不写回 | 400 / 404 |
| `PATCH /api/projects/[id]/edit` | JSON：完整 `EditConfig` | 归一化后的配置；非法文件名/尺寸/帧率/编码明确 400；失效视频引用被过滤 | 400 / 404 |
| `GET /api/projects/[id]/edit/export` | — | 本项目导出任务数组 | 400 / 404 |
| `POST /api/projects/[id]/edit/export` | JSON：`{ config }` | 202 + 任务；单项目已有进行中任务 409，队列满 429，4K/60fps/H.265 400 | 400 / 404 / 409 / 429 |
| `GET /api/projects/[id]/edit/export/[jobId]` | — | 任务状态/进度/大小/时长/错误 | 404 |
| `DELETE /api/projects/[id]/edit/export/[jobId]` | — | 取消等待/处理中任务 | 404 |
| `GET /api/projects/[id]/edit/export/[jobId]/download` | — | MP4 流（`Content-Disposition` UTF-8 文件名） | 404 / 409（未完成） |

## 8. 数据持久化与备份

- 全部状态在 `data/`（可用 `OMNI_DATA_DIR` 改路径）：
  - `data/projects/<id>/manifest.json` + `data/projects/<id>/files/**` 是唯一数据源
  - `data/projects/.import-*` / `.backup-*` 是导入/导出暂存目录，过期自动清理
  - `data/manifest.v1.bak.json`、`data/uploads.v1.bak/` 是 v1 迁移备份，确认后可删
- `data/` 已在 `.gitignore` 中，**永远不要提交用户内容到 git**
- **备份粒度**：单项目导出（`GET /api/projects/[id]/export`）用于迁移/分享；整实例备份（`GET /api/backup`）用于灾备；`data/` 目录冷备用于整机迁移。恢复统一走「只新增」的导入，**不存在覆盖式恢复**，所以恢复后要手动删旧项目
- **一致性**：清单写入是 临时文件 → fsync → rename → 目录 fsync；读取只对 `ENOENT` 兜底，损坏清单会报错并保留原文件（见 4.2）
- **单实例约束**：进程内项目锁只在单进程内有效；不要把同一个 `data/` 挂给多个容器/进程。需要多实例时先替换存储层，而不是加副本
- **旧数据迁移**：本次评测字段是可选新增，旧清单无需迁移；备份格式从无到 v1，旧数据可直接导出为 v1，导入时按当前 schema 校验
- 重置演示数据：`DELETE /api/videos?all=1` 后重新上传即可（数量与矩阵会保留）

## 9. 测试

### 9.1 现行主套件（CI 覆盖）

```bash
# 构建并启动一个隔离实例（示例）
OMNI_DATA_DIR=/tmp/omni-test npm run build
OMNI_DATA_DIR=/tmp/omni-test PORT=3100 node .next/standalone/server.js

# 回归（67 项）：CRUD/上传/Range/排序/布局/设置/评测字段/项目导出导入
node scripts/api-regression-test.mjs http://127.0.0.1:3100

# 备份与数据一致性（41 项）：导出→导入还原、路径穿越拒绝、非法 zip、清单损坏保护、实例备份/恢复
OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://127.0.0.1:3100

# 访问控制（46 项）：未登录 401/3xx、Cookie 属性、错误密码、跨站 Origin、限流（伪造 XFF / 代理层数）、
# 登出、文件/资源包令牌与只读边界、Referrer-Policy
OMNI_ACCESS_PASSWORD=test-pass-12345 OMNI_TRUST_PROXY=1 OMNI_DATA_DIR=/tmp/omni-auth PORT=3101 node .next/standalone/server.js
node scripts/api-auth-test.mjs http://127.0.0.1:3101 test-pass-12345 --trust-proxy=1

# 会话与内容令牌轮换（17 项）：只改密码 / 密码+Secret / 只改 Secret 三种组合（自起停实例）
node scripts/api-session-rotation-test.mjs

# 本地/CI UI 冒烟（97 项：设置弹窗 + 矩阵/逐个视频/动效菜单与速度滑块 + 评测汇总 + 大屏画框 + 移动端；
# CI 用 Chrome headless；第三个参数传密码可测鉴权实例）
node scripts/ui-smoke-test.mjs http://127.0.0.1:3100

# 纯函数单测：评测统计口径（36 项）+ 限流 IP 解析（18 项），bun 直跑 .ts
bun scripts/eval-stats-test.mjs
bun scripts/client-ip-test.mjs
```

CI 五个 job：`quality`（typecheck + lint + build）、`regression`（隔离数据目录跑回归 + 备份）、`security`（带密码启动 standalone 跑鉴权）、`docker`（校验 compose + 构建镜像）、`ui`（Chrome headless 跑 CDP UI 冒烟）。

### 9.2 历史套件（仍可用，需额外依赖）

```bash
# 1) 生成测试视频（需 ffmpeg）
mkdir -p scripts/test-videos
ffmpeg -y -f lavfi -i testsrc2=size=640x360:rate=24:duration=3 -pix_fmt yuv420p scripts/test-videos/v01.mp4

# 2) v1/v2 对抗测试（需 curl + jq + python3；缺 jq 会直接失败）
bash scripts/api-adversarial-test.sh   # v1 兼容层 160 项（含 §20 图片/§21 zip 包专项）
bash scripts/api-v2-smoke-test.sh      # v2 API 38 项

# 3) 静态体检
bun run typecheck && bun run lint
bun run test:icons                     # 模型图标识别 + 文件名只取模型名（153 项，零依赖）
bun run scripts/find-dead-code.mjs     # import 图可达性，列出死代码

# 4) 浏览器端到端（需 agent-browser；自带临时 dev server，跑完自动收尾）
bash scripts/e2e-above-bar.sh          # above 标题带 31 项
bash scripts/e2e-focus-fill.sh         # 专注模式全面适配 78 项
```

测试覆盖（现行 + 历史）：v1 清单结构、布局非法参数、标题非法与截断、上传对抗、替换删旧文件、3 路并发一致性、缩减删文件、Range 206/416、路径穿越防护、清空无残留、排序专项；图片专项（kind 判别 / SVG MIME / 超大与非法类型拒收 / 响应头 / 替换清理）；zip 包专项（bundle 标志 / 缺入口 / zip-slip / 白名单 / 深层资产 / 包目录清理）；v2 项目 CRUD、多类型上传、HTML 安全响应头、条目排序与紧凑重排、布局、设置逐字段校验、默认项目删除保护。

新增覆盖：评测字段（合法/非法/清除/旧项目兼容）、v1 与 v2 的 eval 写入、项目导出→导入的 id/文件名重映射与内容还原、路径穿越与重复路径拒绝、超大条目与条目数限额、损坏清单不被覆盖且列表标记 `broken`、临时文件清理、鉴权 401/403/429、Cookie 属性、跨站写请求、登出、UI 评测弹窗与移动端无横向溢出。

> 注意：历史脚本是**二元判定**，不覆盖 2026-09 的若干修复项（包内 `.svg` 沙箱头、迁移不被 v2 写路径绕过、不存在项目 404、zip 越限内存上界、v2 条目上限联动、v1 保留视图外条目）。这些行为现由主回归/备份/鉴权套件部分覆盖，改动相关代码时仍需针对性回归。

## 10. 注意事项与已知限制

1. **访问控制是单用户密码，不是多租户**：设置 `OMNI_ACCESS_PASSWORD` 后页面与业务 API 都要求登录（服务端校验），但登录后拥有全部数据权限；没有用户、角色、按项目 ACL。公网部署必须设密码，并建议在前面再加 HTTPS 与 IP 白名单/限速。`public/robots.txt` 默认 `Disallow: /`
2. **内容直链需要凭证**：`/api/files/*` 与 `/api/bundles/*` 在启用密码后要求会话 Cookie 或内容令牌（HTML 沙箱 iframe 子资源不带 Cookie、视频 Range 也走这里）。带令牌的 URL 本身就是只读凭证，不要公开分享；文件名可枚举性依赖 UUID，不是权限系统
3. **登出是无状态清 Cookie**：已复制的 Cookie / 内容 URL 在有效期内仍有效；怀疑泄露请改密码或改 `OMNI_SESSION_SECRET`（两者都会轮换签名密钥，让全部会话与令牌立即失效）
4. **互斥锁仅单进程有效**：`withProjectLock` 是进程内 Promise 队列。多实例/多机部署会破坏一致性，需改为文件锁、Redis 锁或数据库；**本项目明确只支持单实例**
5. **浏览器自动播放策略**：非静音的自动播放会被拦截，因此默认静音；起播动作都在用户点击之后发生
6. **上限一览**：`MAX_FILE_SIZE`(视频 200MB)、`MAX_IMAGE_SIZE`(20MB)、`MAX_BUNDLE_SIZE`(zip 50MB)、`MAX_BUNDLE_UNCOMPRESSED`(解压后 120MB)、`MAX_BUNDLE_FILES`(300)、`SLOT_MAX`(12) 均定义在 `src/lib/types.ts`，调整后前后端自动生效；更多位数在大屏下才有意义，移动端建议 ≤ 8。
   `SLOT_MAX` 同时是**条目数上限**：v1 的"内容位"与 v2 的"条目"是同一个 12 的约束，两端点行为必须一致
7. **评测上限**：`EVAL_TEXT_MAX`(2000 字)、`EVAL_TAGS_MAX`(8)、`EVAL_TAG_MAX`(24)、模型/版本 100 字；无评分的内容不显示星标数字，旧项目不受影响
8. **导入上限**：`MAX_IMPORT_FILES`(20000)、`MAX_IMPORT_ENTRY`(512MB)、总量 2×`OMNI_IMPORT_MAX_BYTES`(默认 8GB)；单文件仍受 200MB 限制
9. **上传未做秒传/断点续传**：FormData 整包上传，超大视频受服务器 body 限制约束（Next 默认无限制，反代可能有限制，如 nginx `client_max_body_size`）
10. **标题 100 字**：前后端双重限制，超出截断
11. **zip 包约束**：须含根级 `index.html`；资产扩展名白名单（web 常用格式，见 `BUNDLE_ASSET_EXTS`）；解压后总量 ≤120MB、文件数 ≤300；路径段不得为 `..`、绝对路径、盘符或 Windows 保留设备名（CON/PRN/AUX/NUL/COM1-9/LPT1-9）；页面内引用请用相对路径（绝对路径 `/x` 会落到主站而非包内）
12. **zip 采用流式解压**：边解压边累计，越限立即中止，内存占用上界就是 120MB 限额本身。**不要改回 `unzipSync` 一次性解压再校验** —— 那样 300KB 的 zip 炸弹就能让进程 RSS 暴涨数百 MB，而上限允许的 50MB 包理论上可申请数十 GB
13. **`components/ui/` 只保留实际用到的组件**：其余 43 个 shadcn 组件已作为死代码删除（约 4.9k 行）。需要新的直接 `npx shadcn@latest add <组件名>`（`components.json` 已配好；其 `tailwind.config` 为空是 Tailwind v4 的正常形态）。用 `bun run scripts/find-dead-code.mjs` 可随时复检可达性
14. **测试资产不入库**：`scripts/test-videos/`、`scripts/shots/` 已 gitignore，需要时按第 9 节自行生成

## 11. 给 AI 编码助手的快速上下文

改代码前请遵守以下不变量，违反任何一条都会引入真实 bug（均为历史教训）：

- 改清单的 API 临界区**必须**包 `withManifestLock` / `withProjectLock`（见 4.2）
- 上传的 `slot` 校验保持严格字符串正则，勿用裸 `Number()`
- 删除/替换/缩减时**必须**同步删磁盘文件，且顺序恒为**先写清单、后删文件**
- 新增业务路由**必须**先过 `resolveProjectParam` / `resolveProjectId(id, req)`：它们同时负责鉴权与 400/404 语义；不要绕过它们直接 `readProject(id)`（清单缺失时会返回"空白默认项目"，写下去就是凭空造项目 + 迁移判据被占）
- 新增需要保护的端点时，用 `requireAuth(req)`；公开端点只允许 `/api`、`/api/auth/*`、`/api/files/*`、`/api/bundles/*`
- 清单损坏必须抛 `ManifestCorruptError`，**禁止** catch 后返回空项目；临时文件/暂存目录要能被 `cleanupStaleFiles()` 清掉
- 导入/导出改动必须保持「只新增、不覆盖」与「id/文件名全量重映射」；ZIP 路径逐条 `sanitizeZipEntryPath`
- 评测字段只走 `src/lib/eval.ts`；`eval` 写入三态（undefined 不改 / null 清 / 对象合并）不要在各路由重复实现
- 新增"减少内容"语义的 v1 写路径时，显式传 `{ allowTruncate: true }`；默认行为是**保留**视图外的条目
- `slots.length === count`、`rows*cols >= count`、`slotCount >= items.length` 由服务端维护，前端不要自行裁剪数组
- `layout`/`video` 的服务端校验逻辑在 `video-store.ts: isValidLayout / validateUploadFile`，客户端镜像逻辑在 `types.ts: isVideoFile`
- 比例取值只用 `types.ts` 的 `ASPECT_RATIOS` / `PLAYBACK_RATES` / `parseCustomRatio`，不要在路由里各写一份
- `.html` 与 `.svg` 的沙箱响应头**两条路由都要**（`files` 与 `bundles`），漏一条就是存储型 XSS
- zip 解包保持流式 + 双重限额（声明值预检 + 实际累计），勿改回 `unzipSync`
- toast 一律按通道带固定 `id`（layout/import/slot/clear/play），防止快速操作时叠加
- 视频默认 `object-contain`，只有用户显式选择「铺满裁切」时才 `object-cover`；逐个专注播放器使用同一项目画框比例，按填充设置显示，模型标识固定在画框左上角（含黑边/模糊区，白底黑字），控制条固定画框下方，切换视频/窗口缩放不改变控制条相对位置；底部动效菜单可选横向滑入 / 纵向滑入 / 缩放 / 淡入 / 关闭，速度按钮的滑块可调 0.5×–2×（默认 0.75×）。
- 样式：不要移除 `globals.css` 里 `html` 的滚动条常驻规则和导航栏定宽规则（防抖动）
- 改完跑五件套：`bun run typecheck` + `bun run lint` + `bun run build` + `node scripts/api-regression-test.mjs <url>` + `node scripts/api-backup-test.mjs <url>`；动了鉴权再加 `node scripts/api-auth-test.mjs <url> <password>`

## 12. 许可证

本项目以 [MIT License](./LICENSE) 开源发布。在不违反许可条款的前提下，任何人可自由使用、修改与分发本项目的代码；项目本身不提供任何担保，部署后的内容管理与访问控制由使用者自行承担。第三方依赖（Next.js、React、Tailwind CSS 等）各自遵循其原始许可证，本项目的 MIT 许可证不改变它们的授权条款。
