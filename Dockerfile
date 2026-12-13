# 本番用: 画面と API を 1 つのプログラムで配る。DB は DATABASE_URL、添付は STORAGE_DIR（消えないディスクを付ける）
FROM node:26-slim
WORKDIR /app
RUN npm install -g pnpm@10.30.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build
ENV PRODUCTION=true STORAGE_DIR=/data/storage PORT=8080
EXPOSE 8080
WORKDIR /app/apps/server
CMD ["node", "dist/index.js"]
