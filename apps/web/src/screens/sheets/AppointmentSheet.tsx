import type { AppointmentListItemDto } from '@lse/shared';
import { useMemo, useState } from 'react';
import { ApiError } from '../../api/client';
import {
  useAppointments,
  useCreateAppointment,
  useDeleteAppointment,
  useJobs,
  useMembers,
  useMoveAppointment,
  useSession,
  useScheduleRules,
} from '../../api/hooks';
import { Sheet } from '../../components/Sheet';
import { useToast } from '../../components/Toast';
import { Button, List, Section, SelectField, TextField } from '../../components/ui';
import { findClashes } from '../../lib/clashes';
import {
  addDays,
  addMinutes,
  formatDayShort,
  formatRange,
  fromInputs,
  startOfDay,
  toDateInput,
  toTimeInput,
} from '../../lib/dates';

export type AppointmentSheetState =
  | { mode: 'create'; job?: { id: string; number: string; title: string }; start?: Date }
  | {
      mode: 'edit';
      appointment: Pick<
        AppointmentListItemDto,
        'id' | 'jobId' | 'jobNumber' | 'jobTitle' | 'startsAt' | 'endsAt' | 'userId'
      >;
    };

/**
 * Book (from a job or an empty slot), move, reassign or delete an appointment. Booking, moving
 * and reassigning work with no signal (saved on this device, sent when it's back); deleting
 * needs a connection.
 */
export function AppointmentSheet(props: {
  state: AppointmentSheetState | null;
  onClose: () => void;
}) {
  return props.state ? <Inner state={props.state} onClose={props.onClose} /> : null;
}

