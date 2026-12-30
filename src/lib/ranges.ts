// Labels match the ranges in usage.json (plugin/publish.py).
export const RANGES = [
  { label: "1 day", title: "Last day" },
  { label: "7 days", title: "Last 7 days" },
  { label: "30 days", title: "Last 30 days" },
  { label: "5 years", title: "Last 5 years" },
  { label: "All time", title: "All time" },
] as const;

export type RangeLabel = (typeof RANGES)[number]["label"];

export const DEFAULT_RANGE: RangeLabel = "30 days";

export const RANGE_COOKIE = "range";

/** The shareable image for a range, drawn by server/. */
export const cardPath = (label: string) => `/card/${label.toLowerCase().replace(" ", "-")}.png`;
