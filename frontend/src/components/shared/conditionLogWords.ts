/**
 * How the place's history reads a curator's act on its conditions: on its
 * ruins (#3135), "Ruin added: since 22 Nov 1943", "Ruin changed: from 1945
 * until 2005, was since 1945", "Ruin removed: since 1943", with "it closed
 * the gap in its standing" where the ruin did; on its spans not in worship
 * (#3254), "Span not in worship added: since 1958".
 */

import { conditionDays } from './stayWords';
import { logDayOf } from './pastPositionLogWords';

type Details = Record<string, unknown>;

const ACTS: Record<string, string> = { add: 'added', change: 'changed', remove: 'removed' };

/** The entry's words, `one` naming the period the act was on: "Ruin", "Span not in worship". */
export function formatConditionChanged(one: string, d: Details): string | null {
  const act = typeof d.act === 'string' ? ACTS[d.act] : undefined;
  if (!act) return null;
  const was = d.was as { from?: unknown; until?: unknown } | undefined;
  const parts = [
    `${one} ${act}: ${conditionDays(logDayOf(d.from), logDayOf(d.until))}`,
    ...(was ? [`was ${conditionDays(logDayOf(was.from), logDayOf(was.until))}`] : []),
    ...(d.bridged === true ? ['it closed the gap in its standing'] : []),
  ];
  const note = typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null;
  return [parts.join(', '), note].filter(Boolean).join(' — ');
}
