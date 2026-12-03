# Builds the one-file app and runs it. Railway picks this file up on its own.
FROM oven/bun:1
WORKDIR /app
COPY package.json ./
COPY scripts/build.ts scripts/build.ts
COPY src src
RUN bun run build
ENV NODE_ENV=production
CMD ["bun", "dist/function.ts"]
