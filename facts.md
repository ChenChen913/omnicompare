# facts.md

> README 的唯一事实来源。A 部分由扫描生成（每条附来源与产生命令），B 部分取自仓库既有文档中作者的原话，未作改写。

## A. 可自动提取的事实

1. **项目类型**：Web 应用（③）+ 自托管服务（④）。依据：`package.json` 有 `next` 与 `scripts`，无 `bin`/`exports`/`main`；有 `Dockerfile` + `docker-compose.yml`。
2. **主语言 / 运行时 / 最低版本**：TypeScript 5 + React 19 + Next.js 16.1.3；Node ≥ 20.9.0。
   - 来源：`node -e "const p=require('./node_modules/next/package.json');console.log(p.version, JSON.stringify(p.engines))"` → `16.1.3 {"node":">=20.9.0"}`
   - `package.json` 原无 `engines`，本次据 Next.js 的实际约束补入 `"node": ">=20.9.0"`。
3. **包管理器**：Bun（仓库含 `bun.lock`，无其他锁文件）。
4. **安装命令**：`bun install`（逐字取自 README 既有内容与本机实跑；`bun install` 实测 787 包、33.6s、exit 0）。
5. **运行命令**（逐字取自 `package.json` scripts）：
   - `bun run dev` — 监听 3000，日志双写终端与 `dev.log`
   - `bun run build` — `next build` + `scripts/copy-standalone.mjs`
   - `bun run start` — 生产模式跑 standalone 产物
6. **检查命令**（逐字取自 `package.json` scripts）：`bun run lint`、`bun run typecheck`。
7. **测试命令**：
   - `node scripts/api-regression-test.mjs` — 零外部依赖，67 项断言（总数恒定，不随环境漂移）
   - `node scripts/api-backup-test.mjs` — 41 项，备份/恢复/清单损坏/路径穿越
   - `node scripts/api-auth-test.mjs` — 46 项，访问控制、内容令牌只读边界、转发头伪造与限流（需带密码实例，`--trust-proxy=N` 需与服务端一致）
   - `node scripts/api-session-rotation-test.mjs` — 17 项，改密码 / 改 Secret 后旧会话与内容令牌的失效矩阵（自起停 standalone 实例）
   - `bun scripts/eval-stats-test.mjs` — 36 项，评测汇总统计口径单元测试（Node 不能直接 import .ts，用 bun）
   - `bun scripts/client-ip-test.mjs` — 18 项，登录限流 IP 解析（伪造 XFF / 代理层数）
   - `node scripts/ui-smoke-test.mjs` — 97 项，Edge/Chrome CDP UI 冒烟（设置弹窗 + 矩阵/逐个视频 + 动效菜单与速度滑块 + 评测汇总统计 + 大屏画框 + 移动端；CI 用 headless Chrome）
   - `bash scripts/api-adversarial-test.sh`、`bash scripts/api-v2-smoke-test.sh` — 需 curl + jq + python3
8. **仓库规模**：
   - `node -e "..."`（统计 `src` 下 .ts/.tsx/.mjs）→ 文件数与行数以当前工作区为准（2026-12 新增鉴权/备份/评测模块后已增长）
   - `bun run scripts/find-dead-code.mjs` → 不可达 0 个
   - API 路由：`src/app/api` 下的 `route.ts` 数量与 `bun run build` 路由表以实际构建输出为准（新增 `/login`、`/api/auth/*`、`/api/backup*`、`/api/projects/import`、`/api/projects/[id]/export`）
9. **依赖数量**：`node -e "const p=require('./package.json');console.log(Object.keys(p.dependencies).length, Object.keys(p.devDependencies).length)"` → **18 / 8**
10. **目录结构**：见 README「项目结构」一节，与 `globals.css` / `PROJECT.md` §3 一致。
11. **主要依赖**（前 10）：
    | 包 | 用途 |
    |---|---|
    | `next` | 框架（App Router，前后端同进程） |
    | `react` / `react-dom` | UI 运行时 |
    | `@dnd-kit/*` | 卡片拖拽排序 |
    | `@radix-ui/react-dialog` / `-dropdown-menu` / `-popover` / `-alert-dialog` / `-slot` | 弹层与菜单（shadcn/ui 底座） |
    | `sonner` | toast |
    | `next-themes` | 暗/亮主题 |
    | `lucide-react` | 图标 |
    | `fflate` | zip 资源包解压（流式） |
    | `clsx` + `tailwind-merge` | 类名合并 |
    | `class-variance-authority` | 组件变体 |
