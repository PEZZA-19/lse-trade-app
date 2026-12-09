import type { QuoteKitSnapshot } from './pricelist';
import type { TimesheetDto } from './schedule';
/** Shapes returned by the API. Kept in one place so the web app and API agree. */
import type { ContactRole, QuoteStatus } from './schemas';
import type { AppointmentDto, JobHistoryDto, JobStageRef } from './stages';
import type { LineKind } from './quote-calc';

export interface SiteDto {
  id: string;
  customerId: string;
  label: string | null;
  address: string;
  notes: string | null;
}

export interface ContactDto {
  id: string;
  customerId: string;
  siteId: string | null;
  name: string;
  role: ContactRole;
  email: string | null;
  phone: string | null;
  notes: string | null;
}

export interface CustomerDto {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  billingAddress: string | null;
  notes: string | null;
  markupBp: number | null;
  /** Days before a sent quote shows under "Quotes to chase"; null = the usual 7 (Q53). */
  chaseAfterDays: number | null;
  /** Set when archived: hidden from lists and pickers, everything else kept. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Row version for conflict detection: send it back as If-Match when editing. */
  version: number;
}

export interface CustomerDetailDto extends CustomerDto {
  sites: SiteDto[];
  contacts: ContactDto[];
  quotes: QuoteSummaryDto[];
  jobs: JobSummaryDto[];
  /**
   * Customer credit still to use (jobs that came to less than £0), oldest first; it comes off
   * their next invoices. Empty for people who can't see money.
   */
  credits: CustomerCreditDto[];
}

export interface CustomerCreditDto {
  id: string;
  number: string;
  issueDate: string;
  remainingPence: number;
}

export interface QuoteLineDto {
  id: string;
  position: number;
  kind: LineKind;
  description: string;
  qtyMilli: number;
  unitCostPence: number | null;
  markupBp: number | null;
  unitPricePence: number | null;
  optionLabel: string | null;
  taxRateBp: number;
  /** Kit block: frozen components and cost. */
  kit: QuoteKitSnapshot | null;
  /** Computed by the server with the shared pricing rules. */
  unitSellPence: number;
  totalPence: number;
}

export interface QuoteRevisionDto {
  id: string;
  revision: number;
  revisionLetter: string;
  title: string;
  notes: string | null;
  validDays: number;
  /** Markup used for lines without their own (customer override or business default). */
  defaultMarkupBp: number;
  sentAt: string | null;
  supersededAt: string | null;
  acceptedOptions: string[];
  lines: QuoteLineDto[];
  totals: {
    corePence: number;
    options: Record<string, number>;
    totalPence: number;
    costPence: number;
  };
}

export interface QuoteSummaryDto {
  id: string;
  number: string;
  displayNumber: string;
  status: QuoteStatus;
  customerId: string;
  customerName: string;
  siteId: string | null;
  title: string;
  currentRevision: number;
  totalPence: number;
  /** When the current revision went to the customer (null while it hasn't). */
  sentAt: string | null;
  /** The customer's own chase time in days; null = the usual (DEFAULT_CHASE_AFTER_DAYS). */
  chaseAfterDays: number | null;
  convertedJobId: string | null;
  convertedJobNumber: string | null;
  createdAt: string;
  updatedAt: string;
  /** Row version for conflict detection: send it back as If-Match when editing. */
  version: number;
}

export interface QuoteDetailDto extends QuoteSummaryDto {
  site: SiteDto | null;
  revisions: Pick<
    QuoteRevisionDto,
    'id' | 'revision' | 'revisionLetter' | 'sentAt' | 'supersededAt'
  >[];
  current: QuoteRevisionDto;
  /**
   * The customer's unused credit (Joe, 18 Nov 2026). Never taken off a quote; when this customer's
   * next invoice is approved, the app asks whether to use it.
   */
  customerCreditPence: number;
  /** The owner's choice to use the customer's credit when this work is invoiced (null: not chosen). */
  useCredit: boolean | null;
}

export interface JobSummaryDto {
  id: string;
  number: string;
  stage: JobStageRef;
  customerId: string;
  customerName: string;
  siteId: string | null;
  siteAddress: string | null;
  title: string;
  sourceQuoteId: string | null;
  sourceQuoteNumber: string | null;
  quotedTotalPence: number;
  /** Start of the job's next appointment still to come (or under way), if any. */
  nextAppointmentAt: string | null;
  /** The job's checklist: items, and how many are ticked. */
  tasksTotal: number;
  tasksDone: number;
  createdAt: string;
  updatedAt: string;
  /** Row version for conflict detection: send it back as If-Match when editing. */
  version: number;
}

export interface JobLineDto {
  id: string;
  position: number;
  kind: LineKind;
  description: string;
  qtyMilli: number;
  unitCostPence: number | null;
  unitSellPence: number;
  totalPence: number;
  source: 'quote' | 'manual' | 'supplier_bill';
  /** Already on an invoice: fixed from then on. */
  invoiced: boolean;
}

export interface JobDetailDto extends JobSummaryDto {
  description: string | null;
  placeOfWork: 'sark' | 'guernsey' | 'other';
  site: SiteDto | null;
  sourceQuoteRevision: number | null;
  lines: JobLineDto[];
  /** Every stage change, oldest first. */
  history: JobHistoryDto[];
  assignees: { userId: string; name: string }[];
  appointments: AppointmentDto[];
  /** My timer on this job. */
  timerRunning: boolean;
  timerStartedAt: string | null;
  timesheets: TimesheetDto[];
  totalMinutes: number;
  /** The customer's unused credit (owner/Accounts see it on the job). */
  customerCreditPence: number;
  /** The owner's choice to use that credit when this job is invoiced (null: not chosen). */
  useCredit: boolean | null;
  /** Any invoice for this job issued (not draft): the choice is then made on the invoice. */
  invoiced: boolean;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}

export interface Page<T> {
  items: T[];
  total: number;
}

/** Sent quotes show under "Quotes to chase" after this many days, unless the customer has their own. */
export const DEFAULT_CHASE_AFTER_DAYS = 7;
/** The chase times offered on a customer (days). */
export const CHASE_DAY_CHOICES = [3, 5, 10, 14, 21, 30, 60] as const;
