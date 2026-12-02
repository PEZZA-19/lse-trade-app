import { PLACES_OF_WORK, type JobDetailDto } from '@lse/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { keys, useCustomer } from '../../api/hooks';
import { NeedsAttentionError, saveJob, type SaveResult } from '../../offline';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, SelectField, TextAreaField, TextField } from '../../components/ui';
import { changedFields } from '../sheets/CustomerEditSheets';

export const PLACE_LABEL: Record<(typeof PLACES_OF_WORK)[number], string> = {
  sark: 'Sark',
  guernsey: 'Guernsey',
  other: 'Elsewhere',
};

/**
 * The job's title, description, site and where the work is. Goes through the outbox like a stage
 * change, so it saves with no signal and syncs later (409 if changed elsewhere: the Sync screen asks).
 */
export function EditJobSheet(props: { job: JobDetailDto; onClose: () => void }) {
  const j = props.job;
  const toast = useToast();
  const qc = useQueryClient();
  const customer = useCustomer(j.customerId);
  // The job's own site is always offered, even before (or without) the customer's list.
  const sites = customer.data?.sites ?? (j.site ? [j.site] : []);
  const [f, setF] = useState({
    title: j.title,
    description: j.description ?? '',
    siteId: j.siteId ?? '',
    placeOfWork: j.placeOfWork,
  });
  const patch: Record<string, unknown> = changedFields(
    { title: j.title, description: j.description, siteId: j.siteId, placeOfWork: j.placeOfWork },
    f,
  );
  if ('siteId' in patch) patch.siteId = f.siteId || null;
  if ('title' in patch) patch.title = f.title.trim();

  const m = useMutation({
    mutationFn: async (): Promise<SaveResult> => {
      const before = qc.getQueryData<JobDetailDto>(keys.job(j.id));
      const site = sites.find((s) => s.id === f.siteId) ?? null;
      try {
        return await saveJob(j.id, patch, () => {
          if (before)
            qc.setQueryData<JobDetailDto>(keys.job(j.id), {
              ...before,
              title: f.title.trim(),
              description: f.description.trim() || null,
              siteId: site?.id ?? null,
              site,
              placeOfWork: f.placeOfWork,
            });
        });
      } catch (e) {
        // Not on the device at all: put the screen back as it was.
        if (!(e instanceof NeedsAttentionError) && before) qc.setQueryData(keys.job(j.id), before);
        throw e;
      }
    },
    onSettled: (r) => {
      if (r === 'synced') {
        void qc.invalidateQueries({ queryKey: ['jobs'] });
        void qc.invalidateQueries({ queryKey: keys.job(j.id) });
      }
    },
  });
  const valid = !!f.title.trim();
  const save = () => {
    if (!valid || m.isPending) return;
    if (!Object.keys(patch).length) return props.onClose();
    m.mutate(undefined, {
      onSuccess: (r) => {
        toast.show(
          r === 'queued'
            ? `No signal: job ${j.number} is saved on this phone and will sync.`
            : `Job ${j.number} saved`,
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
  const error = m.error && !(m.error instanceof NeedsAttentionError) ? m.error.message : null;

  return (
    <Sheet
      open
      onClose={props.onClose}
      title="Edit Job"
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
      <Section
        footer={
          error ? (
            <span style={{ color: 'var(--red)' }}>{error}</span>
          ) : (
            `${j.customerName}. To change the customer, make a new job for them.`
          )
        }
      >
        <List className="form-list">
          <TextField
            label="What’s the job?"
            value={f.title}
            onChange={(e) => setF({ ...f, title: e.target.value })}
            placeholder="Required"
            error={f.title.trim() ? undefined : 'A short title is required'}
            data-autofocus
          />
          {sites.length > 0 && (
            <SelectField
              label="Site"
              value={f.siteId}
              onChange={(e) => setF({ ...f, siteId: e.target.value })}
            >
              <option value="">No site</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label ? `${s.label} · ${s.address}` : s.address}
                </option>
              ))}
            </SelectField>
          )}
          <SelectField
            label="Where"
            value={f.placeOfWork}
            onChange={(e) => setF({ ...f, placeOfWork: e.target.value as typeof f.placeOfWork })}
          >
            {PLACES_OF_WORK.map((p) => (
              <option key={p} value={p}>
                {PLACE_LABEL[p]}
              </option>
            ))}
          </SelectField>
        </List>
      </Section>
      <Section header="Description" footer="Everyone on the job sees this.">
        <List className="form-list">
          <TextAreaField
            label="Description"
            value={f.description}
            onChange={(e) => setF({ ...f, description: e.target.value })}
            rows={4}
          />
        </List>
      </Section>
    </Sheet>
  );
}
