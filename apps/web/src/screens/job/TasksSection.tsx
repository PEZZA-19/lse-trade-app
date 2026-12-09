import { moveItem, type JobTaskDto } from '@lse/shared';
import { useMemo, useState } from 'react';
import { useMe } from '../../api/hooks';
import {
  useChecklistTemplates,
  useAddTasks,
  useDeleteTask,
  useMoveTask,
  useReorderTasks,
  useTasks,
  useTickTask,
  useUpdateTask,
} from '../../api/jobDetail';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { IconGrip } from '../../components/icons';
import { useDragReorder } from '../../components/useDragReorder';
import { Button, ButtonRow, List, Pill, Section, TextAreaField } from '../../components/ui';
import { usePendingAdds, useSync } from '../../offline';
import { DraftHint } from '../../components/DraftHint';
import { useDraft } from '../../lib/draft';
import { formatDateTime } from '../syncFormat';
import { PendingRow } from './PendingRow';

type Job = { id: string; number: string };

/**
 * The job's checklist: what to do or check on site. Anyone working on the job ticks items off
 * (with no signal too); the tick shows who and when. Whoever added an item, or the owner, can
 * reword or remove it.
 */
export function TasksSection({ job }: { job: Job }) {
  const me = useMe();
  const tasks = useTasks(job.id);
  const waiting = usePendingAdds(`/jobs/${job.id}/tasks`);
  const { ops } = useSync();
  const tick = useTickTask(job);
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<JobTaskDto | null>(null);
  const canRecord = !!me.data && me.data.role !== 'accountant';
  const list = tasks.data ?? [];
  const reorder = useReorderTasks(job.id);
  // Anyone working on the job puts the list in working order (Move Up / Move Down stay in Edit).
  const { shown, grip, lifted } = useDragReorder(list, (from, to) =>
    reorder.mutate(moveItem(list, from, to), {
      onSuccess: () => toast.show(`“${list[from]!.text}” moved to position ${to + 1}`),
      onError: (e) => toast.show(`Order not changed. ${e.message}`, { tone: 'error' }),
    }),
  );
  const canReorder = canRecord && list.length > 1;

  // Ticks made here with no signal, newest last: task id -> done.
  const unsent = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const op of [...ops].sort((a, b) => a.seq - b.seq))
      if (op.kind === 'action' && op.method === 'PATCH' && op.path.startsWith('/tasks/'))
        m.set(op.path.slice('/tasks/'.length), op.changes.done === true);
    return m;
  }, [ops]);

  if (!canRecord && list.length === 0) return null;
  const isDone = (t: JobTaskDto) => unsent.get(t.id) ?? !!t.doneAt;
  const doneCount = list.filter(isDone).length;
  const canEdit = (t: JobTaskDto) =>
    canRecord && (me.data?.role === 'owner' || t.createdBy === me.data?.user.id);

  const toggle = (t: JobTaskDto) => {
    if (!canRecord || tick.isPending) return;
    tick.mutate(
      { id: t.id, done: !isDone(t) },
      {
        onSuccess: (r) => {
          if (r.queued) toast.show('No signal: the tick is saved on this phone and will sync.');
        },
        onError: (e) => toast.show(e.message, { tone: 'error' }),
      },
    );
  };

  return (
    <Section
      header="Checklist"
      footer={
        list.length
          ? doneCount === list.length
            ? `All ${list.length} done.`
            : `${doneCount} of ${list.length} done.`
          : canRecord
            ? 'Things to do or check on site. Paste a list to add several at once.'
            : undefined
      }
    >
      <List label="Checklist" className="reorder-list">
        {shown.map((t, i) => {
          const done = isDone(t);
          const pending = unsent.has(t.id);
          const lift = lifted(t.id);
          return (
            <li
              key={t.id}
              className={['task-row', lift.className].filter(Boolean).join(' ')}
              style={lift.style}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={done}
                className={`row task${done ? ' task--done' : ''}`}
                onClick={() => toggle(t)}
                disabled={!canRecord}
              >
                <span className="task__box" aria-hidden>
                  {done && (
                    <svg viewBox="0 0 24 24" width="16" height="16">
                      <path
                        d="m6 12.5 4 4L18 8.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </span>
                <span className="row__main">
                  <span className="row__title task__text">{t.text}</span>
                  {done && !pending && t.doneAt && (
                    <span className="row__sub">
                      {t.doneByName} · {formatDateTime(t.doneAt)}
                    </span>
                  )}
                </span>
                {pending && (
                  <span className="row__meta">
                    <Pill tone="orange">Waiting</Pill>
                  </span>
                )}
              </button>
              {canEdit(t) && (
                <button
                  type="button"
                  className="task__edit"
                  onClick={() => setEditing(t)}
                  aria-label={`Edit task: ${t.text}`}
                >
                  Edit
                </button>
              )}
              {canReorder && (
                <button
                  type="button"
                  className="reorder-grip task__grip"
                  aria-label={`Move “${t.text}”, position ${i + 1} of ${list.length}`}
                  aria-describedby="task-reorder-help"
                  {...grip(t.id)}
                >
                  <IconGrip width={22} height={22} />
                </button>
              )}
            </li>
          );
        })}
        {waiting.flatMap((w) =>
          String(w.changes.text ?? '')
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
            .map((line, i) => <PendingRow key={`${w.id}-${i}`} title={line} state={w.state} />),
        )}
        {canRecord && (
          <li>
            <ButtonRow
              onClick={() => setAdding(true)}
              title={<span className="row-action">Add to Checklist…</span>}
            />
          </li>
        )}
      </List>
      {canReorder && (
        <span id="task-reorder-help" className="visually-hidden">
          Drag to put the list in order, or use the up and down arrow keys.
        </span>
      )}
      {adding && <AddTasksSheet job={job} onClose={() => setAdding(false)} />}
      {editing && (
        <EditTaskSheet
          jobId={job.id}
          task={editing}
          first={list[0]?.id === editing.id}
          last={list.at(-1)?.id === editing.id}
          onClose={() => setEditing(null)}
        />
      )}
    </Section>
  );
}

function AddTasksSheet({ job, onClose }: { job: Job; onClose: () => void }) {
  // Kept on the phone until it's added (a long pasted list is not lost if the app closes).
  const { text, setText, clear, keptAt, done } = useDraft('tasks:' + job.id);
  const add = useAddTasks();
  const toast = useToast();
  const templates = useChecklistTemplates().data ?? [];
  const count = text.split(/\r?\n/).filter((l) => l.trim()).length;
  const save = () => {
    if (!count || add.isPending) return;
    add.mutate(
      { job, text },
      {
        onSuccess: (r) => (
          done(),
          toast.show(
            r.queued
              ? `No signal: the checklist on job ${job.number} is saved on this phone and will sync.`
              : count === 1
                ? 'Added to the checklist'
                : `${count} items added to the checklist`,
          ),
          onClose()
        ),
      },
    );
  };
  return (
    <Sheet
      open
      title="Add to Checklist"
      onClose={onClose}
      action={
        <Button variant="plain" onClick={save} disabled={!count} loading={add.isPending}>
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
        {templates.length > 0 && (
          <Section
            header="Saved checklists"
            footer="Tap one to add its items below; change them before adding if you need to."
          >
            <List label="Saved checklists">
              {templates.map((t) => (
                <li key={t.name}>
                  <ButtonRow
                    title={t.name}
                    sub={`${t.items.length} item${t.items.length === 1 ? '' : 's'}`}
                    onClick={() =>
                      setText((cur) => [cur.trimEnd(), ...t.items].filter(Boolean).join('\n'))
                    }
                  />
                </li>
              ))}
            </List>
          </Section>
        )}
        <Section footer="One item per line. Bullets and numbers are tidied away.">
          <List className="form-list">
            <TextAreaField
              label="Items"
              rows={6}
              maxLength={4000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={'Isolate the supply\nFit the new board\nTest and certify'}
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

function EditTaskSheet({
  jobId,
  task,
  first,
  last,
  onClose,
}: {
  jobId: string;
  task: JobTaskDto;
  first: boolean;
  last: boolean;
  onClose: () => void;
}) {
  const move = useMoveTask(jobId);
  const [text, setText] = useState(task.text);
  const update = useUpdateTask(jobId);
  const remove = useDeleteTask(jobId);
  const toast = useToast();
  const changed = text.trim() !== task.text && !!text.trim();
  const save = () => {
    if (!changed || update.isPending) return;
    update.mutate(
      { id: task.id, text: text.trim() },
      { onSuccess: () => (toast.show('Checklist item saved'), onClose()) },
    );
  };
  const error = update.error ?? remove.error ?? move.error;
  const shift = (dir: 'up' | 'down') =>
    move.mutate({ id: task.id, move: dir }, { onSuccess: () => onClose() });
  return (
    <Sheet
      open
      title="Edit Checklist Item"
      onClose={onClose}
      action={
        <Button variant="plain" onClick={save} disabled={!changed} loading={update.isPending}>
          Save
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
              label="Item"
              rows={3}
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
              data-autofocus
            />
          </List>
        </Section>
      </form>
      <p className="sheet-hint">Added by {task.createdByName}</p>
      {error && (
        <p className="field-error" role="alert">
          {error.message}
        </p>
      )}
      {!(first && last) && (
        <Section>
          <List label="Order">
            {!first && (
              <li>
                <ButtonRow
                  title={<span className="row-action">Move Up</span>}
                  onClick={() => !move.isPending && shift('up')}
                />
              </li>
            )}
            {!last && (
              <li>
                <ButtonRow
                  title={<span className="row-action">Move Down</span>}
                  onClick={() => !move.isPending && shift('down')}
                />
              </li>
            )}
          </List>
        </Section>
      )}
      <div className="button-stack">
        <Button
          variant="plain"
          block
          className="destructive-text"
          loading={remove.isPending}
          onClick={() =>
            remove.mutate(task.id, {
              onSuccess: () => (toast.show('Removed from the checklist'), onClose()),
            })
          }
        >
          Remove from Checklist
        </Button>
      </div>
    </Sheet>
  );
}
