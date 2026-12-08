# 絕命島求生 — 多階段 Dockerfile
#
# 相容性目標：Docker Engine 20.10 / Docker Desktop 4.12（macOS Big Sur）。
# 不使用 BuildKit 專屬語法（--mount、heredoc、# syntax= 指令），經典 builder 也能建置。
#
# 目標（--target）：
#   dev    開發用：依賴已安裝，compose 以 bind mount 掛入原始碼
#   build  建置全部套件
#   relay  正式部署用的中繼伺服器映像（只裝中繼的正式依賴，非 root 執行）。
#          它是最後一個階段，所以不指定 --target 的 `docker build .`（Render、Railway 直接從 repo 建置）
#          得到的就是它；本機用 `make relay` 打包
#
# 想試 Node 24：docker compose build --build-arg NODE_IMAGE=node:24-alpine
# 或直接 NODE_IMAGE=node:24-alpine make dev

ARG NODE_IMAGE=node:22-alpine

# ---------- base ----------
FROM ${NODE_IMAGE} AS base
WORKDIR /app
# pnpm 版本由 package.json 的 packageManager 欄位固定
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

# ---------- dev ----------
# 先只複製 manifest 與 lockfile，原始碼變動時依賴層仍可用快取
FROM base AS dev
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/relay/package.json apps/relay/
COPY packages/rules/package.json packages/rules/
COPY packages/room/package.json packages/room/
COPY packages/peerhost/package.json packages/peerhost/
RUN pnpm install --frozen-lockfile
COPY . .
EXPOSE 5173
CMD ["pnpm", "dev"]

# ---------- build ----------
FROM dev AS build
RUN pnpm run build

# ---------- relay ----------
# 預設設定就是這個專案的正式用法：只允許 https://mangreen.github.io 的網頁使用「survive-the-island」。
# 都可以用環境變數覆寫（見 apps/relay/src/main.ts 與 README）；來源與遊戲代號不是機密，不要放金鑰。
# TRUST_PROXY=1：Render、Railway 前面都有一層反向代理，要看 X-Forwarded-For 才分得出玩家的 IP
FROM base AS relay
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    GAME=survive-the-island \
    ORIGINS=https://mangreen.github.io \
    TRUST_PROXY=1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
COPY apps/relay/package.json apps/relay/
COPY packages/rules/package.json packages/rules/
COPY packages/room/package.json packages/room/
COPY packages/peerhost/package.json packages/peerhost/
RUN pnpm install --frozen-lockfile --prod --filter @sti/relay...
COPY apps/relay/src apps/relay/src
USER node
EXPOSE 8787
# 平台通常自己會探測；這個讓 `docker run` 也看得到健康狀態
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "--no-warnings", "apps/relay/src/main.ts"]
