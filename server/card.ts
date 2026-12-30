// The shareable image: link embeds and the page's copy button both use it.
// Draws the page's chart (src/components/usage-panel.tsx, usage-panel.css) on the page's
// background, using the same measurements. Change them together.
import { Resvg } from "@resvg/resvg-js";
import { join } from "node:path";

import { compact } from "../src/lib/compact";
import type { SiteConfig } from "../src/lib/config";
import { OPENCODE_LOGO } from "../src/lib/opencode-logo";
import type { UsageRange } from "../src/lib/usage";

export type { UsageRange };

const SCALE = 2;
const WIDTH = 1000, LEFT = 50, RIGHT = 950, TOP = 92, STATS = 97, ROW = 42, PAD = 16;
const MAX_ROWS = 8;
// What the site shows on a desktop screen: its 1150 stars are spread over a ring far larger than the page.
const STAR_DENSITY = 0.00007;
const TEXT = "#e4e6ea", MUTED = "#96999d", LINE = "#2d2f33";
const COLORS = ["#ed6aff", "#a684ff", "#7c86ff", "#51a2ff", "#00d3f2", "#00d5be", "#00bc7d", "#9ae600"];
const MONO = "JetBrains Mono";

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const panelBottom = (range: UsageRange) => TOP + STATS + PAD * 2 + ROW * Math.min(MAX_ROWS, range.models.length);
const height = (range: UsageRange) => panelBottom(range) + 62;

export const CARD_WIDTH = WIDTH * SCALE;
export const cardHeight = (range: UsageRange) => height(range) * SCALE;

type TextStyle = { size: number; fill?: string; weight?: number; anchor?: "start" | "middle" | "end"; font?: string; spacing?: number };

const text = (x: number, y: number, value: string, { size, fill = TEXT, weight = 500, anchor = "start", font = "Inter", spacing = 0 }: TextStyle) =>
  `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" letter-spacing="${spacing}">${escape(value)}</text>`;

/** The site's star field (stars-background-scene.ts), seeded so every image has the same sky. */
function stars(h: number) {
  let seed = 7;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647;
  };
  const between = (min: number, max: number) => min + random() * (max - min);
  return Array.from({ length: Math.round(WIDTH * h * STAR_DENSITY) }, () => {
    const size = random();
    const radius = size < 0.78 ? between(0.45, 0.9) : size < 0.97 ? between(0.9, 1.35) : between(1.35, 1.7);
    const opacity = 0.56 * (random() < 0.7 ? between(0.35, 0.62) : between(0.62, 0.92));
    return `<circle cx="${between(0, WIDTH).toFixed(1)}" cy="${between(0, h).toFixed(1)}" r="${radius.toFixed(2)}" fill="${random() < 0.75 ? TEXT : MUTED}" opacity="${opacity.toFixed(2)}"/>`;
  }).join("");
}

function svg(range: UsageRange, title: string, config: Pick<SiteConfig, "siteTitle" | "siteHost">) {
  const models = range.models.slice(0, MAX_ROWS);
  const peak = models[0]?.[1] ?? 1;
  const h = height(range), bottom = panelBottom(range), rows = TOP + STATS;
  const third = (RIGHT - LEFT) / 3;

  const parts = [
    `<defs><radialGradient id="glow" gradientUnits="userSpaceOnUse" cx="${WIDTH}" cy="0" r="${Math.hypot(WIDTH, h)}"><stop offset="0" stop-color="#28292b"/><stop offset=".4" stop-color="#0f1013"/></radialGradient></defs>`,
    `<rect width="${WIDTH}" height="${h}" fill="url(#glow)"/>`,
    stars(h),
    `<text x="${LEFT}" y="60" font-family="Inter" font-size="20" font-weight="500" fill="${TEXT}">${escape(config.siteTitle)}<tspan dx="10" font-weight="400" fill="${MUTED}">${escape(title)}</tspan></text>`,
    text(RIGHT, 60, config.siteHost, { size: 14, fill: MUTED, anchor: "end" }),
    `<path fill="none" stroke="${LINE}" d="M${LEFT + 0.5} ${TOP + 0.5}H${RIGHT - 0.5}V${bottom - 0.5}H${LEFT + 0.5}ZM${LEFT} ${rows - 0.5}H${RIGHT}M${LEFT + third + 0.5} ${TOP}V${rows}M${LEFT + third * 2 + 0.5} ${TOP}V${rows}"/>`,
  ];

  const stats = [["TOKENS", compact(range.tokens)], ["SESSIONS", range.sessions.toLocaleString("en-US")], ["REQUESTS", range.requests.toLocaleString("en-US")]] as const;
  stats.forEach(([label, value], i) => {
    const x = LEFT + third * (i + 0.5);
    parts.push(
      text(x, TOP + 34, label, { size: 12, fill: MUTED, anchor: "middle", spacing: 1.68 }),
      text(x, TOP + 71, value, { size: 28, anchor: "middle", font: MONO }),
    );
  });

  // Bars snap to a 6px dot grid; the unused part of each track stays dotted.
  const barX = LEFT + 270, cells = 76;
  models.forEach(([name, tokens], i) => {
    const middle = rows + PAD + ROW * (i + 0.5), base = middle + 5, barY = middle - 7;
    const filled = Math.max(1, Math.round((tokens / peak) * cells));
    let dots = "";
    for (let c = filled + 1; c < cells; c++) for (let r = 0; r < 3; r++) dots += `M${barX + c * 6} ${barY + r * 6}h2v2h-2z`;
    parts.push(
      text(LEFT + 28, base, String(i + 1).padStart(2, "0"), { size: 13, fill: MUTED, weight: 400, font: MONO }),
      text(LEFT + 62, base, name, { size: 14 }),
      `<path fill="#fff" fill-opacity=".16" d="${dots}"/>`,
      `<rect x="${barX}" y="${barY}" width="${filled > 1 ? filled * 6 - 4 : 6}" height="14" fill="${COLORS[i]}"/>`,
      text(LEFT + 806, base, compact(tokens), { size: 13, anchor: "end", font: MONO }),
      text(RIGHT - 28, base, `${((tokens / range.tokens) * 100).toFixed(1)}%`, { size: 13, fill: MUTED, weight: 400, anchor: "end", font: MONO }),
    );
  });

  parts.push(
    text(WIDTH / 2 - 14, bottom + 35, "Used with", { size: 12, fill: MUTED, anchor: "end" }),
    `<g transform="translate(${WIDTH / 2 - 6} ${bottom + 24}) scale(${1 / 3})">${OPENCODE_LOGO.map(({ fill, d }) => `<path fill="${fill}" d="${d}"/>`).join("")}</g>`,
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${h}" viewBox="0 0 ${WIDTH} ${h}">${parts.join("")}</svg>`;
}

export function renderCard(range: UsageRange, title: string, config: Pick<SiteConfig, "siteTitle" | "siteHost">) {
  return new Resvg(svg(range, title, config), {
    fitTo: { mode: "zoom", value: SCALE },
    font: {
      loadSystemFonts: false,
      defaultFontFamily: "Inter",
      fontFiles: ["Inter-Regular", "Inter-Medium", "JetBrainsMono-Regular", "JetBrainsMono-Medium"].map((name) => join(import.meta.dir, `fonts/${name}.ttf`)),
    },
  }).render().asPng();
}
