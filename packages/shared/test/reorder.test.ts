import { describe, expect, it } from 'vitest';
import { jobStageOrder, moveItem } from '../src/stages';

describe('moveItem (drag or arrow-key reorder)', () => {
  it('moves one item and keeps the rest in order', () => {
    expect(moveItem(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
  it('clamps past the ends and ignores a bad source', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -5)).toEqual(['c', 'a', 'b']);
    expect(moveItem(['a', 'b'], 5, 0)).toEqual(['a', 'b']);
  });
  it('never changes the list it was given', () => {
    const list = Object.freeze(['a', 'b', 'c']);
    moveItem(list, 0, 2);
    expect(list).toEqual(['a', 'b', 'c']);
  });
});

describe('stage order input', () => {
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  it('needs each stage once', () => {
    expect(jobStageOrder.safeParse({ ids: [id(1), id(2)] }).success).toBe(true);
    expect(jobStageOrder.safeParse({ ids: [id(1), id(1)] }).success).toBe(false);
    expect(jobStageOrder.safeParse({ ids: [] }).success).toBe(false);
    expect(jobStageOrder.safeParse({ ids: ['nope'] }).success).toBe(false);
  });
});
