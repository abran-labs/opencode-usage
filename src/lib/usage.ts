import { useSyncExternalStore } from "react";

import type { RangeLabel } from "@/lib/ranges";

export type UsageRange = {
  label: RangeLabel;
  tokens: number;
  sessions: number;
  requests: number;
  models: [name: string, tokens: number][];
};

/** What the server rendered the page with. */
export type InitialUsage = { range: RangeLabel; usage: UsageRange[] | null };

const POLL_MS = 2000;
const listeners = new Set<() => void>();
let ranges: readonly UsageRange[] | null = null;
let last = "";
let timer: ReturnType<typeof setTimeout> | undefined;

async function poll() {
  if (!document.hidden) {
    try {
      const response = await fetch("/usage.json", { cache: "no-cache" });
      const text = response.ok ? await response.text() : last;
      if (text !== last) {
        ranges = JSON.parse(text).ranges;
        last = text;
        for (const listener of listeners) listener();
      }
    } catch {
      // Offline or mid-deploy: keep the current numbers and try again.
    }
  }
  timer = listeners.size > 0 ? setTimeout(poll, POLL_MS) : undefined;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1 && timer === undefined) timer = setTimeout(poll);
  return () => {
    listeners.delete(listener);
  };
}

/** Live usage, starting from what the page was sent with. */
export const useUsage = (initial: UsageRange[] | null) =>
  useSyncExternalStore(subscribe, () => ranges ?? initial, () => initial);
