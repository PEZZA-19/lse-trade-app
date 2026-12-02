/**
 * Pending local values on screens after a reload: edits still in the outbox are laid over the
 * cached server data, so a list or record shows what the person changed (marked as waiting),
 * not the older server copy. Pure functions; the screens read the outbox through `useSync`.
 */
import {
  quoteTotals,
  type JobStageRef,
  type QuoteDetailDto,
  type QuoteLineInput,
  type QuoteSummaryDto,
} from '@lse/shared';
import type { Entity, Fields } from './fields';
import type { OutboxOp } from './outbox';

/** 'waiting' = saved on this device, will sync; 'attention' = the Sync screen needs a decision. */
export type SyncState = 'waiting' | 'attention';
export interface PendingEdit {
  changes: Fields;
  state: SyncState;
}

/** Edits (not one-off actions) per record, merged oldest first so the latest value wins. */
export function pendingEdits(ops: readonly OutboxOp[], entity: Entity): Map<string, PendingEdit> {
  const out = new Map<string, PendingEdit>();
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.kind === 'action' || op.entity !== entity) continue;
    const prev = out.get(op.entityId);
    out.set(op.entityId, {
      changes: { ...prev?.changes, ...op.changes },
      state: prev?.state === 'attention' || op.status !== 'pending' ? 'attention' : 'waiting',
    });
  }
  return out;
}

type JobLike = { title: string; stage: JobStageRef };

/** A job (list row or detail) with this device's unsent edits on top. */
export function overlayJob<T extends JobLike>(
  job: T,
  edit: PendingEdit | undefined,
  stages: readonly JobStageRef[] | undefined,
): T & { syncState?: SyncState } {
  if (!edit) return job;
  const c = edit.changes;
  const next: T & { syncState?: SyncState } = { ...job, syncState: edit.state };
  if (typeof c.title === 'string') next.title = c.title;
  if (typeof c.stageId === 'string' && c.stageId !== job.stage.id) {
    const s = stages?.find((x) => x.id === c.stageId);
    if (s)
      next.stage = {
        id: s.id,
        systemKey: s.systemKey,
        name: s.name,
        colour: s.colour,
        isActive: s.isActive,
      };
  }
  for (const k of ['description', 'placeOfWork', 'siteId'] as const)
    if (k in c && k in job) (next as Record<string, unknown>)[k] = c[k];
  return next;
}

/**
 * A quote list row with unsent edits on top. The total is worked out again with the shared
 * pricing rules when the quote's details are on this device; otherwise the row keeps the last
 * synced total and says it's waiting, rather than showing a made-up figure.
 */
export function overlayQuoteRow(
  row: QuoteSummaryDto,
  edit: PendingEdit | undefined,
  detail: QuoteDetailDto | undefined,
): QuoteSummaryDto & { syncState?: SyncState } {
  if (!edit) return row;
  const c = edit.changes;
  const next: QuoteSummaryDto & { syncState?: SyncState } = { ...row, syncState: edit.state };
  if (typeof c.title === 'string') next.title = c.title;
  if (Array.isArray(c.lines) && detail)
    next.totalPence = quoteTotals(
      (c.lines as QuoteLineInput[]).map((l) => ({
        kind: l.kind,
        qtyMilli: l.qtyMilli ?? 1000,
        unitCostPence: l.unitCostPence ?? null,
        markupBp: l.markupBp ?? null,
        unitPricePence: l.unitPricePence ?? null,
        optionLabel: l.optionLabel ?? null,
      })),
      { markupBp: detail.current.defaultMarkupBp },
      detail.current.acceptedOptions,
    ).totalPence;
  return next;
}

/** Words for the row: what's waiting, honestly. */
export const SYNC_STATE_LABEL: Record<SyncState, string> = {
  waiting: 'Waiting to sync',
  attention: 'Needs you in Sync',
};

/** A one-off add (time, material, note) still on this device, oldest first. */
export interface PendingAdd {
  id: string;
  changes: Fields;
  state: SyncState;
  createdAt: string;
}

/** Unsent POSTs to exactly this path, e.g. `/jobs/<id>/notes`, to show as waiting rows. */
export function pendingAdds(ops: readonly OutboxOp[], path: string): PendingAdd[] {
  return [...ops]
    .sort((a, b) => a.seq - b.seq)
    .filter((op) => op.kind === 'action' && (op.method ?? 'POST') === 'POST' && op.path === path)
    .map((op) => ({
      id: op.id,
      changes: op.changes,
      state: op.status === 'pending' ? 'waiting' : 'attention',
      createdAt: op.createdAt,
    }));
}

/**
 * A customer's sites or contacts with this device's unsent changes on top: edits laid over the
 * saved row (marked as waiting), rows deleted here left out, and rows added here listed apart.
 */
export function overlayParts<T extends { id: string }>(
  ops: readonly OutboxOp[],
  rows: readonly T[],
  kind: 'sites' | 'contacts',
  customerId: string,
): { rows: (T & { syncState?: SyncState })[]; adds: PendingAdd[] } {
  const sorted = [...ops].sort((a, b) => a.seq - b.seq).filter((op) => op.kind === 'action');
  const out: (T & { syncState?: SyncState })[] = [];
  for (const row of rows) {
    const mine = sorted.filter((op) => op.path === `/${kind}/${row.id}`);
    if (mine.some((op) => op.method === 'DELETE')) continue;
    if (!mine.length) {
      out.push(row);
      continue;
    }
    let next: T & { syncState?: SyncState } = { ...row };
    for (const op of mine) next = { ...next, ...op.changes };
    next.syncState = mine.some((op) => op.status !== 'pending') ? 'attention' : 'waiting';
    out.push(next);
  }
  return { rows: out, adds: pendingAdds(ops, `/customers/${customerId}/${kind}`) };
}
