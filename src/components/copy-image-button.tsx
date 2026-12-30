import { IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { TextMorph } from "torph/react";

import { cardPath, type RangeLabel } from "@/lib/ranges";

const LABELS = { idle: "Copy image", copied: "Copied", failed: "Couldn't copy" };

async function fetchCard(range: RangeLabel) {
  const response = await fetch(cardPath(range), { cache: "no-store" });
  if (!response.ok) throw new Error(`Card request failed (${response.status})`);
  return response.blob();
}

export function CopyImageButton({ range }: { range: RangeLabel }) {
  const [state, setState] = useState<keyof typeof LABELS>("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  const copy = async () => {
    try {
      // Safari only allows the write if it starts inside the click, so hand it the pending image.
      await navigator.clipboard.write([new ClipboardItem({ "image/png": fetchCard(range) })]);
      setState("copied");
    } catch {
      setState("failed");
    }
  };

  const Icon = state === "copied" ? IconCheck : IconCopy;
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1.5 text-foreground transition-colors duration-150 hover:text-muted-foreground"
    >
      <Icon className="size-3.5" stroke={1.8} aria-hidden="true" />
      <TextMorph duration={300}>{LABELS[state]}</TextMorph>
      <span className="sr-only" aria-live="polite">{state === "idle" ? "" : LABELS[state]}</span>
    </button>
  );
}
