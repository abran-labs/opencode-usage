FROM oven/bun:1.4 AS build
WORKDIR /app
ARG SITE_URL=http://localhost:8805
ARG DISPLAY_NAME=
ARG UMAMI_URL=
ARG UMAMI_WEBSITE_ID=
ENV SITE_URL=$SITE_URL DISPLAY_NAME=$DISPLAY_NAME UMAMI_URL=$UMAMI_URL UMAMI_WEBSITE_ID=$UMAMI_WEBSITE_ID
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun --bun run build

FROM oven/bun:1.4
WORKDIR /app/server
ARG SITE_URL=http://localhost:8805
ARG DISPLAY_NAME=
ARG UMAMI_URL=
ARG UMAMI_WEBSITE_ID=
ENV SITE_URL=$SITE_URL DISPLAY_NAME=$DISPLAY_NAME UMAMI_URL=$UMAMI_URL UMAMI_WEBSITE_ID=$UMAMI_WEBSITE_ID
COPY server/package.json server/bun.lock ./
RUN bun install --production --frozen-lockfile
COPY server/ ./
COPY src/lib/ ../src/lib/
COPY --from=build /app/dist ../dist
COPY LICENSE THIRD_PARTY.md /app/
COPY THIRD_PARTY/ /app/THIRD_PARTY/
USER bun
CMD ["bun", "server.ts"]
