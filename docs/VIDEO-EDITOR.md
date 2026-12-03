# 视频剪辑工作台（Video Editor）

> 目标：直接使用 OmniCompare 项目里的原始视频，合成一条带四宫格片头、单模型展示、转场、模型信息和片段进度条的对比视频，不再用 OBS 录屏。本文说明用法、数据模型、FFmpeg 架构、安全边界、测试与已知限制。

## 1. 入口与基本操作

1. 打开一个含视频的项目，进入**专注模式**。
2. 点右下角的剪刀按钮（`aria-label="打开视频剪辑工作台"`）。
3. 左侧是成片预览 + 简化时间轴，右侧是片段/片头/文字/转场/导出设置；窄屏（<1024px）剪辑面板会覆盖预览，仍可滚动操作。
4. 调整后点「导出完整视频」。任务在服务端执行，右侧显示等待/处理中/进度/完成/失败/取消；完成后可直接下载 MP4。
5. 关闭工作台回到原来的逐个视频/矩阵播放；打开时矩阵视频会暂停并记录状态，关闭后恢复，不会把剪辑预览的播放位置写回原播放器。

配置自动保存（650ms 防抖），关闭前也会再保存一次。配置保存在项目 `manifest.json` 的 `edit` 字段，不是浏览器 localStorage。

## 2. 片段

- 打开时读取项目内全部视频条目，按项目顺序生成片段；**已保存配置的片段顺序优先**，后来新上传的视频会自动追加到末尾。
- 每个片段保存：文件名（稳定锚点）、模型名、版本、成本、耗时、评分、备注、Prompt、入点、出点、启用状态、与前一段的转场和时长、文字开关/样式覆盖。
- 入点/出点单位为秒；`end <= start` 表示到片尾。服务端 ffprobe 后会再次 clamp 到真实时长。
- 添加/删除/上移/下移/启用停用/设置入出点/单段预览；总时长由时间轴统一计算。
- 不复制视频文件，只引用 `data/projects/<id>/files/<uuid>.<ext>`。视频从项目删除时，条目删除接口会同步清理 `edit` 中的引用；旧版遗留的死链在 GET 时返回 `missing` 并过滤；PATCH 保存时也会过滤；导出只允许清单中登记且文件存在的视频。

## 3. 片头

- 默认开启，2 秒，16:9；取前四个参与片段的**入点首帧**拼成 2×2。
- 每格 `scale + pad` 到 960×540，不拉伸；红色 6px 边框；左上角模型名；底部可显示主题/Prompt。
- 可调时长（0.5–10s）、边框颜色/粗细、主题与模型名开关，也可整体关闭。
- 片头是独立生成的一段视频（`intro.mp4`），再与正片拼接；静态首帧，不做四路动态解码。未来若做动态片头，必须单独控制解码路数和释放。

## 4. 单视频展示与进度

- 正式片段每个都铺满 1920×1080 画布：`scale=1920:1080:force_original_aspect_ratio=decrease` + `pad`，保持原始比例，多余区域填 `#0b0b0b`。
- 进度指示器默认显示在画面底部；按**最终时间轴**（含片头/转场重叠）计算，不是当前 `<video>` 的 `currentTime`。当前段按时间增长，已结束段收成一个小点，未开始段为空。
- 可关闭进度条；它绘制在画面底部 42px 处，避免遮住主体。

## 5. 转场

支持：

| 值 | 导出实现 |
|---|---|
| `none` | 组内 concat，直接切换，不做 40ms 假淡入 |
| `fade` | FFmpeg `xfade=transition=fade` |
| `zoom` | `xfade=transition=zoomin` |
| `slide` | `xfade=transition=slideleft` |

