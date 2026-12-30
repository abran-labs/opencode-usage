import { useSyncExternalStore } from "react";

import { RANGE_COOKIE, type RangeLabel } from "@/lib/ranges";

// The nav and the chart are separate islands, so the choice lives outside React.
const listeners = new Set<() => void>();
let selected: RangeLabel | null = null;

export function selectRange(range: RangeLabel) {
  selected = range;
  // A cookie, so the server can send the page with this range already showing.
  document.cookie = `${RANGE_COOKIE}=${encodeURIComponent(range)}; path=/; max-age=31536000; samesite=lax`;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The chosen range, or the one the page was sent with. */
export const useSelectedRange = (initial: RangeLabel) =>
  useSyncExternalStore(subscribe, () => selected ?? initial, () => initial);
