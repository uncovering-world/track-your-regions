/**
 * How the place's history reads a curator's act on its past positions
 * (#2893): "Earlier site added: 37.9369, 58.3800, until 2010", "Earlier site
 * removed: 37.9369, 58.3800, until 2010".
 */

import { DATE_SPANS, type DateSpan } from '@tyr/shared/lifetime';
import { stayWords } from './stayWords';
import type { PeriodDate } from './periodWords';

type Details = Record<string, unknown>;

const isSpan = (value: unknown): value is DateSpan => (DATE_SPANS as readonly unknown[]).includes(value);

/** One end of a stay as the log holds it, its span and circa read where the entry kept them; a ruin's too (`conditionLogWords.ts`). */
export const logDayOf = (value: unknown): PeriodDate | null => {
  const d = value as { year?: unknown; month?: unknown; day?: unknown; span?: unknown; circa?: unknown } | null | undefined;
  return d && typeof d.year === 'number'
    ? {
      year: d.year, month: typeof d.month === 'number' ? d.month : null, day: typeof d.day === 'number' ? d.day : null,
      span: isSpan(d.span) ? d.span : null, circa: d.circa === true, property: null, statement: null,
    }
    : null;
};

const noteOf = (d: Details): string | null => (typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null);

export function formatPastPositionChanged(d: Details): string | null {
  const act = d.act === 'add' ? 'added' : 'removed';
  if (d.act !== 'add' && d.act !== 'remove') return null;
  const site = typeof d.latitude === 'number' && typeof d.longitude === 'number'
    ? `: ${d.latitude.toFixed(4)}, ${d.longitude.toFixed(4)}, ${stayWords(logDayOf(d.from), logDayOf(d.until))}`
    : '';
  if (d.act === 'add' && site === '') return null;
  const words = `Earlier site ${act}${site}`;
  return [words, noteOf(d)].filter(Boolean).join(' — ');
}