- 全局默认转场/时长（0–2s，默认 0.5s），单片段可覆盖；也可全部设为 `none`。
- 转场时长会被限制为相邻两段较短者的一半，避免 xfade 的 offset 越界。
- 音频同步使用 `acrossfade`；无音轨片段用 `anullsrc` 补静音，保证 concat/xfade 的流数量一致。
- 时间轴：`start = cursor - transitionDuration`，后一段与前一端重叠；总时长 = 各段时长之和 − 各转场时长。预览与导出共用 `timeline.ts` 的公式。

## 6. 文字与模型信息

- 默认从项目评测数据（`ItemEval`：model/modelVersion/costUSD/durationMs/rating/notes/prompt）取模型信息，不需要重复填写；缺失时可在剪辑台补。
- 每个片段可开关模型名、版本、成本、耗时、评分、备注；备注优先用剪辑台填写的 `text.note`，否则用评测备注。
- 文字样式：字体族（sans/serif/mono）、字号 16–160、字重、颜色、背景色/透明度、六种位置、描边、阴影、显示/隐藏。
- 全局样式 + 单片段 `text.style` 局部覆盖；全局改动会同步到没有覆盖该字段的片段。
- 导出使用 FFmpeg `drawtext` + `textfile` + `expansion=none`，文字真正烧进成片，不是浏览器叠加层。字体按 `fontFamily` 选择 `font-sans.ttf` / `font-serif.ttf` / `font-mono.ttf`，缺字体时回落到可用字体并通过 `OMNI_EDIT_FONT` 覆盖。

## 7. 预览

- 左侧预览是 DOM/CSS 近似：只挂载当前片段，转场期间最多挂载前后两段；片头只挂四路静态首帧；不会为了预览让所有视频持续解码。
- 时间码由最终时间轴驱动，片段内通过 `<video>.currentTime` 同步；转场用 CSS 透明度/位移/缩放近似。
- **预览不等同于最终导出**：字体度量、换行、xfade 曲线、编码后的颜色可能与 FFmpeg 有差异。导出文件为准。

## 8. FFmpeg 合成架构

### 8.1 为什么选服务端 FFmpeg

- 项目本身有 Node.js standalone 服务端，Docker 运行镜像可以直接安装 ffmpeg；不需要用户装软件，也不需要浏览器下载几十 MB 的 FFmpeg.wasm。
- 浏览器端处理大视频会占用大量内存、受标签页生命周期影响，且无法可靠读取项目文件系统；服务端可直接读原始文件。
- 单实例单并发队列足够当前单用户工作台，不引入 Redis/数据库/复杂队列。部署约束与现有存储层一致：单实例。

### 8.2 合成流程

1. `preparePlan`：读取项目清单 → 只允许清单登记的安全文件名 → ffprobe 每段（时长/宽高/帧率/音轨）→ 用 `buildTimeline` 生成最终时间轴。
2. `buildIntro`：抽取最多 4 个片段入点首帧 → 每格 scale/pad 到 960×540 → 红框 + 模型名 → hstack/vstack → 主题文字 → 生成带静音音轨的 `intro.mp4`。
3. `buildFinalFilter`：
   - 每段 `scale + pad + setsar=1 + fps=30 + format=yuv420p + trim + setpts + settb=1/30`；
   - 文字层 `drawtext`；
   - 音频 `aresample/aformat/asetpts/apad/atrim`，无音轨补 `anullsrc`；
   - 按「无转场组」concat，组间 `xfade` + `acrossfade`；
   - 底部 `drawbox` 按最终时间轴画进度。
4. 输出：`libx264 -preset medium -crf 18 -pix_fmt yuv420p -r 30 -threads ${OMNI_EDIT_THREADS:-2}`，音频 `aac 192k 48kHz stereo`，`-movflags +faststart`；静音时只映射视频，音频图用 `anullsink` 消费，避免“最后一个 acrossfade 未连接”。
5. 任务成功只保留 `out.mp4 + meta.json`；失败/取消删除任务目录；24 小时后清理已完成产物。

### 8.3 画质与无损边界

