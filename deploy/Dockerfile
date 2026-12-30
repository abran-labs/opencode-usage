FROM oven/bun:1.4 AS build
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun --bun run build

FROM oven/bun:1.4
WORKDIR /app/server
COPY server/package.json server/bun.lock ./
RUN bun install --production --frozen-lockfile
COPY server/ ./
COPY src/lib/ ../src/lib/
COPY --from=build /app/dist ../dist
USER bun
CMD ["bun", "server.ts"]
