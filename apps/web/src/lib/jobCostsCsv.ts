import { csvCell, formatQty, type JobCostingDto, type JobDetailDto } from '@lse/shared';
import { isoDay } from '../screens/MyTimeScreen';

/** Pence as a plain number for spreadsheets: 12345 → "123.45", −50 → "-0.50"; null → "". */
const money = (p: number | null) =>
  p === null ? '' : (p < 0 ? '-' : '') + (Math.abs(p) / 100).toFixed(2);

const SOURCE: Record<JobDetailDto['lines'][number]['source'], string> = {
  quote: 'Quoted',
  manual: 'Added by hand',
  supplier_bill: 'Supplier bill',
};
const KIND: Record<JobDetailDto['lines'][number]['kind'], string> = {
  labour: 'Labour',
  material: 'Material',
  carriage: 'Carriage',
  pc_sum: 'PC sum',
};

/**
 * One job's costs, line by line, for checking in a spreadsheet (Quote vs Actual in detail):
 * every time entry (hours × that person's cost rate, and at charge-out), every job line
 * (quoted, by hand, from supplier bills: cost and sell), then the same totals as the screen.
 * Amounts are plain numbers in pounds, without £, so they add up in a spreadsheet.
 */
export function jobCostsCsv(job: JobDetailDto, c: JobCostingDto): string {
  const head = [
    'Section',
    'Date',
    'Item',
    'Quantity',
    'Unit',
    'Cost each',
    'Cost',
    'Sell each',
    'Sell',
  ];
  const rows: string[][] = [[`${job.number} ${job.title}`, '', job.customerName], [], head];
  const rate = new Map(c.labour.map((l) => [l.userId, l]));
  const sheets = [...job.timesheets].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  for (const t of sheets) {
    const r = rate.get(t.userId);
    const hours = t.minutes / 60;
    rows.push([
      'Time',
      isoDay(new Date(t.startedAt)),
      t.userName + (t.note ? ` (${t.note})` : ''),
      hours.toFixed(2),
      'h',
      money(r ? r.ratePence : null),
      money(r ? Math.round((t.minutes * r.ratePence) / 60) : null),
      money(r ? r.chargeOutRatePence : null),
      money(r ? Math.round((t.minutes * r.chargeOutRatePence) / 60) : null),
    ]);
  }
  for (const l of [...job.lines].sort((a, b) => a.position - b.position)) {
    const cost =
      l.unitCostPence === null ? null : Math.round((l.unitCostPence * l.qtyMilli) / 1000);
    rows.push([
      `${SOURCE[l.source]} · ${KIND[l.kind]}`,
      '',
      l.description,
      formatQty(l.qtyMilli),
      '',
      money(l.unitCostPence),
      money(cost),
      money(l.unitSellPence),
      money(l.totalPence),
    ]);
  }
  const p = c.profit;
  const total = (label: string, pence: number) => ['Total', '', label, '', '', '', money(pence)];
  rows.push(
    [],
    total(
      p.quotedPence === null ? 'Revenue (job lines, not quoted)' : 'Revenue (quote, ex VAT)',
      p.revenuePence,
    ),
    total('Labour quoted', c.quoted.labourPence),
    total('Labour at cost', p.labourPence),
    total('Labour at charge-out', p.chargeOutPence),
    total('Materials quoted (sell)', c.quoted.materialsPence),
    total('Materials actual (cost)', p.materialsCostPence),
    total('Invoiced so far (ex VAT)', p.invoicedPence),
  );
  if (p.creditUsedPence > 0)
    rows.push(total('Customer credit used (lowers cost)', -p.creditUsedPence));
  rows.push(
    total('Profit so far', p.profitPence),
    total('Expected cost', p.expectedCostPence),
    total('Expected profit', p.expectedProfitPence),
  );
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
