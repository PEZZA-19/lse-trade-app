import type { AppointmentListItemDto } from '@lse/shared';
import type { OutboxOp } from '../../offline/outbox';

/** An appointment as the Schedule shows it: `pending` if this device has a change not yet sent. */
export type ShownAppointment = AppointmentListItemDto & { pending?: boolean };

const BOOKING = /^\/jobs\/([^/]+)\/appointments$/;
const MOVE = /^\/appointments\/([^/]+)$/;

const WAITING_STAGE: AppointmentListItemDto['stage'] = {
  id: 'pending',
  systemKey: null,
  name: 'Waiting to sync',
  colour: 'grey',
  isActive: true,
};

/**
 * Lays this device's unsent bookings and moves (the outbox) over the appointments we have, so
 * they're still on the Schedule after a reload with no signal. Bookings show as their own
 * "waiting" items; moves show where they were moved to. Refused ones are left to the Sync screen.
 */
export function overlayPending(
  list: AppointmentListItemDto[],
  ops: readonly OutboxOp[],
  range: [Date, Date],
  nameOf: (userId: string) => string | null,
): ShownAppointment[] {
  const out: ShownAppointment[] = list.map((a) => ({ ...a }));
  for (const op of ops) {
    if (op.kind !== 'action' || op.status !== 'pending') continue;
    const c = op.changes as { startsAt?: string; endsAt?: string; userId?: string | null };
    if (op.method === 'PATCH' && MOVE.test(op.path)) {
      const id = MOVE.exec(op.path)![1];
      const a = out.find((x) => x.id === id);
      if (!a) continue;
      if (c.startsAt) a.startsAt = new Date(c.startsAt).toISOString();
      if (c.endsAt) a.endsAt = new Date(c.endsAt).toISOString();
      if (c.userId !== undefined) {
        a.userId = c.userId;
        a.userName = c.userId ? nameOf(c.userId) : null;
      }
      a.pending = true;
    } else if ((op.method ?? 'POST') === 'POST' && BOOKING.test(op.path)) {
      if (!c.startsAt || !c.endsAt) continue;
      const startsAt = new Date(c.startsAt).toISOString();
      const endsAt = new Date(c.endsAt).toISOString();
      if (!(startsAt < range[1].toISOString() && endsAt > range[0].toISOString())) continue;
      out.push({
        id: `pending:${op.id}`,
        jobId: BOOKING.exec(op.path)![1]!,
        jobNumber: String(op.meta?.jobNumber ?? op.label.replace(/^Job /, '')),
        jobTitle: String(op.meta?.jobTitle ?? ''),
        customerName: '',
        siteAddress: null,
        stage: WAITING_STAGE,
        startsAt,
        endsAt,
        userId: c.userId ?? null,
        userName: c.userId ? nameOf(c.userId) : null,
        pending: true,
      });
    }
  }
  return out.sort((x, y) => x.startsAt.localeCompare(y.startsAt));
}
