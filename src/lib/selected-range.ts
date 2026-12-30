import { useSyncExternalStore } from "react";

import { DEFAULT_RANGE, type RangeLabel } from "@/lib/ranges";

// The nav and the chart are separate islands, so the choice lives outside React.
const listeners = new Set<() => void>();
let selected = DEFAULT_RANGE;

export function selectRange(range: RangeLabel) {
  selected = range;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSelectedRange = () => useSyncExternalStore(subscribe, () => selected, () => DEFAULT_RANGE);
