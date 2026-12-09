import { formatPence, type StatementSummaryDto } from '@lse/shared';
import { useState } from 'react';
import { getAllStatementsPdf, sharePdf, useStatementList } from '../../api/documents';
import { useToast } from '../../components/Toast';
import { IconQuotes, IconShare } from '../../components/icons';
import {
  Button,
  ButtonRow,
  EmptyState,
  List,
  ListSkeleton,
  Page,
  Section,
} from '../../components/ui';
import { DocumentSheet } from '../documents/DocumentSheet';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Invoices › Statements: everyone who owes money, each with a one-page statement to share, and
 * all of them in one PDF (to print or save). Nothing on any invoice changes.
 */
export function StatementsScreen() {
  const list = useStatementList();
  const toast = useToast();
  const [open, setOpen] = useState<StatementSummaryDto | null>(null);
  const [busy, setBusy] = useState(false);
  const rows = list.data ?? [];
  const owed = rows.reduce((t, r) => t + r.owedPence, 0);
  const overdue = rows.reduce((t, r) => t + r.overduePence, 0);

  async function shareAll() {
    setBusy(true);
    try {
      const { blob, fileName } = await getAllStatementsPdf();
      const outcome = await sharePdf(blob, fileName);
      if (outcome === 'downloaded') toast.show(`Saved ${fileName}`);
    } catch {
      toast.show("Couldn't make the PDF. Nothing was shared.", { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Statements" back={{ label: 'Invoices', to: '/invoices' }}>
      {list.isPending ? (
        <ListSkeleton />
      ) : list.isError ? (
        <EmptyState
          icon={<IconQuotes />}
          title="Couldn’t load statements"
          message={list.error.message}
          action={<Button onClick={() => list.refetch()}>Try again</Button>}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={<IconQuotes />}
          title="Nobody owes you anything"
          message="Statements list approved and sent invoices that aren’t paid yet."
        />
      ) : (
        <>
          <Section
            footer={`${plural(rows.length, 'customer')} ${rows.length === 1 ? 'owes' : 'owe'} ${formatPence(owed)}${
              overdue > 0 ? `, ${formatPence(overdue)} of it overdue` : ', none overdue'
            }. Each statement lists their unpaid invoices with your bank details.`}
          >
            <List label="Customers who owe money">
              {rows.map((r) => (
                <li key={r.customerId}>
                  <ButtonRow
                    title={r.customerName}
                    sub={
                      r.overduePence > 0
                        ? `${plural(r.invoiceCount, 'invoice')} · ${formatPence(r.overduePence)} overdue`
                        : plural(r.invoiceCount, 'invoice')
                    }
                    meta={<span className="num">{formatPence(r.owedPence)}</span>}
                    onClick={() => setOpen(r)}
                    chevron
                  />
                </li>
              ))}
            </List>
          </Section>
          <div className="button-stack">
            <Button block variant="secondary" loading={busy} onClick={() => void shareAll()}>
              <IconShare width={20} height={20} aria-hidden /> All Statements in One PDF
            </Button>
          </div>
        </>
      )}
      {open && (
        <DocumentSheet
          open
          onClose={() => setOpen(null)}
          kind="invoices/statement"
          id={open.customerId}
          title={`Statement · ${open.customerName}`}
          shareBlocked={null}
        />
      )}
    </Page>
  );
}
