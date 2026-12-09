import {
  canSee,
  CONTACT_ROLE_LABELS,
  formatMarkup,
  formatPence,
  type ContactDto,
  type SiteDto,
} from '@lse/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router';
import { api } from '../api/client';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import { useAccess, useCustomer, useMe } from '../api/hooks';
import { useInvoices } from '../api/billing';
import { usePendingEdits, useSync } from '../offline';
import { overlayParts, SYNC_STATE_LABEL, type SyncState } from '../offline/overlay';
import { PendingRow } from './job/PendingRow';
import { DocumentSheet } from './documents/DocumentSheet';
import { IconCustomers, IconMail, IconPhone, IconPlusCircle } from '../components/icons';
import {
  Button,
  ButtonRow,
  EmptyState,
  KeyValueRow,
  LinkRow,
  List,
  ListSkeleton,
  Page,
  Pill,
  Section,
  StaticRow,
} from '../components/ui';
import { dueLabel, INVOICE_STATUS, QUOTE_STATUS } from '../lib/status';
import { StagePill } from '../components/Stage';
import { NewJobSheet } from './sheets/NewJobSheet';
import { NewQuoteSheet } from './sheets/NewQuoteSheet';
import { AddContactSheet, AddSiteSheet } from './sheets/SiteContactSheets';
import { EditContactSheet, EditCustomerSheet, EditSiteSheet } from './sheets/CustomerEditSheets';

const SHOWN = 5;

