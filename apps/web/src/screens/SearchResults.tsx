import {
  canSee,
  formatPence,
  type CustomerDto,
  type InvoiceSummaryDto,
  type JobSummaryDto,
  type QuoteSummaryDto,
} from '@lse/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useInvoices } from '../api/billing';
import { useAccess, useCustomers, useJobs, useQuotes } from '../api/hooks';
import { useOnline } from '../components/OfflineBanner';
import { IconSearch } from '../components/icons';
import { StagePill } from '../components/Stage';
import { EmptyState, LinkRow, List, ListSkeleton, Pill, Section } from '../components/ui';
import { INVOICE_STATUS, QUOTE_STATUS } from '../lib/status';
import { matchCached, matchInvoices } from '../lib/search';

const SHOW = 5;

/**
 * One search over customers (and their sites and contacts), jobs, quotes and invoices, from
 * Today. Each part follows the person's access: no quotes or invoices without that access.
 */
export function SearchResults({ q }: { q: string }) {
  const access = useAccess();
  const quotesOk = canSee(access, 'quotes');
  const moneyOk = canSee(access, 'financials');
  const customers = useCustomers(q);
  const jobs = useJobs('all', q);
  const quotes = useQuotes(undefined, q, quotesOk);
  const invoices = useInvoices('all', moneyOk);
  const enc = encodeURIComponent(q);
  const offline = !useOnline();
  const qc = useQueryClient();
  // With no signal: search what's already on this phone (every list and search seen before).
  const cached = (key: string) => qc.getQueriesData({ queryKey: [key] }).map(([, d]) => d);

  const parts = [customers, jobs, ...(quotesOk ? [quotes] : []), ...(moneyOk ? [invoices] : [])];
  if (!offline && parts.some((p) => p.isPending)) return <ListSkeleton rows={4} />;

  const cs = offline
    ? matchCached<CustomerDto>(cached('customers'), q, (c) => [c.name, c.phone, c.email], 50)
    : (customers.data?.items ?? []);
  const js = offline
    ? matchCached<JobSummaryDto>(
        cached('jobs'),
        q,
        (j) => [j.number, j.title, j.customerName, j.siteAddress],
        50,
      )
    : (jobs.data?.items ?? []);
  const qs = !quotesOk
    ? []
    : offline
      ? matchCached<QuoteSummaryDto>(
          cached('quotes'),
          q,
          (x) => [x.displayNumber, x.title, x.customerName],
          50,
        )
      : (quotes.data?.items ?? []);
  const is = !moneyOk
    ? []
    : offline
      ? matchCached<InvoiceSummaryDto>(
          cached('invoices'),
          q,
          (i) => [i.number, i.jobNumber, i.jobTitle, i.customerName],
          SHOW,
        )
      : matchInvoices(invoices.data ?? [], q, SHOW);
  const total = (online: number | undefined, list: unknown[]) =>
    offline ? list.length : (online ?? list.length);
  const found = cs.length + js.length + qs.length + is.length;

  if (found === 0)
    return (
      <EmptyState
        icon={<IconSearch />}
        title={`Nothing found for “${q}”`}
        message={
          offline
            ? 'You’re offline, so this only searched what’s already on this phone. Try again when you’re back online.'
            : 'Try part of a name, an address, a job or quote number.'
        }
      />
    );

  // Offline, every match on the phone is listed (the full lists need signal).
  const cap = offline ? 50 : SHOW;
  const more = (n: number, to: string, what: string) =>
    !offline && n > SHOW ? (
      <li>
        <Link className="row row__link search-more" to={to}>
          See all {n} {what}
        </Link>
      </li>
    ) : null;

  return (
    <div aria-live="polite">
      {offline && (
        <p className="sheet-hint" data-testid="search-offline">
          Offline: showing matches from what’s already on this phone.
        </p>
      )}
      {cs.length > 0 && (
        <Section header="Customers">
          <List label="Customers found">
            {cs.slice(0, cap).map((c) => (
              <li key={c.id}>
                <LinkRow
                  to={`/customers/${c.id}`}
                  title={c.name}
                  sub={[c.phone, c.email].filter(Boolean).join(' · ') || undefined}
                />
              </li>
            ))}
            {more(total(customers.data?.total, cs), `/customers?q=${enc}`, 'customers')}
          </List>
        </Section>
      )}
      {js.length > 0 && (
        <Section header="Jobs">
          <List label="Jobs found">
            {js.slice(0, cap).map((j) => (
              <li key={j.id}>
                <LinkRow
                  to={`/jobs/${j.id}`}
                  title={`${j.number} · ${j.title}`}
                  sub={[j.customerName, j.siteAddress].filter(Boolean).join(' · ')}
                  meta={<StagePill stage={j.stage} />}
                />
              </li>
            ))}
            {more(total(jobs.data?.total, js), `/jobs?q=${enc}`, 'jobs')}
          </List>
        </Section>
      )}
      {qs.length > 0 && (
        <Section header="Quotes">
          <List label="Quotes found">
            {qs.slice(0, cap).map((x) => (
              <li key={x.id}>
                <LinkRow
                  to={`/quotes/${x.id}`}
                  title={x.title}
                  sub={[x.displayNumber, x.customerName].filter(Boolean).join(' · ')}
                  meta={
                    <Pill tone={QUOTE_STATUS[x.status].tone}>{QUOTE_STATUS[x.status].label}</Pill>
                  }
                />
              </li>
            ))}
            {more(total(quotes.data?.total, qs), `/quotes?q=${enc}`, 'quotes')}
          </List>
        </Section>
      )}
      {is.length > 0 && (
        <Section header="Invoices">
          <List label="Invoices found">
            {is.map((i) => (
              <li key={i.id}>
                <LinkRow
                  to={`/invoices/${i.id}`}
                  title={i.number ? `Invoice ${i.number}` : 'Draft invoice'}
                  sub={`${i.customerName} · Job ${i.jobNumber}`}
                  meta={
                    <>
                      <span className="num">{formatPence(i.totalPence)}</span>
                      <Pill tone={INVOICE_STATUS[i.displayStatus].tone}>
                        {INVOICE_STATUS[i.displayStatus].label}
                      </Pill>
                    </>
                  }
                />
              </li>
            ))}
          </List>
        </Section>
      )}
    </div>
  );
}
