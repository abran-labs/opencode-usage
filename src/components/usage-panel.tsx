import type { CSSProperties } from "react";

import { CopyImageButton } from "@/components/copy-image-button";
import { compact } from "@/lib/compact";
import { RANGES, type RangeLabel } from "@/lib/ranges";
import { useUsage } from "@/lib/usage";

const ROWS = 8;
const COLORS = ["#ed6aff", "#a684ff", "#7c86ff", "#51a2ff", "#00d3f2", "#00d5be", "#00bc7d", "#9ae600"];

export function UsagePanel({ range: label }: { range: RangeLabel }) {
  const ranges = useUsage();
  const range = ranges?.find((item) => item.label === label);
  const models = range?.models.slice(0, ROWS) ?? [];
  const peak = models[0]?.[1] ?? 1;
  const count = (n: number | undefined) => n?.toLocaleString("en-US") ?? "–";

  return (
    <div>
      <h1 className="mb-6 text-center text-2xl font-medium">
        AI usage<span className="sr-only">, {RANGES.find((item) => item.label === label)?.title.toLowerCase()}</span>
      </h1>
      <section className="usage-panel" aria-busy={!ranges}>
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
                  <span className="dots" />
                </span>
                <span className="value">{model ? compact(model[1]) : null}</span>
                <span className="share">{model && range ? `${((model[1] / range.tokens) * 100).toFixed(1)}%` : null}</span>
              </li>
            );
          })}
        </ol>
      </section>
      <div className="mt-4 flex items-center justify-center gap-3 text-xs font-medium text-muted-foreground">
        <p>
          Used with{" "}
          <a
            className="text-foreground underline-offset-4 hover:underline"
            href="https://opencode.ai"
            target="_blank"
            rel="noreferrer"
          >
            OpenCode
          </a>
        </p>
        <span aria-hidden="true" className="select-none text-border">|</span>
        <CopyImageButton range={label} />
      </div>
    </div>
  );
}
