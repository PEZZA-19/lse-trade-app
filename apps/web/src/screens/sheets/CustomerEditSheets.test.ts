import { describe, expect, it } from 'vitest';
import { changedFields, markupToPercent, percentToMarkup } from './CustomerEditSheets';

describe('customer markup as a percentage', () => {
  it('round-trips basis points of cost and the percent typed', () => {
    expect(markupToPercent(12500)).toBe('25');
    expect(markupToPercent(10000)).toBe('0');
    expect(markupToPercent(11250)).toBe('12.5');
    expect(markupToPercent(null)).toBe('');
    expect(percentToMarkup('25')).toBe(12500);
    expect(percentToMarkup(' 12.5 % ')).toBe(11250);
    expect(percentToMarkup('')).toBeNull();
    expect(percentToMarkup('-1')).toBe('bad');
    expect(percentToMarkup('901')).toBe('bad');
    expect(percentToMarkup('abc')).toBe('bad');
  });
});

describe('changedFields', () => {
  it('sends only what changed, treating blank and null as the same', () => {
    const before = { name: 'Ann', phone: null as string | null, email: 'a@b.c' };
    expect(changedFields(before, { name: 'Ann ', phone: '', email: 'a@b.c' })).toEqual({});
    expect(changedFields(before, { name: 'Anne', phone: '', email: '' })).toEqual({
      name: 'Anne',
      email: '',
    });
  });
});
