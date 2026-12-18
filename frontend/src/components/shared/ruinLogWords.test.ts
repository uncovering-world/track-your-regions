/** How the place's history reads a curator's act on its ruins (#3135). */

import { describe, expect, it } from 'vitest';
import { formatRuinChanged } from './ruinLogWords';

const year = (y: number) => ({ year: y, month: null, day: null });

describe('formatRuinChanged', () => {
  it('reads an added ruin, open or ended, and one that closed a gap', () => {
    expect(formatRuinChanged({ act: 'add', from: year(1943), until: null, bridged: false })).toBe('Ruin added: since 1943');
    expect(formatRuinChanged({ act: 'add', from: year(1945), until: year(2005), bridged: true, note: 'Dresden' }))
      .toBe('Ruin added: from 1945 until 2005, it closed the gap in its standing — “Dresden”');
  });

  it('reads a change with the days it had before, and a removal', () => {
    expect(formatRuinChanged({ act: 'change', from: year(1945), until: year(2005), was: { from: year(1945), until: null } }))
      .toBe('Ruin changed: from 1945 until 2005, was since 1945');
    expect(formatRuinChanged({ act: 'remove', from: null, until: null })).toBe('Ruin removed: since a date not known');
  });

  it('reads nothing of an act it does not know', () => {
    expect(formatRuinChanged({ act: 'move' })).toBeNull();
  });
});
