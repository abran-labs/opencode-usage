import { useSyncExternalStore } from "react";

export type UsageRange = {
  label: string;
  tokens: number;
  sessions: number;
  requests: number;
  models: [name: string, tokens: number][];
};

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

/** Live usage, or null until the first response. */
export const useUsage = () => useSyncExternalStore(subscribe, () => ranges, () => null);
