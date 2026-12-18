/**
 * How the place's history reads a curator's act on its ruins (#3135): "Ruin
 * added: since 22 Nov 1943", "Ruin changed: from 1945 until 2005, was since
 * 1945", "Ruin removed: since 1943", with "it closed the gap in its
 * standing" where the ruin did.
 */

import { ruinDays } from './stayWords';
import { logDayOf } from './pastPositionLogWords';

type Details = Record<string, unknown>;

const ACTS: Record<string, string> = { add: 'added', change: 'changed', remove: 'removed' };

export function formatRuinChanged(d: Details): string | null {
  const act = typeof d.act === 'string' ? ACTS[d.act] : undefined;
  if (!act) return null;
  const was = d.was as { from?: unknown; until?: unknown } | undefined;
  const parts = [
    `Ruin ${act}: ${ruinDays(logDayOf(d.from), logDayOf(d.until))}`,
    ...(was ? [`was ${ruinDays(logDayOf(was.from), logDayOf(was.until))}`] : []),
    ...(d.bridged === true ? ['it closed the gap in its standing'] : []),
  ];
  const note = typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null;
  return [parts.join(', '), note].filter(Boolean).join(' — ');
}