- **不承诺所有场景无损**。四宫格、文字、转场、统一分辨率/帧率都会重新编码；当前 UI 固定一次高质量 H.264 编码（CRF 18）。
- 只有输入完全同编码参数且无需任何合成时，才存在 Stream Copy 的可能；本版本没有提供「纯拼接无损」开关，避免用户误以为带片头/文字的成片是无损的。
- 分辨率保持 1920×1080 输出；原始 4K 输入会被缩到 1080p。需求中的 4K/60fps/H.265 属于后续阶段，当前请求会 400 明确报错。
- 音频默认保留并重编码为 AAC；可勾选静音。
- 原始视频只读，导出不会修改/覆盖原文件。

## 9. 任务、API 与清理

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/projects/[id]/edit` | 读取配置、视频元数据、服务端时长、missing、hasSavedConfig |
| PATCH | `/api/projects/[id]/edit` | 保存配置（归一化 + 过滤失效引用 + `updatedAt`） |
| GET | `/api/projects/[id]/edit/export` | 列出本项目任务 |
| POST | `/api/projects/[id]/edit/export` | 创建任务（202），校验 4K/60fps/H.265 等参数 |
| GET | `/api/projects/[id]/edit/export/[jobId]` | 查询状态/进度/大小/时长 |
| DELETE | `/api/projects/[id]/edit/export/[jobId]` | 取消等待中/处理中任务 |
| GET | `/api/projects/[id]/edit/export/[jobId]/download` | 流式下载，UTF-8 文件名 |

- 进程内队列：全局最多 1 个 ffmpeg 同时运行，最多 3 个等待；同一项目只允许一个进行中任务；30 分钟超时。
- 状态：`queued / processing / done / failed / cancelled`；进度 0–100，来自 ffmpeg `-progress pipe:1` 的 `out_time_us`。
- 成功产物在 `data/exports/<jobId>/out.mp4 + meta.json`，24 小时清理；服务重启时扫描 meta 恢复未过期的 done 任务，进行中的任务目录会被清理。
- 失败/取消从任务目录删除临时文件；用户关闭工作台不会删除服务端任务，任务继续跑，重新打开可看到最近任务。

## 10. 安全边界

- 不经过 shell：`spawn(FFMPEG, argsArray)`，所有参数都是归一化后的枚举/数字/受限文本，避免命令注入。
- 文件名必须是 `^[A-Za-z0-9_-]+\.[A-Za-z0-9]{1,8}$`，且必须出现在项目清单；解析后的绝对路径必须位于项目 `files/` 下，防路径穿越。
- 文本通过 `textfile` + `expansion=none` 传给 drawtext，避免把用户文本当 filter 语法；文本长度在归一化层截断。
- 输出目录由服务端生成 UUID，用户不能指定路径；下载按 jobId 查表，不接受任意文件路径。
- 上传侧继续沿用项目原有的 MIME + 扩展名双判、大小上限与文件名随机化；导出只读项目内已登记文件，不读取任意上传路径。
- CPU/内存/时长：单并发 + `OMNI_EDIT_THREADS` 限制线程 + 30 分钟超时；ffprobe 单文件 20 秒超时；容器建议再加 cgroup CPU/内存限制（compose 未硬编码，按部署环境设置）。磁盘不足时 ffmpeg 失败，任务返回错误并清理临时目录。
- **恶意媒体不是完全隔离**：上传侧只做 MIME/扩展名/大小校验，解码仍由 ffmpeg/ffprobe 完成；畸形媒体可能触发解码器漏洞或异常资源占用。对外部署必须放在容器/低权限进程内，并限制 CPU、内存和磁盘；不要直接以 root 运行。

## 11. 数据迁移与兼容

- `Project` 新增可选 `edit?: EditConfig`；旧项目没有该字段时行为完全不变，GET 会按现有视频初始化一份配置（不写回，直到用户修改）。
- `normalizeProject` 会保留并归一化 `edit`；单项目 ZIP / 整实例备份、导入恢复都会带上该字段。
- 已删除视频的引用：条目删除接口会同步清理；旧备份/旧清单里的死链在 GET 时返回 `missing` 并在配置中过滤，不会因为引用失效导致整个项目打不开。
- 旧备份没有 `edit` 时按无配置处理；需要时重新打开工作台自动生成。

## 12. 测试

```sh
# 纯逻辑：归一化/时间轴/转场/项目同步（31 项）
bun scripts/video-edit-unit-test.mjs

