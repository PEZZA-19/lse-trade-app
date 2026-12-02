import { describe, expect, it } from 'vitest';
import { minutesOn } from './MyTimeScreen';

describe('minutesOn', () => {
  const day = new Date(2026, 10, 3); // local midnight
  const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m).toISOString();
  it('counts an entry inside the day', () => {
    expect(minutesOn({ startedAt: at(3, 9), endedAt: at(3, 11, 30) }, day)).toBe(150);
  });
  it('splits an overnight entry across the two days', () => {
    const e = { startedAt: at(3, 22), endedAt: at(4, 1) };
    expect(minutesOn(e, day)).toBe(120);
    expect(minutesOn(e, new Date(2026, 10, 4))).toBe(60);
  });
  it('is 0 for another day', () => {
    expect(minutesOn({ startedAt: at(5, 9), endedAt: at(5, 10) }, day)).toBe(0);
  });
});
