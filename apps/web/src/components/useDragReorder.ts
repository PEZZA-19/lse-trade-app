import { moveItem } from '@lse/shared';
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';

interface Drag {
  id: string;
  pointerId: number;
  from: number;
  to: number;
  y: number;
  dy: number;
  rowH: number;
}

/**
 * Drag to reorder with a grip (finger, pen or mouse), or focus the grip and press the up / down
 * arrows. While dragging, `shown` is the list in its would-be order and the lifted row follows
 * the pointer; on drop (or an arrow key) `onMove(from, to)` is called once. Used by Settings ›
 * Job stages and the job checklist.
 */
export function useDragReorder<T extends { id: string }>(
  items: T[],
  onMove: (from: number, to: number) => void,
) {
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const shown = drag ? moveItem(items, drag.from, drag.to) : items;

  const commit = (from: number, to: number) => {
    if (from === to || to < 0 || to >= items.length) return;
    onMove(from, to);
  };

  /** Props for the grip button of the item with this id. */
  const grip = (id: string) => ({
    'data-grip': id,
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const from = items.findIndex((x) => x.id === id);
      if (from < 0) return;
      const row = e.currentTarget.closest('li');
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDrag({
        id,
        pointerId: e.pointerId,
        from,
        to: from,
        y: e.clientY,
        dy: 0,
        rowH: row?.getBoundingClientRect().height || 56,
      });
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      const dy = e.clientY - d.y;
      const to = Math.max(0, Math.min(items.length - 1, d.from + Math.round(dy / d.rowH)));
      setDrag({ ...d, dy, to });
    },
    onPointerUp: (e: PointerEvent<HTMLButtonElement>) => {
      const d = dragRef.current;
      if (!d || d.pointerId !== e.pointerId) return;
      setDrag(null);
      commit(d.from, d.to);
    },
    onPointerCancel: () => setDrag(null),
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      const i = items.findIndex((x) => x.id === id);
      const to = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : null;
      if (to === null) return;
      e.preventDefault();
      commit(i, to);
      // Keep focus on the same item's grip after it moves.
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>(`[data-grip="${id}"]`)?.focus(),
      );
    },
  });

  /** The lifted row follows the pointer; the others have already moved aside. */
  const lifted = (id: string): { className?: string; style?: CSSProperties } =>
    drag?.id === id
      ? {
          className: 'is-lifted',
          style: { transform: `translateY(${drag.dy - (drag.to - drag.from) * drag.rowH}px)` },
        }
      : {};

  return { shown, grip, lifted, dragging: !!drag };
}
