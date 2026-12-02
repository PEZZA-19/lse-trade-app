import { describe, expect, it } from 'vitest';
import { filterByPerson, layoutDay, resizedEnd } from './layout';

const a = (id: string, s: string, e: string) => ({
  id,
  startsAt: `2026-11-11T${s}:00.000Z`,
  endsAt: `2026-11-11T${e}:00.000Z`,
});
const cols = (items: ReturnType<typeof a>[]) =>
  Object.fromEntries(layoutDay(items).map((p) => [p.item.id, `${p.col}/${p.cols}`]));

describe('day layout', () => {
  it('gives non-overlapping appointments the full width', () => {
    expect(cols([a('x', '08:00', '09:00'), a('y', '09:00', '10:00')])).toEqual({
      x: '0/1',
      y: '0/1',
    });
  });
  it('puts overlapping ones side by side and reuses free columns', () => {
    expect(
      cols([
        a('x', '08:00', '12:00'),
        a('y', '09:00', '10:00'),
        a('z', '10:00', '11:00'),
        a('w', '13:00', '14:00'),
      ]),
    ).toEqual({ x: '0/2', y: '1/2', z: '1/2', w: '0/1' });
  });
  it('handles three at once', () => {
    expect(
      cols([a('x', '08:00', '10:00'), a('y', '08:30', '10:00'), a('z', '09:00', '09:30')]),
    ).toEqual({
      x: '0/3',
      y: '1/3',
      z: '2/3',
    });
  });
});

describe('resize by the bottom edge', () => {
  const s = new Date(2026, 11, 2, 9, 0);
  const e = new Date(2026, 11, 2, 10, 0);
  it('moves only the end', () => {
    expect(resizedEnd(s, e, 45)).toEqual(new Date(2026, 11, 2, 10, 45));
    expect(resizedEnd(s, e, -30)).toEqual(new Date(2026, 11, 2, 9, 30));
  });
  it('keeps at least 15 minutes', () => {
    expect(resizedEnd(s, e, -120)).toEqual(new Date(2026, 11, 2, 9, 15));
  });
  it('stops at midnight', () => {
    expect(resizedEnd(s, e, 24 * 60)).toEqual(new Date(2026, 11, 3, 0, 0));
  });
  it('does not cut an overnight appointment unless dragged shorter', () => {
    const late = new Date(2026, 11, 3, 1, 0);
    expect(resizedEnd(new Date(2026, 11, 2, 22, 0), late, 15)).toEqual(late);
    expect(resizedEnd(new Date(2026, 11, 2, 22, 0), late, -120)).toEqual(
      new Date(2026, 11, 2, 23, 0),
    );
  });
});

describe('filter by person', () => {
  const items = [
    { id: '1', userId: 'sam' },
    { id: '2', userId: null },
    { id: '3', userId: 'joe' },
  ];
  it('everyone, one person, or not assigned', () => {
    expect(filterByPerson(items, '').map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(filterByPerson(items, 'sam').map((x) => x.id)).toEqual(['1']);
    expect(filterByPerson(items, 'none').map((x) => x.id)).toEqual(['2']);
  });
});
