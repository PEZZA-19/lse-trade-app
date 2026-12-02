import type { QuoteLineInput } from '@lse/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePendingCustomers } from '../../offline';
import { ApiError } from '../../api/client';
import { useCreateQuote, useCustomer, useCustomers } from '../../api/hooks';
import { QUEUED_TOAST } from '../../components/PendingCreates';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, SelectField, TextField } from '../../components/ui';

/** What's carried over when a quote is copied: everything but the number, status and history. */
export interface QuoteCopy {
  fromNumber: string;
  customerId: string;
  siteId: string | null;
  title: string;
  notes: string | null;
  validDays: number;
  lines: QuoteLineInput[];
}

type Props = { open: boolean; onClose: () => void; customerId?: string; copy?: QuoteCopy };

/**
 * Pick a customer (preset when started from a customer), a site, and a short title. Lines come
 * next. With `copy`, it starts a new draft with another quote's lines, for the same customer or
 * another one.
 */
export function NewQuoteSheet(props: Props) {
  // Mounted only while open, so every opening starts from fresh defaults.
  return props.open ? <NewQuoteSheetInner {...props} /> : null;
}

function NewQuoteSheetInner(props: Props) {
  const copy = props.copy;
  const [customerId, setCustomerId] = useState(props.customerId ?? copy?.customerId ?? '');
  // undefined = use the customer's first site (most jobs need no extra tap)
  const [chosenSite, setChosenSite] = useState<string | undefined>(copy?.siteId ?? undefined);
  const [title, setTitle] = useState(copy?.title ?? '');
  const customers = useCustomers();
  const waiting = usePendingCustomers();
  const waitingPick = waiting.find((p) => p.ref === customerId);
  const customer = useCustomer(waitingPick ? '' : customerId);
  const create = useCreateQuote();
  const navigate = useNavigate();
  const toast = useToast();
  const fields = create.error instanceof ApiError ? create.error.fields : {};
  const sites = customerId ? (waitingPick?.sites ?? customer.data?.sites ?? []) : [];

  const siteId = chosenSite ?? sites[0]?.id ?? '';

  const close = () => {
    create.reset();
    setTitle('');
    props.onClose();
  };
  const ready = !!customerId && !!title.trim();
  const submit = () => {
    if (!ready || create.isPending) return;
    create.mutate(
      copy
        ? {
            customerId,
            siteId: siteId || null,
            title,
            notes: copy.notes ?? undefined,
            validDays: copy.validDays,
            lines: copy.lines,
          }
        : { customerId, siteId: siteId || null, title },
      {
        onSuccess: (r) => {
          close();
          if (r.status === 'queued') {
            toast.show(QUEUED_TOAST('quote'));
            navigate('/quotes');
            return;
          }
          toast.show(
            copy
              ? `Quote ${r.record.number} copied from ${copy.fromNumber}`
              : `Quote ${r.record.number} started`,
          );
          navigate(`/quotes/${r.record.id}`);
        },
      },
    );
  };

  return (
    <Sheet
      open={props.open}
      onClose={close}
      title={copy ? 'Copy Quote' : 'New Quote'}
      action={
        <Button
          variant="plain"
          onClick={submit}
          disabled={!ready}
          loading={create.isPending}
          style={{ fontWeight: 600 }}
        >
          {copy ? 'Copy' : 'Create'}
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Section
          footer={
            create.isError && !Object.keys(fields).length ? (
              <span style={{ color: 'var(--red)' }}>{create.error.message}</span>
            ) : copy ? (
              `${copy.lines.length} ${copy.lines.length === 1 ? 'line' : 'lines'} and the notes are copied into a new draft. Lines without their own markup use the chosen customer’s.`
            ) : (
              'You’ll add the lines next. The quote number is given when it’s created.'
            )
          }
        >
          <List className="form-list">
            <SelectField
              label="Customer"
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setChosenSite(undefined);
              }}
              error={fields.customerId}
              disabled={!!props.customerId}
            >
              <option value="">Choose…</option>
              {customers.data?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {waiting.length > 0 && (
                <optgroup label="Added on this phone, waiting to sync">
                  {waiting.map((p) => (
                    <option key={p.ref} value={p.ref}>
                      {p.name} (waiting)
                    </option>
                  ))}
                </optgroup>
              )}
            </SelectField>
            {sites.length > 0 && (
              <SelectField
                label="Site"
                value={siteId}
                onChange={(e) => setChosenSite(e.target.value)}
                error={fields.siteId}
              >
                <option value="">No site</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label ? `${s.label}: ${s.address}` : s.address}
                  </option>
                ))}
              </SelectField>
            )}
            <TextField
              label="Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Kitchen rewire"
              error={fields.title}
              data-autofocus={props.customerId ? true : undefined}
            />
          </List>
        </Section>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
