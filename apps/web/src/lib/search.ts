import type { InvoiceSummaryDto } from '@lse/shared';

/** Lower case, accents and runs of spaces ignored ("Lé  Port" finds "le port"). */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Invoices have no server search: match the number, job and customer on the loaded list. */
export function matchInvoices(
  list: readonly InvoiceSummaryDto[],
  q: string,
  limit = 5,
): InvoiceSummaryDto[] {
  const want = fold(q);
  if (!want) return [];
  return list
    .filter((i) =>
      fold([i.number ?? '', i.jobNumber, i.jobTitle, i.customerName].join(' ')).includes(want),
    )
    .slice(0, limit);
}

/**
 * With no signal: everything of one kind already on this phone (every cached list page and
 * search), without repeats, matched on the given fields. Lets search work offline for anything
 * that has been opened or listed before.
 */
export function matchCached<T extends { id: string }>(
  pages: readonly unknown[],
  q: string,
  text: (item: T) => (string | null | undefined)[],
  limit = 5,
): T[] {
  const want = fold(q);
  if (!want) return [];
  const seen = new Map<string, T>();
  for (const p of pages) {
    const items = Array.isArray(p)
      ? p
      : p && typeof p === 'object' && Array.isArray((p as { items?: unknown }).items)
        ? (p as { items: unknown[] }).items
        : [];
    for (const it of items as T[]) if (it?.id && !seen.has(it.id)) seen.set(it.id, it);
  }
  return [...seen.values()]
    .filter((it) => fold(text(it).filter(Boolean).join(' ')).includes(want))
    .slice(0, limit);
}