export function CustomerScreen() {
  const { id = '' } = useParams();
  const customer = useCustomer(id);
  const pending = usePendingEdits('customer').get(id);
  const { ops } = useSync();
  const [sheet, setSheet] = useState<
    'quote' | 'job' | 'site' | 'contact' | 'edit' | 'statement' | null
  >(null);
  const [editSite, setEditSite] = useState<SiteDto | null>(null);
  const [editContact, setEditContact] = useState<ContactDto | null>(null);
  const [archiving, setArchiving] = useState(false);
  // Long-standing customers: the newest few, with the rest a tap away.
  const [allQuotes, setAllQuotes] = useState(false);
  const [allJobs, setAllJobs] = useState(false);
  // What they owe: unpaid invoices on their jobs (Accounts only; the list is shared with More).
  const money = canSee(useAccess(), 'financials');
  const unpaid = useInvoices('outstanding', money).data ?? [];
  const qc = useQueryClient();
  const toast = useToast();
  const archive = useMutation({
    mutationFn: (to: 'archive' | 'restore') => api<unknown>('POST', `/customers/${id}/${to}`),
    onSuccess: (r) => {
      qc.setQueryData(['customer', id], r);
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
  const close = () => setSheet(null);
  const role = useMe().data?.role;
  // The accountant reads; subcontractors only see their jobs (the API refuses both).
  const canEdit = !!role && role !== 'accountant' && role !== 'subcontractor';

  if (customer.isPending)
    return (
      <Page title="" back={{ label: 'Customers', to: '/customers' }}>
        <ListSkeleton rows={3} />
      </Page>
    );
  if (customer.isError)
    return (
      <Page title="Customer" back={{ label: 'Customers', to: '/customers' }}>
        <EmptyState
          icon={<IconCustomers />}
          title="Couldn’t load this customer"
          message={customer.error.message}
          action={<Button onClick={() => customer.refetch()}>Try again</Button>}
        />
      </Page>
    );
  // Details changed with no signal show over the saved copy until they sync (also after a reload).
  const c = pending
    ? ({ ...customer.data, ...pending.changes } as typeof customer.data)
    : customer.data;
  // Sites and contacts added, changed or removed with no signal show here until they sync.
  const sites = overlayParts(ops, c.sites, 'sites', c.id);
  const contacts = overlayParts(ops, c.contacts, 'contacts', c.id);
  const siteName = (siteId: string | null) =>
    c.sites.find((s) => s.id === siteId)?.label ?? c.sites.find((s) => s.id === siteId)?.address;
  const owner = { id: c.id, name: customer.data.name };
  const waitingPill = (st: SyncState | undefined) =>
    st ? (
      <Pill tone={st === 'attention' ? 'red' : 'orange'}>
        <span aria-hidden>{st === 'attention' ? 'Needs you' : 'Waiting'}</span>
        <span className="visually-hidden">{SYNC_STATE_LABEL[st]}</span>
      </Pill>
    ) : undefined;

  return (
    <Page
      title={c.name}
      subtitle={
        pending ? (
          <span className="save-status save-status--pending">
            {SYNC_STATE_LABEL[pending.state]}
          </span>
        ) : c.archivedAt ? (
          <Pill tone="grey">Archived</Pill>
        ) : undefined
      }
      back={{ label: 'Customers', to: '/customers' }}
      actions={
        canEdit ? (
          <Button variant="plain" onClick={() => setSheet('edit')}>
            Edit
          </Button>
        ) : undefined
      }
    >
      <div className="action-bar">
        <Button large block onClick={() => setSheet('quote')}>
          New quote
        </Button>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          {c.phone && (
            <a className="btn btn--secondary" style={{ flex: 1 }} href={`tel:${c.phone}`}>
              <IconPhone width={18} height={18} /> Call
            </a>
          )}
          {c.email && (
            <a className="btn btn--secondary" style={{ flex: 1 }} href={`mailto:${c.email}`}>
              <IconMail width={18} height={18} /> Email
            </a>
          )}
          <Button variant="secondary" style={{ flex: 1 }} onClick={() => setSheet('job')}>
            New job
          </Button>
        </div>
      </div>

      <Section header="Details">
        <List>
          <li>
            <KeyValueRow label="Phone" value={c.phone ?? '—'} />
          </li>
          <li>
            <KeyValueRow label="Email" value={c.email ?? '—'} />
          </li>
          <li>
            <KeyValueRow label="Billing address" value={c.billingAddress ?? '—'} />
          </li>
          {c.markupBp && (
            <li>
              <KeyValueRow label="Markup" value={`${formatMarkup(c.markupBp)}×`} />
            </li>
          )}
          {c.chaseAfterDays && (
            <li>
              <KeyValueRow label="Chase quotes" value={`After ${c.chaseAfterDays} days`} />
            </li>
          )}
          {c.notes && (
            <li>
              <StaticRow>
                <span className="row__main">
                  <span className="row__sub">Notes</span>
                  <span className="row__title note-body">{c.notes}</span>
                </span>
              </StaticRow>
            </li>
          )}
        </List>
      </Section>

      {(() => {
        const theirs = new Set(c.jobs.map((j) => j.id));
        const owed = unpaid.filter((i) => theirs.has(i.jobId) && i.balancePence > 0);
        if (!money || owed.length === 0) return null;
        const total = owed.reduce((t, i) => t + i.balancePence, 0);
        const overdue = owed
          .filter((i) => i.displayStatus === 'overdue')
          .reduce((t, i) => t + i.balancePence, 0);
        return (
          <Section
            header="Unpaid invoices"
            aside={<span className="num">{formatPence(total)}</span>}
            footer={
              overdue > 0
                ? `${formatPence(total)} owed, ${formatPence(overdue)} of it overdue.`
                : `${formatPence(total)} owed, none overdue.`
            }
          >
            <List label="Unpaid invoices">
              {owed.slice(0, 5).map((i) => {
                const st = INVOICE_STATUS[i.displayStatus];
                return (
                  <li key={i.id}>
                    <LinkRow
                      to={`/invoices/${i.id}`}
                      title={`Invoice ${i.number ?? ''} · ${i.jobTitle}`}
                      sub={
                        <>
                          <Pill tone={st.tone}>{st.label}</Pill> {dueLabel(i)}
                        </>
                      }
                      meta={<span className="num">{formatPence(i.balancePence)}</span>}
                    />
                  </li>
                );
              })}
              <li>
                <ButtonRow
                  title="Statement…"
                  sub="Every unpaid invoice on one page, to share"
                  onClick={() => setSheet('statement')}
                  chevron
                />
              </li>
            </List>
          </Section>
        );
      })()}

      {(c.credits ?? []).length > 0 && (
        <Section
          header="Customer credit"
          footer="Comes off their next invoice automatically when you approve it. Not paid out."
        >
          <List label="Customer credit">
            {c.credits.map((cr) => (
              <li key={cr.id}>
                <LinkRow
                  to={`/invoices/${cr.id}`}
                  title={`Credit note ${cr.number}`}
                  sub={`Issued ${cr.issueDate}`}
                  meta={
                    <span className="num" style={{ color: 'var(--green)' }}>
                      {formatPence(cr.remainingPence)} to use
                    </span>
                  }
                />
              </li>
            ))}
          </List>
        </Section>
      )}

      <Section header="Sites">
        <List>
          {sites.rows.map((s) => {
            const sub = [s.label ? s.address : null, s.notes].filter(Boolean).join(' · ');
            return (
              <li key={s.id}>
                {canEdit ? (
                  <ButtonRow
                    onClick={() => setEditSite(s)}
                    title={s.label || s.address}
                    sub={sub || undefined}
                    meta={waitingPill(s.syncState)}
                    chevron
                  />
                ) : (
                  <StaticRow>
                    <span className="row__main">
                      <span className="row__title">{s.label || s.address}</span>
                      {sub && <span className="row__sub">{sub}</span>}
                    </span>
                    {s.syncState && <span className="row__meta">{waitingPill(s.syncState)}</span>}
                  </StaticRow>
                )}
              </li>
            );
          })}
          {sites.adds.map((w) => (
            <PendingRow
              key={w.id}
              title={String(w.changes.label || w.changes.address || 'New site')}
              sub={w.changes.label ? String(w.changes.address ?? '') : undefined}
              state={w.state}
            />
          ))}
          {canEdit && (
            <li>
              <ButtonRow
                onClick={() => setSheet('site')}
                lead={<IconPlusCircle width={22} height={22} color="var(--accent)" />}
                title={<span style={{ color: 'var(--accent)' }}>Add site</span>}
              />
            </li>
          )}
        </List>
      </Section>

      <Section header="Contacts">
        <List>
          {contacts.rows.map((p) => {
            const sub =
              [p.phone, p.email, p.siteId ? siteName(p.siteId) : null]
                .filter(Boolean)
                .join(' · ') || 'No details';
            const meta = (
              <>
                <Pill tone="grey">{CONTACT_ROLE_LABELS[p.role]}</Pill>
                {p.syncState && <> {waitingPill(p.syncState)}</>}
              </>
            );
            return (
              <li key={p.id}>
                {canEdit ? (
                  <ButtonRow
                    onClick={() => setEditContact(p)}
                    title={p.name}
                    sub={sub}
                    meta={meta}
                    chevron
                  />
                ) : (
                  <StaticRow>
                    <span className="row__main">
                      <span className="row__title">{p.name}</span>
                      <span className="row__sub">{sub}</span>
                    </span>
                    <span className="row__meta">{meta}</span>
                  </StaticRow>
                )}
              </li>
            );
          })}
          {contacts.adds.map((w) => (
            <PendingRow
              key={w.id}
              title={String(w.changes.name ?? 'New contact')}
              sub={[w.changes.phone, w.changes.email].filter(Boolean).join(' · ') || 'No details'}
              state={w.state}
            />
          ))}
          {canEdit && (
            <li>
              <ButtonRow
                onClick={() => setSheet('contact')}
                lead={<IconPlusCircle width={22} height={22} color="var(--accent)" />}
                title={<span style={{ color: 'var(--accent)' }}>Add contact</span>}
              />
            </li>
          )}
        </List>
      </Section>

      {c.quotes.length > 0 && (
        <Section header="Quotes">
          <List>
            {(allQuotes ? c.quotes : c.quotes.slice(0, SHOWN)).map((q) => (
              <li key={q.id}>
                <LinkRow
                  to={`/quotes/${q.id}`}
                  title={q.title}
                  sub={q.displayNumber}
                  meta={
                    <>
                      <span className="num">{formatPence(q.totalPence)}</span>
                      <Pill tone={QUOTE_STATUS[q.status].tone}>{QUOTE_STATUS[q.status].label}</Pill>
                    </>
                  }
                />
              </li>
            ))}
            {!allQuotes && c.quotes.length > SHOWN && (
              <li>
                <ButtonRow
                  onClick={() => setAllQuotes(true)}
                  title={<span className="row-action">Show All {c.quotes.length} Quotes</span>}
                />
              </li>
            )}
          </List>
        </Section>
      )}
      {c.jobs.length > 0 && (
        <Section header="Jobs">
          <List>
            {(allJobs ? c.jobs : c.jobs.slice(0, SHOWN)).map((j) => (
              <li key={j.id}>
                <LinkRow
                  to={`/jobs/${j.id}`}
                  title={j.title}
                  sub={`Job ${j.number}`}
                  meta={<StagePill stage={j.stage} />}
                />
              </li>
            ))}
            {!allJobs && c.jobs.length > SHOWN && (
              <li>
                <ButtonRow
                  onClick={() => setAllJobs(true)}
                  title={<span className="row-action">Show All {c.jobs.length} Jobs</span>}
                />
              </li>
            )}
          </List>
        </Section>
      )}

      {canEdit && (
        <Section
          footer={
            c.archivedAt
              ? 'Archived: hidden from the customer list and pickers. Their jobs, quotes and invoices are kept.'
              : undefined
          }
        >
          <List>
            <li>
              {c.archivedAt ? (
                <ButtonRow
                  onClick={() =>
                    archive.mutate('restore', {
                      onSuccess: () => toast.show(`${c.name} restored`),
                      onError: (e) => toast.show(e.message, { tone: 'error' }),
                    })
                  }
                  title={<span className="row-action">Restore Customer</span>}
                />
              ) : (
                <ButtonRow
                  onClick={() => setArchiving(true)}
                  title={<span className="destructive-text">Archive Customer…</span>}
                />
              )}
            </li>
          </List>
        </Section>
      )}
      {archiving && (
        <Sheet open title="Archive Customer" onClose={() => setArchiving(false)}>
          <p className="sheet__text">
            Archive {c.name}? They’re hidden from the customer list and from New Quote and New Job.
            Their jobs, quotes, invoices and credit are kept, and you can restore them any time from
            Customers › Archived Customers.
          </p>
          {archive.error && (
            <p className="field-error" role="alert">
              {archive.error.message}
            </p>
          )}
          <div className="button-stack">
            <Button
              variant="destructive"
              block
              loading={archive.isPending}
              onClick={() =>
                archive.mutate('archive', {
                  onSuccess: () => (setArchiving(false), toast.show(`${c.name} archived`)),
                })
              }
            >
              Archive {c.name}
            </Button>
          </div>
        </Sheet>
      )}

      {sheet === 'edit' && <EditCustomerSheet customer={c} onClose={close} />}
      {editSite && (
        <EditSiteSheet site={editSite} customer={owner} onClose={() => setEditSite(null)} />
      )}
      {editContact && (
        <EditContactSheet
          contact={editContact}
          customer={owner}
          sites={c.sites}
          onClose={() => setEditContact(null)}
        />
      )}
      <NewQuoteSheet open={sheet === 'quote'} onClose={close} customerId={c.id} />
      <NewJobSheet open={sheet === 'job'} onClose={close} customerId={c.id} />
      {money && (
        <DocumentSheet
          open={sheet === 'statement'}
          onClose={close}
          kind="invoices/statement"
          id={c.id}
          title={`Statement · ${c.name}`}
          shareBlocked={null}
        />
      )}
      <AddSiteSheet open={sheet === 'site'} onClose={close} customer={owner} />
      <AddContactSheet
        open={sheet === 'contact'}
        onClose={close}
        customer={owner}
        sites={c.sites}
      />
    </Page>
  );
}
