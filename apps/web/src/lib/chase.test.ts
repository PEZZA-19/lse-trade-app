import { describe, expect, it } from 'vitest';
import type { QuoteSummaryDto } from '@lse/shared';
import { quotesToChase } from './chase';

const q = (id: string, status: QuoteSummaryDto['status'], sentAt: string | null) =>
  ({ id, status, sentAt }) as QuoteSummaryDto;

describe('quotesToChase', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  it('keeps sent quotes waiting a week or more, oldest first', () => {
    const r = quotesToChase(
      [
        q('a', 'sent', '2026-11-25T12:00:00Z'), // 7 days
        q('b', 'sent', '2026-11-25T12:00:01Z'), // 6 days 23:59:59
        q('c', 'sent', '2026-11-01T09:00:00Z'), // 31 days
        q('d', 'accepted', '2026-11-01T09:00:00Z'),
        q('e', 'draft', null),
        q('f', 'sent', null),
      ],
      now,
    );
    expect(r.map((x) => [x.id, x.daysWaiting])).toEqual([
      ['c', 31],
      ['a', 7],
    ]);
  });
  it('takes another threshold', () => {
    expect(quotesToChase([q('b', 'sent', '2026-11-30T12:00:00Z')], now, 2)).toHaveLength(1);
  });
  it('uses the customer’s own chase time when they have one (Q53)', () => {
    const own = (id: string, sentAt: string, chaseAfterDays: number | null) =>
      ({ ...q(id, 'sent', sentAt), chaseAfterDays }) as QuoteSummaryDto;
    const r = quotesToChase(
      [
        own('quick', '2026-11-29T12:00:00Z', 3), // 3 days, customer chases after 3: shown
        own('patient', '2026-11-22T12:00:00Z', 14), // 10 days, customer waits 14: not yet
        own('usual', '2026-11-25T12:00:00Z', null), // 7 days, the usual 7: shown
      ],
      now,
    );
    expect(r.map((x) => x.id)).toEqual(['usual', 'quick']);
  });
});
