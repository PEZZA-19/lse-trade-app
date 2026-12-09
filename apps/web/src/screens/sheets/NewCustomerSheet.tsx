import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { ApiError } from '../../api/client';
import { useCreateCustomer } from '../../api/hooks';
import { QUEUED_TOAST } from '../../components/PendingCreates';
import { DraftHint } from '../../components/DraftHint';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, TextField } from '../../components/ui';
import { useDraft } from '../../lib/draft';

type CustomerForm = { name: string; phone: string; email: string; address: string };
const EMPTY: CustomerForm = { name: '', phone: '', email: '', address: '' };

/** Four fields, only the name required. The address becomes both the billing address and the first site. */
export function NewCustomerSheet(props: { open: boolean; onClose: () => void }) {
  // Kept on the phone while it's typed, until the customer is added (or Clear).
  const draft = useDraft('customer:new');
  const [form, setFormState] = useState<CustomerForm>(() => {
    try {
      return draft.text ? { ...EMPTY, ...(JSON.parse(draft.text) as CustomerForm) } : EMPTY;
    } catch {
      return EMPTY;
    }
  });
  const setForm = (next: (f: CustomerForm) => CustomerForm) => {
    const v = next(form);
    setFormState(v);
    draft.setText(Object.values(v).some((x) => x.trim()) ? JSON.stringify(v) : '');
  };
  const create = useCreateCustomer();
  const navigate = useNavigate();
  const toast = useToast();
  const fields = create.error instanceof ApiError ? create.error.fields : {};
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));
  // Closing keeps what was typed; adding the customer or Clear empties it.
  const close = () => {
    create.reset();
    props.onClose();
  };
  const clear = () => {
    draft.clear();
    setFormState(EMPTY);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!form.name.trim() || create.isPending) return;
    const address = form.address.trim();
    create.mutate(
      {
        name: form.name,
        phone: form.phone,
        email: form.email,
        billingAddress: address,
        sites: address ? [{ address }] : [],
      },
      {
        onSuccess: (r) => {
          clear();
          close();
          if (r.status === 'queued') {
            toast.show(QUEUED_TOAST('customer'));
            navigate('/customers');
            return;
          }
          toast.show(`${r.record.name} added`);
          navigate(`/customers/${r.record.id}`);
        },
      },
    );
  };

  return (
    <Sheet
      open={props.open}
      onClose={close}
      title="New Customer"
      action={
        <Button
          variant="plain"
          onClick={() => submit()}
          disabled={!form.name.trim()}
          loading={create.isPending}
          style={{ fontWeight: 600 }}
        >
          Add
        </Button>
      }
    >
      <form onSubmit={submit}>
        <Section
          footer={
            create.isError && !Object.keys(fields).length ? (
              <span style={{ color: 'var(--red)' }}>{create.error.message}</span>
            ) : undefined
          }
        >
          <List className="form-list">
            <TextField
              label="Name"
              value={form.name}
              onChange={set('name')}
              placeholder="Required"
              autoComplete="off"
              error={fields.name}
              data-autofocus
            />
            <TextField
              label="Phone"
              value={form.phone}
              onChange={set('phone')}
              type="tel"
              inputMode="tel"
              placeholder="Optional"
              error={fields.phone}
            />
            <TextField
              label="Email"
              value={form.email}
              onChange={set('email')}
              type="email"
              inputMode="email"
              autoCapitalize="off"
              placeholder="Optional"
              error={fields.email}
            />
            <TextField
              label="Address"
              value={form.address}
              onChange={set('address')}
              placeholder="Where the work is"
              error={fields.billingAddress}
            />
          </List>
        </Section>
        <DraftHint at={draft.keptAt} onClear={clear} />
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
