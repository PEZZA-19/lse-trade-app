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
