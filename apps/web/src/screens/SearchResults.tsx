import { canSee, formatPence } from '@lse/shared';
import { Link } from 'react-router';
import { useInvoices } from '../api/billing';
import { useAccess, useCustomers, useJobs, useQuotes } from '../api/hooks';
import { ApiError } from '../api/client';
import { IconSearch } from '../components/icons';
import { StagePill } from '../components/Stage';
import { EmptyState, LinkRow, List, ListSkeleton, Pill, Section } from '../components/ui';
import { INVOICE_STATUS, QUOTE_STATUS } from '../lib/status';
import { matchInvoices } from '../lib/search';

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

  const parts = [customers, jobs, ...(quotesOk ? [quotes] : []), ...(moneyOk ? [invoices] : [])];
  if (parts.some((p) => p.isPending)) return <ListSkeleton rows={4} />;
  const offline = parts.some((p) => p.error instanceof ApiError && p.error.status === 0);

  const cs = customers.data?.items ?? [];
  const js = jobs.data?.items ?? [];
  const qs = quotesOk ? (quotes.data?.items ?? []) : [];
  const is = moneyOk ? matchInvoices(invoices.data ?? [], q, SHOW) : [];
  const found = cs.length + js.length + qs.length + is.length;

  if (found === 0)
    return (
      <EmptyState
        icon={<IconSearch />}
        title={offline ? 'Search needs signal' : `Nothing found for “${q}”`}
        message={
          offline
            ? 'You’re offline. Searches you’ve done before still work; try again when you’re back online for anything else.'
            : 'Try part of a name, an address, a job or quote number.'
        }
      />
    );

  const more = (n: number, to: string, what: string) =>
    n > SHOW ? (
      <li>
        <Link className="row row__link search-more" to={to}>
          See all {n} {what}
        </Link>
      </li>
    ) : null;

  return (
    <div aria-live="polite">
      {cs.length > 0 && (
        <Section header="Customers">
          <List label="Customers found">
            {cs.slice(0, SHOW).map((c) => (
              <li key={c.id}>
                <LinkRow
                  to={`/customers/${c.id}`}
                  title={c.name}
                  sub={[c.phone, c.email].filter(Boolean).join(' · ') || undefined}
                />
              </li>
            ))}
            {more(customers.data?.total ?? 0, `/customers?q=${enc}`, 'customers')}
          </List>
        </Section>
      )}
      {js.length > 0 && (
        <Section header="Jobs">
          <List label="Jobs found">
            {js.slice(0, SHOW).map((j) => (
              <li key={j.id}>
                <LinkRow
                  to={`/jobs/${j.id}`}
                  title={`${j.number} · ${j.title}`}
                  sub={[j.customerName, j.siteAddress].filter(Boolean).join(' · ')}
                  meta={<StagePill stage={j.stage} />}
                />
              </li>
            ))}
            {more(jobs.data?.total ?? 0, `/jobs?q=${enc}`, 'jobs')}
          </List>
        </Section>
      )}
      {qs.length > 0 && (
        <Section header="Quotes">
          <List label="Quotes found">
            {qs.slice(0, SHOW).map((x) => (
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
            {more(quotes.data?.total ?? 0, `/quotes?q=${enc}`, 'quotes')}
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
