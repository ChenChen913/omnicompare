# 录制画质基线（真实 Chrome 标签页捕获）

2026-12-03，本机 Windows + Chrome 158。目的：把「录制清晰度」从主观描述变成可复现的数字，并验证高 DPI 屏幕下的真实输出。

## 1. 结论

1. **默认 1080p 窗口下，成片是 1366×768，不是 1920×1080**：舞台本身只有 1366×768 CSS/物理像素，编码不会放大细节。要 1080p 成片，内容区必须真的达到 1920×1080。
2. **高 DPI 是真实缺陷，已修复**：Windows 150% 缩放下，Chrome 默认只给 CSS 像素捕获面（1350×616），成片仅 **812×456**。按 `CSS × devicePixelRatio` 请求后，捕获面变为 **2028×878**，成片 **1134×638**，面积约 **2.2×**；100% 缩放行为不变。
3. **H.264 实际码率普遍高于目标**：1080p60 目标 20Mbps，实测 28.23Mbps（1.41×）；4K60 目标 50Mbps，实测 81.23Mbps（1.62×）。目标码率只能当“下限/预算”，不能当实际文件大小。
4. **音画同步在真实标签页捕获下很好**：8 秒 1080p60 实测 **-1ms**；另一轮 1080p60 为 4ms。
5. **4K60 编码能跑，但有代价**：合成 4K60 实测平均 **54.97fps**（丢约 8%）、81.23Mbps、97.8MB/10s；10 分钟约 6GB 内存。

## 2. 方法

### 测试片

`scripts/recording-bench/source.mp4`：1920×1080@60、14s、19.3Mbps H.264 + AAC。

- `testsrc2` 高熵底 + 细网格，56px 标题、22px 小字（The quick brown fox…）用于看文字边缘；
- 运动橙色方块提供连续运动；
- **2s 与 10s 各有 4 帧全屏闪白**，同刻 1kHz 滴声，用于音画同步。

生成：`node scripts/recording-bench/make-source.mjs`（已存在则跳过；`BENCH_FONT` 可覆盖字体）。

### 捕获与录制路径

`bench.html` 复刻产品路径：`requestTabCapture()` → 隐藏 `<video>` 承接捕获流 → 按 `videoWidth/innerWidth`、`videoHeight/innerHeight` 算裁切 → 画到 canvas → `canvas.captureStream(60)` + 捕获音轨 → `MediaRecorder`。

驱动 `run.mjs` 起本地静态服务（支持 Range）、起 Chrome、CDP `Page.bringToFront`、自动选标签页，收片后用 ffprobe/ffmpeg 分析。

### 指标口径

| 指标 | 口径 |
|---|---|
| 分辨率 | ffprobe 视频流宽高 |
| 平均帧率 | `avg_frame_rate`（总帧数 / 时长） |
| 实际码率 | ffprobe 视频流 `bit_rate`（不含音频） |
| 音画偏移 | 闪白首帧 PTS 与 `silencedetect` 检测到的滴声起点之差 |
| 模糊度 | ffmpeg `blurdetect` 在第 4 秒单帧的 `blur mean`，越高越糊；同尺寸源片作对照 |
| canvas 绘制 | 页面 rAF 内实际 drawImage 次数 / 秒 |

## 3. 结果

### 真实标签页捕获

| 场景 | viewport / DPR | 捕获面 | 成片 | 平均 fps | 实际码率 | 目标 | 模糊度（录制/源） | 音画偏移 |
|---|---|---|---|---|---|---|---|---|
| 1920 窗口 @100% | 1904×929 / 1 | 1904×928 | **1366×768** | 58.22 | 28.23Mbps | 20 | 5.54 / 4.88 | -1ms |
| 1920 窗口 @100%（首轮） | 1904×929 / 1 | 1904×928 | 1366×768 | 57.99 | 30.46Mbps | 20 | 5.57 / 4.88 | 4ms |
| 1366 窗口 @150%（修复前） | 1350×617 / 1.5 | 1350×616 | **812×456** | 58.95 | 1.90Mbps | 20 | 5.20 / 4.65 | — |
| 1366 窗口 @150%（修复后） | 1352×585 / 1.5 | **2028×878** | **1134×638** | 57.18 | 25.27Mbps | 20 | 5.08 / 4.94 | — |
| 1920 窗口 + 强制 1.25 DPR（修复前） | 1906×732 / 1.25 | 1534×588 | 818×458 | 59.17 | 6.26Mbps | 20 | 4.89 / 4.64 | — |

音频均为 AAC 48kHz 单声道、192kbps 左右；8 秒 1080p60 成片 27.4MB。

### 4K60 合成编码（只测编码器，不代表 4K 屏幕捕获）

