import { formatMinutes, type MyTimeEntryDto } from '@lse/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useParams } from 'react-router';
import { api } from '../api/client';
import { useMembers, useRunningTimer } from '../api/hooks';
import { IconChevronLeft, IconChevronRight, IconClock } from '../components/icons';
import {
  Button,
  EmptyState,
  IconButton,
  LinkRow,
  List,
  ListSkeleton,
  Page,
  Section,
} from '../components/ui';
import {
  addDays,
  formatDayLong,
  formatDayShort,
  formatRange,
  sameDay,
  startOfWeek,
} from '../lib/dates';

/** YYYY-MM-DD of a local date, for links between the week views. */
export const isoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The Monday of ?week=YYYY-MM-DD, or of this week. */
export function weekFromSearch(search: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(new URLSearchParams(search).get('week') ?? '');
  const d = m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!) : new Date();
  return startOfWeek(Number.isNaN(+d) ? new Date() : d);
}

/** Minutes of an entry that fall on a given day (an overnight entry is split across days). */
export function minutesOn(e: Pick<MyTimeEntryDto, 'startedAt' | 'endedAt'>, day: Date): number {
  const from = Math.max(+new Date(e.startedAt), +day);
  const to = Math.min(+new Date(e.endedAt), +addDays(day, 1));
  return Math.max(0, Math.round((to - from) / 60_000));
}

/**
 * My Time: everyone's own hours, a week at a time (Monday to Sunday), with a total per day and
 * for the week. For checking timesheets and filling in invoices; no money is shown.
 */
export function MyTimeScreen() {
  // /team-time/:userId shows someone else's week (owner and Accounts only), opened on the week
  // chosen in Team Time (?week=YYYY-MM-DD).
  const { userId } = useParams();
  const location = useLocation();
  const person = useMembers().data?.find((m) => m.userId === userId);
  const [week, setWeek] = useState(() => weekFromSearch(location.search));
  const end = addDays(week, 7);
  const range = `from=${encodeURIComponent(week.toISOString())}&to=${encodeURIComponent(end.toISOString())}`;
  const q = useQuery({
    queryKey: ['my-time', userId ?? 'me', week.toISOString()],
    queryFn: () =>
      api<MyTimeEntryDto[]>(
        'GET',
        `/my-time?${range}${userId ? `&userId=${encodeURIComponent(userId)}` : ''}`,
      ),
  });
  const entries = q.data ?? [];
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const total = days.reduce((t, d) => t + entries.reduce((s, e) => s + minutesOn(e, d), 0), 0);
  const thisWeek = sameDay(week, startOfWeek(new Date()));
  const ownTimer = useRunningTimer().data;
  const timer = userId ? null : ownTimer;

  return (
    <Page
      title={userId ? (person ? `${person.name}’s Time` : 'Time') : 'My Time'}
      back={
        userId
          ? { label: 'Team Time', to: `/team-time?week=${isoDay(week)}` }
          : { label: 'More', to: '/more' }
      }
    >
      <div className="week-bar" role="group" aria-label="Week">
        <IconButton label="Previous week" onClick={() => setWeek(addDays(week, -7))}>
          <IconChevronLeft />
        </IconButton>
        <div className="week-bar__label">
          <strong>{thisWeek ? 'This week' : `Week of ${formatDayShort(week)}`}</strong>
          <span>{q.isPending ? ' ' : `${formatMinutes(total)} logged`}</span>
        </div>
        <IconButton label="Next week" onClick={() => setWeek(addDays(week, 7))}>
          <IconChevronRight />
        </IconButton>
      </div>
      {thisWeek && timer && (
        <p className="sheet-hint" style={{ textAlign: 'center' }}>
          Your timer on job {timer.jobNumber} is still running. It’s added here when you stop it.
        </p>
      )}
      {!thisWeek && (
        <p className="list-link" style={{ margin: '0 0 var(--space-3)' }}>
          <button
            type="button"
            className="link-button"
            onClick={() => setWeek(startOfWeek(new Date()))}
          >
            Back to this week
          </button>
        </p>
      )}
      {q.isPending ? (
        <ListSkeleton rows={4} />
      ) : q.isError && !q.data ? (
        <EmptyState
          icon={<IconClock />}
          title={`Couldn’t load ${userId ? 'their' : 'your'} time`}
          message={q.error.message}
          action={<Button onClick={() => q.refetch()}>Try again</Button>}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          icon={<IconClock />}
          title="No time logged this week"
          message={
            userId
              ? 'No time logged on jobs this week.'
              : 'Start the timer on a job, or log time by hand on the job page.'
          }
        />
      ) : (
        days.map((d) => {
          const mine = entries.filter((e) => minutesOn(e, d) > 0);
          if (!mine.length) return null;
          const dayTotal = mine.reduce((s, e) => s + minutesOn(e, d), 0);
          return (
            <Section
              key={d.toISOString()}
              header={formatDayLong(d)}
              aside={<span className="num">{formatMinutes(dayTotal)}</span>}
            >
              <List label={`Time on ${formatDayLong(d)}`}>
                {mine.map((e) => (
                  <li key={e.id}>
                    <LinkRow
                      to={`/jobs/${e.jobId}`}
                      title={`${e.jobNumber} · ${e.jobTitle}`}
                      sub={[formatRange(e.startedAt, e.endedAt), e.customerName, e.note]
                        .filter(Boolean)
                        .join(' · ')}
                      meta={<span className="num">{formatMinutes(e.minutes)}</span>}
                    />
                  </li>
                ))}
              </List>
            </Section>
          );
        })
      )}
    </Page>
  );
}
