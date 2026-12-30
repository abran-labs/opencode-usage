import { useLayoutEffect, useRef, useState } from "react";

import { RANGES } from "@/lib/ranges";
import { selectRange, useSelectedRange } from "@/lib/selected-range";
import { type InitialUsage, useUsage } from "@/lib/usage";
import { cn } from "@/lib/utils";

// The shared site nav (Lilt's marketing-nav.tsx), switching the chart in place instead of linking to pages.

const tabClass =
  "relative inline-flex h-8 items-center justify-center whitespace-nowrap px-1 text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground transition-colors duration-200 hover:text-primary aria-pressed:text-foreground";

const underlineClass =
  "pointer-events-none absolute bottom-1 h-px rounded-full bg-primary shadow-[0_0_10px_color-mix(in_srgb,hsl(var(--primary))_70%,transparent),0_0_22px_color-mix(in_srgb,hsl(var(--primary))_35%,transparent)]";

export function RangeNav({ initial }: { initial: InitialUsage }) {
  const selected = useSelectedRange(initial.range);
  const hasYears = useUsage(initial.usage)?.some((range) => range.label === "5 years") ?? false;
  const ranges = RANGES.filter((range) => range.label !== "5 years" || hasYears);
  const rowRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const [animate, setAnimate] = useState(false);

  useLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const label = row.querySelector('[aria-pressed="true"] > span');
      if (!label) return;
      const rect = label.getBoundingClientRect();
      const width = Math.max(14, Math.round(rect.width - 8));
      const left = rect.left - row.getBoundingClientRect().left + (rect.width - width) / 2 - 1;
      setBar((previous) => (previous?.left === left && previous.width === width ? previous : { left, width }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    // Transitions start one frame later so the bar doesn't slide in on first paint.
    const frame = requestAnimationFrame(() => setAnimate(true));
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [selected, hasYears]);

  return (
    // The wrapper sets the same height on the page as the other sites' nav.
    <div>
      <nav className="absolute left-1/2 -translate-x-1/2" aria-label="Time range">
        {/* Five ranges only fit a phone with tighter spacing. */}
        <div ref={rowRef} className={cn("relative flex items-center gap-3", hasYears && "max-md:gap-2")}>
          {ranges.map(({ label }, index) => (
            <span key={label} className="contents">
              {index > 0 ? (
                <span aria-hidden="true" className="select-none text-xs text-border/70">
                  |
                </span>
              ) : null}
              <button
                type="button"
                aria-pressed={label === selected}
                className={cn(tabClass, hasYears && "max-md:px-0 max-md:text-[10px] max-md:tracking-[0.06em]")}
                onClick={() => selectRange(label)}
              >
                <span className="relative inline-flex h-full items-center">
                  {label}
                  {/* Paint against the label until the measured sliding bar takes over. */}
                  {label === selected && !bar ? (
                    <span
                      aria-hidden="true"
                      className={underlineClass}
                      style={{ left: "-2px", right: 0, marginInline: "auto", width: "max(14px, round(nearest, 100% - 8px, 1px))" }}
                    />
                  ) : null}
                </span>
              </button>
            </span>
          ))}
          {bar ? (
            <span
              aria-hidden="true"
              className={cn(underlineClass, animate && "transition-[left,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]")}
              style={bar}
            />
          ) : null}
        </div>
      </nav>
    </div>
  );
}
