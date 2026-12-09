import { csvCell, makeZip } from '@lse/shared';
import type { Tx } from '../db/client';
import { AppError } from '../lib/errors';
import type { Auth } from '../lib/types';
import { audit } from './audit';

/**
 * Everything the business has put into the app, as CSV files in one ZIP (reviews M10: a full
 * takeaway of your data, any time, no lock-in). Owner only. Row-level security keeps it to this
 * business. Sign-in sessions, calendar tokens and other secrets are never included.
 */
const TABLES = [
  'customers',
  'sites',
  'contacts',
  'jobs',
  'job_stages',
  'job_history',
  'job_lines',
  'job_notes',
  'job_tasks',
  'job_assignees',
  'job_photos',
  'appointments',
  'timesheets',
  'quotes',
  'quote_revisions',
  'quote_lines',
  'invoices',
  'invoice_lines',
  'payments',
  'credit_notes',
  'credit_uses',
  'suppliers',
  'supplier_bills',
  'supplier_bill_lines',
  'supplier_bill_payments',
  'price_list_items',
  'price_history',
  'kits',
  'kit_lines',
  'expenses',
  'bank_transactions',
  'budgets',
  'enquiries',
  'member_charge_out',
  'member_costs',
] as const;

/** Columns never exported: the business id (always this one) and anything secret. */
const SECRET = /^(tenantid|storagekey|enquiryformkey|synctoken|tokenenc|token|.*hash|csrftoken)$/;
const skip = (col: string) => SECRET.test(col.replace(/_/g, '').toLowerCase());

function cell(v: unknown): string | number | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'bigint' || typeof v === 'boolean') return String(v);
  if (v instanceof Uint8Array) return null;
  return JSON.stringify(v);
}

/** Rows as CSV (header from the columns; CRLF, as spreadsheets expect). */
export function rowsCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const cols = (columns ?? Object.keys(rows[0] ?? {})).filter((c) => !skip(c));
  const lines = [cols.map(csvCell).join(',')];
  for (const r of rows) lines.push(cols.map((c) => csvCell(cell(r[c]))).join(','));
  return lines.join('\r\n') + '\r\n';
}

const README = (business: string, day: string, counts: [string, number][]) =>
  [
    business + ' - all data from the LSE Trade app, ' + day,
    '',
    'One CSV file per kind of record. Open them in Excel, Numbers or Google Sheets.',
    'Money columns ending in _pence (or Pence) are in pence: 12345 means £123.45.',
    'Dates and times are in UTC (ISO 8601). Ids link the files together, e.g. jobs.customerId',
    'is an id in customers.csv.',
    'customers.csv can be brought back in with Customers > Import from a Spreadsheet.',
    'Photos and PDF files are not inside this file; their details are in job_photos.csv.',
    'Sign-in sessions, calendar tokens and other secrets are never exported.',
    '',
    'Files and how many rows each has:',
    ...counts.map(([f, n]) => '  ' + f + ': ' + n),
    '',
  ].join('\r\n');

export async function exportAll(
  tx: Tx,
  auth: Auth,
  now = new Date(),
): Promise<{ bytes: Uint8Array; fileName: string; files: number }> {
  if (auth.role !== 'owner')
    throw new AppError(403, 'forbidden', 'Only the business owner can download all the data');
  const files: { name: string; data: string }[] = [];
  const counts: [string, number][] = [];
  const add = (name: string, rows: Record<string, unknown>[], columns?: string[]) => {
    files.push({ name, data: rowsCsv(rows, columns) });
    counts.push([name, rows.length]);
  };

  const [biz] = await tx<Record<string, unknown>[]>`
    SELECT * FROM tenants WHERE id = app_current_tenant()`;
  if (!biz) throw new AppError(404, 'not_found', 'Business not found');
  add('business.csv', [biz]);
  const people = await tx<Record<string, unknown>[]>`
    SELECT u.id, u.name, u.email, m.role, m.created_at
      FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = app_current_tenant() ORDER BY m.created_at`;
  add('people.csv', people);
  for (const t of TABLES) {
    const rows = await tx<Record<string, unknown>[]>`SELECT * FROM ${tx(t)}`;
    if (rows.length) add(t + '.csv', rows);
    else {
      const cols = await tx<{ c: string }[]>`
        SELECT column_name AS c FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = ${t} ORDER BY ordinal_position`;
      add(
        t + '.csv',
        [],
        cols.map((x) => x.c),
      );
    }
  }
  const day = now.toISOString().slice(0, 10);
  const business = String(biz.tradingName ?? biz.name ?? 'Business');
  files.unshift({ name: 'README.txt', data: README(business, day, counts) });
  const folder = business.replace(/[^A-Za-z0-9 ]+/g, '').trim() + ' data ' + day;
  const bytes = makeZip(
    files.map((f) => ({ name: folder + '/' + f.name, data: f.data })),
    now,
  );
  await audit(tx, auth, 'data.export', 'tenant', auth.tenantId, { files: files.length });
  return { bytes, fileName: folder + '.zip', files: files.length };
}

/** When the owner last took a full copy, and who (null: never). */
export async function lastExport(
  tx: Tx,
  auth: Auth,
): Promise<{ at: string; byName: string | null } | null> {
  if (auth.role !== 'owner')
    throw new AppError(403, 'forbidden', 'Only the business owner can download all the data');
  const [r] = await tx<{ at: Date; byName: string | null }[]>`
    SELECT a.created_at AS at, u.name AS by_name
      FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
     WHERE a.action = 'data.export'
     ORDER BY a.created_at DESC LIMIT 1`;
  return r ? { at: new Date(r.at).toISOString(), byName: r.byName } : null;
}
