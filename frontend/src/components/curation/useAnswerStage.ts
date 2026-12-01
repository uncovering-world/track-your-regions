/**
 * The answers the review page has stepped aside (#2718): what `useReviewAnswer` lends each card
 * on the bench, and what `useReviewQueue` hides from the list and the counts.
 *
 * A row is hidden from the press until a read of the queue's first page that started after the
 * server said yes is on screen (`settle`, by `nextMark`), or until its answer is refused. Its
 * line shows the same span: a spinner while the server works, a tick once it has said yes, gone
 * once such a read is on screen. A read that a later answer or *Show more* cancelled lands
 * nothing, so it never brings an answered row back. A refusal brings the row back and opens it
 * again, with the reason on the card that sent the answer.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnswerStage, AsideLine } from '../../hooks/useReviewAnswer';

export interface AnswerStageState {
  stage: AnswerStage;
  /** The lines above the bench, oldest first. */
  lines: AsideLine[];
  /** The rows the list and the counts leave out meanwhile. */
  asideKeys: ReadonlySet<string>;
  /** A read of the queue started at `readMark` is on screen: the lines whose yes came before it go. */
  settle: (readMark: number | null) => void;
}

let lastMark = 0;
/**
 * One order for a yes and a read of the queue (`useReviewQueue` stamps the first page it reads
 * with one): a read whose mark is past a yes's started after it, so it holds the answer. An
 * order rather than a time, since both can fall in one millisecond.
 */
export function nextMark(): number {
  lastMark += 1;
  return lastMark;
}

/** `reopen` opens a row again, the way a click on it does. */
export function useAnswerStage(reopen: (rowKey: string) => void): AnswerStageState {
  const [lines, setLines] = useState<AsideLine[]>([]);
  const [refusals, setRefusals] = useState<ReadonlyMap<string, string>>(new Map());
  // The page's latest, since a refusal arrives after the render that sent the answer.
  const reopenRef = useRef(reopen);
  const pressed = useRef(0);
  useEffect(() => { reopenRef.current = reopen; }, [reopen]);

  const setRefusal = useCallback((key: string, reason: string | null) => setRefusals(held => {
    if (reason === null && !held.has(key)) return held;
    const next = new Map(held);
    if (reason === null) next.delete(key);
    else next.set(key, reason);
    return next;
  }), []);

  const stage = useMemo<AnswerStage>(() => ({
    stepAside: (row, said) => {
      pressed.current += 1;
      const line: AsideLine = { id: pressed.current, row, said, saved: false, savedMark: null };
      // One line per row: a row answered again after a refusal replaces its earlier line.
      setLines(held => [...held.filter(one => one.row.key !== row.key), line]);
      return line;
    },
    saved: line => {
      const savedMark = nextMark();
      setLines(held => held.map(one => (one.id === line.id ? { ...one, saved: true, savedMark } : one)));
    },
    refused: (line, scope, reason) => {
      setLines(held => held.filter(one => one.id !== line.id));
      setRefusal(`${line.row.key}|${scope}`, reason);
      reopenRef.current(line.row.key);
    },
    refusalFor: (rowKey, scope) => refusals.get(`${rowKey}|${scope}`) ?? null,
    clearRefusal: (rowKey, scope) => setRefusal(`${rowKey}|${scope}`, null),
  }), [refusals, setRefusal]);

  const settle = useCallback((readMark: number | null) => {
    if (readMark === null) return;
    setLines(held => {
      const left = held.filter(line => line.savedMark === null || line.savedMark > readMark);
      return left.length === held.length ? held : left;
    });
  }, []);

  const asideKeys = useMemo(() => new Set(lines.map(line => line.row.key)), [lines]);
  return { stage, lines, asideKeys, settle };
}
