# Video Editing Workbench (English)

> Goal: turn the original videos already stored in an OmniCompare project into one comparison video with a 2×2 intro, one-model-at-a-time presentation, transitions, model information, and a clip progress bar — without OBS screen capture.

For the full Chinese design notes, see [`VIDEO-EDITOR.md`](./VIDEO-EDITOR.md).

## Usage

1. Open a project containing videos and enter **Focus mode**.
2. Click the scissors button at the bottom-right (`aria-label="打开视频剪辑工作台"`).
3. The left side is the preview and a simplified timeline; the right side holds clip, intro, text, transition, and export settings. Below 1024px the panel covers the preview and scrolls, so the controls remain usable on a phone/tablet.
4. Click **Export full video**. The job runs on the server; the panel shows queued / processing / progress / done / failed / cancelled. Download the MP4 when done.
5. Closing the editor returns to the previous matrix or single-video playback. Opening pauses the matrix and records its state; closing restores it. The editor does not overwrite the existing player position.

Edits auto-save with a 650ms debounce and once more before closing. They are stored in the project manifest (`edit` field), not localStorage.

## What is included

- Clips read from the project's video items; saved order is preserved and newly uploaded videos are appended.
- Per-clip in/out points, enable/disable, add/remove, reorder, preview, and total duration.
- Static 2×2 intro from the first frame at each clip's in-point, 16:9, red border, model label, topic/prompt; duration/color/thickness configurable or disabled. Images are scaled and padded, never stretched.
- One full 16:9 clip at a time (not a shrunken matrix), with model text and a bottom progress indicator driven by the final timeline. The active segment grows, completed segments collapse to a small dot, and upcoming segments stay inactive.
- Transitions: none (hard cut), fade, zoom, slide; global default plus per-clip override; duration 0–2s (default 0.5s), capped at half of the shorter adjacent clip. Audio uses `acrossfade`; silent clips get `anullsrc`.
- Text layers: font family/size/weight/color/background opacity/position/stroke/shadow/visibility; global style plus per-clip override. Values default from the existing evaluation data (model, version, cost, latency, rating, notes).
- Export: server-side FFmpeg, MP4 / H.264 / 1920×1080 / 30fps / AAC or muted. The 2×2 intro, text, transitions, and progress bar are burned into the output.
- Export jobs: in-process single-concurrency queue, status/progress/cancel/download, 30-minute timeout, 24-hour retained outputs, cleanup of failed/cancelled work directories.
- Persistence: `Project.edit?: EditConfig`; old projects without it are unchanged. Project ZIP / instance backup and restore preserve it. Item deletion prunes the edit config; legacy stale references are reported as `missing` and filtered, and export only accepts files still registered in the project.

## Architecture summary

`src/lib/video-edit/` contains pure data and planning (`types`, `normalize`, `timeline`, `project`) and the server executor (`ffmpeg`, `jobs`). The API routes live under `src/app/api/projects/[id]/edit/**`; the UI is `src/components/video/wall/video-editor.tsx` + `video-edit-preview.tsx`, entered from `video-wall.tsx`.

FFmpeg is invoked with an argument array, never a shell. Every input must be a project-registered safe filename whose resolved path stays under `projects/<id>/files/`. User text goes through `textfile` + `expansion=none`, not into filter syntax. Output paths are server-generated UUIDs. Export runs one ffmpeg at a time with `OMNI_EDIT_THREADS` (default 2) and a 30-minute timeout; a container should add cgroup CPU/memory limits for its deployment.

Every clip is normalized to 1920×1080 / 30fps / yuv420p with scale + pad (aspect ratio preserved), then encoded once with `libx264 -crf 18 -preset medium`, AAC 192k, `+faststart`. This is **not** advertised as lossless: composition requires re-encoding. A pure stream-copy path is not exposed in this version.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/projects/[id]/edit` | Config, video metadata, server-probed durations, missing refs |
| PATCH | `/api/projects/[id]/edit` | Save normalized config |
| GET | `/api/projects/[id]/edit/export` | List jobs |
| POST | `/api/projects/[id]/edit/export` | Create job (202); 4K/60fps/H.265 return 400 |
| GET | `/api/projects/[id]/edit/export/[jobId]` | Job status/progress |
| DELETE | `/api/projects/[id]/edit/export/[jobId]` | Cancel queued/processing job |
| GET | `/api/projects/[id]/edit/export/[jobId]/download` | Stream the MP4 |

## Tests

```sh
bun scripts/video-edit-unit-test.mjs
OMNI_FFMPEG_PATH=/path/to/ffmpeg OMNI_FFPROBE_PATH=/path/to/ffprobe bun scripts/video-edit-export-test.mjs
OMNI_DATA_DIR=/tmp/omni-test bun scripts/video-edit-api-test.mjs http://localhost:3000
OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://localhost:3000
```

The export test generates real media with four different resolutions/frame rates/audio combinations, builds the intro/text/transitions, runs ffprobe on the output, checks original-file hashes, and covers mute and cancellation. The API test uploads videos, patches config, exports, downloads, probes the file, cancels a long job, and verifies missing-reference behavior.

## Status and limitations

**Implemented and verified locally**: editor entry/open/close, matrix pause/resume, clips and in/out points, static intro, single-video text/progress, fade/zoom/slide, server export with burned-in text, config persistence, backup round-trip, export job lifecycle and cleanup, Docker image build plus in-container export (see the final delivery report for the exact run).

**Implemented, less thoroughly verified**: restart recovery of completed jobs, serif/mono fonts on Linux Noto, multi-job contention, Safari/Firefox layout.

**Not implemented**: multi-track timeline, BGM, audio fades, subtitles, dynamic intro/outro, more layouts, 4K/60fps/H.265/custom bitrate, lossless stream-copy mode, distributed queue.

**Limits**: output is fixed at 1080p30; higher-resolution/higher-frame-rate sources are scaled down; preview is DOM/CSS approximation and differs slightly from FFmpeg output; jobs are in-process and lost on restart; outputs are cleaned after 24 hours; the Docker image is larger because it includes ffmpeg and Noto CJK fonts (about 1.29GB in the local build). Uploaded media is decoded by ffmpeg/ffprobe without a sandbox; deploy in a container or low-privilege process with CPU/memory/disk limits, not as root.
