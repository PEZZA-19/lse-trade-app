import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { clearAllDrafts, readDraft, useDraft, writeDraft } from './draft';

beforeEach(() => localStorage.clear());

describe('drafts kept on the phone', () => {
  it('keeps typed text, drops empty text, and forgets it after 14 days', () => {
    writeDraft('note:j1', 'Key under the mat', 1000);
    expect(readDraft('note:j1', 2000)).toEqual({ text: 'Key under the mat', at: 1000 });
    writeDraft('note:j1', '   ', 3000);
    expect(readDraft('note:j1', 3000)).toBeNull();
    writeDraft('note:j1', 'Old', 0);
    expect(readDraft('note:j1', 15 * 24 * 3600_000)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('signing out clears every draft but nothing else', () => {
    writeDraft('note:j1', 'a');
    writeDraft('tasks:j2', 'b');
    localStorage.setItem('other', 'x');
    clearAllDrafts();
    expect(readDraft('note:j1')).toBeNull();
    expect(readDraft('tasks:j2')).toBeNull();
    expect(localStorage.getItem('other')).toBe('x');
  });

  it('the hook restores a kept draft, saves as you type, and clears when done', () => {
    const at = Date.now() - 60_000;
    writeDraft('note:j1', 'Board in the garage', at);
    const { result, unmount } = renderHook(() => useDraft('note:j1'));
    expect(result.current.text).toBe('Board in the garage');
    expect(result.current.keptAt).toBe(at);
    act(() => result.current.setText('Board in the garage, left side'));
    expect(readDraft('note:j1')?.text).toBe('Board in the garage, left side');
    act(() => result.current.done());
    expect(readDraft('note:j1')).toBeNull();
    unmount();
    const fresh = renderHook(() => useDraft('note:j1'));
    expect(fresh.result.current.text).toBe('');
    expect(fresh.result.current.keptAt).toBeNull();
  });
});
