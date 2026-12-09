import type { ContactDto, CustomerDetailDto, CustomerDto, Page, SiteDto } from '@lse/shared';
import type { contactInput, customerUpdate, listQuery, siteInput } from '@lse/shared';
import type { z } from 'zod';
import type { Tx } from '../db/client';
import { AppError, assertVersion, invalid, notFound } from '../lib/errors';
import { isoNN, type Auth } from '../lib/types';
import {
  canSee,
  customerCreate,
  sameNameKey,
  type customerImport,
  type CustomerImportResultDto,
} from '@lse/shared';
import { accessOf } from './access';
import { audit } from './audit';
import { availableCredits } from './invoices';
import { listJobs } from './jobs';
import { listQuotes } from './quotes';

interface CustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  billingAddress: string | null;
  notes: string | null;
  markupBp: number | null;
  chaseAfterDays: number | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

const toCustomer = (r: CustomerRow): CustomerDto => ({
  id: r.id,
  name: r.name,
  email: r.email,
  phone: r.phone,
  billingAddress: r.billingAddress,
  notes: r.notes,
  markupBp: r.markupBp,
  chaseAfterDays: r.chaseAfterDays,
  archivedAt: r.archivedAt ? r.archivedAt.toISOString() : null,
  createdAt: isoNN(r.createdAt),
  updatedAt: isoNN(r.updatedAt),
  version: r.version,
});

export const toSite = (r: {
  id: string;
  customerId: string;
  label: string | null;
  address: string;
  notes: string | null;
}): SiteDto => ({
  id: r.id,
  customerId: r.customerId,
  label: r.label,
  address: r.address,
  notes: r.notes,
});

const CONTACT_COLS = 'id, customer_id, site_id, name, role, email, phone, notes';
const COLS =
  'id, name, email, phone, billing_address, notes, markup_bp, chase_after_days, archived_at, created_at, updated_at, version';

