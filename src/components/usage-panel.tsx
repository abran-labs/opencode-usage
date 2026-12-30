import { type CSSProperties, useState } from "react";
import { TextMorph } from "torph/react";

import { CopyImageButton } from "@/components/copy-image-button";
import { OpenCodeLogo } from "@/components/opencode-logo";
import { RollingNumber, RollingTokens } from "@/components/rolling-number";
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
      <span className="name" title={name}>{name ? <TextMorph duration={500}>{name}</TextMorph> : null}</span>
      <span className="track">
        {tokens ? (
          <span className="fill" style={{ "--ratio": tokens / shown.peak, "--color": COLORS[index] } as CSSProperties} />
        ) : null}
        <span className="dots" />
      </span>
      <span className="value">{tokens ? <RollingTokens value={tokens} /> : null}</span>
      <span className="share">{tokens ? <RollingNumber value={(tokens / shown.total) * 100} digits={1} suffix="%" /> : null}</span>
    </li>
  );
}

export function UsagePanel({ initial }: { initial: InitialUsage }) {
  const label = useSelectedRange(initial.range);
  const ranges = useUsage(initial.usage);
  const range = ranges?.find((item) => item.label === label);
  const models = range?.models.slice(0, ROWS) ?? [];
  const peak = models[0]?.[1] ?? 1;

  return (
    <div>
      <h1 className="sr-only">AI usage, {RANGES.find((item) => item.label === label)?.title.toLowerCase()}</h1>
      <section className="usage-panel" aria-busy={!ranges}>
        <dl>
          <div><dt>Tokens</dt><dd>{range ? <RollingTokens value={range.tokens} /> : "–"}</dd></div>
          <div><dt>Sessions</dt><dd>{range ? <RollingNumber value={range.sessions} /> : "–"}</dd></div>
          <div><dt>Requests</dt><dd>{range ? <RollingNumber value={range.requests} /> : "–"}</dd></div>
        </dl>
        <ol>
          {Array.from({ length: ROWS }, (_, i) => (
            <ModelRow key={i} index={i} model={models[i]} peak={peak} total={range?.tokens ?? 1} loaded={!!range} />
          ))}
        </ol>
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
        <span aria-hidden="true" className="select-none text-border">|</span>
        <CopyImageButton range={label} />
      </div>
    </div>
  );
}
