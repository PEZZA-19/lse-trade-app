import { csvCell, formatQty, isLowStock, type PriceItemDto } from '@lse/shared';

/**
 * The Low Stock items as a spreadsheet to order from (S2): grouped by supplier, with how many
 * are in stock, the reorder level, and the last cost. "To order" is left for Joe to fill in.
 */
export function reorderCsv(items: PriceItemDto[]): string {
  const low = items
    .filter(isLowStock)
    .sort(
      (a, b) =>
        Number(!a.supplier) - Number(!b.supplier) ||
        (a.supplier ?? '').localeCompare(b.supplier ?? '') ||
        a.description.localeCompare(b.description),
    );
  const rows = [
    ['Supplier', 'Code', 'Description', 'Unit', 'In stock', 'Reorder at', 'Last cost', 'To order'],
    ...low.map((i) => [
      i.supplier ?? '',
      i.code ?? '',
      i.description,
      i.unit,
      formatQty(i.stockQtyMilli ?? 0),
      formatQty(i.reorderAtMilli ?? 0),
      (i.unitCostPence / 100).toFixed(2),
      '',
    ]),
  ];
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
