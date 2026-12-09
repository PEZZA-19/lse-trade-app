import {
  canSee,
  CHASE_DAY_CHOICES,
  CONTACT_ROLE_LABELS,
  CONTACT_ROLES,
  DEFAULT_CHASE_AFTER_DAYS,
  type ContactDto,
  type ContactRole,
  type CustomerDetailDto,
  type SiteDto,
} from '@lse/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError } from '../../api/client';
import { keys, useAccess, usePricesVisible } from '../../api/hooks';
import { NeedsAttentionError, saveCustomer, type SaveResult } from '../../offline';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, SelectField, TextAreaField, TextField } from '../../components/ui';
import { partToast, useCustomerPart } from './SiteContactSheets';

/** Markup as entered (percent on top of cost, e.g. "25") ⇄ basis points of cost (12500). */
export const markupToPercent = (bp: number | null) =>
  bp == null ? '' : String(Math.round(bp - 10000) / 100);
export function percentToMarkup(text: string): number | null | 'bad' {
  const t = text.trim().replace(/%$/, '').trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0 || n > 900) return 'bad';
  return Math.round(10000 + n * 100);
}

/** Only the fields that differ from the saved copy, so a save never overwrites untouched ones. */
export function changedFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): Partial<T> {
  const norm = (v: unknown) => (typeof v === 'string' ? v.trim() : v) || null;
  const out: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[])
    if (norm(after[k]) !== norm(before[k])) out[k] = after[k];
  return out;
}

const errorFooter = (m: { isError: boolean; error: unknown }) => {
  if (!m.isError || !(m.error instanceof ApiError)) return undefined;
  if (Object.keys(m.error.fields).length) return undefined;
  const msg =
    m.error.status === 409
      ? 'Someone changed this customer on another device just now. Tap Save again to keep your changes.'
      : m.error.message;
  return <span style={{ color: 'var(--red)' }}>{msg}</span>;
};

