import { csvCell, type MyTimeEntryDto } from '@lse/shared';
import { isoDay } from '../screens/MyTimeScreen';
import { formatTime } from './dates';

/**
 * One row per time entry, for paying people or checking timesheets in a spreadsheet:
 * Person, Date, Start, End, Hours (decimal, 2 places), Job, Customer, Note. No money.
 */
export function teamTimeCsv(people: { name: string; entries: MyTimeEntryDto[] }[]): string {
  const rows = [['Person', 'Date', 'Start', 'End', 'Hours', 'Job', 'Customer', 'Note']];
  for (const p of people)
    for (const e of p.entries)
      rows.push([
        p.name,
        isoDay(new Date(e.startedAt)),
        formatTime(e.startedAt),
        formatTime(e.endedAt),
        (e.minutes / 60).toFixed(2),
        `${e.jobNumber} ${e.jobTitle}`,
        e.customerName,
        e.note ?? '',
      ]);
  return rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
