# Kairos API + web fallback + local faster-whisper, one image.
# Build:  docker build -t kairos .
# NOT YET BUILT OR RUN: written for the Phase 0 single-VPS deploy, unverified.

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.4.1 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
COPY apps/web ./apps/web
# The mobile app is not part of the server image.
RUN pnpm install --frozen-lockfile --filter @kairos/api... --filter @kairos/web...
RUN pnpm --filter @kairos/web build && pnpm --filter @kairos/api build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
# ffmpeg decodes the uploaded audio; faster-whisper does the speech-to-text.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip ffmpeg \
 && pip3 install --no-cache-dir --break-system-packages faster-whisper \
 && ln -sf /usr/bin/python3 /usr/bin/python \
 && rm -rf /var/lib/apt/lists/*
# pnpm-workspace.yaml marks the project root for the bundled server.
COPY --from=build /app/pnpm-workspace.yaml ./
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/scripts/transcribe.py ./apps/api/scripts/transcribe.py
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/db/migrations ./packages/db/migrations
ENV AUDIO_DIR=/data/audio
VOLUME ["/data", "/root/.cache/huggingface"]
EXPOSE 4000
CMD ["node", "apps/api/dist/index.cjs"]