| 项目 | 结果 |
|---|---|
| 输出 | 3840×2160 H.264 |
| 平均帧率 | **54.97fps**（60 目标，丢约 8%） |
| 实际码率 | **81.23Mbps**（目标 50，1.62×） |
| 文件 | 97.8MB / 10s（10 分钟约 6GB） |
| 音频 | AAC 48kHz 双声道 |
| 音画偏移 | 264ms（canvas `captureStream` 合成路径，不代表真实屏幕捕获） |
| canvas 绘制 | 142.4fps |

## 4. 高 DPI 缺陷与修复

**现象**：1366 窗口、系统 150% 缩放时，`window.devicePixelRatio = 1.5`，但 `getDisplayMedia` 返回的捕获面只有 1350×616（CSS 像素）。舞台裁切后成片 812×456，码率只有 1.9Mbps，文字明显发虚。

**原因**：`requestTabCapture()` 只传了 `frameRate` 和 `cursor`，没有给 `width/height`；Chrome 在 `logicalSurface` 模式下按 CSS 像素给流。

**修复**：`src/lib/screen-recorder.ts` 新增纯函数 `captureTargetSize(cssWidth, cssHeight, dpr)`，按 `innerWidth/innerHeight × devicePixelRatio` 取整后作为 `ideal` 宽高；仍不写死，浏览器给不了时自动缩放。

**验证**：

- 150%：捕获 1350×616 → **2028×878**，成片 812×456 → **1134×638**；
- 100%：捕获仍 1904×928，成片仍 1366×768，无回归；
- 单测：`bun scripts/screen-recorder-test.mjs` 覆盖 DPR 1 / 1.25 / 1.5 / 2、非法 DPR、极小窗口，以及码率上下限与文件扩展名。

## 5. 边界（必须一起引用）

- **本机没有 4K 物理屏**：DISPLAY1 1536×864@125%，DISPLAY2 1920×1080@100%。`--window-size=3840,2160` 的高度会被屏幕限制到约 1007px，因此**无法在本机测真实 4K 屏幕捕获**；4K 数字来自 3840×2160 canvas 合成流，只验证编码器。
- 只测了 **Chrome 158 / Windows**；Safari、Firefox、macOS 未测。
- 为自动化，用 Chrome 参数自动选中标签页，**没有覆盖真实用户手势下的屏幕选择器**；真实用户多点一次“允许”不影响捕获参数，但未实测。
- 音画同步基于 2s/10s 闪白 + 1kHz 滴声，只测了首段；长录制漂移未测。
- `blurdetect` 是单帧启发式指标，只用于同尺寸对照，不等同于 PSNR/SSIM；没有做逐帧文字边缘检测。
- 窗口刚打开/capture 过早时，捕获面可能带 55px 浏览器 UI 并 crop-and-scale，导致裁切错位；等 2s 再捕获可恢复。产品有 3-2-1 倒计时，但“窗口刚 resize 就开录”的理论边缘情况未加保护。
- 4K60 的 ~55fps 是本机编码器结果，不同 GPU/CPU 会不同；81Mbps 也随画面复杂度浮动。

## 6. 复现

```bash
# 1. 测试片（已存在会跳过）
node scripts/recording-bench/make-source.mjs

# 2. 构建基准页
bun build scripts/recording-bench/bench.ts --outfile scripts/recording-bench/bench.js --target browser

# 3. 真实标签页：1920 窗口 @100%
node scripts/recording-bench/run.mjs --label 1080p60 --width 1920 --height 1080 --duration 8000

# 4. 高 DPI：1366 窗口 + 1.5 DPR
node scripts/recording-bench/run.mjs --label laptop-dpr15 --width 1366 --height 768 --dpr 1.5 --duration 6000

# 5. 4K60 编码器
node scripts/recording-bench/run.mjs --label synthetic4k --mode synthetic4k --duration 10000
```

结果写到 `scripts/recording-bench/out/<label>/analysis.json`，成片同目录 `recording.mp4`。`out/` 与 `bench.js`、`source.mp4` 是本地测量产物，不入库。

## 7. 后续建议

1. 把 `docs/RECORD-STAGE.md` 的“输出分辨率”按本报告更新（已更新）；产品 UI 的录制规格提示继续显示实际捕获宽高，不承诺 1080p。
2. 4K 屏用户：录制前提示“4K60 约 55fps、10 分钟约 6GB”，或提供 1080p 输出开关（本轮未做）。
3. 若要继续提升 1080p 成片分辨率，方向是**放大内容区**（隐藏浏览器 UI / 更大窗口 / 4K 屏），不是提高请求码率。
4. 真实用户手势、Safari/Firefox、长录制音画漂移，需要另找设备/环境补测。
