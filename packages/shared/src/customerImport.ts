import { z } from 'zod';
import { parseCsv, type CsvRowError } from './pricelist';

/*
 * S7: bring customers in from a spreadsheet (another app's export, Google Sheets, Excel saved as
 * CSV). Any column order; forgiving header names; nothing is added until the owner has seen
 * what will be added, what is already in the app, and what has a problem.
 */

type Col =
  | 'name'
  | 'first'
  | 'last'
  | 'company'
  | 'email'
  | 'phone'
  | 'mobile'
  | 'address'
  | 'town'
  | 'postcode'
  | 'notes';
const HEADERS: Record<Col, string[]> = {
  name: [
    'name',
    'customer',
    'customer name',
    'client',
    'client name',
    'full name',
    'contact name',
    'display name',
  ],
  first: ['first name', 'firstname', 'forename', 'given name'],
  last: ['last name', 'lastname', 'surname', 'family name'],
  company: ['company', 'company name', 'business', 'organisation', 'organization'],
  email: ['email', 'e-mail', 'email address', 'e-mail address'],
  phone: ['phone', 'telephone', 'tel', 'phone number', 'landline', 'work phone', 'home phone'],
  mobile: ['mobile', 'mobile phone', 'cell', 'mobile number'],
  address: [
    'address',
    'billing address',
    'street',
    'address line 1',
    'address 1',
    'street address',
  ],
  town: ['town', 'city', 'parish', 'address line 2', 'address 2'],
  postcode: ['postcode', 'post code', 'postal code', 'zip'],
  notes: ['notes', 'note', 'comments', 'comment'],
};

export interface CustomerImportRow {
  /** 1-based line in the file (header = 1). */
  row: number;
  name: string;
  email: string | null;
  phone: string | null;
  billingAddress: string | null;
  notes: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Maps a customer CSV to rows ready to import, with plain-English problems per line. */
export function customerRowsFromCsv(text: string): {
  rows: CustomerImportRow[];
  errors: CsvRowError[];
} {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], errors: [{ row: 1, message: 'The file is empty' }] };
  // billing_address and billingAddress (as in Download All Data's customers.csv) read as
  // "billing address", so that file imports straight back.
  const header = table[0]!.map((h) =>
    h
      .trim()
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/_+/g, ' ')
      .toLowerCase()
      .replace(/\s+/g, ' '),
  );
  const col = {} as Record<Col, number>;
  for (const key of Object.keys(HEADERS) as Col[])
    col[key] = header.findIndex((h) => HEADERS[key].includes(h));
  if (col.name < 0 && col.first < 0 && col.last < 0 && col.company < 0)
    return {
      rows: [],
      errors: [
        {
          row: 1,
          message: 'Needs a "Name" column (or "First name" and "Last name", or "Company")',
        },
      ],
    };
  // Download All Data includes archived customers; they stay out rather than coming back as current.
  const archivedCol = header.indexOf('archived at');
  const rows: CustomerImportRow[] = [];
  const errors: CsvRowError[] = [];
  table.slice(1).forEach((cells, idx) => {
    const row = idx + 2;
    const get = (c: Col) => (col[c] >= 0 ? (cells[col[c]] ?? '').trim() : '');
    const person = [get('first'), get('last')].filter(Boolean).join(' ');
    const archivedAt = archivedCol >= 0 ? (cells[archivedCol] ?? '').trim() : '';
    if (archivedAt) {
      errors.push({ row, message: 'Archived customer, left out' });
      return;
    }
    const name = get('name') || person || get('company');
    if (!name) {
      errors.push({ row, message: 'No name' });
      return;
    }
    if (name.length > 160) {
      errors.push({ row, message: 'The name is longer than 160 characters' });
      return;
    }
    const email = get('email').toLowerCase() || null;
    if (email && (!EMAIL.test(email) || email.length > 254)) {
      errors.push({ row, message: '"' + email + '" isn\u2019t an email address' });
      return;
    }
    const phone = [get('phone'), get('mobile')].filter(Boolean).join(' / ').slice(0, 40) || null;
    const address =
      [get('address'), get('town'), get('postcode')].filter(Boolean).join('\n').slice(0, 500) ||
      null;
    const company = get('company');
    const notesParts = [
      get('notes'),
      company && company !== name ? 'Company: ' + company : '',
    ].filter(Boolean);
    rows.push({
      row,
      name,
      email,
      phone,
      billingAddress: address,
      notes: notesParts.join('\n').slice(0, 4000) || null,
    });
  });
  return { rows, errors };
}

/** Lower-case, single spaces: how names are compared for "already in the app". */
export const sameNameKey = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export const customerImport = z.object({
  rows: z
    .array(
      z.object({
        row: z.number().int().min(2),
        name: z.string().trim().min(1).max(160),
        email: z
          .string()
          .trim()
          .max(254)
          .nullish()
          .transform((v) => v || null),
        phone: z
          .string()
          .trim()
          .max(40)
          .nullish()
          .transform((v) => v || null),
        billingAddress: z
          .string()
          .trim()
          .max(500)
          .nullish()
          .transform((v) => v || null),
        notes: z
          .string()
          .trim()
          .max(4000)
          .nullish()
          .transform((v) => v || null),
      }),
    )
    .min(1, 'Nothing to import')
    .max(2000, 'Import at most 2,000 customers at a time'),
  /** True: work out what would happen and change nothing. */
  dryRun: z.boolean().default(true),
});
export type CustomerImport = z.input<typeof customerImport>;

export interface CustomerImportResultDto {
  applied: boolean;
  /** Rows that are (or would be) added. */
  added: { row: number; name: string }[];
  /** Rows left out because the customer is already in the app (or earlier in the file). */
  skipped: { row: number; name: string; reason: string }[];
}
