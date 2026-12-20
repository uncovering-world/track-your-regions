/**
 * A held list's answer that says its ruin stood (#3135, ADR-0267): taken only
 * beside a no to the place's own standing, the answer the review card's "Yes,
 * its ruin stood" sends; a ruin is the place's condition, never a kind's.
 */

import { describe, expect, it } from 'vitest';
import { heldPeriodAnswerBodySchema } from './index.js';

const ANSWER = {
  recordId: 7, ofMembership: false, says: 'stood', answer: 'no', ruinStood: true, reasonCode: 'place-history',
  expected: { askedAt: '2026-12-01T00:00:00.000Z' },
};

describe('heldPeriodAnswerBodySchema with ruinStood', () => {
  it('is taken on a no to the place\'s standing', () => {
    expect(heldPeriodAnswerBodySchema.safeParse(ANSWER).success).toBe(true);
  });

  it('is refused with a yes, on a kind\'s own standing, and on any other list', () => {
    for (const other of [{ answer: 'yes' }, { ofMembership: true }, { says: 'used' }]) {
      expect(heldPeriodAnswerBodySchema.safeParse({ ...ANSWER, ...other }).success).toBe(false);
    }
  });
});

describe('heldPeriodAnswerBodySchema with inRuinsSince (ADR-0267 decision 4)', () => {
  const SINCE = { ...ANSWER, ruinStood: undefined, inRuinsSince: true };

  it('is taken on a no to the place\'s standing, the Colossus of Rhodes\'s "It stands, in ruins since 226 BC"', () => {
    expect(heldPeriodAnswerBodySchema.safeParse(SINCE).success).toBe(true);
  });

  it('is refused with a yes, on a kind\'s own standing, on any other list, and beside a ruin over a gap', () => {
    for (const other of [{ answer: 'yes' }, { ofMembership: true }, { says: 'ruined' }, { ruinStood: true }]) {
      expect(heldPeriodAnswerBodySchema.safeParse({ ...SINCE, ...other }).success).toBe(false);
    }
  });
});

describe('heldPeriodAnswerBodySchema with uses (#3133)', () => {
  // Hagia Sophia: its mosque until 1931 said yes to, its museum of 2024 no, a church from 537 until 1453 added.
  const USES = {
    recordId: 7, ofMembership: false, says: 'used', answer: 'yes', reasonCode: 'place-history',
    expected: { askedAt: '2026-12-01T00:00:00.000Z' },
    uses: { current: [], confirmed: [0], added: [{ what: 'church', from: { year: 537, month: null, day: null }, until: { year: 1453, month: 5, day: 29 } }] },
  };
  const parse = (over: Record<string, unknown>) => heldPeriodAnswerBodySchema.safeParse({ ...USES, ...over });

  it('is taken with a yes to the place\'s uses that keeps one at least', () => {
    expect(parse({}).success).toBe(true);
    // A no to every use is the no, which marks the list refused: an empty yes would leave it to be asked again.
    expect(parse({ uses: { current: [], confirmed: [], added: [] } }).success).toBe(false);
    // A no to a use the place holds is a yes that takes it off, though nothing is kept.
    expect(parse({ uses: { current: [{ use: 'mosque|ended|1453...|1931...', keep: false }], confirmed: [], added: [] } }).success).toBe(true);
    // An answer by place in the list alone is refused: it would hold against another list as long.
    expect(parse({ uses: { current: [false], confirmed: [], added: [] } }).success).toBe(false);
    // A card that does not answer the place's own uses is refused: none is dropped unseen.
    expect(parse({ uses: { confirmed: [0], added: [] } }).success).toBe(false);
    // An added use that still holds, and one whose start is not known.
    expect(parse({ uses: { current: [], confirmed: [], added: [{ what: 'mosque', from: null, until: null }] } }).success).toBe(true);
    // A span not in worship is a condition, never a use (#3254).
    expect(parse({ uses: { current: [], confirmed: [], added: [{ what: 'not-in-worship', from: null, until: null }] } }).success).toBe(false);
  });

  it('may be left out of a yes to a use list: one that names no use is answered as dates, and the server tells which', () => {
    expect(parse({ uses: undefined }).success).toBe(true);
  });

  it('is refused with a no and on any other list', () => {
    for (const other of [{ answer: 'no' }, { says: 'stood' }, { says: 'closed' }]) {
      expect([other, parse(other).success]).toEqual([other, false]);
    }
    // A no to the uses sends none, and is taken.
    expect(parse({ answer: 'no', uses: undefined }).success).toBe(true);
  });

  it('is refused beside a day or an ending of the list\'s own: a use gives its days in its own row', () => {
    for (const other of [{ until: { year: 2020, month: null, day: null } }, { from: { year: 1935, month: null, day: null } }, { ending: 'destroyed' }]) {
      expect([other, parse(other).success]).toEqual([other, false]);
    }
  });

  it('refuses an added use that is no type of a kind nor not in worship, a day ahead, a place counted below 0, or a key it does not know', () => {
    const added = (use: Record<string, unknown>) => ({ uses: { current: [], confirmed: [], added: [{ what: 'church', from: null, until: null, ...use }] } });
    for (const other of [
      added({ what: '  ' }), added({ what: 'prison' }), added({ what: 'warehouse' }), added({ what: 'Church' }),
      added({ until: { year: 2999, month: null, day: null } }),
      added({ useClass: 'Q16970' }), { uses: { current: [], confirmed: [-1], added: [] } }, { uses: { current: [], confirmed: [0.5], added: [] } },
      { uses: { current: [], confirmed: [], added: [], refused: [1] } },
    ]) {
      expect([other, parse(other).success]).toEqual([other, false]);
    }
  });
});