12. **环境变量 / 配置项**（2026-12 起服务端读取 `OMNI_*`，其余来自运行脚本与容器配置）：
    | 变量 | 必填 | 默认值 | 说明 | 来源 |
    |---|---|---|---|---|
    | `OMNI_ACCESS_PASSWORD` | 否 | 空（关闭鉴权） | 访问密码；设置后页面与写接口要求登录 | `src/lib/auth.ts` |
    | `OMNI_SESSION_SECRET` | 否 | 空 | 额外会话签名材料；与访问密码同时入钥，任一变化即全部会话失效 | `src/lib/auth.ts` |
    | `OMNI_SESSION_DAYS` | 否 | `30` | 会话与内容令牌有效期（1–365 天） | `src/lib/auth.ts` |
    | `OMNI_TRUST_PROXY` | 否 | `0` | 可信反向代理层数；0 = 不采信 XFF，限流全局单桶 | `src/lib/client-ip.ts` |
    | `OMNI_DATA_DIR` | 否 | `<项目根>/data` | 数据目录 | `src/lib/project-store.ts` |
    | `OMNI_IMPORT_MAX_BYTES` | 否 | `4294967296`（4GB） | 备份导入总量上限 | `src/lib/backup.ts` |
    | `PORT` | 否 | `3000` | 生产监听端口 | `package.json` start 脚本；`Dockerfile` |
    | `NODE_ENV` | 否 | `production`（由 start 脚本注入） | 生产模式 | `package.json` start 脚本；`Dockerfile` |
    | `HOSTNAME` | 否 | `0.0.0.0`（容器内） | 监听地址 | `Dockerfile` |
    | `TZ` | 否 | `Asia/Shanghai`（容器内） | 时区 | `docker-compose.yml` |
    | `KEEP` | 否 | `14` | 备份保留份数 | `scripts/backup-data.sh` |
    | `DEST` | 否 | `<仓库>/backups` | 备份输出目录 | `scripts/backup-data.sh` |
13. **公开 API**：v1 视图端点（`/api/videos*`）、v2 端点（`/api/projects*`）、鉴权端点（`/api/auth/*`）、备份端点（`/api/backup*`、`/api/projects/[id]/export`、`/api/projects/import`）；完整表见 `PROJECT.md` §7。`/api/files/*` 与 `/api/bundles/*` 需要会话 Cookie 或只读内容令牌（`?ct=` / `/_c/<token>/`），不是完全公开端点。
14. **已有文档**：`PROJECT.md`（架构/API/二次开发约束）、`README_EN.md`（英文版）、`ROADMAP.md`、`docs/BLUEPRINT.md`、`docs/LESSONS-LEARNED.md`。
15. **许可证**：MIT，见 `LICENSE`；README 既有「许可证」一节亦声明 MIT。

## B. 需人工补充（取自仓库既有文档中作者原话）

- **一句话描述**：`package.json` 的 `description`（61 字符）：OmniCompare（灵动对比）：把多个 AI 模型产出的视频、图片与 HTML 页面放进同一矩阵并行对比的对比工作台。README 定位已补充「人工评测」。
- **为什么做这个项目**（来源：`docs/BLUEPRINT.md` §1、`PROJECT.md` §1）：
  「把多个 AI 模型 / AI 工具对同一 Prompt 生成的结果放进同一个页面矩阵中并行展示，用于视觉对比与评估。它不是视频网站，不是文件管理器，定位是 AI Benchmark / AI Output Comparison Tool。」
- **目标用户 / 前置知识**（来源：`README.md` 既有正文）：把同一 Prompt 喂给多个模型后，需要横向对比各自产出的视频与 HTML 页面的人；前置知识为会用命令行启动一个 Node 服务。
- **与同类方案的差异**（来源：`PROJECT.md` §1、§4、`README.md`）：
  - 视频、图片、HTML 页面（含 zip 页面包）放进**同一个矩阵**对比，不是单一媒体类型的播放器；
  - **服务端多项目持久化**，换设备打开不丢；
  - 存储只用**文件系统 + JSON 清单**，不引入数据库；
  - HTML 与 SVG 一律经 iframe `sandbox="allow-scripts"` + 服务端 CSP 沙箱双重隔离。
- **已知限制 / 明确不做的事**（来源：`PROJECT.md` §10、`README.md`）：
  - 访问控制是**单用户密码**（`OMNI_ACCESS_PASSWORD`，可选），不是多用户/多租户；公网部署仍建议叠加 HTTPS 与 IP 白名单；
  - `/api/files/*` 与 `/api/bundles/*` 需要会话 Cookie 或只读内容令牌；令牌会出现在媒体 URL 中，不要公开分享；
  - 进程内互斥锁**仅单进程有效**，项目明确只支持单实例；
  - 上传不支持秒传 / 断点续传；不支持通过 URL 导入（SSRF 风险）；
  - 非静音自动播放会被浏览器拦截，故默认静音。
- **演示素材**：README 顶部内嵌 GitHub 附件视频（`user-attachments` 链接，≤10MB，带声音）。原片由 `scripts/make-demo-media.mjs` 压成 `docs/demo.mp4` 后，在 GitHub 网页端（如草稿 issue 评论框）拖拽上传换取附件链接再替换进 README；Markdown 渲染器会删除 `<video>`/`<iframe>` 标签，附件视频是唯一内嵌播放途径，链接不受 git 版本控制。
- **目标读者画像**：拿到仓库要自己跑起来的使用者，以及要接着改代码的开发者。
- **期望读者读完能做什么**：用 `bun install && bun run dev` 在本地跑起服务、导入内容开始对比；知道公网部署前必须先加访问控制。

## 核对记录

- [x] 所有命令实际执行过（install / dev / build / start / typecheck / lint / 回归测试 / 死代码扫描）
- [x] 所有环境变量来源已标注（`src/` 内无 `process.env`，全部来自脚本与容器配置）
- [x] 目录结构与实际一致
- [x] 无臆造项
