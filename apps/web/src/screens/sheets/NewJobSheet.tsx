import { PLACES_OF_WORK } from '@lse/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePendingCustomers } from '../../offline';
import { ApiError } from '../../api/client';
import { useCreateJob, useCustomer, useCustomers } from '../../api/hooks';
import { useAddTasks } from '../../api/jobDetail';
import { QUEUED_TOAST } from '../../components/PendingCreates';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, SelectField, TextField } from '../../components/ui';

const PLACE_LABEL: Record<(typeof PLACES_OF_WORK)[number], string> = {
  sark: 'Sark',
  guernsey: 'Guernsey',
  other: 'Elsewhere',
};

/** What "Repeat Job" carries over from an earlier job. */
export interface JobRepeat {
  fromNumber: string;
  customerId: string;
  customerName: string;
  siteId: string | null;
  title: string;
  description: string | null;
  placeOfWork: (typeof PLACES_OF_WORK)[number];
  /** The earlier job's checklist, copied over unticked. */
  checklist?: string[];
}

type Props = { open: boolean; onClose: () => void; customerId?: string; repeat?: JobRepeat };

/** A job without a quote, for call-outs and small jobs, or a repeat of an earlier job. */
export function NewJobSheet(props: Props) {
  // Mounted only while open, so every opening starts from fresh defaults.
  return props.open ? <NewJobSheetInner {...props} /> : null;
}

function NewJobSheetInner(props: Props) {
  const repeat = props.repeat;
  const [customerId, setCustomerId] = useState(repeat?.customerId ?? props.customerId ?? '');
  // undefined = use the customer's first site (most jobs need no extra tap)
  const [chosenSite, setChosenSite] = useState<string | undefined>(
    repeat ? (repeat.siteId ?? '') : undefined,
  );
  const [title, setTitle] = useState(repeat?.title ?? '');
  const [place, setPlace] = useState<(typeof PLACES_OF_WORK)[number]>(
    repeat?.placeOfWork ?? 'sark',
  );
  const customers = useCustomers();
  const waiting = usePendingCustomers();
  const waitingPick = waiting.find((p) => p.ref === customerId);
  const customer = useCustomer(waitingPick ? '' : customerId);
  const create = useCreateJob();
  const addTasks = useAddTasks();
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
      {
        customerId,
        siteId: siteId || null,
        title,
        placeOfWork: place,
        // Only carried over while the customer is unchanged.
        description:
          repeat && customerId === repeat.customerId
            ? (repeat.description ?? undefined)
            : undefined,
      },
      {
        onSuccess: async (r) => {
          close();
          if (r.status === 'queued') {
            toast.show(QUEUED_TOAST('job'));
            navigate('/jobs');
            return;
          }
          const checklist = repeat?.checklist ?? [];
          let copied = false;
          if (checklist.length) {
            try {
              const added = await addTasks.mutateAsync({
                job: { id: r.record.id, number: r.record.number },
                text: checklist.join('\n'),
              });
              copied = !added.queued;
            } catch {
              /* the job is made; the checklist can be added by hand */
            }
          }
          toast.show(
            repeat
              ? `Job ${r.record.number} created from ${repeat.fromNumber}${copied ? ', with its checklist' : ''}`
              : `Job ${r.record.number} created`,
          );
          navigate(`/jobs/${r.record.id}`);
        },
      },
    );
  };

  return (
    <Sheet
      open={props.open}
      onClose={close}
      title={repeat ? 'Repeat Job' : 'New Job'}
      action={
        <Button
          variant="plain"
          onClick={submit}
          disabled={!ready}
          loading={create.isPending}
          style={{ fontWeight: 600 }}
        >
          Create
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
            ) : repeat ? (
              `A new job like ${repeat.fromNumber}, starting Unassigned. Book its time and add materials as usual.`
            ) : (
              'For call-outs and small jobs. Jobs from a quote are created on the quote.'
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
              {repeat &&
                customers.data &&
                !customers.data.items.some((c) => c.id === repeat.customerId) && (
                  <option value={repeat.customerId}>{repeat.customerName}</option>
                )}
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
              label="What’s the job?"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. No power to shed"
              error={fields.title}
            />
            <SelectField
              label="Where"
              value={place}
              onChange={(e) => setPlace(e.target.value as typeof place)}
            >
              {PLACES_OF_WORK.map((p) => (
                <option key={p} value={p}>
                  {PLACE_LABEL[p]}
                </option>
              ))}
            </SelectField>
          </List>
        </Section>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}
