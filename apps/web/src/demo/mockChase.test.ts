import type { CustomerDetailDto, QuoteSummaryDto } from '@lse/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { handle, resetDemo } from './mockApi';

describe('demo: a customer’s own quote chase time (mirrors the server, Q53)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetDemo();
  });

  it('set on the customer, carried on their quotes, cleared again', async () => {
    const quotes = (await handle('GET', '/quotes', undefined)) as { items: QuoteSummaryDto[] };
    const q = quotes.items[0]!;
    expect(q.chaseAfterDays).toBeNull();
    const c = (await handle('PATCH', `/customers/${q.customerId}`, {
      chaseAfterDays: 21,
    })) as CustomerDetailDto;
    expect(c.chaseAfterDays).toBe(21);
    const again = (await handle('GET', `/quotes/${q.id}`, undefined)) as QuoteSummaryDto;
    expect(again.chaseAfterDays).toBe(21);
    await expect(
      handle('PATCH', `/customers/${q.customerId}`, { chaseAfterDays: 0 }),
    ).rejects.toBeTruthy();
    const cleared = (await handle('PATCH', `/customers/${q.customerId}`, {
      chaseAfterDays: null,
    })) as CustomerDetailDto;
    expect(cleared.chaseAfterDays).toBeNull();
  });
});
