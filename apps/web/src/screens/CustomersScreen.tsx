import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { PendingCreates } from '../components/PendingCreates';
import { useCustomers, useSession } from '../api/hooks';
import { IconCustomers, IconMail, IconPhone, IconPlus } from '../components/icons';
import { SwipeRow, type SwipeAction } from '../components/SwipeRow';
import {
  Button,
  EmptyState,
  IconButton,
  LinkRow,
  List,
  ListSkeleton,
  Page,
  SearchField,
  Section,
} from '../components/ui';
import { initials } from '../lib/status';
import { useDebounced } from '../lib/useDebounced';
import { ImportCustomersSheet } from './sheets/ImportCustomersSheet';
import { NewCustomerSheet } from './sheets/NewCustomerSheet';
import { NewJobSheet } from './sheets/NewJobSheet';
import { NewQuoteSheet } from './sheets/NewQuoteSheet';
import { Sheet } from '../components/Sheet';

export function CustomersScreen() {
  // Opened from Today's search with ?q=: start with that search.
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const q = useDebounced(search.trim());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const isOwner = useSession().data?.role === 'owner';
  const [waiting, setWaiting] = useState<{ ref: string; name: string } | null>(null);
  const [start, setStart] = useState<{ ref: string; kind: 'quote' | 'job' } | null>(null);
  // ?archived=1: the customers put away with Archive (restore them from their page).
  const archived = useSearchParams()[0].get('archived') === '1';
  const customers = useCustomers(q, archived);
  const items = customers.data?.items ?? [];

  return (
    <Page
      title={archived ? 'Archived Customers' : 'Customers'}
      back={archived ? { label: 'Customers', to: '/customers' } : { label: 'More', to: '/more' }}
      actions={
        archived ? undefined : (
          <IconButton label="Add customer" onClick={() => setAdding(true)}>
            <IconPlus />
          </IconButton>
        )
      }
    >
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search name, phone, email or address"
      />
      {!archived && <PendingCreates kind="customer" onOpen={setWaiting} />}
      {waiting && (
        <Sheet open title={waiting.name} onClose={() => setWaiting(null)} cancelLabel="Close">
          <p className="sheet__text">
            Saved on this phone and added when you’re back online. You can start work for them now;
            it’s sent straight after them.
          </p>
          <div className="button-stack">
            <Button
              block
              onClick={() => (setStart({ ...waiting, kind: 'quote' }), setWaiting(null))}
            >
              New Quote for Them
            </Button>
            <Button
              block
              variant="secondary"
              onClick={() => (setStart({ ...waiting, kind: 'job' }), setWaiting(null))}
            >
              New Job for Them
            </Button>
          </div>
        </Sheet>
      )}
      <NewQuoteSheet
        open={start?.kind === 'quote'}
        onClose={() => setStart(null)}
        customerId={start?.ref}
      />
      <NewJobSheet
        open={start?.kind === 'job'}
        onClose={() => setStart(null)}
        customerId={start?.ref}
      />
      {customers.isPending ? (
        <ListSkeleton />
      ) : customers.isError && !customers.data ? (
        <EmptyState
          icon={<IconCustomers />}
          title="Couldn’t load customers"
          message={customers.error.message}
          action={<Button onClick={() => customers.refetch()}>Try again</Button>}
        />
      ) : items.length === 0 ? (
        archived && !q ? (
          <EmptyState
            icon={<IconCustomers />}
            title="No archived customers"
            message="Customers you archive are kept here, with all their jobs and invoices."
          />
        ) : q ? (
          <EmptyState
            icon={<IconCustomers />}
            title="No matches"
            message={`No customer matches “${q}”.`}
          />
        ) : (
          <EmptyState
            icon={<IconCustomers />}
            title="No customers yet"
            message="Add your first customer to start quoting."
            action={<Button onClick={() => setAdding(true)}>Add customer</Button>}
          />
        )
      ) : (
        <Section
          footer={`${customers.data.total} ${customers.data.total === 1 ? 'customer' : 'customers'}`}
        >
          <List label="Customers">
            {items.map((c) => {
              const actions: SwipeAction[] = [];
              if (c.phone)
                actions.push({
                  label: 'Call',
                  tone: 'green',
                  icon: <IconPhone />,
                  onAction: () => (window.location.href = `tel:${c.phone}`),
                });
              if (c.email)
                actions.push({
                  label: 'Email',
                  tone: 'blue',
                  icon: <IconMail />,
                  onAction: () => (window.location.href = `mailto:${c.email}`),
                });
              const row = (
                <LinkRow
                  to={`/customers/${c.id}`}
                  lead={
                    <span className="row__lead" aria-hidden>
                      {initials(c.name)}
                    </span>
                  }
                  title={c.name}
                  sub={[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact details yet'}
                />
              );
              return (
                <li key={c.id}>
                  {actions.length ? <SwipeRow actions={actions}>{row}</SwipeRow> : row}
                </li>
              );
            })}
          </List>
        </Section>
      )}
      {!archived && !q && (
        <p className="list-link">
          <Link to="/customers?archived=1">Archived Customers</Link>
          {isOwner && (
            <>
              {' · '}
              <button type="button" className="link-button" onClick={() => setImporting(true)}>
                Import from a Spreadsheet…
              </button>
            </>
          )}
        </p>
      )}
      {importing && <ImportCustomersSheet open onClose={() => setImporting(false)} />}
      <NewCustomerSheet open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
