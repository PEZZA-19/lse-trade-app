import {
  formatPence,
  formatQty,
  quoteTotals,
  quoteBelowZeroProblem,
  type QuoteDetailDto,
  type QuoteLineInput,
} from '@lse/shared';
import { useCallback, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import {
  useConvertQuote,
  useCustomer,
  useMe,
  useQuote,
  useQuoteAction,
  useQuoteCreditChoice,
  useReadiness,
  useSession,
  useUpdateQuote,
} from '../api/hooks';
import { IconDoc, IconJobs, IconPhone, IconPlusCircle, IconQuotes } from '../components/icons';
import { DocumentSheet } from './documents/DocumentSheet';
import { SaveStatus } from '../components/SaveStatus';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import {
  Button,
  ButtonRow,
  EmptyState,
  KeyValueRow,
  List,
  ListSkeleton,
  Page,
  Pill,
  Section,
  TextAreaField,
  TextField,
} from '../components/ui';
import { LINE_KIND_LABEL, QUOTE_STATUS } from '../lib/status';
import { useSerialSave } from '../lib/useSerialSave';
import { useSync } from '../offline';
import { pendingEdits } from '../offline/overlay';
import { quoteLinesToInput } from '../offline/fields';
import { LineSheet } from './sheets/LineSheet';
import { NewQuoteSheet } from './sheets/NewQuoteSheet';
import { KitLineSheet, KitPickerSheet, componentsSummary } from './sheets/KitSheets';
import { useKits } from '../api/billing';
import { kitLabourIndex, kitPriceChanged, type QuoteKitSnapshot } from '@lse/shared';

const toInput = quoteLinesToInput;

export function QuoteScreen() {
  const { id = '' } = useParams();
  const quote = useQuote(id);
  // Wait for this device's saved edits, so the editor starts from them (not the older server copy).
  const outboxReady = useSync().loaded;
  if (quote.isPending || !outboxReady)
    return (
      <Page title="" back={{ label: 'Quotes', to: '/quotes' }}>
        <ListSkeleton rows={4} />
      </Page>
    );
  if (quote.isError)
    return (
      <Page title="Quote" back={{ label: 'Quotes', to: '/quotes' }}>
        <EmptyState
          icon={<IconQuotes />}
          title="Couldn’t load this quote"
          message={quote.error.message}
          action={<Button onClick={() => quote.refetch()}>Try again</Button>}
        />
      </Page>
    );
  return (
    <QuoteEditor
      key={`${quote.data.id}:${quote.data.currentRevision}:${quote.data.status}`}
      quote={quote.data}
    />
  );
}

function QuoteEditor({ quote: q }: { quote: QuoteDetailDto }) {
  const me = useMe();
  // Who to ring about a sent quote: whoever pays the bills, else the customer's own number.
  const customer = useCustomer(q.status === 'sent' ? q.customerId : '').data;
  const payer = customer?.contacts.find((p) => p.role === 'bill_payer' && p.phone);
  const callName = payer?.name ?? q.customerName;
  const callPhone = payer?.phone ?? customer?.phone ?? null;
  const [openedAt] = useState(() => Date.now());
  const sentDays = q.current.sentAt
    ? Math.floor((openedAt - Date.parse(q.current.sentAt)) / 86_400_000)
    : null;
  const session = useSession();
  const isOwner = session.data?.role === 'owner';
  const creditChoice = useQuoteCreditChoice(q.id);
  const toast = useToast();
  const navigate = useNavigate();
  const update = useUpdateQuote(q.id);
  const action = useQuoteAction(q.id);
  const convert = useConvertQuote(q.id);
  const readiness = useReadiness();
  const readinessMissing = readiness.data?.quote.missing ?? [];
  const notReady = readinessMissing.length > 0;
  // Never mark as sent while the latest edits are only on this device.
  const sync = useSync();
  const unsynced = sync.ops.some((o) => o.entity === 'quote' && o.entityId === q.id);
  const editable = q.status === 'draft';
  const labourRate = me.data?.tenant.labourRatePence ?? 4500;

  // Local copy so edits feel instant; the server copy stays the source of truth. Edits still
  // waiting on this device (e.g. made with no signal before a reload) are the starting point, so
  // the next edit builds on them instead of quietly replacing them.
  const [waiting] = useState(() => pendingEdits(sync.ops, 'quote').get(q.id)?.changes ?? {});
  const [lines, setLines] = useState<QuoteLineInput[]>(() =>
    Array.isArray(waiting.lines) ? (waiting.lines as QuoteLineInput[]) : toInput(q),
  );
  const [title, setTitle] = useState(typeof waiting.title === 'string' ? waiting.title : q.title);
  const [notes, setNotes] = useState(
    'notes' in waiting ? String(waiting.notes ?? '') : (q.current.notes ?? ''),
  );
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [copying, setCopying] = useState(false);
  const [kitEditing, setKitEditing] = useState<number | null>(null);
  const [addingKit, setAddingKit] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  // Only drafts can take a new kit price, so only drafts need the current kit costs.
  const kits = useKits();
  const currentKit = (id: string) => (editable ? kits.data?.find((k) => k.id === id) : undefined);

  const sendPatch = useCallback(
    (patch: Parameters<typeof update.mutateAsync>[0]) => update.mutateAsync(patch),
    [update],
  );
  const saver = useSerialSave(sendPatch);

  const defaultMarkupBp = q.current.defaultMarkupBp;
  const acceptedOptions = q.current.acceptedOptions;
  // Totals computed locally with the same shared rules the server uses.
  const totals = useMemo(
    () =>
      quoteTotals(
        lines.map((l) => ({
          kind: l.kind,
          qtyMilli: l.qtyMilli ?? 1000,
          unitCostPence: l.unitCostPence ?? null,
          markupBp: l.markupBp ?? null,
          unitPricePence: l.unitPricePence ?? null,
          optionLabel: l.optionLabel ?? null,
        })),
        { markupBp: defaultMarkupBp },
        acceptedOptions,
      ),
    [lines, defaultMarkupBp, acceptedOptions],
  );
  const serverLines = q.current.lines;
  const optionLabels = Object.keys(totals.options);

  /** Saves the lines, unless they'd take the quote below £0 (Joe, 18 Nov 2026): then says why. */
  const commitLines = (next: QuoteLineInput[]): boolean => {
    const problem = belowZero(next, defaultMarkupBp);
    if (problem) {
      toast.show(problem, { tone: 'error' });
      return false;
    }
    setLines(next);
    saver.save({ lines: next });
    return true;
  };
  // A quote made before the rule could already be below £0: say so, and it can't be sent.
  const below = belowZero(lines, defaultMarkupBp);

  const run = (a: 'send' | 'revise' | 'decline', done: string) =>
    action.mutate(
      { action: a },
      {
        onSuccess: () => toast.show(done),
        onError: (e) => toast.show(e.message, { tone: 'error' }),
      },
    );

  const doConvert = () =>
    convert.mutate(undefined, {
      onSuccess: (job) => {
        toast.show(`Job ${job.number} created`);
        navigate(`/jobs/${job.id}`);
      },
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'already_converted') {
          const details = e.details as { jobId?: string } | undefined;
          if (details?.jobId) navigate(`/jobs/${details.jobId}`);
        }
        toast.show(e.message, { tone: 'error' });
      },
    });

  const busy = action.isPending || convert.isPending || saver.state === 'saving';
  const status = QUOTE_STATUS[q.status];

  const primary = {
    draft: (
      <>
        <Button
          large
          block
          onClick={() => run('send', 'Marked as sent')}
          loading={action.isPending}
          disabled={
            busy || lines.length === 0 || totals.corePence <= 0 || !!below || notReady || unsynced
          }
        >
          Mark as sent
        </Button>
        {unsynced && !notReady && (
          <p className="send-blocked" role="note">
            Your latest changes are saved on this device but haven’t reached the server yet.{' '}
            <Link to="/sync">See sync</Link>
          </p>
        )}
        {notReady && (
          <p className="send-blocked" role="note">
            Add your {readinessMissing.map((m) => m.label.toLowerCase()).join(', ')} in{' '}
            <Link to="/settings">Settings</Link> first, so the customer knows who it’s from.
          </p>
        )}
      </>
    ),
    sent: (
      <Button large block onClick={() => setAccepting(true)} disabled={busy}>
        Customer said yes
      </Button>
    ),
    accepted: (
      <Button large block onClick={doConvert} loading={convert.isPending} disabled={busy}>
        Create job
      </Button>
    ),
    converted: null,
    declined: (
      <Button
        large
        block
        variant="secondary"
        onClick={() => run('revise', 'New revision started')}
        loading={action.isPending}
      >
        Make a new revision
      </Button>
    ),
    expired: (
      <Button
        large
        block
        variant="secondary"
        onClick={() => run('revise', 'New revision started')}
        loading={action.isPending}
      >
        Make a new revision
      </Button>
    ),
  }[q.status];

  const hint = {
    draft: below
      ? 'A quote can’t come to less than £0, so it can’t be sent yet.'
      : lines.length === 0
        ? 'Add your lines, then mark it as sent once it’s gone to the customer.'
        : 'This records that you’ve sent it. Emailing from the app comes later, always after your approval.',
    sent: 'Record which extras they chose. You can turn it into a job straight after.',
    accepted:
      'Creates the next job number, copies the customer, site and accepted lines, and links the two.',
    converted: undefined,
    declined: undefined,
    expired: undefined,
  }[q.status];

  const renderLine = (l: QuoteLineInput, i: number) => {
    if (l.kit) return renderKit(l as QuoteLineInput & { kit: QuoteKitSnapshot }, i);
    const server = serverLines[i];
    const sell = server && server.description === l.description ? server.unitSellPence : undefined;
    const unit = l.kind === 'labour' ? 'h' : '';
    const lineTotalPence = lineTotalOf(l, q.current.defaultMarkupBp);
    const minus = lineTotalPence < 0;
    const row = (
      <>
        <span className="row__main">
          <span className="row__title">{l.description}</span>
          <span className="row__sub">
            {minus ? `Minus line · ${LINE_KIND_LABEL[l.kind]}` : LINE_KIND_LABEL[l.kind]}
            {!minus &&
              (l.kind === 'labour' || l.kind === 'material') &&
              ` · ${formatQty(l.qtyMilli ?? 1000)}${unit}`}
            {!minus && sell !== undefined && (l.kind === 'labour' || l.kind === 'material')
              ? ` × ${formatPence(sell)}`
              : ''}
          </span>
        </span>
        <span className="row__meta num" style={{ color: minus ? 'var(--green)' : 'var(--label)' }}>
          {formatPence(lineTotalPence)}
        </span>
      </>
    );
    return (
      <li key={i}>
        {editable ? (
          <button type="button" className="row" onClick={() => setEditing(i)}>
            {row}
          </button>
        ) : (
          <div className="row">{row}</div>
        )}
      </li>
    );
  };

  const renderKit = (l: QuoteLineInput & { kit: QuoteKitSnapshot }, i: number) => {
    const now = currentKit(l.kit.kitId);
    const changed = kitPriceChanged(l.kit, now);
    const row = (
      <>
        <span className="row__main">
          <span className="row__title">
            {l.description} <Pill tone="teal">Kit</Pill>
          </span>
          <span className="row__sub">
            {formatQty(l.qtyMilli ?? 1000)} × {formatPence(l.kit.sellPence)}
          </span>
          <span className="kit-components">{componentsSummary(l.kit)}</span>
          {changed && now && (
            <span className="kit-components" style={{ color: 'var(--orange)' }}>
              Kit price now {formatPence(now.sellPence)} (was {formatPence(l.kit.sellPence)}). Tap
              to update.
            </span>
          )}
        </span>
        <span className="row__meta num" style={{ color: 'var(--label)' }}>
          {formatPence(lineTotalOf(l, q.current.defaultMarkupBp))}
        </span>
      </>
    );
    return (
      <li key={i}>
        {editable ? (
          <button type="button" className="row" onClick={() => setKitEditing(i)}>
            {row}
          </button>
        ) : (
          <div className="row">{row}</div>
        )}
      </li>
    );
  };

  const core = lines.map((l, i) => [l, i] as const).filter(([l]) => !l.optionLabel);

  return (
    <Page
      title={q.displayNumber}
      subtitle={
        <>
          <Link to={`/customers/${q.customerId}`}>{q.customerName}</Link>
          {q.site ? ` · ${q.site.label ?? q.site.address}` : ''}
        </>
      }
      back={{ label: 'Quotes', to: '/quotes' }}
      actions={
        <SaveStatus
          // Once the outbox has delivered it, "on this device" becomes plain "Saved".
          state={saver.state === 'queued' && !unsynced ? 'saved' : saver.state}
          onRetry={saver.retry}
          errorMessage={saver.error ? `Not saved: ${saver.error}` : undefined}
        />
      }
    >
      <div className="hero">
        <div className="hero__amount" aria-label={`Total ${formatPence(totals.totalPence)}`}>
          {formatPence(totals.totalPence)}
        </div>
        <div className="hero__meta">
          <Pill tone={status.tone}>{status.label}</Pill>
          <span>Rev {q.current.revisionLetter}</span>
          <span>·</span>
          <span>Valid {q.current.validDays} days</span>
          {optionLabels.length > 0 && q.status !== 'accepted' && q.status !== 'converted' && (
            <span>
              · {optionLabels.length} optional {optionLabels.length === 1 ? 'extra' : 'extras'}
            </span>
          )}
        </div>
      </div>

      {q.status === 'converted' && q.convertedJobId && (
        <Section>
          <List>
            <li>
              <Link className="row" to={`/jobs/${q.convertedJobId}`}>
                <IconJobs width={22} height={22} color="var(--accent)" />
                <span className="row__main">
                  <span className="row__title">Job {q.convertedJobNumber}</span>
                  <span className="row__sub">
                    Created from this quote. Make changes on the job.
                  </span>
                </span>
              </Link>
            </li>
          </List>
        </Section>
      )}

      {(primary || q.status === 'sent') && (
        <div className="action-bar">
          {primary}
          {q.status === 'sent' && (
            <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
              <Button
                variant="secondary"
                style={{ flex: 1 }}
                onClick={() => run('revise', 'New revision started')}
                disabled={busy}
              >
                Make changes
              </Button>
              <Button
                variant="secondary"
                style={{ flex: 1 }}
                onClick={() => run('decline', 'Marked as declined')}
                disabled={busy}
              >
                Declined
              </Button>
            </div>
          )}
          {hint && (
            <p className="section__footer" style={{ padding: '0 var(--space-4)' }}>
              {hint}
            </p>
          )}
        </div>
      )}

      {q.status === 'sent' && callPhone && (
        <Section>
          <List>
            <li>
              <a className="row row__link" href={`tel:${callPhone}`}>
                <IconPhone width={22} height={22} color="var(--green)" aria-hidden />
                <span className="row__main">
                  <span className="row__title">Call {callName}</span>
                  <span className="row__sub">
                    {sentDays === null
                      ? callPhone
                      : `Sent ${sentDays === 0 ? 'today' : sentDays === 1 ? 'yesterday' : `${sentDays} days ago`} · ${callPhone}`}
                  </span>
                </span>
              </a>
            </li>
          </List>
        </Section>
      )}

      <Section>
        <List>
          <li>
            <ButtonRow
              lead={<IconDoc width={22} height={22} color="var(--accent)" />}
              title="Preview PDF"
              sub={
                q.status === 'draft'
                  ? 'See it as the customer will, then share it'
                  : `Rev ${q.current.revisionLetter} as sent`
              }
              onClick={() => setPreviewing(true)}
              chevron
            />
          </li>
        </List>
      </Section>
      <DocumentSheet
        open={previewing}
        onClose={() => setPreviewing(false)}
        kind="quotes"
        id={q.id}
        title={q.displayNumber}
        shareBlocked={
          notReady
            ? `Add your ${readinessMissing.map((m) => m.label.toLowerCase()).join(', ')} in Settings before sharing, so the customer knows who it’s from.`
            : unsynced
              ? 'Your latest changes haven’t reached the server yet. Share once they have synced.'
              : below
                ? below
                : lines.length === 0 || totals.corePence <= 0
                  ? 'Add some work to the quote before sharing it.'
                  : null
        }
        afterShare={q.status === 'draft' ? 'Sent it? Tap Mark as sent to record it.' : undefined}
      />

      {editable && (
        <Section header="Details">
          <List className="form-list">
            <TextField
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title !== q.title && saver.save({ title })}
            />
            <TextAreaField
              label="Notes for the customer"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => notes !== (q.current.notes ?? '') && saver.save({ notes })}
            />
          </List>
        </Section>
      )}

      <Section header="Work">
        <List label="Quote lines">
          {core.map(([l, i]) => renderLine(l, i))}
          {core.length === 0 && !editable && (
            <li>
              <div className="row" style={{ color: 'var(--label-2)' }}>
                No lines
              </div>
            </li>
          )}
          {editable && (
            <li>
              <ButtonRow
                onClick={() => setEditing('new')}
                lead={<IconPlusCircle width={22} height={22} color="var(--accent)" />}
                title={<span style={{ color: 'var(--accent)' }}>Add line</span>}
              />
            </li>
          )}
          {editable && (
            <li>
              <ButtonRow
                onClick={() => setAddingKit(true)}
                lead={<IconPlusCircle width={22} height={22} color="var(--accent)" />}
                title={<span style={{ color: 'var(--accent)' }}>Add kit</span>}
              />
            </li>
          )}
        </List>
      </Section>

      {optionLabels.map((label) => (
        <Section
          key={label}
          header={`Optional: ${label}`}
          aside={
            q.current.acceptedOptions.includes(label) ? <Pill tone="green">Chosen</Pill> : undefined
          }
        >
          <List>
            {lines
              .map((l, i) => [l, i] as const)
              .filter(([l]) => l.optionLabel === label)
              .map(([l, i]) => renderLine(l, i))}
          </List>
        </Section>
      ))}

      <Section
        header="Totals"
        footer={
          below ? (
            <span role="alert" style={{ color: 'var(--red)' }}>
              {below}
            </span>
          ) : q.customerCreditPence > 0 ? (
            q.useCredit ? (
              `Up to ${formatPence(Math.min(q.customerCreditPence, totals.totalPence))} of their credit comes off the invoice for this work; you’ll confirm when you approve it. The quote itself stays at ${formatPence(totals.totalPence)}.`
            ) : (
              `${q.customerName} has ${formatPence(q.customerCreditPence)} credit on account. It isn’t taken off the quote${isOwner ? '; switch on to use it on the invoice for this work' : ''}.`
            )
          ) : undefined
        }
      >
        <List>
          <li>
            <KeyValueRow label="Main work" value={formatPence(totals.corePence)} />
          </li>
          {optionLabels.map((label) => (
            <li key={label}>
              <KeyValueRow
                label={`${label}${q.current.acceptedOptions.includes(label) ? '' : ' (optional)'}`}
                value={formatPence(totals.options[label]!)}
              />
            </li>
          ))}
          <li>
            <KeyValueRow label="Total" value={formatPence(totals.totalPence)} strong />
          </li>
          {isOwner && q.customerCreditPence > 0 && !below && (
            <li>
              <label className="row" style={{ cursor: 'pointer' }}>
                <span className="row__main">
                  <span className="row__title">Use their credit</span>
                  <span className="row__sub" style={{ whiteSpace: 'normal' }}>
                    {formatPence(q.customerCreditPence)} on account
                  </span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  aria-label="Use their credit when this work is invoiced"
                  checked={q.useCredit === true}
                  disabled={creditChoice.isPending}
                  onChange={(e) =>
                    creditChoice.mutate(e.target.checked, {
                      onSuccess: (r) =>
                        toast.show(
                          r.useCredit
                            ? 'Their credit will be used on the invoice for this work'
                            : 'Their credit stays on their account',
                        ),
                      onError: (err) => toast.show(err.message, { tone: 'error' }),
                    })
                  }
                  className="switch"
                />
              </label>
            </li>
          )}
        </List>
      </Section>

      <Section>
        <List>
          <li>
            <ButtonRow
              onClick={() => setCopying(true)}
              title={<span className="row-action">Copy to a New Quote…</span>}
            />
          </li>
        </List>
      </Section>
      <NewQuoteSheet
        open={copying}
        onClose={() => setCopying(false)}
        copy={{
          fromNumber: q.displayNumber,
          customerId: q.customerId,
          siteId: q.site?.id ?? null,
          title,
          notes: notes || null,
          validDays: q.current.validDays,
          lines,
        }}
      />

      {q.revisions.length > 1 && (
        <Section header="History">
          <List>
            {q.revisions.map((r) => (
              <li key={r.id}>
                <KeyValueRow
                  label={`Rev ${r.revisionLetter}`}
                  value={r.supersededAt ? 'Replaced' : r.sentAt ? 'Sent' : 'Current draft'}
                />
              </li>
            ))}
          </List>
        </Section>
      )}

      <LineSheet
        open={editing !== null}
        line={typeof editing === 'number' ? lines[editing] : undefined}
        defaultMarkupBp={q.current.defaultMarkupBp}
        labourRatePence={labourRate}
        existingOptions={optionLabels}
        onClose={() => setEditing(null)}
        onSave={(line) =>
          commitLines(
            editing === 'new' || editing === null
              ? [...lines, line]
              : lines.map((l, i) => (i === editing ? line : l)),
          )
        }
        onDelete={
          typeof editing === 'number'
            ? () => {
                const removed = lines[editing]!;
                const at = editing;
                const next = lines.filter((_, i) => i !== at);
                if (!commitLines(next)) return;
                toast.show('Line deleted', {
                  action: {
                    label: 'Undo',
                    onAction: () => commitLines([...next.slice(0, at), removed, ...next.slice(at)]),
                  },
                });
              }
            : undefined
        }
      />
      {addingKit && (
        <KitPickerSheet
          labourRatePence={labourRate}
          onClose={() => setAddingKit(false)}
          onAdd={(added) => {
            if (commitLines([...lines, ...added])) toast.show(`${added[0]!.description} added`);
          }}
        />
      )}
      {kitEditing !== null &&
        lines[kitEditing]?.kit &&
        (() => {
          const at = kitEditing;
          const block = lines[at] as QuoteLineInput & { kit: QuoteKitSnapshot };
          const labourAt = kitLabourIndex(lines, at, block.kit.name);
          const span = labourAt === null ? 1 : 2;
          return (
            <KitLineSheet
              line={block}
              labour={labourAt === null ? undefined : lines[labourAt]}
              labourRatePence={labourRate}
              onClose={() => setKitEditing(null)}
              onReplace={(repl) => {
                commitLines([...lines.slice(0, at), ...repl, ...lines.slice(at + span)]);
              }}
              onRemove={() => {
                const removed = lines.slice(at, at + span);
                const next = [...lines.slice(0, at), ...lines.slice(at + span)];
                if (!commitLines(next)) return;
                toast.show('Kit removed', {
                  action: {
                    label: 'Undo',
                    onAction: () =>
                      commitLines([...next.slice(0, at), ...removed, ...next.slice(at)]),
                  },
                });
              }}
            />
          );
        })()}
      <AcceptSheet
        open={accepting}
        onClose={() => setAccepting(false)}
        quote={q}
        options={optionLabels}
        totals={totals}
        onAccepted={() => toast.show('Accepted. You can now create the job.')}
      />
    </Page>
  );
}

