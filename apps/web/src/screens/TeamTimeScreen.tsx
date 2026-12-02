import { formatMinutes, type MyTimeEntryDto, type TeamTimeDto } from '@lse/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation } from 'react-router';
import { api } from '../api/client';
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
import { addDays, formatDayShort, sameDay, startOfWeek } from '../lib/dates';
import { isoDay, weekFromSearch } from './MyTimeScreen';
import { teamTimeCsv } from '../lib/teamTimeCsv';
import { saveFile } from './business/format';
import { useToast } from '../components/Toast';

const ROLE: Record<string, string> = {
  owner: 'Owner',
  staff: 'Staff',
  subcontractor: 'Subcontractor',
  accountant: 'Accountant',
};

/**
 * Team Time: everyone's hours on jobs for a week, for the owner and people with Accounts access
 * (paying subcontractors, checking timesheets). Tap a person for their entries. No money.
 */
export function TeamTimeScreen() {
  const location = useLocation();
  const [week, setWeek] = useState(() => weekFromSearch(location.search));
  const end = addDays(week, 7);
  const q = useQuery({
    queryKey: ['team-time', week.toISOString()],
    queryFn: () =>
      api<TeamTimeDto[]>(
        'GET',
        `/team-time?from=${encodeURIComponent(week.toISOString())}&to=${encodeURIComponent(end.toISOString())}`,
      ),
  });
  const people = q.data ?? [];
  const total = people.reduce((t, p) => t + p.minutes, 0);
  const thisWeek = sameDay(week, startOfWeek(new Date()));
  const toast = useToast();
  const [exporting, setExporting] = useState(false);
  const range = `from=${encodeURIComponent(week.toISOString())}&to=${encodeURIComponent(end.toISOString())}`;
  // Everyone's entries for the week as a spreadsheet (for paying people), via the share sheet
  // on a phone or a download on a computer.
  const exportCsv = async () => {
    setExporting(true);
    try {
      const withTime = people.filter((p) => p.minutes > 0);
      const all = await Promise.all(
        withTime.map(async (p) => ({
          name: p.name,
          entries: await api<MyTimeEntryDto[]>(
            'GET',
            `/my-time?${range}&userId=${encodeURIComponent(p.userId)}`,
          ),
        })),
      );
      await saveFile(teamTimeCsv(all), `lse-team-time-${isoDay(week)}.csv`);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'Couldn’t export the hours');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Page
      title="Team Time"
      back={{ label: 'More', to: '/more' }}
      actions={
        total > 0 ? (
          <Button variant="plain" onClick={() => void exportCsv()} loading={exporting}>
            Export CSV
          </Button>
        ) : undefined
      }
    >
      <div className="week-bar" role="group" aria-label="Week">
        <IconButton label="Previous week" onClick={() => setWeek(addDays(week, -7))}>
          <IconChevronLeft />
        </IconButton>
        <div className="week-bar__label">
          <strong>{thisWeek ? 'This week' : `Week of ${formatDayShort(week)}`}</strong>
          <span>{q.isPending ? ' ' : `${formatMinutes(total)} logged by everyone`}</span>
        </div>
        <IconButton label="Next week" onClick={() => setWeek(addDays(week, 7))}>
          <IconChevronRight />
        </IconButton>
      </div>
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
        <ListSkeleton rows={3} />
      ) : q.isError && !q.data ? (
        <EmptyState
          icon={<IconClock />}
          title="Couldn’t load team hours"
          message={q.error.message}
          action={<Button onClick={() => q.refetch()}>Try again</Button>}
        />
      ) : (
        <Section footer="Hours logged on jobs (timer or by hand), Monday to Sunday. Tap someone to see their entries.">
          <List label="Hours per person">
            {people.map((p) => (
              <li key={p.userId}>
                <LinkRow
                  to={`/team-time/${p.userId}?week=${isoDay(week)}`}
                  title={p.name}
                  sub={ROLE[p.role] ?? p.role}
                  meta={
                    <span
                      className="num"
                      style={p.minutes ? undefined : { color: 'var(--label-2)' }}
                    >
                      {p.minutes ? formatMinutes(p.minutes) : 'None'}
                    </span>
                  }
                />
              </li>
            ))}
          </List>
        </Section>
      )}
    </Page>
  );
}
