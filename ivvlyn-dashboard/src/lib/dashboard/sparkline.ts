/** Seven-point trend for stat cards — ramps toward `end` so charts feel alive with real endpoints. */
export function sparklineToward(end: number, points = 7): number[] {
  const e = Math.max(0, Math.round(end));
  if (e === 0) return [3, 5, 4, 6, 5, 7, 6];
  const start = Math.max(1, Math.round(e * 0.35));
  return Array.from({ length: points }, (_, i) =>
    Math.round(start + ((e - start) * i) / (points - 1)),
  );
}
