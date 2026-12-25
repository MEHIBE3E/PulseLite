FROM node:22-slim AS builder
WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_STORAGE_BUCKET
ARG VITE_FIREBASE_MESSAGING_SENDER_ID
ARG VITE_FIREBASE_APP_ID
ARG VITE_FIREBASE_DATABASE_ID
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production

# ffmpeg remuxes/merges iOS-safe H.264+AAC MP4 music videos. yt-dlp resolves YouTube streams.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# Pinned yt-dlp resolves YouTube audio. Bump the version and checksum when YouTube playback breaks.
ADD --chmod=755 --checksum=sha256:57fb976d662123be366065e364f0f4a8924007c2988c7b1ca3b309201333cc7a \
  https://github.com/yt-dlp/yt-dlp/releases/download/2026.12.12/yt-dlp_linux /usr/local/bin/yt-dlp

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY --from=builder --chown=node:node /app/dist ./dist
COPY --from=builder --chown=node:node /app/server.ts ./server.ts
COPY --from=builder --chown=node:node /app/server ./server

USER node
EXPOSE 3000

CMD ["npm", "start"]