/** The shared below-£0 rule on lines being edited ('' when fine). */
function belowZero(lines: QuoteLineInput[], markupBp: number): string {
  return quoteBelowZeroProblem(
    quoteTotals(
      lines.map((l) => ({
        kind: l.kind,
        qtyMilli: l.qtyMilli ?? 1000,
        unitCostPence: l.unitCostPence ?? null,
        markupBp: l.markupBp ?? null,
        unitPricePence: l.unitPricePence ?? null,
        optionLabel: l.optionLabel ?? null,
      })),
      { markupBp },
    ),
  );
}

function lineTotalOf(l: QuoteLineInput, markupBp: number) {
  return quoteTotals(
    [
      {
        kind: l.kind,
        qtyMilli: l.qtyMilli ?? 1000,
        unitCostPence: l.unitCostPence ?? null,
        markupBp: l.markupBp ?? null,
        unitPricePence: l.unitPricePence ?? null,
        optionLabel: null,
      },
    ],
    { markupBp },
  ).corePence;
}

function AcceptSheet(props: {
  open: boolean;
  onClose: () => void;
  quote: QuoteDetailDto;
  options: string[];
  totals: { corePence: number; options: Record<string, number> };
  onAccepted: () => void;
}) {
  const [chosen, setChosen] = useState<string[]>([]);
  const action = useQuoteAction(props.quote.id);
  const total =
    props.totals.corePence + chosen.reduce((s, o) => s + (props.totals.options[o] ?? 0), 0);
  const close = () => {
    action.reset();
    setChosen([]);
    props.onClose();
  };
  return (
    <Sheet
      open={props.open}
      onClose={close}
      title="Customer Said Yes"
      action={
        <Button
          variant="plain"
          style={{ fontWeight: 600 }}
          loading={action.isPending}
          onClick={() =>
            action.mutate(
              { action: 'accept', acceptedOptions: chosen },
              {
                onSuccess: () => {
                  close();
                  props.onAccepted();
                },
              },
            )
          }
        >
          Accept
        </Button>
      }
    >
      {props.options.length > 0 ? (
        <Section header="Which extras did they choose?">
          <List>
            {props.options.map((o) => {
              const on = chosen.includes(o);
              return (
                <li key={o}>
                  <label className="row" style={{ cursor: 'pointer' }}>
                    <span className="row__main">{o}</span>
                    <span className="row__meta num">
                      {formatPence(props.totals.options[o] ?? 0)}
                    </span>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => setChosen((c) => (on ? c.filter((x) => x !== o) : [...c, o]))}
                      style={{ width: 22, height: 22, accentColor: 'var(--accent)' }}
                    />
                  </label>
                </li>
              );
            })}
          </List>
        </Section>
      ) : (
        <Section footer="This records the acceptance against this revision.">
          <span />
        </Section>
      )}
      <Section
        footer={
          action.isError ? (
            <span style={{ color: 'var(--red)' }}>{action.error.message}</span>
          ) : undefined
        }
      >
        <List>
          <li>
            <KeyValueRow label="Agreed total" value={formatPence(total)} strong />
          </li>
        </List>
      </Section>
    </Sheet>
  );
}
