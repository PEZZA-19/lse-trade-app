import { formatPence, type QuoteDetailDto, type QuoteStatus } from '@lse/shared';
import { useQueryClient } from '@tanstack/react-query';
import { PendingCreates } from '../components/PendingCreates';
import { useState } from 'react';
import { keys, useQuotes } from '../api/hooks';
import { usePendingEdits } from '../offline';
import { overlayQuoteRow, SYNC_STATE_LABEL } from '../offline/overlay';
import { IconPlus, IconQuotes } from '../components/icons';
import {
  Button,
  EmptyState,
  IconButton,
  LinkRow,
  List,
  ListSkeleton,
  Page,
  Pill,
  SearchField,
  Section,
  Segmented,
} from '../components/ui';
import { QUOTE_STATUS, shortDate } from '../lib/status';
import { useDebounced } from '../lib/useDebounced';
import { NewQuoteSheet } from './sheets/NewQuoteSheet';

type Filter = 'all' | 'draft' | 'sent' | 'accepted';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Drafts' },
  { value: 'sent', label: 'Sent' },
  { value: 'accepted', label: 'Accepted' },
];

export function QuotesScreen() {
  const [filter, setFilter] = useState<Filter>('all');
  // Opened from Today's search with ?q=: start with that search.
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get('q') ?? '');
  const [adding, setAdding] = useState(false);
  const q = useDebounced(search.trim());
  const quotes = useQuotes(filter === 'all' ? undefined : (filter as QuoteStatus), q);
  const qc = useQueryClient();
  const edits = usePendingEdits('quote');
  // Edits still on this device are shown over the last synced copy (also after a reload).
  const items = (quotes.data?.items ?? []).map((x) =>
    overlayQuoteRow(x, edits.get(x.id), qc.getQueryData<QuoteDetailDto>(keys.quote(x.id))),
  );

  return (
    <Page
      title="Quotes"
      actions={
        <IconButton label="New quote" onClick={() => setAdding(true)}>
          <IconPlus />
        </IconButton>
      }
    >
      <SearchField value={search} onChange={setSearch} placeholder="Search quotes" />
      <Segmented label="Filter quotes" value={filter} onChange={setFilter} options={FILTERS} />
      <PendingCreates kind="quote" />
      {quotes.isPending ? (
        <ListSkeleton />
      ) : quotes.isError && !quotes.data ? (
        <EmptyState
          icon={<IconQuotes />}
          title="Couldn’t load quotes"
          message={quotes.error.message}
          action={<Button onClick={() => quotes.refetch()}>Try again</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconQuotes />}
          title={q || filter !== 'all' ? 'Nothing here' : 'No quotes yet'}
          message={
            q || filter !== 'all'
              ? 'No quotes match this filter.'
              : 'Create a quote, then turn it into a job when the customer says yes.'
          }
          action={
            filter === 'all' && !q ? (
              <Button onClick={() => setAdding(true)}>New quote</Button>
            ) : undefined
          }
        />
      ) : (
        <Section footer={`${quotes.data.total} ${quotes.data.total === 1 ? 'quote' : 'quotes'}`}>
          <List label="Quotes">
            {items.map((x) => (
              <li key={x.id}>
                <LinkRow
                  to={`/quotes/${x.id}`}
                  title={x.title}
                  sub={
                    x.syncState
                      ? `${x.displayNumber} · ${x.customerName} · ${SYNC_STATE_LABEL[x.syncState]}`
                      : `${x.displayNumber} · ${x.customerName} · ${shortDate(x.updatedAt)}`
                  }
                  meta={
                    <>
                      <span className="num" style={{ color: 'var(--label)' }}>
                        {formatPence(x.totalPence)}
                      </span>
                      <Pill tone={QUOTE_STATUS[x.status].tone}>
                        {x.status === 'converted' && x.convertedJobNumber
                          ? `Job ${x.convertedJobNumber}`
                          : QUOTE_STATUS[x.status].label}
                      </Pill>
                    </>
                  }
                />
              </li>
            ))}
          </List>
        </Section>
      )}
      <NewQuoteSheet open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}