function Inner({ state, onClose }: { state: AppointmentSheetState; onClose: () => void }) {
  const editing = state.mode === 'edit' ? state.appointment : null;
  const initialStart = editing
    ? new Date(editing.startsAt)
    : (state.mode === 'create' && state.start) || nextHour();
  const initialEnd = editing ? new Date(editing.endsAt) : addMinutes(initialStart, 120);
  const session = useSession();
  const [jobId, setJobId] = useState(state.mode === 'create' ? (state.job?.id ?? '') : '');
  const [date, setDate] = useState(toDateInput(initialStart));
  const [start, setStart] = useState(toTimeInput(initialStart));
  const [end, setEnd] = useState(toTimeInput(initialEnd));
  const [userId, setUserId] = useState<string>(
    editing ? (editing.userId ?? '') : (session.data?.user.id ?? ''),
  );
  const members = useMembers();
  const jobs = useJobs('active');
  const create = useCreateAppointment();
  const move = useMoveAppointment();
  const remove = useDeleteAppointment();
  const toast = useToast();
  const needsJob = state.mode === 'create' && !state.job;

  const startsAt = fromInputs(date, start);
  const endsAt = fromInputs(date, end);
  const timeError =
    startsAt && endsAt && endsAt <= startsAt ? 'The end must be after the start' : undefined;
  const ready = !!startsAt && !!endsAt && !timeError && (!needsJob || !!jobId);
  // That person's other bookings that day (from the cached Schedule too, so it works offline).
  const day = useMemo(() => startOfDay(fromInputs(date, '00:00') ?? new Date()), [date]);
  const dayAppointments = useAppointments(day, addDays(day, 1));
  const clashes =
    startsAt && endsAt && !timeError
      ? findClashes(dayAppointments.data ?? [], {
          userId: userId || null,
          startsAt,
          endsAt,
          exceptId: editing?.id,
        })
      : [];
  // S1: the owner can stop double bookings altogether (the server checks too).
  const stopDouble = !!useScheduleRules().data?.stopDoubleBooking;
  const blocked = stopDouble && clashes.length > 0;
  const whoName = members.data?.find((m) => m.userId === userId)?.name ?? 'They';
  const error = create.error ?? move.error ?? remove.error;
  const fields = error instanceof ApiError ? error.fields : {};
  const busy = create.isPending || move.isPending || remove.isPending;

  const save = () => {
    if (!ready || busy) return;
    const input = {
      startsAt: startsAt!.toISOString(),
      endsAt: endsAt!.toISOString(),
      userId: userId || null,
    };
    const when = `${formatDayShort(startsAt!)}, ${start}`;
    if (editing)
      move.mutate(
        { id: editing.id, job: { id: editing.jobId, number: editing.jobNumber }, ...input },
        {
          onSuccess: (r) => (
            toast.show(
              r.queued
                ? `No signal: the move to ${when} is saved on this phone and will sync.`
                : `Moved to ${when}`,
            ),
            onClose()
          ),
        },
      );
    else {
      const picked =
        state.mode === 'create' && state.job
          ? state.job
          : (jobs.data?.items ?? []).find((j) => j.id === jobId);
      if (!picked) return;
      create.mutate(
        { job: { id: picked.id, number: picked.number, title: picked.title }, ...input },
        {
          onSuccess: (r) => {
            toast.show(
              r.queued
                ? `No signal: job ${picked.number} for ${when} is saved on this phone and will be booked when you’re back online.`
                : `Job ${picked.number} booked for ${when}` +
                    (r.job?.stage.systemKey === 'scheduled' ? ' · Booked in' : ''),
            );
            onClose();
          },
        },
      );
    }
  };

  const title = editing
    ? `Job ${editing.jobNumber}`
    : state.mode === 'create' && state.job
      ? `Book job ${state.job.number}`
      : 'New appointment';

  return (
    <Sheet
      open
      title={title}
      onClose={onClose}
      action={
        <Button
          variant="plain"
          onClick={save}
          disabled={!ready || blocked}
          loading={busy && !remove.isPending}
        >
          {editing ? 'Save' : 'Book'}
        </Button>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {editing && <p className="sheet__text">{editing.jobTitle}</p>}
        <Section>
          <List className="form-list">
            {needsJob && (
              <SelectField
                label="Job"
                value={jobId}
                onChange={(e) => setJobId(e.target.value)}
                error={fields.jobId}
              >
                <option value="">Choose a job…</option>
                {(jobs.data?.items ?? []).map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.number} · {j.title}
                  </option>
                ))}
              </SelectField>
            )}
            <TextField
              label="Date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <TextField
              label="Starts"
              type="time"
              step={900}
              value={start}
              onChange={(e) => setStart(e.target.value)}
              required
            />
            <TextField
              label="Ends"
              type="time"
              step={900}
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              error={timeError ?? fields.endsAt}
              required
            />
            <SelectField
              label="Who"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              error={fields.userId}
            >
              <option value="">Anyone</option>
              {(members.data ?? []).map((m) => (
                <option key={m.userId} value={m.userId}>
                  {m.name}
                </option>
              ))}
            </SelectField>
          </List>
        </Section>
        {clashes.length > 0 && (
          <p className="readiness" role="status" data-testid="clash-warning">
            <strong>Double booking.</strong> {whoName} is already booked{' '}
            {clashes
              .map(
                (x) =>
                  `${formatRange(x.startsAt, x.endsAt)} on job ${x.jobNumber}` +
                  (x.jobTitle ? ` (${x.jobTitle})` : ''),
              )
              .join(' and ')}
            .{' '}
            {blocked
              ? 'Double bookings are stopped (Settings › Schedule), so pick another time or person.'
              : 'You can still ' + (editing ? 'save' : 'book') + ' it.'}
          </p>
        )}
        {error && !Object.keys(fields).length && (
          <p className="readiness" role="alert">
            {error.message}
          </p>
        )}
        {!editing && (
          <p className="section__footer">
            Booking a job that is Unassigned or Assigned moves it to Booked in.
          </p>
        )}
        {editing && (
          <Button
            variant="destructive"
            block
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(editing.id, {
                onSuccess: (j) => {
                  toast.show(`Appointment deleted · job ${j.number} is now ${j.stage.name}`);
                  onClose();
                },
              })
            }
          >
            Delete appointment
          </Button>
        )}
      </form>
    </Sheet>
  );
}

function nextHour() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return d;
}
