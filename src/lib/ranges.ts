// Labels match the ranges in usage.json.
export const RANGES = [
  { label: "1 day", title: "Last day", href: "/1-day/" },
  { label: "7 days", title: "Last 7 days", href: "/7-days/" },
  { label: "30 days", title: "Last 30 days", href: "/" },
  { label: "5 years", title: "Last 5 years", href: "/5-years/" },
  { label: "All time", title: "All time", href: "/all-time/" },
] as const;

export type RangeLabel = (typeof RANGES)[number]["label"];

/** The shareable image for a range, drawn by server/. */
export const cardPath = (label: string) => `/card/${label.toLowerCase().replace(" ", "-")}.png`;
