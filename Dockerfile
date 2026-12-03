# OmniCompare 生产镜像（多阶段构建）
# 构建：docker build -t omnicompare .
# 运行：docker run -d -p 3000:3000 -v ./data:/app/data omnicompare
#       或使用 docker compose up -d

# ---------- 阶段 1：依赖安装 ----------
FROM oven/bun:1 AS deps
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

# ---------- 阶段 2：构建 ----------
FROM oven/bun:1 AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# package.json 的 build 脚本 = next build + 将 static/public 拷入 standalone
RUN bun run build

# ---------- 阶段 3：运行时 ----------
FROM node:24-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    OMNI_EDIT_THREADS=2

# 剪辑导出依赖：ffmpeg/ffprobe + 中文字体（四宫格片头/模型信息文字）
# 只安装运行必需包并清掉 apt 缓存；镜像体积会增加（见 README 已知限制）。
# 国内构建可传 --build-arg APT_MIRROR=mirrors.aliyun.com；默认使用官方源（CI）。
ARG APT_MIRROR=deb.debian.org
RUN if [ "$APT_MIRROR" != "deb.debian.org" ]; then \
      sed -i "s|deb.debian.org|${APT_MIRROR}|g; s|security.debian.org|${APT_MIRROR}/debian-security|g" \
        /etc/apt/sources.list /etc/apt/sources.list.d/*.sources 2>/dev/null || true; \
    fi \
    && apt-get -o Acquire::Retries=5 update \
    && apt-get -o Acquire::Retries=5 install -y --no-install-recommends ffmpeg fonts-noto-cjk \
    && rm -rf /var/lib/apt/lists/*

# standalone 产物整体拷入 /app（构建脚本已把 .next/static 与 public 拷进 standalone，
# 故 /app/server.js、/app/.next/static、/app/public 一次到位）
COPY --from=builder /app/.next/standalone ./

# 数据目录（用户上传内容与清单），必须挂载持久卷
RUN mkdir -p /app/data
VOLUME /app/data

EXPOSE 3000
# 健康检查：/api 是公开探针；不要用 /api/videos（启用密码后会 401）。
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