# FFmpeg 真合成：4 段不同分辨率/比例/帧率/音轨、片头、文字、三种转场、静音、取消、缺失文件（28 项）
OMNI_FFMPEG_PATH=/path/to/ffmpeg OMNI_FFPROBE_PATH=/path/to/ffprobe bun scripts/video-edit-export-test.mjs

# API 端到端：自动片段、PATCH、4K 拒绝、导出、轮询、下载、ffprobe、取消清理、删除原视频（32 项）
# 先启动测试实例（务必用临时数据目录）
OMNI_DATA_DIR=/tmp/omni-test bun run dev
OMNI_DATA_DIR=/tmp/omni-test bun scripts/video-edit-api-test.mjs http://localhost:3000

# 备份/恢复含剪辑配置（37 项）
OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://localhost:3000

# 浏览器 UI 冒烟（Edge/Chromium + 一个含 4 个视频的测试项目；16 项）
OMNI_EDIT_UI_PROJECT=test-edit bun scripts/video-editor-ui-test.mjs http://127.0.0.1:3210
```

测试不是只看 HTTP 200：导出测试会用 ffprobe 检查容器/编码/分辨率/帧率/音轨/时长，并对比原始文件哈希确认未被修改；API 测试会实际下载文件并再次 ffprobe。

## 13. 当前状态（必须如实区分）

### 已实现并验证

- 专注模式剪刀入口、剪辑工作台打开/关闭、矩阵播放暂停/恢复。
- 自动读取项目视频、片段顺序/增删/启停/入出点、总时长。
- 四宫格静态片头（首帧、红框、模型名、主题）。
- 单视频 16:9 展示、模型文字图层、进度指示器、无/淡入淡出/缩放/滑入转场。
- 服务端 FFmpeg 导出 MP4（H.264/1920×1080/30fps/AAC 或静音），文字/片头/转场真实烧录。
- 配置持久化、旧项目兼容、备份/恢复保留 edit。
- 导出任务状态/进度/取消/下载/失败清理；原视频只读。
- 本地生产构建、API 导出、ffprobe 媒体信息验证；Docker 镜像构建与容器内导出（见下）。

### 已实现但未充分验证

- 多用户/多任务并发争抢：当前只有单实例单并发队列，未做压力测试；容器 CPU/内存 cgroup 限制未在 compose 中固定。
- 服务重启后 done 任务恢复：代码已实现，测试覆盖有限。
- 字体族 serif/mono 在 Linux Noto 字体下的视觉效果：已跑通字库文件存在与 filter 分支，未做逐像素视觉验收。
- UI 在 Safari/Firefox 的布局：本项目整体未做跨浏览器矩阵，剪辑台同样只做了 Chromium 冒烟。

### 暂未实现（第三阶段及以后）

- 多轨道时间轴、背景音乐、音频淡入淡出、字幕、动态片头、片尾、更多画面布局。
- 4K/60fps/H.265/自定义码率；纯 Stream Copy 无损拼接开关。
- 分布式任务队列/多实例并发。

## 14. 已知限制

- 输出固定 1080p30，4K 素材会缩小；高帧率素材会降到 30fps。
- 预览与导出存在字体/转场差异，不能拿预览截图当最终验收。
- 任务队列在进程内，重启丢失进行中任务；成片 24 小时清理。
- Docker 镜像因 ffmpeg + Noto CJK 字体变大（本机构建实测约 1.29GB）；裸机部署需要自行安装 FFmpeg。
- 单用户工具：登录后拥有全部项目权限；剪辑配置不是多用户协作模型。
