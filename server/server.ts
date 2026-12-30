// Serves the built site, live usage data, share images and per-range link embeds.
import { join } from "node:path";

import { compact } from "../src/lib/compact";
import { cardPath, RANGES } from "../src/lib/ranges";
import { renderCard, type UsageRange } from "./card";

const DIST = process.env.DIST ?? join(import.meta.dir, "../dist");
const DATA = process.env.DATA ?? "/data/usage.json";
const SITE = "https://usage.example.com";
const EMBED = /<meta name="usage-embed"[^>]*>/;

const cards = new Map<string, { version: string; png: Uint8Array }>();
const hash = (text: string) => Bun.hash(text).toString(36);
const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function findRange(label: string): Promise<UsageRange | undefined> {
  try {
    return (await Bun.file(DATA).json()).ranges.find((range: UsageRange) => range.label === label);
  } catch {
    return undefined;
  }
}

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

/** Tags for Discord and other link previews. The image URL changes with the numbers, so previews aren't stale. */
async function embed(path: string) {
  const info = RANGES.find((range) => range.href === path);
  const range = info && (await findRange(info.label));
  if (!range) return "";
  const title = `AI usage · ${info.title}`;
  const description = `${compact(range.tokens)} tokens · ${range.sessions.toLocaleString("en-US")} sessions · ${range.requests.toLocaleString("en-US")} requests`;
  const image = `${SITE}${cardPath(range.label)}?v=${hash(JSON.stringify(range))}`;
  return [
    ["og:type", "website"],
    ["og:site_name", "usage.example.com"],
    ["og:url", SITE + path],
    ["og:title", title],
    ["og:description", description],
    ["og:image", image],
    ["og:image:type", "image/png"],
    ["og:image:width", "2400"],
    ["og:image:height", "1520"],
    ["og:image:alt", `Bar chart of ${title}`],
    ["twitter:card", "summary_large_image"],
  ].map(([key, value]) => `<meta ${key!.startsWith("og:") ? "property" : "name"}="${key}" content="${escape(value!)}">`).join("");
}

async function page(path: string, status = 200) {
  const file = Bun.file(`${DIST}${path === "/404.html" ? path : `${path}index.html`}`);
  if (!(await file.exists())) return undefined;
  const html = (await file.text()).replace(EMBED, await embed(path));
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } });
}

async function asset(path: string) {
  const file = Bun.file(DIST + path);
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
  if (path.endsWith("/")) return page(path);
  if (RANGES.some((range) => range.href === `${path}/`)) {
    return new Response(null, { status: 308, headers: { location: `${path}/` } });
  }
  return asset(path);
}

Bun.serve({
  port: Number(process.env.PORT ?? 8080),
  async fetch(request) {
    const response = (await route(request)) ?? (await page("/404.html", 404)) ?? new Response("Not found", { status: 404 });
    response.headers.set("x-content-type-options", "nosniff");
    response.headers.set("referrer-policy", "strict-origin-when-cross-origin");
    return response;
  },
});
