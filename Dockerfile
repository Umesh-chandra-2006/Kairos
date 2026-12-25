# Kairos API + web app + local faster-whisper speech-to-text, one image.
# The server builds it through deploy/docker-compose.prod.yml (see deploy/README.md).
# Local test build: docker build -t kairos .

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
# Speech-to-text runs in its own Python environment with pinned packages.
# PyAV (installed with faster-whisper) brings its own audio decoders, so no system ffmpeg.
COPY apps/api/requirements-stt.txt /tmp/requirements-stt.txt
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
 && python3 -m venv /opt/stt \
 && /opt/stt/bin/pip install --no-cache-dir --disable-pip-version-check -r /tmp/requirements-stt.txt \
 && rm -rf /var/lib/apt/lists/* /tmp/requirements-stt.txt
# The API starts the worker with "python3" from PATH: this puts the venv's first.
ENV PATH=/opt/stt/bin:$PATH
# pnpm-workspace.yaml marks the project root for the bundled server.
COPY --from=build /app/pnpm-workspace.yaml ./
COPY --from=build /app/apps/api/dist ./apps/api/dist
COPY --from=build /app/apps/api/scripts/transcribe.py /app/apps/api/scripts/transcribe_verbatim.py ./apps/api/scripts/
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/db/migrations ./packages/db/migrations
# Runs as the image's unprivileged "node" user. The two volumes hold the raw
# audio (deleted after 30 days) and the downloaded speech-to-text model.
RUN mkdir -p /data/audio /home/node/.cache/huggingface && chown -R node:node /data /home/node/.cache
USER node
ENV AUDIO_DIR=/data/audio HF_HOME=/home/node/.cache/huggingface KAIROS_ASR_MODELS=/home/node/.cache/huggingface/kairos-asr
VOLUME ["/data", "/home/node/.cache/huggingface"]
EXPOSE 4000
CMD ["node", "apps/api/dist/index.cjs"]
