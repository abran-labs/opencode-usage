import type { CSSProperties } from "react";

import { RANGES, type RangeLabel } from "@/lib/ranges";
import { useUsage } from "@/lib/usage";

const ROWS = 8;
const COLORS = ["#ed6aff", "#a684ff", "#7c86ff", "#51a2ff", "#00d3f2", "#00d5be", "#00bc7d", "#9ae600"];

function compact(n: number) {
  for (const [size, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (n >= size) return (n / size).toFixed(n / size >= 100 ? 0 : 2) + unit;
  }
  return String(n);
}

export function UsagePanel({ range: label }: { range: RangeLabel }) {
  const ranges = useUsage();
  const range = ranges?.find((item) => item.label === label);
  const models = range?.models.slice(0, ROWS) ?? [];
  const peak = models[0]?.[1] ?? 1;
  const count = (n: number | undefined) => n?.toLocaleString("en-US") ?? "–";

  return (
    <section className="usage-panel" aria-busy={!ranges}>
      <header>
        <h1>
          Top models <span>{RANGES.find((item) => item.label === label)?.title}</span>
        </h1>
        <a href="https://opencode.ai" target="_blank" rel="noreferrer" aria-label="OpenCode">
          <svg viewBox="0 0 234 42" aria-hidden="true">
            <path fill="#4a4a4a" d="M18 30H6V18H18V30Z M48 30H36V18H48V30Z M84 24V30H66V24H84Z M108 36H96V18H108V36Z M144 30H126V18H144V30Z M168 30H156V18H168V30Z M198 30H186V18H198V30Z M234 24V30H216V24H234Z" />
            <path fill="#a0a0a0" d="M18 12H6V30H18V12ZM24 36H0V6H24V36Z M36 30H48V12H36V30ZM54 36H36V42H30V6H54V36Z M84 24H66V30H84V36H60V6H84V24ZM66 18H78V12H66V18Z M108 12H96V36H90V6H108V12ZM114 36H108V12H114V36Z" />
            <path fill="#fff" d="M144 12H126V30H144V36H120V6H144V12Z M168 12H156V30H168V12ZM174 36H150V6H174V36Z M198 12H186V30H198V12ZM204 36H180V6H198V0H204V36Z M216 12V18H228V12H216ZM234 24H216V30H234V36H210V6H234V24Z" />
          </svg>
        </a>
      </header>
      <dl>
        <div><dt>Tokens</dt><dd>{range ? compact(range.tokens) : "–"}</dd></div>
        <div><dt>Sessions</dt><dd>{count(range?.sessions)}</dd></div>
        <div><dt>Requests</dt><dd>{count(range?.requests)}</dd></div>
      </dl>
      <ol>
        {Array.from({ length: ROWS }, (_, i) => {
          const model = models[i];
          return (
            <li key={i} aria-hidden={model ? undefined : true} data-empty={range && !model ? "" : undefined}>
              <span className="rank">{String(i + 1).padStart(2, "0")}</span>
              <span className="name" title={model?.[0]}>{model?.[0]}</span>
              <span className="track">
                {model ? (
                  <span className="fill" style={{ "--ratio": model[1] / peak, "--color": COLORS[i] } as CSSProperties} />
                ) : null}
              </span>
              <span className="value">{model ? compact(model[1]) : null}</span>
              <span className="share">{model && range ? `${((model[1] / range.tokens) * 100).toFixed(1)}%` : null}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
