import { z } from 'zod';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** Accepts "12-34-56", "12 34 56" or "123456"; empty clears. */
const digitsField = (n: number, message: string) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ?? '').replace(/[\s-]/g, ''))
    .refine((v) => v === '' || new RegExp(`^\\d{${n}}$`).test(v), message);

/** Number sequences a business can edit. Invoices/credit notes are gap-free (HMRC/States audit). */
export const EDITABLE_SEQUENCES = ['quote', 'job', 'invoice', 'credit_note'] as const;

export const sequenceUpdate = z.object({
  kind: z.enum(EDITABLE_SEQUENCES),
  // Letters, dash and slash only: a digit in the prefix could make two numbers look the same.
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z/-]{0,12}$/, 'Prefix can use letters, - and / (up to 12)'),
  padding: z.number().int().min(0).max(8),
  nextValue: z.number().int().min(1).max(99_999_999),
});
export type SequenceUpdate = z.infer<typeof sequenceUpdate>;

export const settingsUpdate = z
  .object({
    name: z.string().trim().min(1, 'Business name is required').max(160),
    legalName: optionalText(160),
    address: optionalText(500),
    phone: optionalText(40),
    email: z
      .union([z.email('Enter a valid email').trim().toLowerCase().max(254), z.literal('')])
      .nullish()
      .transform((v) => (v ? v : null)),
    labourRatePence: z.number().int().min(0).max(100_000_00),
    defaultMarkupBp: z.number().int().min(10000).max(100000),
    quoteValidDays: z.number().int().min(1).max(365),
    paymentTermsDays: z.number().int().min(0).max(120),
    /** Basis points. Guernsey/Sark have no VAT/GST, so 0 by default. */
    taxRateBp: z.number().int().min(0).max(10000),
    quoteTerms: optionalText(5000),
    invoiceTerms: optionalText(5000),
    bankAccountName: optionalText(80),
    bankSortCode: digitsField(6, 'Sort code is 6 digits').transform((v) =>
      v ? `${v.slice(0, 2)}-${v.slice(2, 4)}-${v.slice(4, 6)}` : null,
    ),
    bankAccountNumber: digitsField(8, 'Account number is 8 digits').transform((v) => v || null),
    sequences: z.array(sequenceUpdate).max(4),
    /** Reporting year start as MM-DD (e.g. 01-01 calendar year, 04-06 UK tax year). */
    yearStart: z
      .string()
      .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/, 'Use MM-DD')
      .refine(validMonthDay, 'That day isn’t in that month'),
    /** The year start applies from this date; earlier periods keep the calendar-year rule. */
    yearEffectiveFrom: z.iso.date(),
    /** S1: refuse a booking that overlaps the same person's other booking. */
    stopDoubleBooking: z.boolean(),
  })
  .partial();

/** MM-DD that exists in every year (29 Feb is refused). */
export function validMonthDay(md: string): boolean {
  const [m, d] = md.split('-').map(Number) as [number, number];
  return d <= [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]!;
}
export type SettingsUpdate = z.input<typeof settingsUpdate>;

export interface SequenceDto {
  kind: (typeof EDITABLE_SEQUENCES)[number];
  prefix: string;
  padding: number;
  nextValue: number;
  gapsAllowed: boolean;
  /** Highest number already used; nextValue must stay above it. */
  lastUsed: number | null;
}

export interface SettingsDto {
  name: string;
  legalName: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  labourRatePence: number;
  defaultMarkupBp: number;
  quoteValidDays: number;
  paymentTermsDays: number;
  taxRateBp: number;
  quoteTerms: string | null;
  invoiceTerms: string | null;
  bankAccountName: string | null;
  bankSortCode: string | null;
  bankAccountNumber: string | null;
  currency: string;
  timezone: string;
  /** PNG or JPEG data URL; null shows the business initials instead. */
  logoDataUrl: string | null;
  /** Reporting year start (MM-DD) and the date it applies from. */
  yearStart: string;
  yearEffectiveFrom: string;
  /** S1: when on, a person can't be booked into two overlapping appointments. */
  stopDoubleBooking: boolean;
  sequences: SequenceDto[];
}

/** Largest logo upload (the app resizes to 600 px first, so real logos are far smaller). */
export const LOGO_MAX_BYTES = 280_000;
export const logoUpload = z.object({
  dataUrl: z
    .string()
    .max(400_000, 'That image is too large. Use one under 280 KB.')
    .regex(/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/, 'Use a PNG or JPEG image'),
});

/** Checks the bytes really are a PNG or JPEG (not just the label). Works in Workers and browsers. */
export function logoBytes(
  dataUrl: string,
): { mime: 'image/png' | 'image/jpeg'; bytes: Uint8Array } | null {
  const m = /^data:(image\/(?:png|jpeg));base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  let bin: string;
  try {
    bin = atob(m[2]!);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (m[1] === 'image/png' && !png) return null;
  if (m[1] === 'image/jpeg' && !jpg) return null;
  if (bytes.length > LOGO_MAX_BYTES) return null;
  return { mime: m[1] as 'image/png' | 'image/jpeg', bytes };
}

export interface MissingItem {
  field: keyof SettingsDto;
  label: string;
}
export interface ReadinessDto {
  /** Everything needed before a quote can be marked as sent. */
  quote: { ready: boolean; missing: MissingItem[] };
  /** Everything needed before an invoice can be sent (bank details, terms). */
  invoice: { ready: boolean; missing: MissingItem[] };
}

type ReadinessInput = Pick<
  SettingsDto,
  | 'name'
  | 'address'
  | 'phone'
  | 'email'
  | 'labourRatePence'
  | 'bankAccountName'
  | 'bankSortCode'
  | 'bankAccountNumber'
>;

/**
 * Pre-send completeness check. Shared by the API (enforced) and the app (to explain, before tapping).
 * A customer should never receive a document without who it's from and how to reach them.
 */
export function readiness(s: ReadinessInput): ReadinessDto {
  const quoteMissing: MissingItem[] = [];
  if (!s.name?.trim()) quoteMissing.push({ field: 'name', label: 'Business name' });
  if (!s.address?.trim()) quoteMissing.push({ field: 'address', label: 'Business address' });
  if (!s.phone?.trim() && !s.email?.trim())
    quoteMissing.push({ field: 'phone', label: 'Phone or email' });
  if (!(s.labourRatePence > 0))
    quoteMissing.push({ field: 'labourRatePence', label: 'Labour rate' });
  const invoiceMissing = [...quoteMissing];
  if (!s.bankAccountName)
    invoiceMissing.push({ field: 'bankAccountName', label: 'Bank account name' });
  if (!s.bankSortCode) invoiceMissing.push({ field: 'bankSortCode', label: 'Sort code' });
  if (!s.bankAccountNumber)
    invoiceMissing.push({ field: 'bankAccountNumber', label: 'Account number' });
  return {
    quote: { ready: quoteMissing.length === 0, missing: quoteMissing },
    invoice: { ready: invoiceMissing.length === 0, missing: invoiceMissing },
  };
}
