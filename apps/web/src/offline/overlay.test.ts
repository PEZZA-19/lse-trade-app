import type { JobStageRef, QuoteDetailDto, QuoteSummaryDto } from '@lse/shared';
import { describe, expect, it } from 'vitest';
import type { OutboxOp } from './outbox';
import { overlayJob, overlayParts, overlayQuoteRow, pendingAdds, pendingEdits } from './overlay';

let seq = 0;
const op = (o: Partial<OutboxOp>): OutboxOp => ({
  id: `op-${++seq}`,
  seq,
  tenantId: 't',
  entity: 'job',
  entityId: 'job-1',
  label: 'Job 123',
  path: '/jobs/job-1',
  changes: {},
  base: {},
  baseVersion: 1,
  status: 'pending',
  attempts: 0,
  createdAt: '2026-12-02T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  ...o,
});
const stage = (id: string, name: string): JobStageRef => ({
  id,
  systemKey: null,
  name,
  colour: 'grey',
  isActive: true,
});
const STAGES = [stage('s1', 'Unassigned'), stage('s2', 'On Hold')];

describe('pending edits from the outbox', () => {
  it('merges edits per record, latest value wins, and ignores one-off actions', () => {
    const edits = pendingEdits(
      [
        op({ changes: { stageId: 's2' } }),
        op({ kind: 'action', path: '/jobs/job-1/timer/start', changes: { at: 'x' } }),
        op({ changes: { title: 'New title', stageId: 's1' } }),
        op({ entity: 'quote', entityId: 'q-1', changes: { title: 'Q' } }),
      ],
      'job',
    );
    expect([...edits.keys()]).toEqual(['job-1']);
    expect(edits.get('job-1')).toEqual({
      changes: { stageId: 's1', title: 'New title' },
      state: 'waiting',
    });
  });

  it('says it needs attention if any of them hit a conflict or was refused', () => {
    const edits = pendingEdits(
      [op({ changes: { stageId: 's2' }, status: 'conflict' }), op({ changes: { title: 'x' } })],
      'job',
    );
    expect(edits.get('job-1')!.state).toBe('attention');
  });
});

describe('overlay on a job', () => {
  const job = { id: 'job-1', title: 'Old', stage: STAGES[0]!, customerName: 'Demo Farm' };
  it('shows the unsent stage and title, marked as waiting', () => {
    const shown = overlayJob(
      job,
      { changes: { stageId: 's2', title: 'New' }, state: 'waiting' },
      STAGES,
    );
    expect(shown).toMatchObject({ title: 'New', stage: { name: 'On Hold' }, syncState: 'waiting' });
    expect(job.title).toBe('Old'); // the cached copy isn't changed
  });
  it('keeps the cached stage if the stage list isn’t loaded yet, and is untouched with no edits', () => {
    expect(
      overlayJob(job, { changes: { stageId: 's2' }, state: 'waiting' }, undefined).stage.name,
    ).toBe('Unassigned');
    expect(overlayJob(job, undefined, STAGES)).toBe(job);
  });
});

describe('overlay on a quote list row', () => {
  const row = { id: 'q-1', title: 'Rewire', totalPence: 10_000 } as QuoteSummaryDto;
  const detail = {
    current: { defaultMarkupBp: 13000, acceptedOptions: [] },
  } as unknown as QuoteDetailDto;
  const lines = [
    { kind: 'labour', description: 'Labour', qtyMilli: 2000, unitPricePence: 4500 },
    { kind: 'material', description: 'Cable', qtyMilli: 1000, unitCostPence: 1000 },
    {
      kind: 'material',
      description: 'Extra',
      qtyMilli: 1000,
      unitPricePence: 999,
      optionLabel: 'A',
    },
  ];
  it('works the total out again from the unsent lines when the quote is on this device', () => {
    const shown = overlayQuoteRow(
      row,
      { changes: { lines, title: 'Rewire v2' }, state: 'waiting' },
      detail,
    );
    // 2 h × £45 + £10 × 1.3; the optional extra isn't accepted.
    expect(shown).toMatchObject({
      title: 'Rewire v2',
      totalPence: 9000 + 1300,
      syncState: 'waiting',
    });
  });
  it('keeps the last synced total (marked waiting) when it can’t work it out', () => {
    const shown = overlayQuoteRow(row, { changes: { lines }, state: 'waiting' }, undefined);
    expect(shown).toMatchObject({ totalPence: 10_000, syncState: 'waiting' });
  });
});

describe('pendingAdds', () => {
  it('lists unsent adds to one path, oldest first, and marks failed ones', () => {
    const ops = [
      op({ kind: 'action', path: '/jobs/job-1/notes', changes: { body: 'second' }, seq: 50 }),
      op({ kind: 'action', path: '/jobs/job-1/notes', changes: { body: 'first' }, seq: 40 }),
      op({
        kind: 'action',
        path: '/jobs/job-1/notes',
        changes: { body: 'refused' },
        seq: 60,
        status: 'failed',
      }),
      op({ kind: 'action', path: '/jobs/job-2/notes', changes: { body: 'other job' }, seq: 41 }),
      op({ kind: 'action', path: '/jobs/job-1/timesheets', changes: {}, seq: 42 }),
      op({ kind: 'action', method: 'DELETE', path: '/jobs/job-1/notes', seq: 43 }),
      op({ path: '/jobs/job-1/notes', changes: { body: 'an edit, not an add' }, seq: 44 }),
    ];
    const out = pendingAdds(ops, '/jobs/job-1/notes');
    expect(out.map((a) => a.changes.body)).toEqual(['first', 'second', 'refused']);
    expect(out.map((a) => a.state)).toEqual(['waiting', 'waiting', 'attention']);
  });
});

describe('overlayParts (sites and contacts changed with no signal)', () => {
  const a = { id: 'c-a', customerId: 'cu-1', name: 'Ann', phone: null as string | null };
  const b = { id: 'c-b', customerId: 'cu-1', name: 'Bob', phone: null as string | null };
  const act = (o: Partial<OutboxOp>) =>
    op({ kind: 'action', entity: 'customer', entityId: 'cu-1', ...o });

  it('lays edits over the row, leaves out deleted rows and lists adds apart', () => {
    const ops = [
      act({ method: 'PATCH', path: '/contacts/c-a', changes: { phone: '01481 1' } }),
      act({ method: 'PATCH', path: '/contacts/c-a', changes: { name: 'Anne' } }),
      act({ method: 'DELETE', path: '/contacts/c-b' }),
      act({ path: '/customers/cu-1/contacts', changes: { name: 'Cat' } }),
      act({ path: '/customers/cu-2/contacts', changes: { name: 'Other customer' } }),
      act({ method: 'PATCH', path: '/sites/c-a', changes: { name: 'Not a contact' } }),
    ];
    const r = overlayParts(ops, [a, b], 'contacts', 'cu-1');
    expect(r.rows).toEqual([{ ...a, name: 'Anne', phone: '01481 1', syncState: 'waiting' }]);
    expect(r.adds.map((x) => x.changes.name)).toEqual(['Cat']);
  });

  it('marks a row needing a decision, and leaves untouched rows as they are', () => {
    const ops = [
      act({ method: 'PATCH', path: '/contacts/c-a', changes: { name: 'X' }, status: 'failed' }),
    ];
    const r = overlayParts(ops, [a, b], 'contacts', 'cu-1');
    expect(r.rows[0]!.syncState).toBe('attention');
    expect(r.rows[1]).toBe(b);
  });
});
