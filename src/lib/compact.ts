/** 23941601091 -> "23.94B" */
export function compact(n: number) {
  for (const [size, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
    if (n >= size) return (n / size).toFixed(n / size >= 100 ? 0 : 2) + unit;
  }
  return String(n);
}
