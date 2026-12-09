import { formatPence, formatQty, isLowStock } from '@lse/shared';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { usePriceList } from '../../api/billing';
import { useSession } from '../../api/hooks';
import { IconPlus, IconWrench } from '../../components/icons';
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
  Segmented,
} from '../../components/ui';
import { reorderCsv } from '../../lib/reorderCsv';
import { useDebounced } from '../../lib/useDebounced';
import { saveFile } from '../business/format';
import { ImportSheet } from './ImportSheet';
import { PriceItemSheet } from './PriceItemSheet';

/** Materials with supplier, cost, markup and sell. Feeds kits and quotes. */
export function PriceListScreen() {
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [params] = useSearchParams();
  const [show, setShow] = useState<'active' | 'all' | 'low'>(
    params.get('show') === 'low' ? 'low' : 'active',
  );
  const list = usePriceList(q, show === 'all');
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const isOwner = useSession().data?.role === 'owner';
  const all = list.data ?? [];
  const lowCount = all.filter(isLowStock).length;
  const items = show === 'low' ? all.filter(isLowStock) : all;
  return (
    <Page
      title="Price List"
      back={{ label: 'More', to: '/more' }}
      actions={
        isOwner && (
          <>
            <Button variant="plain" onClick={() => setImporting(true)}>
              Import
            </Button>
            <IconButton label="Add item" onClick={() => setAdding(true)}>
              <IconPlus />
            </IconButton>
          </>
        )
      }
    >
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Search item, code or supplier"
      />
      <Segmented
        label="Show"
        value={show}
        onChange={setShow}
        options={[
          { value: 'active', label: 'In use' },
          { value: 'all', label: 'Include switched off' },
          { value: 'low', label: lowCount ? 'Low Stock (' + lowCount + ')' : 'Low Stock' },
        ]}
      />
      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <EmptyState
          icon={<IconWrench />}
          title="Couldn’t load the price list"
          message={list.error.message}
          action={<Button onClick={() => list.refetch()}>Try again</Button>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconWrench />}
          title={
            show === 'low' && all.length
              ? 'Nothing low on stock'
              : q
                ? 'No matches'
                : 'No items yet'
          }
          message={
            show === 'low' && all.length
              ? 'Items whose stock count is at or below their reorder level show here.'
              : q
                ? `Nothing matches “${q}”.`
                : 'Add items one by one, or import your merchant’s CSV.'
          }
          action={
            !q && isOwner && !all.length ? (
              <Button onClick={() => setImporting(true)}>Import CSV</Button>
            ) : undefined
          }
        />
      ) : (
        <Section
          footer={`${items.length} ${items.length === 1 ? 'item' : 'items'} · sell prices include markup`}
        >
          <List label="Price list">
            {items.map((i) => (
              <li key={i.id}>
                <LinkRow
                  to={`/price-list/${i.id}`}
                  title={
                    <>
                      {i.description}
                      {!i.isActive && (
                        <span style={{ color: 'var(--label-2)', fontWeight: 400 }}> · off</span>
                      )}
                    </>
                  }
                  sub={[
                    i.code,
                    i.supplier,
                    `per ${i.unit}`,
                    i.stockQtyMilli != null &&
                      `${formatQty(i.stockQtyMilli)} in stock${isLowStock(i) ? ', reorder' : ''}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  meta={
                    <span className="num" style={{ textAlign: 'right' }}>
                      {formatPence(i.unitSellPence)}
                      <span className="row__sub" style={{ display: 'block' }}>
                        cost {formatPence(i.unitCostPence)}
                      </span>
                    </span>
                  }
                />
              </li>
            ))}
          </List>
        </Section>
      )}
      {show === 'low' && items.length > 0 && (
        <Section footer="Grouped by supplier, with a blank To order column to fill in.">
          <Button
            variant="secondary"
            block
            onClick={() => void saveFile(reorderCsv(items), 'Reorder list.csv')}
          >
            Reorder List Spreadsheet
          </Button>
        </Section>
      )}
      <PriceItemSheet open={adding} onClose={() => setAdding(false)} />
      <ImportSheet open={importing} onClose={() => setImporting(false)} />
    </Page>
  );
}
