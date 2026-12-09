import { moveItem, type ChecklistTemplate } from '@lse/shared';
import { useState } from 'react';
import { useChecklistTemplates, useSaveChecklistTemplates } from '../api/jobDetail';
import { useMe } from '../api/hooks';
import { Sheet } from '../components/Sheet';
import { useToast } from '../components/Toast';
import {
  Button,
  ButtonRow,
  EmptyState,
  List,
  ListSkeleton,
  Page,
  Section,
  TextAreaField,
  TextField,
} from '../components/ui';
import { IconCheckCircle, IconGrip } from '../components/icons';
import { useDragReorder } from '../components/useDragReorder';

/**
 * Saved checklists (e.g. "Consumer unit change", "PAT testing"): the owner keeps them here, and
 * anyone adding to a job's checklist can drop one in with a tap.
 */
export function ChecklistsScreen() {
  const list = useChecklistTemplates();
  const isOwner = useMe().data?.role === 'owner';
  const [editing, setEditing] = useState<{ index: number | null; copy?: boolean } | null>(null);
  const items = list.data ?? [];
  const save = useSaveChecklistTemplates();
  const toast = useToast();
  // The owner puts the saved lists in the order they like to see them (drag, or arrow keys on
  // the grip). Each drop is saved at once; if it can't be saved, the old order comes back.
  const { shown, grip, lifted } = useDragReorder(
    items.map((t, index) => ({ ...t, id: t.name, index })),
    (from, to) =>
      save.mutate(moveItem(items, from, to), {
        onSuccess: () => toast.show('“' + items[from]!.name + '” moved to position ' + (to + 1)),
        onError: (e) => toast.show('Order not changed. ' + e.message, { tone: 'error' }),
      }),
  );
  const canReorder = isOwner && items.length > 1;

  return (
    <Page
      title="Saved Checklists"
      back={{ label: 'More', to: '/more' }}
      actions={
        isOwner ? (
          <Button variant="plain" onClick={() => setEditing({ index: null })}>
            Add
          </Button>
        ) : undefined
      }
    >
      {list.isPending ? (
        <ListSkeleton />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<IconCheckCircle width={40} height={40} />}
          title="No saved checklists yet"
          message={
            isOwner
              ? 'Save the checks you do on every job of a kind, then add them to a job in one tap.'
              : 'The owner can save checklists here for everyone to use.'
          }
          action={
            isOwner ? (
              <Button onClick={() => setEditing({ index: null })}>Add Checklist</Button>
            ) : undefined
          }
        />
      ) : (
        <Section
          footer={
            canReorder
              ? 'Add one to a job from its Checklist: Add to Checklist…. Drag the grips to change the order.'
              : 'Add one to a job from its Checklist: Add to Checklist….'
          }
        >
          <List label="Saved checklists" className="reorder-list">
            {shown.map((t, i) => {
              const lift = lifted(t.id);
              return (
                <li
                  key={t.name}
                  className={['task-row', lift.className].filter(Boolean).join(' ')}
                  style={lift.style}
                >
                  <ButtonRow
                    title={t.name}
                    sub={t.items.slice(0, 3).join(' · ') + (t.items.length > 3 ? ' …' : '')}
                    onClick={() => setEditing({ index: t.index })}
                    chevron={!canReorder}
                  />
                  {canReorder && (
                    <button
                      type="button"
                      className="reorder-grip task__grip"
                      aria-label={
                        'Move “' + t.name + '”, position ' + (i + 1) + ' of ' + items.length
                      }
                      aria-describedby="saved-reorder-help"
                      {...grip(t.id)}
                    >
                      <IconGrip width={22} height={22} />
                    </button>
                  )}
                </li>
              );
            })}
          </List>
          {canReorder && (
            <span id="saved-reorder-help" className="visually-hidden">
              Drag to put the list in order, or use the up and down arrow keys.
            </span>
          )}
        </Section>
      )}
      {editing && (
        <TemplateSheet
          key={editing.copy ? 'copy' : 'edit'}
          all={items}
          index={editing.index}
          copy={!!editing.copy}
          onDuplicate={() => setEditing({ index: editing.index, copy: true })}
          readOnly={!isOwner}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  );
}

function TemplateSheet(props: {
  all: ChecklistTemplate[];
  index: number | null;
  /** Start a new saved checklist from this one's items (Duplicate…). */
  copy?: boolean;
  onDuplicate?: () => void;
  readOnly: boolean;
  onClose: () => void;
}) {
  const taken = new Set(props.all.map((x) => x.name.toLowerCase()));
  const copyName = (base: string) => {
    for (let n = 1; ; n++) {
      const suffix = n === 1 ? ' copy' : ' copy ' + n;
      const name = base.slice(0, 60 - suffix.length).trimEnd() + suffix;
      if (!taken.has(name.toLowerCase())) return name;
    }
  };
  const current = props.index === null ? null : props.all[props.index]!;
  const [name, setName] = useState(
    current ? (props.copy ? copyName(current.name) : current.name) : '',
  );
  const [text, setText] = useState(current?.items.join('\n') ?? '');
  const save = useSaveChecklistTemplates();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const items = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\[ ?\]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  const ready = !!name.trim() && items.length > 0;
  const write = (next: ChecklistTemplate[], done: string) =>
    save.mutate(next, { onSuccess: () => (toast.show(done), props.onClose()) });
  const submit = () => {
    if (!ready || save.isPending || props.readOnly) return;
    const t = { name: name.trim(), items };
    const isNew = props.index === null || !!props.copy;
    const next = isNew ? [...props.all, t] : props.all.map((x, i) => (i === props.index ? t : x));
    write(next, isNew ? `Saved “${t.name}”` : 'Checklist saved');
  };
  if (confirming && current)
    return (
      <Sheet
        open
        onClose={props.onClose}
        onCancel={() => setConfirming(false)}
        cancelLabel="Back"
        title="Delete Checklist"
      >
        <p className="sheet__text">
          Delete the saved checklist “{current.name}”? Checklists already added to jobs stay as they
          are.
        </p>
        {save.error && (
          <p className="field-error" role="alert">
            {save.error.message}
          </p>
        )}
        <div className="button-stack">
          <Button
            variant="destructive"
            block
            loading={save.isPending}
            onClick={() =>
              write(
                props.all.filter((_, i) => i !== props.index),
                `Deleted “${current.name}”`,
              )
            }
          >
            Delete Checklist
          </Button>
        </div>
      </Sheet>
    );

  return (
    <Sheet
      open
      title={
        props.readOnly
          ? (current?.name ?? 'Checklist')
          : current && !props.copy
            ? 'Edit Checklist'
            : 'New Checklist'
      }
      onClose={props.onClose}
      cancelLabel={props.readOnly ? 'Done' : 'Cancel'}
      action={
        props.readOnly ? undefined : (
          <Button variant="plain" onClick={submit} disabled={!ready} loading={save.isPending}>
            Save
          </Button>
        )
      }
    >
      {props.readOnly ? (
        <Section>
          <List label="Items">
            {current?.items.map((it, i) => (
              <li key={i}>
                <div className="row">
                  <span className="row__title">{it}</span>
                </div>
              </li>
            ))}
          </List>
        </Section>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Section>
            <List className="form-list">
              <TextField
                label="Name"
                placeholder="e.g. Consumer unit change"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                data-autofocus
              />
            </List>
          </Section>
          <Section
            footer={`One item per line. ${items.length} item${items.length === 1 ? '' : 's'}.`}
          >
            <List className="form-list">
              <TextAreaField
                label="Items"
                rows={8}
                maxLength={8000}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={'Isolate the supply\nFit the new board\nTest and certify'}
              />
            </List>
          </Section>
        </form>
      )}
      {save.error && (
        <p className="field-error" role="alert">
          {save.error.message}
        </p>
      )}
      {current && !props.readOnly && !props.copy && (
        <div className="button-stack">
          <Button variant="plain" block onClick={() => props.onDuplicate?.()}>
            Duplicate…
          </Button>
          <Button
            variant="plain"
            block
            className="destructive-text"
            onClick={() => setConfirming(true)}
          >
            Delete Checklist…
          </Button>
        </div>
      )}
    </Sheet>
  );
}
