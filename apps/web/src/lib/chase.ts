import { DEFAULT_CHASE_AFTER_DAYS, type QuoteSummaryDto } from '@lse/shared';

/** Sent quotes count as waiting on the customer after this many days (a reversible default). */
export const CHASE_AFTER_DAYS = DEFAULT_CHASE_AFTER_DAYS;

const DAY = 86_400_000;

/**
 * Quotes sent at least `days` whole days ago (or the customer's own chase time, Q53) and still
 * not answered, oldest first, with how many days they've waited.
 */
export function quotesToChase(
  quotes: QuoteSummaryDto[],
  now: Date,
  days = CHASE_AFTER_DAYS,
): (QuoteSummaryDto & { daysWaiting: number })[] {
  return quotes
    .filter((q) => q.status === 'sent' && q.sentAt)
    .map((q) => ({ ...q, daysWaiting: Math.floor((now.getTime() - Date.parse(q.sentAt!)) / DAY) }))
    .filter((q) => q.daysWaiting >= (q.chaseAfterDays ?? days))
    .sort((a, b) => b.daysWaiting - a.daysWaiting);
}
