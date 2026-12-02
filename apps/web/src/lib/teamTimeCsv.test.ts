import { describe, expect, it } from 'vitest';
import type { MyTimeEntryDto } from '@lse/shared';
import { teamTimeCsv } from './teamTimeCsv';

const entry = (o: Partial<MyTimeEntryDto>): MyTimeEntryDto => ({
  id: 'e',
  jobId: 'j',
  jobNumber: '122',
  jobTitle: 'Barn rewire',
  customerName: 'Demo Farm Ltd',
  startedAt: new Date(2026, 10, 30, 9, 0).toISOString(),
  endedAt: new Date(2026, 10, 30, 10, 45).toISOString(),
  minutes: 105,
  source: 'timer',
  note: null,
  ...o,
});

describe('teamTimeCsv', () => {
  it('writes one row per entry with decimal hours, quoting where needed', () => {
    const csv = teamTimeCsv([
      { name: 'Sam Spark', entries: [entry({ note: 'First fix, kitchen' })] },
      { name: 'Joe', entries: [] },
    ]);
    expect(csv.split('\r\n')).toEqual([
      'Person,Date,Start,End,Hours,Job,Customer,Note',
      'Sam Spark,2026-11-30,09:00,10:45,1.75,122 Barn rewire,Demo Farm Ltd,"First fix, kitchen"',
      '',
    ]);
  });
});