export function EditCustomerSheet(props: { customer: CustomerDetailDto; onClose: () => void }) {
  const c = props.customer;
  const prices = usePricesVisible();
  const quotesOk = canSee(useAccess(), 'quotes');
  const toast = useToast();
  const [chase, setChase] = useState(c.chaseAfterDays ?? null);
  const chaseChoices = [...new Set([...CHASE_DAY_CHOICES, ...(chase ? [chase] : [])])].sort(
    (a, b) => a - b,
  );
  const [f, setF] = useState({
    name: c.name,
    phone: c.phone ?? '',
    email: c.email ?? '',
    billingAddress: c.billingAddress ?? '',
    notes: c.notes ?? '',
    markup: markupToPercent(c.markupBp),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const markupBp = percentToMarkup(f.markup);
  const qc = useQueryClient();
  // Through the outbox like job edits: saved on this phone first, so it works with no signal.
  const m = useMutation({
    mutationFn: async (patch: Record<string, unknown>): Promise<SaveResult> => {
      const before = qc.getQueryData<CustomerDetailDto>(keys.customer(c.id));
      const r = await saveCustomer(c.id, patch);
      if (r === 'queued' && before)
        qc.setQueryData<CustomerDetailDto>(keys.customer(c.id), { ...before, ...patch });
      return r;
    },
    onSettled: (r) => {
      if (r !== 'synced') return;
      void qc.invalidateQueries({ queryKey: keys.customer(c.id) });
      for (const k of ['customers', 'jobs', 'quotes']) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
  const { markup: _m, ...text } = f;
  const patch: Record<string, unknown> = changedFields(
    {
      name: c.name,
      phone: c.phone,
      email: c.email,
      billingAddress: c.billingAddress,
      notes: c.notes,
    },
    text,
  );
  if (prices && markupBp !== 'bad' && markupBp !== c.markupBp) patch.markupBp = markupBp;
  if (quotesOk && chase !== (c.chaseAfterDays ?? null)) patch.chaseAfterDays = chase;
  const fields = m.error instanceof ApiError ? m.error.fields : {};
  const valid = !!f.name.trim() && markupBp !== 'bad';
  const save = () => {
    if (!valid || m.isPending) return;
    if (!Object.keys(patch).length) return props.onClose();
    m.mutate(patch, {
      onSuccess: (r) => {
        toast.show(
          r === 'queued'
            ? `No signal: ${f.name.trim()} is saved on this phone and will sync.`
            : `${f.name.trim()} saved`,
        );
        props.onClose();
      },
      onError: (e) => {
        if (e instanceof NeedsAttentionError) {
          toast.show(e.message, { tone: 'error' });
          props.onClose();
        }
      },
    });
  };
  return (
    <Sheet
      open
      onClose={props.onClose}
      title="Edit Customer"
      action={
        <Button
          variant="plain"
          onClick={save}
          disabled={!valid}
          loading={m.isPending}
          style={{ fontWeight: 600 }}
        >
          Save
        </Button>
      }
    >
      <Section footer={errorFooter(m)}>
        <List className="form-list">
          <TextField
            label="Name"
            value={f.name}
            onChange={set('name')}
            placeholder="Required"
            error={fields.name ?? (f.name.trim() ? undefined : 'Name is required')}
            data-autofocus
          />
          <TextField
            label="Phone"
            type="tel"
            inputMode="tel"
            value={f.phone}
            onChange={set('phone')}
            placeholder="Optional"
            error={fields.phone}
          />
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoCapitalize="off"
            value={f.email}
            onChange={set('email')}
            placeholder="Optional"
            error={fields.email}
          />
          <TextField
            label="Billing address"
            value={f.billingAddress}
            onChange={set('billingAddress')}
            placeholder="Optional"
            error={fields.billingAddress}
          />
          {prices && (
            <TextField
              label="Markup (%)"
              value={f.markup}
              onChange={set('markup')}
              inputMode="decimal"
              placeholder="Business default"
              error={markupBp === 'bad' ? 'Between 0% and 900%' : fields.markupBp}
            />
          )}
        </List>
      </Section>
      {quotesOk && (
        <Section
          header="Quotes"
          footer="When a quote you’ve sent them shows under Quotes to chase on Today, if they haven’t answered."
        >
          <List className="form-list">
            <SelectField
              label="Chase after"
              value={chase == null ? '' : String(chase)}
              onChange={(e) => setChase(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Usual ({DEFAULT_CHASE_AFTER_DAYS} days)</option>
              {chaseChoices.map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </SelectField>
          </List>
        </Section>
      )}
      <Section header="Notes" footer="Only your team sees these, never the customer.">
        <List className="form-list">
          <TextAreaField label="Notes" value={f.notes} onChange={set('notes')} rows={3} />
        </List>
      </Section>
    </Sheet>
  );
}

export function EditSiteSheet(props: {
  site: SiteDto;
  customer: { id: string; name: string };
  onClose: () => void;
}) {
  const s = props.site;
  const toast = useToast();
  const [f, setF] = useState({ address: s.address, label: s.label ?? '', notes: s.notes ?? '' });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((x) => ({ ...x, [k]: e.target.value }));
  const m = useCustomerPart(props.customer);
  const patch = changedFields({ address: s.address, label: s.label, notes: s.notes }, f);
  const fields = m.error instanceof ApiError ? m.error.fields : {};
  const save = () => {
    if (!f.address.trim() || m.isPending) return;
    if (!Object.keys(patch).length) return props.onClose();
    m.mutate(
      { method: 'PATCH', path: `/sites/${s.id}`, body: patch },
      { onSuccess: (r) => (toast.show(partToast(r.queued, 'Site saved')), props.onClose()) },
    );
  };
  return (
    <Sheet
      open
      onClose={props.onClose}
      title="Edit Site"
      action={
        <Button
          variant="plain"
          onClick={save}
          disabled={!f.address.trim()}
          loading={m.isPending}
          style={{ fontWeight: 600 }}
        >
          Save
        </Button>
      }
    >
      <Section footer={errorFooter(m) ?? 'Jobs and quotes at this site show the new address.'}>
        <List className="form-list">
          <TextField
            label="Address"
            value={f.address}
            onChange={set('address')}
            placeholder="Required"
            error={fields.address ?? (f.address.trim() ? undefined : 'Address is required')}
            data-autofocus
          />
          <TextField
            label="Name"
            value={f.label}
            onChange={set('label')}
            placeholder="e.g. Barn (optional)"
            error={fields.label}
          />
        </List>
      </Section>
      <Section header="Access notes" footer="Gate codes, parking, where the board is.">
        <List className="form-list">
          <TextAreaField label="Access notes" value={f.notes} onChange={set('notes')} rows={3} />
        </List>
      </Section>
    </Sheet>
  );
}

export function EditContactSheet(props: {
  contact: ContactDto;
  customer: { id: string; name: string };
  sites: SiteDto[];
  onClose: () => void;
}) {
  const p = props.contact;
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [f, setF] = useState({
    name: p.name,
    role: p.role,
    phone: p.phone ?? '',
    email: p.email ?? '',
    siteId: p.siteId ?? '',
  });
  const m = useCustomerPart(props.customer);
  const del = useCustomerPart(props.customer);
  const patch: Record<string, unknown> = changedFields(
    { name: p.name, role: p.role, phone: p.phone, email: p.email, siteId: p.siteId },
    f,
  );
  if ('siteId' in patch) patch.siteId = f.siteId || null;
  const fields = m.error instanceof ApiError ? m.error.fields : {};
  const save = () => {
    if (!f.name.trim() || m.isPending) return;
    if (!Object.keys(patch).length) return props.onClose();
    m.mutate(
      { method: 'PATCH', path: `/contacts/${p.id}`, body: patch },
      {
        onSuccess: (r) => (
          toast.show(partToast(r.queued, `${f.name.trim()} saved`)),
          props.onClose()
        ),
      },
    );
  };

  if (confirming)
    return (
      <Sheet
        open
        onClose={props.onClose}
        onCancel={() => setConfirming(false)}
        cancelLabel="Back"
        title="Delete Contact"
      >
        <p className="sheet__text">
          Delete {p.name}? Their jobs and invoices stay as they are; they just won’t be offered as a
          contact any more.
        </p>
        {del.error && (
          <p className="field-error" role="alert">
            {del.error.message}
          </p>
        )}
        <div className="button-stack">
          <Button
            variant="destructive"
            block
            loading={del.isPending}
            onClick={() =>
              del.mutate(
                { method: 'DELETE', path: `/contacts/${p.id}` },
                {
                  onSuccess: (r) => (
                    toast.show(partToast(r.queued, `${p.name} deleted`)),
                    props.onClose()
                  ),
                },
              )
            }
          >
            Delete {p.name}
          </Button>
        </div>
      </Sheet>
    );

  return (
    <Sheet
      open
      onClose={props.onClose}
      title="Edit Contact"
      action={
        <Button
          variant="plain"
          onClick={save}
          disabled={!f.name.trim()}
          loading={m.isPending}
          style={{ fontWeight: 600 }}
        >
          Save
        </Button>
      }
    >
      <Section footer={errorFooter(m)}>
        <List className="form-list">
          <TextField
            label="Name"
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
            placeholder="Required"
            error={fields.name ?? (f.name.trim() ? undefined : 'Name is required')}
            data-autofocus
          />
          <SelectField
            label="Role"
            value={f.role}
            onChange={(e) => setF({ ...f, role: e.target.value as ContactRole })}
          >
            {CONTACT_ROLES.map((r) => (
              <option key={r} value={r}>
                {CONTACT_ROLE_LABELS[r]}
              </option>
            ))}
          </SelectField>
          <TextField
            label="Phone"
            type="tel"
            inputMode="tel"
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
            placeholder="Optional"
            error={fields.phone}
          />
          <TextField
            label="Email"
            type="email"
            inputMode="email"
            autoCapitalize="off"
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
            placeholder="Optional"
            error={fields.email}
          />
          {props.sites.length > 0 && (
            <SelectField
              label="Site"
              value={f.siteId}
              onChange={(e) => setF({ ...f, siteId: e.target.value })}
            >
              <option value="">All sites</option>
              {props.sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label ?? s.address}
                </option>
              ))}
            </SelectField>
          )}
        </List>
      </Section>
      <div className="button-stack">
        <Button
          variant="plain"
          block
          className="destructive-text"
          onClick={() => setConfirming(true)}
        >
          Delete Contact…
        </Button>
      </div>
    </Sheet>
  );
}
