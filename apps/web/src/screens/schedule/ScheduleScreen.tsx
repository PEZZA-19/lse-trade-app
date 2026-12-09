import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useAppointments, useMembers, useMoveAppointment } from '../../api/hooks';
import { IconChevronLeft, IconChevronRight, IconPlus } from '../../components/icons';
import { useToast } from '../../components/Toast';
import { Button, IconButton, Page, Segmented } from '../../components/ui';
import {
  addDays,
  addMonths,
  formatDayLong,
  formatDayShort,
  formatMonth,
  formatRange,
  formatTime,
  formatWeekday,
  fromInputs,
  monthGrid,
  sameDay,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toDateInput,
} from '../../lib/dates';
import { AppointmentSheet, type AppointmentSheetState } from '../sheets/AppointmentSheet';
import { MonthGrid } from './MonthGrid';
import { useSync } from '../../offline';
import { filterByPerson } from './layout';
import { clashNote } from '../../lib/clashes';
import { overlayPending, type ShownAppointment } from './pending';
import { TimeGrid } from './TimeGrid';
import { ApiError } from '../../api/client';

type View = 'day' | 'week' | 'month';

/** Apple Calendar-style scheduler: day, week and month. */
const isDoubleBooking = (e: unknown) => e instanceof ApiError && e.code === 'double_booking';

