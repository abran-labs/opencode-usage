const UNITS = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const;

/** 23941601091 -> { value: 23.94, digits: 2, unit: "B" } */
export function compactParts(n: number) {
  for (const [size, unit] of UNITS) {
    if (n >= size) return { value: n / size, digits: n / size >= 100 ? 0 : 2, unit };
  }
  return { value: n, digits: 0, unit: "" };
}

/** 23941601091 -> "23.94B" */
export function compact(n: number) {
  const { value, digits, unit } = compactParts(n);
  return value.toFixed(digits) + unit;
}
