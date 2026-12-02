import { describe, expect, it } from 'vitest';
import { clashNote, findClashes } from './clashes';

const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m);
const appt = (id: string, from: number, to: number, userId: string | null = 'sam') => ({
  id,
  jobId: `job-${id}`,
  jobNumber: id,
  jobTitle: `Job ${id}`,
  startsAt: at(from).toISOString(),
  endsAt: at(to).toISOString(),
  userId,
});

describe('findClashes', () => {
  const booked = [appt('3', 13, 15), appt('1', 9, 11), appt('2', 11, 12), appt('4', 9, 17, 'ann')];
  it('finds overlaps for the same person, earliest first; touching ends are fine', () => {
    const r = findClashes(booked, { userId: 'sam', startsAt: at(10), endsAt: at(14) });
    expect(r.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(findClashes(booked, { userId: 'sam', startsAt: at(12), endsAt: at(13) })).toEqual([]);
  });
  it('ignores other people, "Anyone", and the appointment being moved', () => {
    expect(findClashes(booked, { userId: null, startsAt: at(9), endsAt: at(17) })).toEqual([]);
    const moving = findClashes(booked, {
      userId: 'sam',
      startsAt: at(9, 30),
      endsAt: at(10, 30),
      exceptId: '1',
    });
    expect(moving).toEqual([]);
    expect(
      findClashes(booked, { userId: 'ann', startsAt: at(16), endsAt: at(18) }).map((x) => x.id),
    ).toEqual(['4']);
  });
});

describe('clashNote', () => {
  const range = (a: string, b: string) => `${new Date(a).getHours()}–${new Date(b).getHours()}`;
  it('names the person and the other bookings, or says nothing', () => {
    const booked = [appt('1', 9, 11), appt('2', 13, 15)];
    const moved = { id: '2', userId: 'sam', userName: 'Sam Spark' };
    expect(clashNote(booked, moved, at(10), at(12), range)).toBe(
      ' Heads up: Sam Spark is also booked 9–11 on job 1.',
    );
    expect(clashNote(booked, moved, at(11), at(12), range)).toBe('');
  });
});