export function ScheduleScreen() {
  const [params, setParams] = useSearchParams();
  const view = (
    ['day', 'week', 'month'].includes(params.get('view') ?? '') ? params.get('view') : 'day'
  ) as View;
  const date = fromInputs(params.get('date') ?? '', '00:00') ?? startOfDay(new Date());
  // Whose appointments to show: everyone (''), one person, or 'none' (not given to anyone yet).
  const who = params.get('who') ?? '';
  const go = (v: View, d: Date, w = who) =>
    setParams({ view: v, date: toDateInput(d), ...(w ? { who: w } : {}) }, { replace: true });
  const members = useMembers();
  const [sheet, setSheet] = useState<AppointmentSheetState | null>(null);
  const moveAppt = useMoveAppointment();
  const toast = useToast();

  const weekStart = startOfWeek(date);
  const range: [Date, Date] =
    view === 'day'
      ? [startOfDay(date), addDays(startOfDay(date), 1)]
      : view === 'week'
        ? [weekStart, addDays(weekStart, 7)]
        : [monthGrid(date)[0]!, addDays(monthGrid(date)[41]!, 1)];
  const appts = useAppointments(range[0], range[1]);
  const sync = useSync();
  const nameOf = (id: string) => members.data?.find((m) => m.userId === id)?.name ?? null;
  // This device's unsent bookings and moves are shown too, even after a reload with no signal.
  const all = overlayPending(appts.data ?? [], sync.ops, range, nameOf);
  const list = filterByPerson(all, who);
  // Same Q50 rule as the booking sheet: warn about a double booking, don't block it.
  const clash = (a: ShownAppointment, s: Date, e: Date) => clashNote(all, a, s, e, formatRange);
  const waiting = (a: ShownAppointment) => {
    if (!a.id.startsWith('pending:')) return false;
    toast.show(
      `Job ${a.jobNumber} is saved on this phone and will be booked when you’re back online. You can change it once it’s booked.`,
    );
    return true;
  };

  const step = (n: number) =>
    go(
      view,
      view === 'day'
        ? addDays(date, n)
        : view === 'week'
          ? addDays(date, 7 * n)
          : addMonths(startOfMonth(date), n),
    );

  const onMove = (a: ShownAppointment, s: Date, e: Date) => {
    if (waiting(a)) return;
    moveAppt.mutate(
      {
        id: a.id,
        job: { id: a.jobId, number: a.jobNumber },
        startsAt: s.toISOString(),
        endsAt: e.toISOString(),
      },
      {
        onSuccess: (r) =>
          toast.show(
            `Job ${a.jobNumber} moved to ${formatDayShort(s)}, ${formatTime(s)}` +
              (r.queued ? '. No signal: saved on this phone, will sync.' : '.') +
              clash(a, s, e),
          ),
        onError: (err) =>
          toast.show(`Not moved. ${err.message}`, {
            tone: 'error',
            // A double booking (Settings › Schedule) won't go through on a retry.
            action: isDoubleBooking(err)
              ? undefined
              : { label: 'Retry', onAction: () => onMove(a, s, e) },
          }),
      },
    );
  };
  const onResize = (a: ShownAppointment, e: Date) => {
    if (waiting(a)) return;
    moveAppt.mutate(
      {
        id: a.id,
        job: { id: a.jobId, number: a.jobNumber },
        startsAt: a.startsAt,
        endsAt: e.toISOString(),
      },
      {
        onSuccess: (r) =>
          toast.show(
            `Job ${a.jobNumber} now ends at ${formatTime(e)}` +
              (r.queued ? '. No signal: saved on this phone, will sync.' : '.') +
              clash(a, new Date(a.startsAt), e),
          ),
        onError: (err) =>
          toast.show(`Not changed. ${err.message}`, {
            tone: 'error',
            // A double booking (Settings › Schedule) won't go through on a retry.
            action: isDoubleBooking(err)
              ? undefined
              : { label: 'Retry', onAction: () => onResize(a, e) },
          }),
      },
    );
  };
  const open = (a: ShownAppointment) => {
    if (!waiting(a)) setSheet({ mode: 'edit', appointment: a });
  };
  const create = (start: Date) => setSheet({ mode: 'create', start });

  const title =
    view === 'month'
      ? formatMonth(date)
      : view === 'week'
        ? formatMonth(weekStart)
        : formatMonth(date);
  const sub =
    view === 'day'
      ? formatDayLong(date)
      : view === 'week'
        ? `${formatDayShort(weekStart)} – ${formatDayShort(addDays(weekStart, 6))}`
        : undefined;

  return (
    <Page
      title={title}
      subtitle={sub}
      wide
      actions={
        <>
          <Button variant="plain" onClick={() => go(view, startOfDay(new Date()))}>
            Today
          </Button>
          <IconButton label="New appointment" onClick={() => create(defaultStart(date))}>
            <IconPlus />
          </IconButton>
        </>
      }
    >
      <div className="cal-toolbar">
        <IconButton label={`Previous ${view}`} onClick={() => step(-1)}>
          <IconChevronLeft />
        </IconButton>
        <Segmented
          label="Calendar view"
          value={view}
          onChange={(v) => go(v, date)}
          options={[
            { value: 'day', label: 'Day' },
            { value: 'week', label: 'Week' },
            { value: 'month', label: 'Month' },
          ]}
        />
        <IconButton label={`Next ${view}`} onClick={() => step(1)}>
          <IconChevronRight />
        </IconButton>
        <label className="cal-who">
          <span className="visually-hidden">Show appointments for</span>
          <select
            value={who}
            onChange={(e) => go(view, date, e.target.value)}
            className={who ? 'is-filtered' : undefined}
          >
            <option value="">Everyone</option>
            {(members.data ?? []).map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
            <option value="none">Not given to anyone</option>
          </select>
        </label>
      </div>

      {appts.isError && (
        <p className="readiness" role="alert">
          Couldn’t load the calendar. {appts.error.message}{' '}
          <Button variant="plain" onClick={() => appts.refetch()}>
            Try again
          </Button>
        </p>
      )}

      {view === 'day' && (
        <div className="cal-strip" role="group" aria-label="Choose a day">
          {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => (
            <button
              key={+d}
              type="button"
              className={`cal-strip__day${sameDay(d, date) ? ' is-selected' : ''}${sameDay(d, new Date()) ? ' is-today' : ''}`}
              aria-pressed={sameDay(d, date)}
              onClick={() => go('day', d)}
            >
              <span>{formatWeekday(d).slice(0, 1)}</span>
              <strong>{d.getDate()}</strong>
            </button>
          ))}
        </div>
      )}

      {view === 'month' ? (
        <MonthGrid month={date} appointments={list} onPickDay={(d) => go('day', d)} />
      ) : (
        <TimeGrid
          key={view}
          days={
            view === 'day'
              ? [startOfDay(date)]
              : Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
          }
          appointments={list}
          onCreate={create}
          onOpen={open}
          onMove={onMove}
          onResize={onResize}
          showHeader={view === 'week'}
        />
      )}
      <p className="section__footer cal-hint">
        {view === 'month' ? (
          'Tap a day to open it.'
        ) : (
          <>
            Tap an empty time to book. Tap an appointment to change or delete it
            <span className="touch-only">; press and hold, then drag, to move it</span>
            <span className="pointer-only">, or drag it to move</span>. Drag its bottom edge to
            change when it ends.
          </>
        )}
      </p>
      <AppointmentSheet state={sheet} onClose={() => setSheet(null)} />
    </Page>
  );
}

function defaultStart(day: Date) {
  const now = new Date();
  const base = sameDay(day, now) ? now : addDays(startOfDay(day), 0);
  const d = new Date(base);
  if (sameDay(day, now)) d.setHours(now.getHours() + 1, 0, 0, 0);
  else d.setHours(9, 0, 0, 0);
  return d;
}
