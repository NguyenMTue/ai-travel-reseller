# ==============================================================================
# Stage 1: Install dependencies
# ==============================================================================
FROM node:22-slim AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# ==============================================================================
# Stage 2: Build Next.js standalone bundle
# ==============================================================================
FROM node:22-slim AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_APP_URL
ARG NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=false

ENV NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR=${NEXT_PUBLIC_ENABLE_DEMO_SIMULATOR}

ENV DOCKER_BUILD=1
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS=--max-old-space-size=2048

RUN npm run build

# ==============================================================================
# Stage 3: Production runner with FFmpeg & Vietnamese Fonts
# ==============================================================================
FROM node:22-slim AS runner
WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
  ffmpeg \
  fonts-dejavu-core \
  fonts-noto-core \
  fontconfig \
  ca-certificates \
  curl \
  && fc-cache -f \
  && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV VIDEO_FONT_PATH=/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf
ENV XDG_CACHE_HOME=/tmp/.cache
ENV NODE_OPTIONS=--max-old-space-size=256

RUN groupadd --system --gid 1001 nodejs \
  && useradd --system --uid 1001 --gid nodejs nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

RUN mkdir -p /app/public/videos && chown -R nextjs:nodejs /app/public/videos

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
