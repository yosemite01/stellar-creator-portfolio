# Multi-stage production build for the Next.js application (#783, #2015).
#
# Runtime is distroless (no shell, no package manager) and runs as the
# built-in non-root user (uid 65532). Builders use glibc (bookworm) so the
# standalone output matches the glibc runtime.
#
# Build:  docker build -f Dockerfile.app -t stellar-creator-portfolio .
# Run:   docker run -p 3000:3000 stellar-creator-portfolio

FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml prisma.config.ts ./
# postinstall runs `prisma generate`, which needs the schema and config.
COPY prisma ./prisma
RUN pnpm install --frozen-lockfile

FROM node:22-bookworm-slim AS builder
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# Prisma 7 generates the client into lib/generated/prisma (gitignored).
RUN pnpm exec prisma generate && pnpm build

FROM gcr.io/distroless/nodejs22-debian12:nonroot AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=builder /app/public ./public
COPY --from=builder --chown=65532:65532 /app/.next/standalone ./
COPY --from=builder --chown=65532:65532 /app/.next/static ./.next/static
USER 65532:65532
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
# The distroless nodejs entrypoint is `node`, so CMD is just the script.
CMD ["server.js"]
