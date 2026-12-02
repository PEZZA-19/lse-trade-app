import type { InvoiceSummaryDto } from '@lse/shared';
import { describe, expect, it } from 'vitest';
import { fold, matchInvoices } from './search';

const inv = (o: Partial<InvoiceSummaryDto>) =>
  ({
    id: o.number ?? 'x',
    number: null,
    jobNumber: '120',
    jobTitle: 'Barn rewire',
    customerName: 'Demo Farm',
    ...o,
  }) as InvoiceSummaryDto;

describe('search helpers', () => {
  it('folds case, accents and spaces', () => {
    expect(fold('  Lé   PORT ')).toBe('le port');
  });
  it('matches invoices by number, job or customer, up to the limit', () => {
    const list = [
      inv({ number: 'INV-0007' }),
      inv({ number: 'INV-0008', customerName: 'Hôtel Petit Champ' }),
      inv({ number: null, jobTitle: 'Shed lights', jobNumber: '131' }),
    ];
    expect(matchInvoices(list, 'inv-0007').map((i) => i.number)).toEqual(['INV-0007']);
    expect(matchInvoices(list, 'hotel').map((i) => i.number)).toEqual(['INV-0008']);
    expect(matchInvoices(list, '131').map((i) => i.jobTitle)).toEqual(['Shed lights']);
    expect(matchInvoices(list, 'demo', 1)).toHaveLength(1);
    expect(matchInvoices(list, '   ')).toEqual([]);
  });
});
