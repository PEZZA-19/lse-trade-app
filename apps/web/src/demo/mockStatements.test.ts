import type { BusinessDocument, InvoiceSummaryDto, StatementSummaryDto } from '@lse/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { handle, resetDemo } from './mockApi';

const get = <T>(p: string) => handle('GET', p, undefined) as Promise<T>;

describe('demo statements for everyone (mirror GET /api/invoices/statements)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetDemo();
  });

  it('one row per customer who owes, matching their own statement and the unpaid invoices', async () => {
    const rows = await get<StatementSummaryDto[]>('/invoices/statements');
    const unpaid = (await get<InvoiceSummaryDto[]>('/invoices?filter=outstanding')).filter(
      (i) => i.number && i.balancePence > 0,
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.reduce((t, r) => t + r.owedPence, 0)).toBe(
      unpaid.reduce((t, i) => t + i.balancePence, 0),
    );
    const names = rows.map((r) => r.customerName);
    expect(names).toEqual(
      [...names].sort((a, b) => a.localeCompare(b, 'en-GB', { sensitivity: 'base' })),
    );
    for (const r of rows) {
      const doc = await get<BusinessDocument>(`/invoices/statement/${r.customerId}/document`);
      expect(doc.totals[0]!.pence).toBe(r.owedPence);
    }
    const docs = await get<BusinessDocument[]>('/invoices/statements/documents');
    expect(docs).toHaveLength(rows.length);
    expect(docs.every((d) => d.kind === 'statement')).toBe(true);
  });
});
