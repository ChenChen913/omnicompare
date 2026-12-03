# OmniCompare (灵动对比)

**English** | [简体中文](./README.md)

OmniCompare: a comparison workspace that puts videos, images, and HTML pages produced by multiple AI models into one matrix for side-by-side review.

https://github.com/user-attachments/assets/493778a3-f190-48c1-88e6-edefe79b1bf2

> A 25-second screen recording — click to play (with background music).

Real output from a local run:

```text
$ bun run dev

▲ Next.js 16.1.3 (Turbopack)
- Local:         http://localhost:3000
✓ Starting...
✓ Ready in 665ms
```

## Table of contents

- [Why this project](#why-this-project)
- [Features](#features)
- [Getting started](#getting-started)
- [Usage](#usage)
- [Configuration](#configuration)
- [Deployment](#deployment)
- [Project structure](#project-structure)
- [Development](#development)
- [FAQ](#faq)
- [Known limitations](#known-limitations)
- [Contributing](#contributing)
- [License](#license)

## Why this project

After feeding the same prompt to several models, the outputs end up scattered across browser tabs, download folders,
and chat windows, and comparing them means switching windows. OmniCompare collects them into one page matrix: each
video, image, or HTML page takes one cell, so you can play, scroll, and compare them on a single screen.

It is not a video site and not a file manager. It is an AI output comparison and evaluation workbench: besides
side-by-side viewing, each result can carry its prompt, model, latency, cost, and a human rating, so you can answer
"which model is better, closer to the brief, and cheaper". The project evolved from an earlier "Video Wall":
server-side persistence, matrix layout, batch playback, and the upload pipeline were all inherited, and the product was
renamed once images and HTML pages joined videos.

## Features

- **Three content types in one matrix**: videos (MP4 / MOV / WebM and other common formats), images (PNG / JPG / GIF / WebP / SVG / BMP / AVIF), and HTML pages. HTML accepts either a single file (≤10MB) or a zip page bundle (≤50MB).
- **Adjustable matrix**: 1–12 content slots with any row × column combination; switch between automatic layout and an explicit matrix; slots expand automatically when you import more files than slots.
- **Multi-project**: projects are grouped as active / draft / archived and are fully isolated from each other. Switch from the top bar, or browse everything in the Library view.
- **Lightweight human evaluation**: each item can record prompt, model and version, generation time, latency, cost, a 1–5 star rating, pros/cons, notes, and tags; items without evaluation look exactly as before. The sidebar's "Evaluation summary" aggregates average rating / latency / cost per model, highlights the best result, exports CSV, and can reorder the matrix by rating.
- **Project export / import**: export one project as a ZIP (manifest plus every video, image, icon, BGM, and bundle asset) and import it on another instance. Import always regenerates project ids and file names and **only adds, never overwrites**. A whole-instance backup and additive restore are available too.
- **Optional access password**: set `OMNI_ACCESS_PASSWORD` and the page plus every write API require login (HttpOnly + SameSite=Lax session cookie, login rate limiting, same-origin checks); leave it unset and local use stays zero-friction.
- **Three import paths plus clipboard paste**: click an empty slot, drag files onto the page, multi-select import, or press Ctrl/Cmd+V with an image on the clipboard. Uploads show per-file percentage progress. When a slot has no title yet but the file name contains a recognizable model, only the model name is filled in (e.g. `Kimi-plane-engine.mp4` → `Kimi`); the rest of the file name never becomes the title.
- **Model icons matched from the title**: ships 17 vendor icons (DeepSeek, ChatGPT, Claude, Gemini, Qwen, Kimi, Doubao, Hunyuan, ERNIE, Xiaomi MiMo, Zhipu GLM, MiniMax, StepFun, iFlytek Spark, Mistral, Meta Llama, Grok). Type a model name into the title and the matching icon is filled in to its left; changing the title to another vendor swaps the icon. Chinese names, English names, model families, and community nicknames (e.g. "大肥鱼" for DeepSeek, "羊驼" for Llama) all match, and case, spaces, dashes, full-width characters, punctuation, and emoji are ignored. Icons you uploaded or removed by hand are never overwritten; the icon menu offers "Match from title" to re-run detection at any time.
- **Batch playback**: play-all / pause / loop / global mute / playback rate. Pure-HTML projects have no playback semantics, so the primary action becomes "Refresh all". In Focus mode, Space / F toggles one-key playback (videos and BGM rewind together and start in sync) ⇄ pause-all — no mouse on screen while recording. The "Play" menu also offers "Reset all (paused)" / "Reset all (playing)": videos rewind to 0, pages reload, BGM rewinds (R key = reset paused in Focus mode).
- **Background music**: one project-level BGM track, supporting MP3 / WAV / FLAC / M4A / AAC / OGG (≤50MB each). Upload it from the "Music" button in the top bar (a status dot appears once set; clicking again replaces it); volume and removal live in the Background music section of the "Play" panel, stored per project. Focus mode adds a one-click "loop from the start" button in the bottom-right corner: videos and the music rewind together, start in sync, and loop — built for screen recording.
- **Auto-fit viewport**: in matrix mode, when the wall grows taller than the viewport, it scales down proportionally until everything fits on screen (screenshots and recordings capture it all); always on in Focus mode. The one-by-one player uses the same project frame ratio as the matrix, fills the available viewport height and derives width from the ratio (no fixed width cap, so 2K/4K screens are no longer clamped at 1280px); every video keeps the same frame size, the current letterbox fill (black bars or blur) applies, the model badge is pinned to the frame's top-left (including the filled area, white background and black text), and playback controls stay fixed below the frame. It starts paused: click play or press Space; a motion menu in the control bar offers slide-in from the right, slide-in from below, zoom, fade and off, while a speed button opens a slider for 0.5×–2× (default 0.75×); it is not part of matrix measurement.
- **Recommended recording sizes**: keep all videos in one project at the same size when possible. For 16:9 landscape, prefer **1920×1080** (2560×1440 / 3840×2160 also work); for 21:9 use 2560×1080 or 3440×1440; for 9:16 portrait use 1080×1920, 4:5 use 1080×1350, and 1:1 use 1080×1080. Mixed ratios are padded with the current fill setting and never stretched.
- **Video editing workbench (new)**: open it with the scissors button at the bottom-right of Focus mode. It reads the project's original videos, orders clips by model, sets per-clip in/out points, builds a static 2×2 intro card, adds model name/version/cost/latency/rating/notes text layers and a clip progress indicator, and supports none / fade / zoom / slide transitions plus global or per-clip text styles. The final file is composed by **server-side FFmpeg** and exported as MP4 (H.264, 1920×1080, 30fps, AAC or muted) — no OBS screen capture. The edit config is stored with the project; old projects are initialized from their existing videos. See [`docs/VIDEO-EDITOR-EN.md`](./docs/VIDEO-EDITOR-EN.md).
- **Two Focus-mode layouts**: the default matrix keeps multiple results side by side; the bottom-right "Single" switch plays videos one at a time in current matrix order. It starts paused and can begin from a click on the picture / play button or the Space key, with auto-advance, previous / next, pause / resume, index and a continuous-play toggle. The queue is derived from the current matrix order and contains videos only; each file is played directly with no transcode or composition, and the last video stops on its end frame instead of looping. If playback is blocked, a "Click to play" prompt appears. Intended for recording each result large with an external screen recorder.
- **Persistent top-bar settings modals**: Layout, Playback, Title, Fill and Watermark share one centered modal at a time. Close it with the top-right X, a click on the surrounding overlay, or Esc. Toggling a switch or changing size, weight, color, speed or volume no longer closes it. On narrow screens the modal stays inside the viewport and its body scrolls.
- **Implicit controls**: video progress bars and play buttons are hidden by default and appear only while the pointer hovers over a card; during Focus-mode playback they never appear, keeping recordings clean.
- **Prompt & byline**: show a prompt box and a byline row (reviewer / @handle / #tags) below the matrix; click to edit, auto-save on blur, stored per project. Toggles live in the "Title" menu — bring them into frame while recording.
- **Anti-theft watermark**: every setting lives in the top-bar "Watermark" button — text, font size, font family, color depth (follow theme / white / black), opacity, bold, and drift speed (slow / normal / fast). The mask layer tracks the wall's actual bounds: with one video the watermark roams that single card, with many it roams the whole wall; the watermark glides above the videos in a screensaver-like loop to deter re-uploads. Stored per project.
- **Adaptive top bar**: the controls follow the content you imported; there is no mode to pick manually.
- **Studio / Focus modes, dark / light themes.**
- **Brand consistency**: the blue clapperboard icon in the top-left is also the browser-tab favicon (`/brand-icon.svg`); the Next.js "N" dev indicator is hidden in development for cleaner screenshots and recordings.
- **Sandboxed rendering**: HTML and SVG are doubly isolated by iframe `sandbox="allow-scripts"` plus server-side CSP headers.
- **Server-side persistence**: content and settings are stored per project on the server and survive device changes; video streaming supports HTTP Range requests.

## Getting started

Requirements: Node.js ≥ 20.9 (or Bun ≥ 1.1).

```sh
bun install
bun run dev
```

Open <http://localhost:3000> and drag videos, images, or HTML files onto the page. Authentication is off by default;
to try the login flow, start with `OMNI_ACCESS_PASSWORD=your-pass bun run dev`.

`bun run dev` does not open a browser. If you would rather not type the URL, use `bun run dev:open`: once the server actually accepts connections it opens <http://localhost:3000> in your default browser and prints a prominent access-address banner (also written to `dev.log`, so it is there even if the terminal fails to repaint).

If you do not want to install anything, [`standalone.html`](./standalone.html) at the repository root is a
zero-dependency single-file version: put it next to `video1.mp4` … `video6.mp4`, open it in a browser, and you get a
3 × 2 video matrix with synchronized start. It only plays videos, keeps titles in browser local storage, and does not
depend on the main application.

## Usage

1. **Create a project** from the project switcher in the top bar. The sidebar card's "Manage" entry renames it, changes its status, or deletes it (the default project cannot be deleted).
2. **Pick slots and matrix**: open "Layout" in the top bar, choose 1–12 slots, then pick rows × columns. Matrices marked "补" do not divide evenly and leave empty cells at the end.
3. **Import content**: click any empty slot, drag files onto the page, or use multi-select import. Files beyond the slot count expand the matrix automatically; dropping onto an occupied card never overwrites it — the file lands in the next free slot.
4. **Add titles**: each cell has a title box, typically the model name. It saves on blur, up to 100 characters. Writing a model name such as "DeepSeek V3.2", "Xiaomi MiMo-V2.6", or "Qwen" automatically fills the vendor icon to the left of the title (visible with the "above" title position); icons you uploaded or removed manually are left untouched.
5. **Compare playback**: with videos present, "Play all" rewinds every video and starts them together. Loop, mute, speed, and background music live in the "Play" menu in the top bar; title and info visibility live in the "Title" menu — all stored on the server. To add music, click the "Music" button in the top bar and pick a file (≤50MB); adjust the volume under "Play → Background music". In Focus mode, Space or F toggles play/pause (videos and BGM in sync); combined with implicit controls you can record entirely from the keyboard. Use "Reset all (paused)" / "Reset all (playing)" in the "Play" menu to reset the stage, and show the prompt box and byline below the matrix as needed (toggles in the "Title" menu). For an anti-theft watermark, click the "Watermark" button in the top bar; text, drift speed, and color depth are all in the same panel.
6. **Reorder**: drag the number badge in a card's top-left corner.
7. **Per-card ratio**: the ratio button on the info row overrides the global ratio for that card; "Follow" restores it.
8. **Remove**: the trash icon on a card removes one item; the trash icon in the top bar clears everything (with confirmation, irreversible).
9. **Record an evaluation**: click the star button on a card's info row to fill in prompt / model / rating / pros and cons. The sidebar's "Evaluation summary" shows averages and the best result, and can export CSV or reorder by rating.
10. **Back up and migrate**: "Manage → Export project ZIP" in the sidebar exports one project; the Library toolbar can download a whole-instance backup and import one (import only adds, never overwrites).

zip page bundle requirements: a root-level `index.html` is required, assets must be referenced with relative paths
(an absolute `/x` resolves against the site rather than the bundle), asset extensions go through an allowlist, and the
bundle must stay within 120MB uncompressed and 300 files.

## Configuration

The server reads the following environment variables (all optional; without them behavior is unchanged):

| Variable | Required | Default | Description |
|---|---|---|---|
| `OMNI_ACCESS_PASSWORD` | No | empty (auth off) | Access password. When set, the page and all write APIs require login. Always set it on a public deployment |
| `OMNI_SESSION_SECRET` | No | empty | Extra session signing material. The key is H(password + this value), so **changing either one immediately invalidates every old session and content token** |
| `OMNI_SESSION_DAYS` | No | `30` | Session and content-token lifetime in days (1–365) |
| `OMNI_TRUST_PROXY` | No | `0` (forwarded headers ignored) | Number of trusted reverse-proxy hops: `1` for Nginx/Caddy, `2` for Cloudflare + Nginx. Login rate limiting is per real IP only when this is set |
| `OMNI_DATA_DIR` | No | `<repo>/data` | Data directory; `/app/data` in Docker |
| `OMNI_FFMPEG_PATH` | No | `ffmpeg` on PATH | FFmpeg executable used by the video editor; bundled in the Docker image |
| `OMNI_FFPROBE_PATH` | No | `ffprobe` on PATH | Reads duration/resolution/audio; bundled in the Docker image |
| `OMNI_EDIT_FONT` | No | auto-detect CJK font | Font file for text layers and the intro; the Docker image uses Noto Sans CJK |
| `OMNI_EDIT_THREADS` | No | `2` | FFmpeg thread count per export, to limit CPU contention |
| `OMNI_IMPORT_MAX_BYTES` | No | `4294967296` (4GB) | Import archive size cap; the reverse proxy's `client_max_body_size` must be at least this |
| `PORT` | No | `3000` | Production listen port |
| `NODE_ENV` | No | `production` | Injected by `bun run start` |
| `HOSTNAME` | No | `0.0.0.0` | Listen address inside the container |
| `TZ` | No | `Asia/Shanghai` | Container time zone |
| `KEEP` | No | `14` | How many backups `scripts/backup-data.sh` keeps |
| `DEST` | No | `<repo>/backups` | Output directory of `scripts/backup-data.sh` |

See [`.env.example`](./.env.example) for a ready-to-copy template.

Upload and capacity limits live in `src/lib/types.ts` and are shared by client and server:

| Constant | Value | Meaning |
|---|---|---|
| `MAX_FILE_SIZE` | 200MB | Single video |
| `MAX_IMAGE_SIZE` | 20MB | Single image |
| `MAX_HTML_SIZE` | 10MB | Single HTML file |
| `MAX_AUDIO_SIZE` | 50MB | Single background music file (MP3 / WAV / FLAC / M4A / AAC / OGG) |
| `MAX_BUNDLE_SIZE` | 50MB | zip page bundle, compressed |
| `MAX_BUNDLE_UNCOMPRESSED` | 120MB | zip page bundle, uncompressed total |
| `MAX_BUNDLE_FILES` | 300 | Files inside a zip page bundle |
| `SLOT_MAX` | 12 | Content slots, and the item cap of the v2 API |

All state lives in the `data/` directory (gitignored):

```text
data/
├── projects/<project id>/
│   ├── manifest.json     # Project manifest (title, order, layout, settings, evaluation)
│   └── files/            # Videos, images, HTML, icons, BGM, zip bundle directories
└── uploads/              # v1 legacy directory (only .bak leftovers after migration)
```

**Backup and restore** — three levels, pick one:

1. **Single project export/import** (recommended for migrations): "Manage → Export project ZIP" in the sidebar, then "Library → Import backup" on the other instance.
2. **Whole-instance backup/restore**: "Library → Instance backup" downloads everything; restoring goes through the same import, which creates **new ids** and never overwrites or deletes existing projects. Delete the old ones manually once you are satisfied.
3. **Cold file copy**: with the server stopped, copy `data/`; or use the script:

```sh
bash scripts/backup-data.sh          # archive into backups/, keeping 14 by default
KEEP=30 bash scripts/backup-data.sh  # custom retention
```

Exported ZIPs are ordinary archives (`backup.json` + `projects/<id>/manifest.json` + `projects/<id>/files/**`). Import
validates the manifest shape, checks that referenced files exist, and rejects path traversal; any failure rejects the
whole archive, so a half-imported project is never left behind.

## Deployment

The bundled Docker setup mounts `./data` from the host:

```sh
docker compose up -d --build     # build and start, listening on 3000
docker compose logs -f
```

The image is a multi-stage build; the runtime is `node:24-slim` plus the standalone output, without source or
dependencies. A health check probes `/api` every 30 seconds (a public read-only health endpoint; do not switch it to
`/api/videos`, which returns 401 once a password is set).

**Extra dependencies for video export**: the runtime image installs `ffmpeg` and `fonts-noto-cjk` (CJK fonts are
required for the 2×2 intro, Chinese model names, and text layers), so the image is somewhat larger than a plain Node
image. Builds in mainland China can pass `--build-arg APT_MIRROR=mirrors.aliyun.com`; the default remains the official
Debian mirror for CI. Bare-metal deployments must install FFmpeg themselves or point `OMNI_FFMPEG_PATH` /
`OMNI_FFPROBE_PATH` at the executables; when tools are missing the export API returns a clear error instead of silently
producing an empty file.

Without Docker:

```sh
bun run build
bun run start                    # production mode, port from PORT, default 3000
```

Besides `next build`, `bun run build` copies `.next/static` and `public` into `.next/standalone` and verifies the copy
afterwards. Without those files the server returns a 200 homepage that renders as a blank page in the browser.

### Public deployment: set an access password

```sh
OMNI_ACCESS_PASSWORD='a-random-string-at-least-12-chars' docker compose up -d --build
```

Once enabled:

- Unauthenticated page loads redirect (302) to `/login`; business APIs return 401. Enforcement is **server-side**, not hidden buttons.
- The session cookie is `HttpOnly` + `SameSite=Lax` + `Path=/`, gains `Secure` under HTTPS, and lasts 30 days by default.
- Failed logins are rate-limited (8 per 10 minutes); cross-site `Origin` on writes is rejected with 403.
- **Changing the password logs everyone out**: the signing key mixes the password *and* `OMNI_SESSION_SECRET`, so changing either invalidates all sessions and content URLs immediately (the token version moved from v1 to v2 in this round, so upgrading requires one fresh login).
- Sign out from the top-right badge (only shown when auth is enabled).

**Security model boundaries** (please read):

- This is a single-user tool, not multi-tenant: once logged in, you own all data.
- `/api/files/*` and `/api/bundles/*` are protected too: either the session cookie or a URL content token
  (`?ct=` / `/_c/<token>/`) must be present. Tokens are server-signed, expire with the session, and only grant reads —
  never writes (covered by negative tests). Sandboxed iframes cannot send cookies, so media and bundle URLs must carry
  the token. **A tokenized URL is a read-only credential: do not share it publicly.**
- The content token is readable by JavaScript (`omnicompare_content` cookie) so the UI can build media URLs. It does not
  replace the session, and it dies immediately when the password or `OMNI_SESSION_SECRET` changes.
- Tokens live in URLs and may reach browser history or proxy logs; responses send `Referrer-Policy: no-referrer` to stop
  a second leak through the Referer header.
- Logout only clears the browser cookie (stateless tokens, no server-side session table); a copied cookie/URL stays valid
  until it expires. Rotate the password or secret to revoke immediately.
- The reverse proxy's `client_max_body_size` must cover 200MB uploads and `OMNI_IMPORT_MAX_BYTES` for restores.
- Still put HTTPS and (ideally) IP allowlisting/rate limits in front of it as defense in depth. `public/robots.txt`
  disallows all crawlers by default.

### Reverse proxy: client IP and rate limiting

`X-Forwarded-For` / `X-Real-IP` are headers **the client can send itself**. This project does not guess; the operator
declares the trust boundary:

| Deployment | Setting | Rate-limit behaviour |
|---|---|---|
| `bun run start` / Docker port published directly | unset (default) | Forwarded headers ignored; all requests share one bucket, so spoofing XFF buys nothing |
| Nginx / Caddy in front | `OMNI_TRUST_PROXY=1` | Uses the **last** XFF entry (the address the proxy appended); forged entries on the left are ignored |
| Cloudflare + Nginx | `OMNI_TRUST_PROXY=2` | Uses the second-to-last entry |

Two rules of thumb:

1. Never trust the leftmost entry: nginx's default `$proxy_add_x_forwarded_for` keeps whatever the client sent, so the
   leftmost value is always attacker-controlled. This project reads N entries from the right.
2. Match the hop count to the real chain. Too many hops picks up a forged entry; too few lumps every user under the
   proxy's IP.
3. Once `OMNI_TRUST_PROXY>0` is set, **never** expose the app port to the public internet: an attacker connecting
   directly can forge the whole XFF chain. Bind the container port to `127.0.0.1` and let the local proxy forward.

### Startup self-check

In production without `OMNI_ACCESS_PASSWORD`, the server prints a prominent warning (listen address, risk, how to fix).
Passwords shorter than 8 characters also warn. Local development (`NODE_ENV=development`) stays quiet.

## Project structure

```text
src/
├── app/
│   ├── layout.tsx                # Root layout: fonts, theme provider, global toaster
│   ├── globals.css               # Theme tokens (@theme inline), scan sources, anti-jitter rules
│   ├── page.tsx                  # Home page: server-side auth gate + <VideoWall />
│   ├── login/                    # Access-password login page (reachable only when auth is enabled)
│   └── api/
│       ├── auth/                 # Login / logout / auth status
│       ├── videos/               # v1 view endpoints (default project / ?project=id)
│       ├── projects/             # schema v2 endpoints + project export / import
│       ├── backup/               # Whole-instance backup and restore
│       ├── files/[name]/         # Content file stream (Range 206; sandboxed headers for HTML/SVG)
│       └── bundles/[name]/[[...path]]/  # Assets inside a zip bundle
├── components/
│   ├── video/video-wall.tsx      # Main component: top bar, grid, batch logic, multi-project
│   ├── video/video-card.tsx      # One cell: object-contain, drag upload, sandboxed iframe
│   ├── video/wall/               # Extracted wall UI: top bar / sidebar / library / dialogs + hooks
│   │   ├── eval-dialog.tsx       # Human evaluation editor
│   │   ├── eval-summary-dialog.tsx # Per-model summary, CSV export, reorder by rating
│   │   └── auth-badge.tsx        # Top-bar sign-out (only when auth is enabled)
│   └── ui/                       # shadcn/ui components (only the ones in use)
└── lib/
    ├── types.ts                  # Shared constants, types, and pure helpers
    ├── auth.ts                   # Single-user auth: session signing, cookies, rate limit, origin check
    ├── client-ip.ts              # Rate-limit IP resolution: XFF entry N-from-the-right, per OMNI_TRUST_PROXY
    ├── backup.ts                 # Project/instance backup: streaming export, validated import
    ├── eval.ts                   # Evaluation validation, normalization, merge
    ├── eval-stats.ts             # Evaluation summary stats (pure): model grouping, independent samples, CSV
    ├── project-store.ts          # v2 storage core: project lock, atomic writes, streaming unzip
    ├── video-store.ts            # v1 compatibility facade
    ├── v1-project-param.ts       # v1 ?project= resolution (with auth)
    └── v2-project-param.ts       # v2 [id] resolution (with auth)
scripts/                          # build helpers, dead-code scan, tests, backups
data/                             # Runtime data (gitignored)
standalone.html                   # Zero-dependency single-file version
```

Architecture, data flow, the API reference, and constraints for further development are in
[PROJECT.md](./PROJECT.md); the product blueprint is in [docs/BLUEPRINT.md](./docs/BLUEPRINT.md); the backlog is in
[ROADMAP.md](./ROADMAP.md); hard-won lessons are in [docs/LESSONS-LEARNED.md](./docs/LESSONS-LEARNED.md).
These documents are written in Chinese.

## Development

```sh
bun run dev          # dev server, logs to both the terminal and dev.log
bun run dev:open     # same, plus auto-open the browser once the server is ready
bun run typecheck    # tsc --noEmit
bun run lint         # eslint .
bun run build        # production build (with a standalone copy self-check)

# API regression suite (no external dependencies, 67 assertions)
# ⚠️ The script wipes ALL content of the default project at the end (all=1).
#    Run it against a test instance only, e.g. OMNI_DATA_DIR=/tmp/omni-test bun run dev
node scripts/api-regression-test.mjs

# Backup / restore / data consistency (37 assertions, including edit config round-trip)
OMNI_DATA_DIR=/tmp/omni-test node scripts/api-backup-test.mjs http://localhost:3000

# Video editor pure logic (normalization/timeline/transitions/project sync; 31 assertions)
bun scripts/video-edit-unit-test.mjs

# Video editor FFmpeg end-to-end (real media; ffmpeg/ffprobe required; 28 assertions)
OMNI_FFMPEG_PATH=/path/to/ffmpeg OMNI_FFPROBE_PATH=/path/to/ffprobe bun scripts/video-edit-export-test.mjs

# Video editor API end-to-end (server must be running; 32 assertions incl. export/cancel/missing refs)
OMNI_DATA_DIR=/tmp/omni-test bun scripts/video-edit-api-test.mjs http://localhost:3000

# Video editor UI smoke (Edge/Chromium; requires a test project with 4 videos)
OMNI_EDIT_UI_PROJECT=test-edit bun scripts/video-editor-ui-test.mjs http://127.0.0.1:3210

# Evaluation summary statistics (36 assertions, pure functions; bun runs the .ts module)
bun scripts/eval-stats-test.mjs

# Rate-limit IP resolution (18 assertions): forwarded headers ignored by default,
# forged left-hand entries dropped, proxy hop parsing
bun scripts/client-ip-test.mjs

# Access control (46 assertions): start a second instance with a password.
# --trust-proxy must match the server's OMNI_TRUST_PROXY.
OMNI_ACCESS_PASSWORD=test-pass-12345 OMNI_TRUST_PROXY=1 OMNI_DATA_DIR=/tmp/omni-auth PORT=3101 node .next/standalone/server.js
node scripts/api-auth-test.mjs http://127.0.0.1:3101 test-pass-12345 --trust-proxy=1

# Password / secret rotation invalidates old sessions and content tokens (17 assertions;
# starts and restarts its own instances, requires `bun run build` first)
node scripts/api-session-rotation-test.mjs

# UI smoke (97 assertions): settings dialogs, matrix and single-video modes, evaluation summary
# numbers, large-viewport frame, motion menu and speed slider, mobile; needs Edge/Chrome
node scripts/ui-smoke-test.mjs http://127.0.0.1:3101 test-pass-12345

# Dead-code scan: lists unreachable modules from the import graph
bun run scripts/find-dead-code.mjs
```

`scripts/api-adversarial-test.sh` (v1 compatibility layer) and `scripts/api-v2-smoke-test.sh` (v2) are the older
adversarial suites; they need `curl`, `jq`, and `python3` installed, and fail outright without `jq`.

Read the invariants in [PROJECT.md](./PROJECT.md) §11 before changing code. Add UI components with
`npx shadcn@latest add <name>` (`components.json` is already configured).

### Update the homepage demo

The top of the README is a GitHub attachment video — the Markdown renderer strips `<video>` / `<iframe>` tags, and
attachment links (`user-attachments`, ≤10MB) are the only way to embed a playable video. After recording a new demo:

```sh
node scripts/make-demo-media.mjs your-recording.mp4 --keep-mp4
```

The script compresses the raw recording into a compact `docs/demo.mp4` (900px, H.264, faststart). To get the
attachment link, open any issue, drag that MP4 into the comment box, copy the generated
`https://github.com/user-attachments/assets/…` link, swap it into the top of both READMEs, then delete the draft
issue (the link keeps working). Attachment links can only be produced by dragging the file onto github.com; they
are not version-controlled.

## FAQ

**`bun run dev` works but `dev.log` stays empty.**
Check that you are using the current dev script. It pipes logs through `scripts/run-with-log.mjs`; earlier versions
wrote `... | tee dev.log`, which leaves a 0-byte file on Windows because `tee` is unavailable there.

**After `bun run build`, the server starts and the homepage returns 200 but renders blank.**
Check whether `.next/standalone/.next/static` exists. A failed copy step leaves exactly that state — HTML 200 with
every static asset 404. The current build script verifies the copy and exits non-zero instead.

**`npm run dev` fails with `EADDRINUSE: address already in use :::3000`.**
Something else holds the port — usually a previous dev server that was never shut down (closing the terminal window
does not stop it). The dev script checks the port up front and tells you the owning PID plus three ways out:

```
✗ 端口 3000 已被占用，服务没能启动。
  占用它的进程 PID：34712
  三种处置方式：
    1) taskkill /PID 34712 /F        (Windows; use `kill 34712` on macOS/Linux)
    2) set PORT=3001 && bun run dev  (use `PORT=3001 bun run dev` on macOS/Linux)
    3) netstat -ano | findstr :3000
```

**Startup reports `Unable to acquire lock at .next/dev/lock`.**
Another dev instance is already running for this project (Next's single-instance lock). Stop the old instance, or
delete `.next/dev/lock` if you are sure there is none. The script warns about this file before starting.

**Uploading a zip page bundle reports a missing root `index.html`.**
The entry file must sit at the very root of the archive, not inside a subdirectory.

**Videos do not autoplay.**
Browsers block autoplay with sound. Global mute is on by default, and every playback action happens after a click.

**How do I change the port?**
For development, use `PORT=3001 bun run dev` (the script states explicitly when the port comes from the environment,
so it never drifts silently). For production, use `PORT=8080 bun run start`.

## Known limitations

- **Single-instance only**: the storage layer is local files plus an in-process promise lock. Multiple processes or replicas sharing one `data/` directory will corrupt consistency. Scaling horizontally requires file locks or a database, which is out of scope.
- **Single user**: there is one access password, with no users, roles, or per-project isolation.
- **Content URLs require credentials**: with a password set, `/api/files/*` and `/api/bundles/*` need either the session
  cookie or a content token (`?ct=` / `/_c/<token>/`). File names are random UUIDs, but **a tokenized URL is itself a
  read-only credential** — sharing it shares the content.
- **Stateless tokens cannot be revoked individually**: there is no server-side session table, so logout only clears your
  cookie. Rotate the password or `OMNI_SESSION_SECRET` to kill links that leaked.
- **No resumable or deduplicated uploads**: uploads are whole-body FormData requests, so large videos are bounded by the server body limit (Next has none by default, but reverse proxies usually do, for example nginx's `client_max_body_size`).
- **No "import from URL"**: it needs SSRF, private-network, redirect, and oversized-download defenses; the security cost outweighs the benefit, so it is deliberately not implemented.
- **No cross-browser test matrix**: the UI uses newer CSS features such as `aspect-ratio`, `scrollbar-gutter`, and `100dvh`. Recent versions of Chrome / Edge / Safari / Firefox are recommended.
- **Assets inside a zip bundle are served by plain file reads**, without Range support for video-sized assets. Do not put large videos in a bundle.
- **Evaluation stays deliberately lightweight**: human ratings and summaries only — no automatic judging, billing reconciliation, or cross-project analytics.
- **Video export is not "lossless in every case"**: the 2×2 grid, text, transitions, and resolution/frame-rate normalization require a re-encode. Stream Copy is only possible when every input already matches the output and no composition is needed; the current UI always performs one high-quality H.264 encode (CRF 18). Output is fixed at 1920×1080 / 30fps / MP4 / H.264; 4K, 60fps, H.265, and custom bitrate are not exposed, and requesting them returns an explicit error rather than a silent fallback.
- **The editor preview is DOM/CSS approximation**: text metrics, transitions, and the 2×2 intro in the browser are close to, but not pixel-identical with, the FFmpeg output. The exported file is authoritative.
- **One in-process export queue per instance**: at most 3 queued jobs plus 1 running job; restarting the server loses in-flight jobs. There is no Redis/database/distributed queue. Finished files older than 24 hours are cleaned up, so download them promptly.
- **No decode sandbox for uploaded media**: ffmpeg/ffprobe read user-uploaded files directly, and malformed media remains a decoder attack surface. Deploy behind a container or low-privilege process with CPU, memory, and disk limits; `OMNI_EDIT_THREADS` limits threads, not cgroups.

## Contributing

Issues and pull requests are welcome at
<https://github.com/ChenChen913/omnicompare/issues>. Before submitting, make sure this passes:

```sh
bun run typecheck && bun run lint && bun run build
node scripts/api-regression-test.mjs
node scripts/api-backup-test.mjs
```

If your change touches access control, manifest writes, upload validation, or sandbox response headers, please name the
relevant security boundary or the invariant from [PROJECT.md](./PROJECT.md) §4.2 in the pull request description.

## License

[MIT](LICENSE) © 2026 ChenChen913

Third-party dependencies (Next.js, React, Tailwind CSS, shadcn/ui, and others) keep their own licenses; this
project's MIT license does not change their terms.