export async function listCustomers(
  tx: Tx,
  query: z.output<typeof listQuery>,
): Promise<Page<CustomerDto>> {
  const pattern = query.q ? `%${query.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;
  const where = pattern
    ? // Also finds a customer by one of their sites' addresses or names, or a contact's name.
      tx`archived_at IS ${query.archived ? tx`NOT NULL` : tx`NULL`} AND (name ILIKE ${pattern} OR email ILIKE ${pattern} OR phone ILIKE ${pattern}
          OR EXISTS (SELECT 1 FROM sites s WHERE s.customer_id = customers.id
                       AND (s.address ILIKE ${pattern} OR s.label ILIKE ${pattern}))
          OR EXISTS (SELECT 1 FROM contacts p WHERE p.customer_id = customers.id
                       AND p.name ILIKE ${pattern}))`
    : query.archived
      ? tx`archived_at IS NOT NULL`
      : tx`archived_at IS NULL`;
  const rows = await tx<(CustomerRow & { total: number })[]>`
    SELECT ${tx.unsafe(COLS)}, count(*) OVER ()::int AS total
      FROM customers WHERE ${where}
     ORDER BY lower(name), id
     LIMIT ${query.limit} OFFSET ${query.offset}`;
  return { items: rows.map(toCustomer), total: rows[0]?.total ?? 0 };
}

/** Quotes are left out for people without Quotes and pricing access. */
export async function getCustomer(tx: Tx, id: string, auth?: Auth): Promise<CustomerDetailDto> {
  const [row] = await tx<CustomerRow[]>`SELECT ${tx.unsafe(COLS)} FROM customers WHERE id = ${id}`;
  if (!row) throw notFound('Customer');
  const sites = await tx<SiteDto[]>`
    SELECT id, customer_id, label, address, notes FROM sites WHERE customer_id = ${id} ORDER BY created_at, id`;
  const contacts = await tx<ContactDto[]>`
    SELECT ${tx.unsafe(CONTACT_COLS)} FROM contacts WHERE customer_id = ${id} ORDER BY created_at, id`;
  const seeQuotes = !auth || canSee(accessOf(auth), 'quotes');
  const [quotes, jobs] = [
    seeQuotes ? await listQuotes(tx, { limit: 200, offset: 0, customerId: id }) : { items: [] },
    await listJobs(tx, { limit: 200, offset: 0, customerId: id }),
  ];
  return {
    ...toCustomer(row),
    sites: sites.map(toSite),
    contacts: [...contacts],
    quotes: quotes.items,
    jobs: jobs.items,
    credits: !auth || canSee(accessOf(auth), 'financials') ? await availableCredits(tx, id) : [],
  };
}

export async function createCustomer(
  tx: Tx,
  auth: Auth,
  input: z.output<typeof customerCreate>,
): Promise<CustomerDetailDto> {
  const [row] = await tx<{ id: string }[]>`
    INSERT INTO customers (tenant_id, name, email, phone, billing_address, notes, markup_bp, chase_after_days)
    VALUES (${auth.tenantId}, ${input.name}, ${input.email}, ${input.phone}, ${input.billingAddress}, ${input.notes}, ${input.markupBp}, ${input.chaseAfterDays ?? null})
    RETURNING id`;
  const siteIds: string[] = [];
  for (const site of input.sites) {
    const [s] = await tx<
      { id: string }[]
    >`INSERT INTO sites (tenant_id, customer_id, label, address, notes)
             VALUES (${auth.tenantId}, ${row!.id}, ${site.label}, ${site.address}, ${site.notes}) RETURNING id`;
    siteIds.push(s!.id);
  }
  for (const c of input.contacts) {
    const siteId = c.siteIndex == null ? null : siteIds[c.siteIndex];
    if (siteId === undefined)
      throw invalid('A contact refers to a site that is not in this customer', {
        fields: { contacts: 'Unknown site' },
      });
    await tx`INSERT INTO contacts (tenant_id, customer_id, site_id, name, role, email, phone, notes)
             VALUES (${auth.tenantId}, ${row!.id}, ${siteId}, ${c.name}, ${c.role}, ${c.email}, ${c.phone}, ${c.notes})`;
  }
  await audit(tx, auth, 'create', 'customer', row!.id, { name: input.name });
  return getCustomer(tx, row!.id, auth);
}

export async function updateCustomer(
  tx: Tx,
  auth: Auth,
  id: string,
  input: z.output<typeof customerUpdate>,
  expectedVersion?: number,
): Promise<CustomerDetailDto> {
  const [current] = await tx<
    { version: number }[]
  >`SELECT version FROM customers WHERE id = ${id} FOR UPDATE`;
  if (!current) throw notFound('Customer');
  await assertVersion(expectedVersion, current.version, () => getCustomer(tx, id, auth));
  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.email !== undefined) patch.email = input.email;
  if (input.phone !== undefined) patch.phone = input.phone;
  if (input.billingAddress !== undefined) patch.billing_address = input.billingAddress;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.markupBp !== undefined) patch.markup_bp = input.markupBp;
  if (input.chaseAfterDays !== undefined) patch.chase_after_days = input.chaseAfterDays;
  if (Object.keys(patch).length) {
    const r = await tx`UPDATE customers SET ${tx(patch)} WHERE id = ${id}`;
    if (r.count === 0) throw notFound('Customer');
    await audit(tx, auth, 'update', 'customer', id, { fields: Object.keys(patch) });
  }
  return getCustomer(tx, id, auth);
}

/**
 * Archive (hide from lists and pickers) or restore a customer. Their jobs, quotes, invoices and
 * credit are untouched, and anything already linked to them still opens.
 */
export async function setArchived(
  tx: Tx,
  auth: Auth,
  id: string,
  archived: boolean,
): Promise<CustomerDetailDto> {
  const r = await tx`
    UPDATE customers SET archived_at = ${archived ? tx`now()` : null}
     WHERE id = ${id} AND (archived_at IS NULL) = ${archived}`;
  const [exists] = await tx`SELECT 1 FROM customers WHERE id = ${id}`;
  if (!exists) throw notFound('Customer');
  if (r.count) await audit(tx, auth, archived ? 'archive' : 'restore', 'customer', id, {});
  return getCustomer(tx, id, auth);
}

export async function addSite(
  tx: Tx,
  auth: Auth,
  customerId: string,
  input: z.output<typeof siteInput>,
): Promise<SiteDto> {
  const [exists] = await tx`SELECT 1 FROM customers WHERE id = ${customerId}`;
  if (!exists) throw notFound('Customer');
  const [row] = await tx<SiteDto[]>`
    INSERT INTO sites (tenant_id, customer_id, label, address, notes)
    VALUES (${auth.tenantId}, ${customerId}, ${input.label}, ${input.address}, ${input.notes})
    RETURNING id, customer_id, label, address, notes`;
  await audit(tx, auth, 'create', 'site', row!.id, { customerId });
  return toSite(row!);
}

export async function updateSite(
  tx: Tx,
  auth: Auth,
  id: string,
  input: Partial<z.output<typeof siteInput>>,
): Promise<SiteDto> {
  const patch: Record<string, unknown> = {};
  if (input.label !== undefined) patch.label = input.label;
  if (input.address !== undefined) patch.address = input.address;
  if (input.notes !== undefined) patch.notes = input.notes;
  const [row] = Object.keys(patch).length
    ? await tx<
        SiteDto[]
      >`UPDATE sites SET ${tx(patch)} WHERE id = ${id} RETURNING id, customer_id, label, address, notes`
    : await tx<
        SiteDto[]
      >`SELECT id, customer_id, label, address, notes FROM sites WHERE id = ${id}`;
  if (!row) throw notFound('Site');
  if (Object.keys(patch).length)
    await audit(tx, auth, 'update', 'site', id, { fields: Object.keys(patch) });
  return toSite(row);
}

/** Ensures a site exists and belongs to the given customer. */
export async function assertSiteOfCustomer(
  tx: Tx,
  siteId: string | null,
  customerId: string,
): Promise<void> {
  if (!siteId) return;
  const [row] = await tx<
    { customerId: string }[]
  >`SELECT customer_id FROM sites WHERE id = ${siteId}`;
  if (!row) throw notFound('Site');
  if (row.customerId !== customerId) {
    throw invalid('That site belongs to a different customer', {
      fields: { siteId: 'Pick one of this customer’s sites' },
    });
  }
}

export async function addContact(
  tx: Tx,
  auth: Auth,
  customerId: string,
  input: z.output<typeof contactInput>,
): Promise<ContactDto> {
  const [exists] = await tx`SELECT 1 FROM customers WHERE id = ${customerId}`;
  if (!exists) throw notFound('Customer');
  await assertSiteOfCustomer(tx, input.siteId, customerId);
  const [row] = await tx<ContactDto[]>`
    INSERT INTO contacts (tenant_id, customer_id, site_id, name, role, email, phone, notes)
    VALUES (${auth.tenantId}, ${customerId}, ${input.siteId}, ${input.name}, ${input.role}, ${input.email}, ${input.phone}, ${input.notes})
    RETURNING ${tx.unsafe(CONTACT_COLS)}`;
  await audit(tx, auth, 'create', 'contact', row!.id, { customerId, role: input.role });
  return row!;
}

export async function updateContact(
  tx: Tx,
  auth: Auth,
  id: string,
  input: Partial<z.output<typeof contactInput>>,
): Promise<ContactDto> {
  const [current] = await tx<
    { customerId: string }[]
  >`SELECT customer_id FROM contacts WHERE id = ${id} FOR UPDATE`;
  if (!current) throw notFound('Contact');
  const patch: Record<string, unknown> = {};
  for (const [k, col] of [
    ['name', 'name'],
    ['role', 'role'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['notes', 'notes'],
  ] as const) {
    if (input[k] !== undefined) patch[col] = input[k];
  }
  if (input.siteId !== undefined) {
    await assertSiteOfCustomer(tx, input.siteId, current.customerId);
    patch.site_id = input.siteId;
  }
  const [row] = Object.keys(patch).length
    ? await tx<
        ContactDto[]
      >`UPDATE contacts SET ${tx(patch)} WHERE id = ${id} RETURNING ${tx.unsafe(CONTACT_COLS)}`
    : await tx<ContactDto[]>`SELECT ${tx.unsafe(CONTACT_COLS)} FROM contacts WHERE id = ${id}`;
  if (Object.keys(patch).length)
    await audit(tx, auth, 'update', 'contact', id, { fields: Object.keys(patch) });
  return row!;
}

export async function deleteContact(tx: Tx, auth: Auth, id: string): Promise<void> {
  const r = await tx`DELETE FROM contacts WHERE id = ${id}`;
  if (r.count === 0) throw notFound('Contact');
  await audit(tx, auth, 'delete', 'contact', id);
}

/**
 * S7: customers from a spreadsheet (owner only). A row whose name or email matches a customer
 * already in the app (archived ones too), or an earlier row in the file, is left out and said
 * why: nothing is merged or overwritten. With dryRun nothing changes.
 */
export async function importCustomers(
  tx: Tx,
  auth: Auth,
  input: z.output<typeof customerImport>,
): Promise<CustomerImportResultDto> {
  if (auth.role !== 'owner')
    throw new AppError(403, 'forbidden', 'Only the business owner can import customers');
  const existing = await tx<{ name: string; email: string | null }[]>`
    SELECT name, lower(email) AS email FROM customers`;
  const names = new Map(existing.map((c) => [sameNameKey(c.name), c.name]));
  const emails = new Map(
    existing.filter((c) => c.email).map((c) => [c.email!, c.name] as [string, string]),
  );
  const added: CustomerImportResultDto['added'] = [];
  const skipped: CustomerImportResultDto['skipped'] = [];
  const fileNames = new Map<string, number>();
  const fileEmails = new Map<string, number>();
  for (const r of input.rows) {
    const parsed = customerCreate.safeParse({ ...r, sites: [], contacts: [] });
    if (!parsed.success) {
      skipped.push({
        row: r.row,
        name: r.name,
        reason: parsed.error.issues[0]?.message ?? 'Not valid',
      });
      continue;
    }
    const key = sameNameKey(r.name);
    const email = parsed.data.email;
    const reason = names.has(key)
      ? 'Already in the app: ' + names.get(key)
      : email && emails.has(email)
        ? 'Same email as ' + emails.get(email) + ', already in the app'
        : fileNames.has(key)
          ? 'Same name as line ' + fileNames.get(key)
          : email && fileEmails.has(email)
            ? 'Same email as line ' + fileEmails.get(email)
            : null;
    if (reason) {
      skipped.push({ row: r.row, name: r.name, reason });
      continue;
    }
    fileNames.set(key, r.row);
    if (email) fileEmails.set(email, r.row);
    added.push({ row: r.row, name: parsed.data.name });
    if (!input.dryRun) await createCustomer(tx, auth, parsed.data);
  }
  if (!input.dryRun && added.length)
    await audit(tx, auth, 'import', 'customer', null, {
      added: added.length,
      skipped: skipped.length,
    });
  return { applied: !input.dryRun, added, skipped };
}
