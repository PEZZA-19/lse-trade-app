/** Side-by-side columns for overlapping appointments within one day (like Apple Calendar). */
export interface Placed<T> {
  item: T;
  col: number;
  cols: number;
}

export function layoutDay<T extends { startsAt: string; endsAt: string }>(items: T[]): Placed<T>[] {
  const sorted = [...items].sort(
    (a, b) => a.startsAt.localeCompare(b.startsAt) || b.endsAt.localeCompare(a.endsAt),
  );
  const out: Placed<T>[] = [];
  let cluster: Placed<T>[] = [];
  let clusterEnd = '';
  const close = () => {
    const cols = Math.max(1, ...cluster.map((p) => p.col + 1));
    for (const p of cluster) p.cols = cols;
    cluster = [];
  };
  for (const item of sorted) {
    if (cluster.length && item.startsAt >= clusterEnd) close();
    // First column whose last item has ended.
    const used = new Map<number, string>();
    for (const p of cluster) {
      const end = used.get(p.col);
      if (!end || p.item.endsAt > end) used.set(p.col, p.item.endsAt);
    }
    let col = 0;
    while (used.has(col) && used.get(col)! > item.startsAt) col++;
    const placed = { item, col, cols: 1 };
    cluster.push(placed);
    out.push(placed);
    if (item.endsAt > clusterEnd) clusterEnd = item.endsAt;
  }
  if (cluster.length) close();
  return out;
}

/** Shortest appointment the calendar makes by dragging (minutes). */
export const MIN_LENGTH_MIN = 15;

/**
 * New end time after dragging an appointment's bottom edge by `deltaMin` (already snapped).
 * Never shorter than 15 minutes, and never past midnight at the end of the start day (the grid
 * shows one day per column).
 */
export function resizedEnd(startsAt: Date, endsAt: Date, deltaMin: number): Date {
  const min = +startsAt + MIN_LENGTH_MIN * 60_000;
  const midnight = new Date(startsAt);
  midnight.setHours(24, 0, 0, 0);
  // An appointment that already runs past midnight keeps its end unless it's made shorter.
  const max = Math.max(+midnight, +endsAt);
  const next = +endsAt + deltaMin * 60_000;
  return new Date(Math.min(max, Math.max(min, next)));
}

/** Person filter on the Schedule: everyone (''), one person (their id) or nobody yet ('none'). */
export function filterByPerson<T extends { userId: string | null }>(items: T[], who: string): T[] {
  if (!who) return items;
  if (who === 'none') return items.filter((a) => !a.userId);
  return items.filter((a) => a.userId === who);
}
