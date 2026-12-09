import { useState } from 'react';

/*
 * Typed text that hasn't been added yet is kept on the phone (M1: never lose work), so a note
 * or checklist survives the app being closed, the phone locking, or the sheet being shut by
 * mistake. Cleared once it's added, by Clear, after 14 days, and on signing out.
 */
const PREFIX = 'lse-draft:';
const MAX_AGE_MS = 14 * 24 * 3600_000;

interface Stored {
  text: string;
  at: number;
}

function store(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // private mode or storage switched off: drafts just aren't kept
  }
}

export function readDraft(key: string, now = Date.now()): Stored | null {
  const s = store();
  try {
    const raw = s?.getItem(PREFIX + key);
    if (!raw) return null;
    const d = JSON.parse(raw) as Partial<Stored>;
    if (typeof d.text !== 'string' || typeof d.at !== 'number' || !d.text.trim()) return null;
    if (now - d.at > MAX_AGE_MS) {
      s?.removeItem(PREFIX + key);
      return null;
    }
    return { text: d.text, at: d.at };
  } catch {
    return null;
  }
}

export function writeDraft(key: string, text: string, now = Date.now()) {
  const s = store();
  try {
    if (text.trim()) s?.setItem(PREFIX + key, JSON.stringify({ text, at: now }));
    else s?.removeItem(PREFIX + key);
  } catch {
    // Full or blocked storage: carry on without a draft.
  }
}

export function clearDraft(key: string) {
  try {
    store()?.removeItem(PREFIX + key);
  } catch {
    /* ignore */
  }
}

/** Every kept draft (signing out: nothing typed for this business stays on the phone). */
export function clearAllDrafts() {
  const s = store();
  if (!s) return;
  try {
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const k = s.key(i);
      if (k?.startsWith(PREFIX)) keys.push(k);
    }
    for (const k of keys) s.removeItem(k);
  } catch {
    /* ignore */
  }
}

/**
 * Text state that is also kept on the phone under `key`. `keptAt` is when a draft found on
 * opening was last typed (null when starting fresh), for a "kept from earlier" hint.
 */
export function useDraft(key: string) {
  const [initial] = useState(() => readDraft(key));
  const [text, setTextState] = useState(initial?.text ?? '');
  const [keptAt, setKeptAt] = useState<number | null>(initial?.at ?? null);
  const setText = (next: string | ((cur: string) => string)) =>
    setTextState((cur) => {
      const v = typeof next === 'function' ? next(cur) : next;
      writeDraft(key, v);
      return v;
    });
  const clear = () => {
    clearDraft(key);
    setTextState('');
    setKeptAt(null);
  };
  return { text, setText, clear, keptAt, done: () => clearDraft(key) };
}
