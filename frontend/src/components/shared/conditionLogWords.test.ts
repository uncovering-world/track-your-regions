/** How the place's history reads a curator's act on its ruins (#3135) and on its spans not in worship (#3254). */

import { describe, expect, it } from 'vitest';
import { formatConditionChanged } from './conditionLogWords';

const year = (y: number) => ({ year: y, month: null, day: null });
const ruin = (d: Record<string, unknown>) => formatConditionChanged('Ruin', d);

describe('formatConditionChanged', () => {
  it('reads an added ruin, open or ended, and one that closed a gap', () => {
    expect(ruin({ act: 'add', from: year(1943), until: null, bridged: false })).toBe('Ruin added: since 1943');
    expect(ruin({ act: 'add', from: year(1945), until: year(2005), bridged: true, note: 'Dresden' }))
      .toBe('Ruin added: from 1945 until 2005, it closed the gap in its standing — “Dresden”');
  });

  it('reads a change with the days it had before, and a removal', () => {
    expect(ruin({ act: 'change', from: year(1945), until: year(2005), was: { from: year(1945), until: null } }))
      .toBe('Ruin changed: from 1945 until 2005, was since 1945');
    expect(ruin({ act: 'remove', from: null, until: null })).toBe('Ruin removed: since a date not known');
  });

  it('reads a span not in worship by its own name: the Old Synagogue in Kraków since 1958', () => {
    expect(formatConditionChanged('Span not in worship', { act: 'add', from: year(1958), until: null }))
      .toBe('Span not in worship added: since 1958');
  });

  it('reads nothing of an act it does not know', () => {
    expect(ruin({ act: 'move' })).toBeNull();
  });
});
