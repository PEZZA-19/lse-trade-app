import {
  CONTACT_ROLE_LABELS,
  formatMarkup,
  formatPence,
  type ContactDto,
  type SiteDto,
} from '@lse/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useCustomer, useMe } from '../api/hooks';
import { usePendingEdits } from '../offline';
import { SYNC_STATE_LABEL } from '../offline/overlay';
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
import { QUOTE_STATUS } from '../lib/status';
import { StagePill } from '../components/Stage';
import { NewJobSheet } from './sheets/NewJobSheet';
import { NewQuoteSheet } from './sheets/NewQuoteSheet';
import { AddContactSheet, AddSiteSheet } from './sheets/SiteContactSheets';
import { EditContactSheet, EditCustomerSheet, EditSiteSheet } from './sheets/CustomerEditSheets';

export function CustomerScreen() {
  const { id = '' } = useParams();
  const customer = useCustomer(id);
  const pending = usePendingEdits('customer').get(id);
  const [sheet, setSheet] = useState<'quote' | 'job' | 'site' | 'contact' | 'edit' | null>(null);
  const [editSite, setEditSite] = useState<SiteDto | null>(null);
  const [editContact, setEditContact] = useState<ContactDto | null>(null);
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
  const siteName = (siteId: string | null) =>
    c.sites.find((s) => s.id === siteId)?.label ?? c.sites.find((s) => s.id === siteId)?.address;

  return (
    <Page
      title={c.name}
      subtitle={
        pending ? (
          <span className="save-status save-status--pending">
            {SYNC_STATE_LABEL[pending.state]}
          </span>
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
          {c.sites.map((s) => {
            const sub = [s.label ? s.address : null, s.notes].filter(Boolean).join(' · ');
            return (
              <li key={s.id}>
                {canEdit ? (
                  <ButtonRow
                    onClick={() => setEditSite(s)}
                    title={s.label ?? s.address}
                    sub={sub || undefined}
                    chevron
                  />
                ) : (
                  <StaticRow>
                    <span className="row__main">
                      <span className="row__title">{s.label ?? s.address}</span>
                      {sub && <span className="row__sub">{sub}</span>}
                    </span>
                  </StaticRow>
                )}
              </li>
            );
          })}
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
          {c.contacts.map((p) => {
            const sub =
              [p.phone, p.email, p.siteId ? siteName(p.siteId) : null]
                .filter(Boolean)
                .join(' · ') || 'No details';
            const meta = <Pill tone="grey">{CONTACT_ROLE_LABELS[p.role]}</Pill>;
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
            {c.quotes.map((q) => (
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
          </List>
        </Section>
      )}
      {c.jobs.length > 0 && (
        <Section header="Jobs">
          <List>
            {c.jobs.map((j) => (
              <li key={j.id}>
                <LinkRow
                  to={`/jobs/${j.id}`}
                  title={j.title}
                  sub={`Job ${j.number}`}
                  meta={<StagePill stage={j.stage} />}
                />
              </li>
            ))}
          </List>
        </Section>
      )}

      {sheet === 'edit' && <EditCustomerSheet customer={c} onClose={close} />}
      {editSite && <EditSiteSheet site={editSite} onClose={() => setEditSite(null)} />}
      {editContact && (
        <EditContactSheet
          contact={editContact}
          sites={c.sites}
          onClose={() => setEditContact(null)}
        />
      )}
      <NewQuoteSheet open={sheet === 'quote'} onClose={close} customerId={c.id} />
      <NewJobSheet open={sheet === 'job'} onClose={close} customerId={c.id} />
      <AddSiteSheet open={sheet === 'site'} onClose={close} customerId={c.id} />
      <AddContactSheet
        open={sheet === 'contact'}
        onClose={close}
        customerId={c.id}
        sites={c.sites}
      />
    </Page>
  );
}
