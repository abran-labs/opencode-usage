// Renders the page with live numbers and serves the built site, live usage data, share images and the link-preview tags.
import { join } from "node:path";

import { cardPath, DEFAULT_RANGE, RANGES } from "../src/lib/ranges";
import { CARD_WIDTH, cardHeight, renderCard, type UsageRange } from "./card";

const DIST = process.env.DIST ?? join(import.meta.dir, "../dist");
const { app } = await import(`${DIST}/server/entry.mjs`);
const DATA = process.env.DATA ?? "/data/usage.json";
const SITE = "https://usage.example.com";
const EMBED = /<meta name="usage-embed"[^>]*>/;

const cards = new Map<string, { version: string; png: Uint8Array }>();
const hash = (text: string) => Bun.hash(text).toString(36);
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function readRanges(): Promise<UsageRange[] | undefined> {
  try {
    return (await Bun.file(DATA).json()).ranges;
  } catch {
    return undefined;
  }
}

const findRange = async (label: string) => (await readRanges())?.find((range) => range.label === label);

async function usage(request: Request) {
  const text = await Bun.file(DATA).text();
  const headers = { etag: `W/"${hash(text)}"`, "cache-control": "no-cache", "content-type": "application/json" };
  return request.headers.get("if-none-match") === headers.etag
    ? new Response(null, { status: 304, headers })
    : new Response(text, { headers });
}

async function card(url: URL) {
  const info = RANGES.find((range) => cardPath(range.label) === url.pathname);
  const range = info && (await findRange(info.label));
  if (!range) return undefined;
  const version = hash(JSON.stringify(range));
  let cached = cards.get(range.label);
  if (cached?.version !== version) {
    cached = { version, png: renderCard(range, info.title) };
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

/** Tags for Discord and other link previews. No description or site name: the image already shows them. The image URL changes with the numbers, so previews aren't stale. */
async function embed() {
  const info = RANGES.find((range) => range.label === DEFAULT_RANGE);
  const range = info && (await findRange(info.label));
  if (!range) return "";
  const title = `AI usage · ${info.title}`;
  const image = `${SITE}${cardPath(range.label)}?v=${hash(JSON.stringify(range))}`;
  return [
    ["og:type", "website"],
    ["og:url", `${SITE}/`],
    ["og:title", title],
    ["og:image", image],
    ["og:image:type", "image/png"],
    ["og:image:width", String(CARD_WIDTH)],
    ["og:image:height", String(cardHeight(range))],
    ["og:image:alt", `Bar chart of ${title}`],
    ["twitter:card", "summary_large_image"],
  ].map(([key, value]) => `<meta ${key!.startsWith("og:") ? "property" : "name"}="${key}" content="${escape(value!)}">`).join("");
}

const HTML = { "content-type": "text/html; charset=utf-8", "cache-control": "private, no-cache" };

async function home(request: Request) {
  const response: Response = await app.render(request, { locals: { usage: await readRanges() } });
  const tags = await embed();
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
