// The shareable image: link embeds and the page's copy button both use it.
// Bar colors and dot grid from OpenCode's stats page (MIT).
import { Resvg } from "@resvg/resvg-js";
import { join } from "node:path";

import { compact } from "../src/lib/compact";
import type { UsageRange } from "../src/lib/usage";

export type { UsageRange };

const ROWS = 8;
const LINE = "#2d2d2d", TEXT = "#fff", MUTED = "#d4d4d4", FAINT = "#808080";
const COLORS = ["#ed6aff", "#a684ff", "#7c86ff", "#51a2ff", "#00d3f2", "#00d5be", "#00bc7d", "#9ae600"];
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

function svg(range: UsageRange, title: string) {
  const models = range.models.slice(0, ROWS);
  const peak = models[0]?.[1] ?? 1;
  const width = 1200, height = 760, left = 40, right = 1160, top = 40, stats = 136, rows = 264, bottom = 720;
  const text = (x: number, y: number, value: string, size: number, fill: string, weight = 400, anchor = "start") =>
    `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${escape(value)}</text>`;
  const third = (i: number) => Math.round(left + ((right - left) / 3) * i);

  const lines = [
    ...[left, right].map((x) => `M${x + 0.5} 0V${height}`),
    ...[top, bottom].map((y) => `M0 ${y + 0.5}H${width}`),
    ...[stats, rows].map((y) => `M${left} ${y + 0.5}H${right}`),
    ...[1, 2].map((i) => `M${third(i) + 0.5} ${stats}V${rows}`),
  ];
  const parts = [
    `<rect width="${width}" height="${height}" fill="#161616"/><path d="${lines.join("")}" stroke="${LINE}" fill="none"/>`,
    `<text x="80" y="98" font-size="26" font-weight="500" fill="${TEXT}">AI usage<tspan dx="14" font-weight="400" fill="${FAINT}">${escape(title)}</tspan></text>`,
    text(1120, 98, "usage.example.com", 17, FAINT, 400, "end"),
  ];
  [["Tokens", compact(range.tokens)], ["Sessions", range.sessions.toLocaleString("en-US")], ["Requests", range.requests.toLocaleString("en-US")]]
    .forEach(([label, value], i) => parts.push(text(third(i) + 40, stats + 42, label!, 14, FAINT), text(third(i) + 40, stats + 90, value!, 38, TEXT, 500)));

  // Bars snap to a 6px dot grid; the unused part of each track stays dotted.
  const cells = 92, barX = 388;
  models.forEach(([name, tokens], i) => {
    const middle = rows + 53 + i * 50, base = middle + 6, barY = middle - 10;
    const filled = Math.max(1, Math.round((tokens / peak) * cells));
    let dots = "";
    for (let c = filled + 1; c < cells; c++) for (let r = 0; r < 4; r++) dots += `M${barX + c * 6} ${barY + r * 6}h2v2h-2z`;
    parts.push(
      text(80, base, String(i + 1).padStart(2, "0"), 16, FAINT),
      text(124, base, name, 17, i < 3 ? TEXT : MUTED, 500),
      `<path fill="#3a3a3a" d="${dots}"/>`,
      `<rect x="${barX}" y="${barY}" width="${filled > 1 ? filled * 6 - 4 : 6}" height="20" fill="${COLORS[i]}"/>`,
      text(1040, base, compact(tokens), 17, TEXT, 500, "end"),
      text(1120, base, `${((tokens / range.tokens) * 100).toFixed(1)}%`, 16, FAINT, 400, "end"),
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="JetBrains Mono">${parts.join("")}</svg>`;
}

export function renderCard(range: UsageRange, title: string) {
  return new Resvg(svg(range, title), {
    fitTo: { mode: "zoom", value: 2 },
    font: {
      loadSystemFonts: false,
      defaultFontFamily: "JetBrains Mono",
      fontFiles: ["Regular", "Medium"].map((w) => join(import.meta.dir, `fonts/JetBrainsMono-${w}.ttf`)),
    },
  }).render().asPng();
}
