import type { AppointmentListItemDto } from '@lse/shared';

type Booked = Pick<
  AppointmentListItemDto,
  'id' | 'jobId' | 'jobNumber' | 'jobTitle' | 'startsAt' | 'endsAt' | 'userId'
>;

/**
 * Other appointments the same person already has that overlap [startsAt, endsAt), earliest
 * first. Touching ends (one finishes at 10:00, the next starts at 10:00) don't clash. Nobody
 * chosen ("Anyone") never clashes. A warning only: the booking can still go ahead (Q50 default).
 */
export function findClashes(
  booked: readonly Booked[],
  want: { userId: string | null; startsAt: Date; endsAt: Date; exceptId?: string },
): Booked[] {
  if (!want.userId) return [];
  const a = +want.startsAt;
  const b = +want.endsAt;
  return booked
    .filter(
      (x) =>
        x.userId === want.userId &&
        x.id !== want.exceptId &&
        +new Date(x.startsAt) < b &&
        +new Date(x.endsAt) > a,
    )
    .sort((x, y) => +new Date(x.startsAt) - +new Date(y.startsAt));
}
