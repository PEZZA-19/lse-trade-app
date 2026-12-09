import type { JobNoteDto } from '@lse/shared';
import { useState } from 'react';
import { useMe } from '../../api/hooks';
import { usePendingAdds } from '../../offline';
import { useAddNote, useDeleteNote, useNotes, useUpdateNote } from '../../api/jobDetail';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, ButtonRow, List, Section, StaticRow, TextAreaField } from '../../components/ui';
import { DraftHint } from '../../components/DraftHint';
import { useDraft } from '../../lib/draft';
import { formatDateTime } from '../syncFormat';
import { PendingRow } from './PendingRow';

/** Notes from the job: access codes, what was found, what's left to do. Newest first. */
export function NotesSection({ job }: { job: { id: string; number: string } }) {
  const jobId = job.id;
  const me = useMe();
  const notes = useNotes(jobId);
  const waiting = usePendingAdds(`/jobs/${jobId}/notes`);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<JobNoteDto | null>(null);
  const canRecord = !!me.data && me.data.role !== 'accountant';
  const canDelete = (n: JobNoteDto) =>
    canRecord && (me.data?.role === 'owner' || n.userId === me.data?.user.id);
  const list = notes.data ?? [];
  if (!canRecord && list.length === 0) return null;

  return (
    <Section
      header="Notes"
      footer={list.length || waiting.length ? 'Everyone on the job sees these.' : undefined}
    >
      <List label="Job notes">
        {[...waiting].reverse().map((w) => (
          <PendingRow
            key={w.id}
            title={<span className="note-body">{String(w.changes.body ?? '')}</span>}
            sub={`${me.data?.user.name ?? 'You'} · ${formatDateTime(w.createdAt)}`}
            state={w.state}
          />
        ))}
        {list.map((n) => {
          const body = (
            <span className="row__main">
              <span className="row__title note-body">{n.body}</span>
              <span className="row__sub">
                {n.userName} · {formatDateTime(n.createdAt)}
                {n.editedAt ? ' · edited' : ''}
              </span>
            </span>
          );
          return (
            <li key={n.id}>
              {canDelete(n) ? (
                <button
                  type="button"
                  className="row"
                  onClick={() => setDeleting(n)}
                  aria-label={`Note: ${n.body}`}
                >
                  {body}
                </button>
              ) : (
                <StaticRow>{body}</StaticRow>
              )}
            </li>
          );
        })}
        {canRecord && (
          <li>
            <ButtonRow
              onClick={() => setAdding(true)}
              title={<span className="row-action">Add Note…</span>}
            />
          </li>
        )}
      </List>
      {adding && <AddNoteSheet job={job} onClose={() => setAdding(false)} />}
      {deleting && (
        <NoteSheet
          jobId={jobId}
          note={deleting}
          canEdit={deleting.userId === me.data?.user.id}
          onClose={() => setDeleting(null)}
        />
      )}
    </Section>
  );
}

function AddNoteSheet({
  job,
  onClose,
}: {
  job: { id: string; number: string };
  onClose: () => void;
}) {
  // Kept on the phone until it's added, so closing the app or the sheet loses nothing.
  const { text: body, setText: setBody, clear, keptAt, done } = useDraft('note:' + job.id);
  const add = useAddNote();
  const toast = useToast();
  const save = () => {
    if (!body.trim() || add.isPending) return;
    add.mutate(
      { job, body },
      {
        onSuccess: (r) => (
          done(),
          toast.show(
            r.queued
              ? `No signal: the note on job ${job.number} is saved on this phone and will sync.`
              : 'Note added',
          ),
          onClose()
        ),
      },
    );
  };
  return (
    <Sheet
      open
      title="Add Note"
      onClose={onClose}
      action={
        <Button variant="plain" onClick={save} disabled={!body.trim()} loading={add.isPending}>
          Add
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <Section>
          <List className="form-list">
            <TextAreaField
              label="Note"
              rows={5}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              data-autofocus
            />
          </List>
        </Section>
        <DraftHint at={keptAt} onClear={clear} />
        {add.error && (
          <p className="field-error" role="alert">
            {add.error.message}
          </p>
        )}
      </form>
    </Sheet>
  );
}

/** Tap a note: the writer can correct or delete it; the owner can delete anyone's. */
function NoteSheet({
  jobId,
  note,
  canEdit,
  onClose,
}: {
  jobId: string;
  note: JobNoteDto;
  canEdit: boolean;
  onClose: () => void;
}) {
  const remove = useDeleteNote(jobId);
  const update = useUpdateNote(jobId);
  const [body, setBody] = useState(note.body);
  const toast = useToast();
  const changed = body.trim() !== note.body.trim();
  const save = () => {
    if (!changed || !body.trim() || update.isPending) return;
    update.mutate(
      { id: note.id, body },
      { onSuccess: () => (toast.show('Note saved'), onClose()) },
    );
  };
  const error = update.error ?? remove.error;
  return (
    <Sheet
      open
      title={canEdit ? 'Edit Note' : 'Note'}
      onClose={onClose}
      cancelLabel={canEdit ? 'Cancel' : 'Done'}
      action={
        canEdit ? (
          <Button
            variant="plain"
            onClick={save}
            disabled={!changed || !body.trim()}
            loading={update.isPending}
          >
            Save
          </Button>
        ) : undefined
      }
    >
      {canEdit ? (
        <Section>
          <List className="form-list">
            <TextAreaField
              label="Note"
              rows={5}
              maxLength={4000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              data-autofocus
            />
          </List>
        </Section>
      ) : (
        <p className="sheet__text note-body">{note.body}</p>
      )}
      <p className="sheet-hint">
        {note.userName} · {formatDateTime(note.createdAt)}
        {note.editedAt ? ` · edited ${formatDateTime(note.editedAt)}` : ''}
      </p>
      {error && (
        <p className="field-error" role="alert">
          {error.message}
        </p>
      )}
      <div className="button-stack">
        <Button
          variant="plain"
          block
          className="destructive-text"
          loading={remove.isPending}
          onClick={() =>
            remove.mutate(note.id, { onSuccess: () => (toast.show('Note deleted'), onClose()) })
          }
        >
          Delete Note
        </Button>
      </div>
    </Sheet>
  );
}
