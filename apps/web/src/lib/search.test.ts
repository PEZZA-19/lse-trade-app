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

describe('matchCached (search with no signal)', () => {
  it('searches every cached page once, lists and pages alike', async () => {
    const { matchCached } = await import('./search');
    const a = { id: '1', title: 'Barn rewire', customerName: 'Demo Farm' };
    const b = { id: '2', title: 'Shed lights', customerName: 'Hôtel' };
    const pages = [{ items: [a, b], total: 2 }, { items: [a] }, [b], undefined, { nope: 1 }];
    const text = (j: typeof a) => [j.title, j.customerName];
    expect(matchCached(pages, 'barn', text)).toEqual([a]);
    expect(matchCached(pages, 'hotel', text)).toEqual([b]);
    expect(matchCached(pages, 'e', text)).toHaveLength(2);
    expect(matchCached(pages, ' ', text)).toEqual([]);
  });
});
