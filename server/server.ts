// Renders the page with live numbers and serves the built site, live usage data, share images and the link-preview tags.
import { join } from "node:path";

import { resolveConfig } from "../src/lib/config";
import { cardPath, DEFAULT_RANGE, RANGES } from "../src/lib/ranges";
import { CARD_WIDTH, cardHeight, renderCard, type UsageRange } from "./card";

const DIST = process.env.DIST ?? join(import.meta.dir, "../dist");
const { app } = await import(`${DIST}/server/entry.mjs`);
const DATA = process.env.DATA ?? "/data/usage.json";
const config = resolveConfig(process.env);
const EMBED = /<meta name="usage-embed"[^>]*>/;

const cards = new Map<string, { version: string; png: Uint8Array }>();
const hash = (text: string) => Bun.hash(text).toString(36);
const versionOf = (range: UsageRange) => hash(JSON.stringify([range, config.siteTitle, config.siteHost]));
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const isModel = (value: unknown): value is [string, number] =>
  Array.isArray(value) && value.length === 2 && typeof value[0] === "string" && isCount(value[1]);
const isRange = (value: unknown): value is UsageRange => {
  const range = value as UsageRange | null;
  return (
    typeof range === "object" &&
    range !== null &&
    typeof range.label === "string" &&
    isCount(range.tokens) &&
    isCount(range.sessions) &&
    isCount(range.requests) &&
    Array.isArray(range.models) &&
    range.models.every(isModel)
  );
};

const clean = ({ label, tokens, sessions, requests, models }: UsageRange): UsageRange => ({
  label,
  tokens,
  sessions,
  requests,
  models: models.map(([name, count]): [string, number] => [name, count]),
});

/** A missing, unreadable or invalid usage.json is an empty account, not an error. */
async function readUsage(): Promise<{ text: string; ranges: UsageRange[] }> {
  let ranges: UsageRange[] = [];
  try {
    const file = Bun.file(DATA);
    if (await file.exists()) {
      const parsed = JSON.parse(await file.text()) as { ranges?: unknown };
      if (parsed && Array.isArray(parsed.ranges)) ranges = parsed.ranges.filter(isRange).map(clean);
    }
  } catch {
    ranges = [];
  }
  return { text: JSON.stringify({ ranges }), ranges };
}

async function readRanges(): Promise<UsageRange[]> {
  return (await readUsage()).ranges;
}

const findRange = async (label: string) => (await readRanges()).find((range) => range.label === label);

async function usage(request: Request) {
  const { text } = await readUsage();
  const headers = { etag: `W/"${hash(text)}"`, "cache-control": "no-cache", "content-type": "application/json" };
  return request.headers.get("if-none-match") === headers.etag
    ? new Response(null, { status: 304, headers })
    : new Response(text, { headers });
}

async function card(url: URL) {
  const info = RANGES.find((range) => cardPath(range.label) === url.pathname);
  const range = info && (await findRange(info.label));
  if (!range) return undefined;
  const version = versionOf(range);
  let cached = cards.get(range.label);
  if (cached?.version !== version) {
    cached = { version, png: renderCard(range, info.title, config) };
    cards.set(range.label, cached);
  }
  const requested = url.searchParams.get("v");
  return new Response(cached.png, {
    headers: {
      "content-type": "image/png",
      "cache-control": requested === version ? "public, max-age=31536000, immutable" : requested ? "public, max-age=60" : "no-store",
    },
  });
}

const meta = (tags: readonly (readonly [string, string])[]) =>
  tags
    .map(([key, value]) => `<meta ${key.startsWith("og:") ? "property" : "name"}="${key}" content="${escape(value)}">`)
    .join("");

/** Tags for Discord and other link previews. No description or site name: the image already shows them. The image URL changes with the numbers, so previews aren't stale. */
async function embed(ranges: UsageRange[]) {
  const info = RANGES.find((range) => range.label === DEFAULT_RANGE);
  const range = ranges.find((item) => item.label === info?.label);
  if (!range || !info) {
    return meta([
      ["og:type", "website"],
      ["og:url", `${config.siteUrl}/`],
      ["og:title", config.siteTitle],
    ]);
  }
  const title = `${config.siteTitle} · ${info.title}`;
  const image = `${config.siteUrl}${cardPath(range.label)}?v=${versionOf(range)}`;
  return meta([
    ["og:type", "website"],
    ["og:url", `${config.siteUrl}/`],
    ["og:title", title],
    ["og:image", image],
    ["og:image:type", "image/png"],
    ["og:image:width", String(CARD_WIDTH)],
    ["og:image:height", String(cardHeight(range))],
    ["og:image:alt", `Bar chart of ${title}`],
    ["twitter:card", "summary_large_image"],
  ]);
}

const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache" };

async function home(request: Request) {
  const ranges = await readRanges();
  const response: Response = await app.render(request, { locals: { usage: ranges, config } });
  const tags = await embed(ranges);
  return new Response((await response.text()).replace(EMBED, () => tags), { status: response.status, headers: HTML });
}

const notFound = async () =>
  new Response((await Bun.file(`${DIST}/client/404.html`).text()).replace(EMBED, ""), { status: 404, headers: HTML });

async function asset(path: string) {
  const file = Bun.file(`${DIST}/client${path}`);
  if (!(await file.exists())) return undefined;
  return new Response(file, {
    headers: { "cache-control": path.startsWith("/_astro/") ? "public, max-age=31536000, immutable" : "no-cache" },
  });
}

async function route(request: Request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === "/usage.json") return usage(request);
  if (path.startsWith("/card/")) return card(url);
  if (path === "/") return home(request);
  return asset(path);
}

Bun.serve({
  port: Number(process.env.PORT ?? 8080),
  async fetch(request) {
    const response = (await route(request)) ?? (await notFound());
    response.headers.set("x-content-type-options", "nosniff");
    response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    return response;
  },
});
