import { type CSSProperties, useState } from "react";
import { TextMorph } from "torph/react";

import { CopyImageButton } from "@/components/copy-image-button";
import { OpenCodeLogo } from "@/components/opencode-logo";
import { RollingNumber, RollingTokens } from "@/components/rolling-number";
import { compact } from "@/lib/compact";
import { RANGES } from "@/lib/ranges";
import { useSelectedRange } from "@/lib/selected-range";
import { type InitialUsage, type UsageRange, useUsage } from "@/lib/usage";

const ROWS = 8;
const COLORS = ["#ed6aff", "#a684ff", "#7c86ff", "#51a2ff", "#00d3f2", "#00d5be", "#00bc7d", "#9ae600"];

type ModelRowProps = {
  index: number;
  model: UsageRange["models"][number] | undefined;
  peak: number;
  total: number;
  loaded: boolean;
};

function ModelRow({ index, model, peak, total, loaded }: ModelRowProps) {
  // A row the new range doesn't fill fades out with what it last showed.
  const [last, setLast] = useState({ model, peak, total });
  if (model && (last.model !== model || last.peak !== peak || last.total !== total)) setLast({ model, peak, total });
  const shown = model ? { model, peak, total } : last;
  const [name, tokens] = shown.model ?? [];

  return (
    <li aria-hidden={model ? undefined : true} data-empty={loaded && !model ? "" : undefined}>
      <span className="rank">{String(index + 1).padStart(2, "0")}</span>
      <span className="name" title={name}>{name ? <TextMorph duration={300}>{name}</TextMorph> : null}</span>
      <span className="track">
        {tokens ? (
          <span className="fill" style={{ "--ratio": tokens / shown.peak, "--color": COLORS[index] } as CSSProperties} />
        ) : null}
        <span className="dots" />
      </span>
      <span className="value">{tokens ? compact(tokens) : null}</span>
      <span className="share">{tokens ? `${((tokens / shown.total) * 100).toFixed(1)}%` : null}</span>
    </li>
  );
}

export function UsagePanel({ initial, siteTitle = "AI usage" }: { initial: InitialUsage; siteTitle?: string }) {
  const label = useSelectedRange(initial.range);
  const ranges = useUsage(initial.usage);
  const range = ranges?.find((item) => item.label === label);
  const hasData = !!range && (range.tokens > 0 || range.sessions > 0 || range.requests > 0 || range.models.length > 0);
  const empty = ranges !== null && !hasData;
  const shown = hasData ? range : undefined;
  const models = shown?.models.slice(0, ROWS) ?? [];
  const peak = models[0]?.[1] ?? 1;

  return (
    <div>
      <h1 className="sr-only">{siteTitle}, {RANGES.find((item) => item.label === label)?.title.toLowerCase()}</h1>
      <section className="usage-panel" aria-busy={ranges === null}>
        <dl>
          <div><dt>Tokens</dt><dd>{shown ? <RollingTokens value={shown.tokens} /> : "–"}</dd></div>
          <div><dt>Sessions</dt><dd>{shown ? <RollingNumber value={shown.sessions} /> : "–"}</dd></div>
          <div><dt>Requests</dt><dd>{shown ? <RollingNumber value={shown.requests} /> : "–"}</dd></div>
        </dl>
        {empty ? (
          <div className="usage-empty" role="status">
            <p>{ranges?.length ? "No usage in this range yet" : "No usage published yet"}</p>
            <p>
              {ranges?.length
                ? "Choose another range or check back after the next publish."
                : "Totals appear here after the OpenCode plugin publishes your usage."}
            </p>
          </div>
        ) : (
          <ol>
            {Array.from({ length: ROWS }, (_, i) => (
              <ModelRow key={i} index={i} model={models[i]} peak={peak} total={shown?.tokens ?? 1} loaded={!!shown} />
            ))}
          </ol>
        )}
      </section>
      <div className="mt-4 flex items-center justify-center gap-3 text-xs font-medium text-muted-foreground">
        <p className="flex items-center gap-2">
          Used with
          <a
            className="transition-opacity duration-150 hover:opacity-70"
            href="https://opencode.ai"
            target="_blank"
            rel="noreferrer"
            aria-label="OpenCode"
          >
            <OpenCodeLogo className="h-[14px] w-[78px]" />
          </a>
        </p>
        {hasData ? (
          <>
            <span aria-hidden="true" className="select-none text-border">|</span>
            <CopyImageButton range={label} />
          </>
        ) : null}
      </div>
    </div>
  );
}
