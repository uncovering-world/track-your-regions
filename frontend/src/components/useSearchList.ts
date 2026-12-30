import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';

/** One answer of the search: what tells it from the others, and what opens it, absent where nothing does. */
export interface SearchAnswer {
  key: string;
  open?: () => void;
}

/** Which row the keyboard stands on, for the rows to draw. */
export interface SearchMark {
  activeKey: string | null;
  idOf: (key: string) => string;
}

/** The row after `from`, round the ends; from none, the first one down and the last one up. */
function nextKey(answers: readonly SearchAnswer[], from: string | null, step: 1 | -1): string {
  const at = answers.findIndex(answer => answer.key === from);
  if (at < 0) return answers[step > 0 ? 0 : answers.length - 1].key;
  return answers[(at + step + answers.length) % answers.length].key;
}

/**
 * The answers under a search box as WAI-ARIA's combobox has them: focus stays in the box, the arrows
 * move a mark over the rows, Enter opens the marked one and Escape closes them, leaving what was typed.
 * `isAsked` is whether there are words to answer: without them nothing is on screen for Escape to close.
 * The mark is kept by the row's key, not its place: regions and places arrive one after the other.
 */
export function useSearchList(isAsked: boolean, answers: readonly SearchAnswer[]) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [marked, setMarked] = useState<string | null>(null);
  const isShown = isOpen && answers.length > 0;
  const active = isShown ? answers.find(answer => answer.key === marked) : undefined;
  const idOf = (key: string) => `${listId}-${key}`;
  const activeId = active && idOf(active.key);

  // Rows that arrive above the mark push it down, so their number asks again.
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId, answers.length]);

  // The map takes a press without taking the focus from the box, so a blur alone would miss it.
  useEffect(() => {
    if (!isOpen) return undefined;
    const onPress = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [isOpen]);

  const show = () => { setMarked(null); setIsOpen(true); };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (answers.length === 0) return;
      event.preventDefault();
      setMarked(nextKey(answers, active?.key ?? null, event.key === 'ArrowDown' ? 1 : -1));
      setIsOpen(true);
    } else if (event.key === 'Enter' && active) {
      event.preventDefault();
      active.open?.();
    } else if (event.key === 'Escape' && isOpen && isAsked) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
    }
  };

  // Focus that goes nowhere is a phone putting its keyboard away to show the answers.
  const onBlur = (event: FocusEvent) => {
    if (event.relatedTarget && !root.current?.contains(event.relatedTarget)) setIsOpen(false);
  };

  return {
    root, listId, isOpen, isShown, show, onKeyDown, onBlur,
    activeId,
    mark: { activeKey: active?.key ?? null, idOf } satisfies SearchMark,
  };
}
