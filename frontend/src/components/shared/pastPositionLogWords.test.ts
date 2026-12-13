/**
 * How the place's history reads a curator's act on its past positions (#2893),
 * on the Arch of Neutrality's central Ashgabat site and the Temple of Taffeh's
 * Nubian one, which its source dates only to the 1960s.
 */

import { describe, it, expect } from 'vitest';
import { formatPastPositionChanged } from './pastPositionLogWords';

describe('a past position in the place\'s history (#2893)', () => {
  it('names the site added, with its days', () => {
    expect(formatPastPositionChanged({
      act: 'add', latitude: 37.9369, longitude: 58.38, from: null, until: { year: 2010, month: null, day: null },
    })).toBe('Earlier site added: 37.9369, 58.3800, until 2010');
  });

  it('names a removed site by the span its source dated it to, and the curator\'s note', () => {
    expect(formatPastPositionChanged({
      act: 'remove', latitude: 23.6, longitude: 32.9, from: null,
      until: { year: 1960, month: null, day: null, span: 'decade', circa: false }, note: 'Wrong temple',
    })).toBe('Earlier site removed: 23.6000, 32.9000, until 1960s — “Wrong temple”');
  });

  it('reads nothing of an act it does not know', () => {
    expect(formatPastPositionChanged({ act: 'moved' })).toBeNull();
  });
});
