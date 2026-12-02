import { describe, expect, it } from 'vitest';
import type { AppointmentListItemDto } from '@lse/shared';
import type { OutboxOp } from '../../offline/outbox';
import { overlayPending } from './pending';

const appt = (id: string, s: string, e: string): AppointmentListItemDto => ({
  id,
  jobId: 'job-1',
  jobNumber: '123',
  jobTitle: 'Rewire',
  customerName: 'Demo Farm',
  siteAddress: null,
  stage: { id: 's', systemKey: 'scheduled', name: 'Booked in', colour: 'blue', isActive: true },
  startsAt: s,
  endsAt: e,
  userId: null,
  userName: null,
});
const op = (o: Partial<OutboxOp>): OutboxOp => ({
  id: 'op-1',
  kind: 'action',
  seq: 1,
  tenantId: 't',
  entity: 'job',
  entityId: 'job-2',
  label: 'Job 124',
  path: '/jobs/job-2/appointments',
  changes: {},
  base: {},
  baseVersion: 0,
  status: 'pending',
  attempts: 0,
  createdAt: '2026-12-02T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  ...o,
});
const day: [Date, Date] = [new Date('2026-12-02T00:00:00Z'), new Date('2026-12-03T00:00:00Z')];
const names = (id: string) => (id === 'sam' ? 'Sam Spark' : null);

describe('unsent bookings and moves on the Schedule', () => {
  it('shows a booking made with no signal as a waiting item, with its job and person', () => {
    const shown = overlayPending(
      [appt('a', '2026-12-02T08:00:00.000Z', '2026-12-02T09:00:00.000Z')],
      [
        op({
          changes: {
            startsAt: '2026-12-02T10:00:00.000Z',
            endsAt: '2026-12-02T11:00:00.000Z',
            userId: 'sam',
          },
          meta: { jobNumber: '124', jobTitle: 'Barn lights' },
        }),
      ],
      day,
      names,
    );
    expect(shown).toHaveLength(2);
    expect(shown[1]).toMatchObject({
      id: 'pending:op-1',
      jobId: 'job-2',
      jobNumber: '124',
      jobTitle: 'Barn lights',
      userName: 'Sam Spark',
      pending: true,
      stage: { name: 'Waiting to sync' },
    });
  });

  it('leaves out bookings on other days, and ones the server refused', () => {
    const changes = { startsAt: '2026-12-05T10:00:00.000Z', endsAt: '2026-12-05T11:00:00.000Z' };
    expect(overlayPending([], [op({ changes })], day, names)).toHaveLength(0);
    const today = { startsAt: '2026-12-02T10:00:00.000Z', endsAt: '2026-12-02T11:00:00.000Z' };
    expect(overlayPending([], [op({ changes: today, status: 'failed' })], day, names)).toHaveLength(
      0,
    );
  });

  it('shows an unsent move where it was moved to', () => {
    const shown = overlayPending(
      [appt('a', '2026-12-02T08:00:00.000Z', '2026-12-02T09:00:00.000Z')],
      [
        op({
          method: 'PATCH',
          path: '/appointments/a',
          changes: {
            startsAt: '2026-12-02T13:00:00.000Z',
            endsAt: '2026-12-02T14:30:00.000Z',
            userId: 'sam',
          },
        }),
      ],
      day,
      names,
    );
    expect(shown[0]).toMatchObject({
      startsAt: '2026-12-02T13:00:00.000Z',
      endsAt: '2026-12-02T14:30:00.000Z',
      userName: 'Sam Spark',
      pending: true,
    });
  });

  it('ignores edits, assignments and timer actions', () => {
    const list = [appt('a', '2026-12-02T08:00:00.000Z', '2026-12-02T09:00:00.000Z')];
    const shown = overlayPending(
      list,
      [
        op({ path: '/jobs/job-2/assignees', changes: { userId: 'sam' } }),
        op({ path: '/jobs/job-2/timer/start', changes: { at: '2026-12-02T10:00:00.000Z' } }),
        op({ kind: 'edit', path: '/jobs/job-2', changes: { stageId: 'x' } }),
      ],
      day,
      names,
    );
    expect(shown).toEqual(list);
  });
});
