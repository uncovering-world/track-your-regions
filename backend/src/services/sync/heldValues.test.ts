import { describe, expect, it } from 'vitest';
import type { MadeDate } from '@tyr/shared/lifetime';
import { heldOrPicked, keptValues, type RecordValues, type StatedValues } from './heldValues.js';

/**
 * The one rule for a fact an item states several times (ADR-0341): each fact of
 * the registry kept while the item states it, and given up once it does not.
 */

const file = (name: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const year = (value: number, more: Partial<MadeDate> = {}): MadeDate => ({ year: value, month: null, day: null, span: null, circa: false, ...more });
const CREDIT = { author: 'Whoever took the held one' };

const [ABOUT, RANGE] = [year(1877, { circa: true }), year(1877, { until: year(1881) })];

/** Each fact of a record: the pick, the value held, and what a reader names beside the pick. */
const FACTS: Array<[string, RecordValues, RecordValues, StatedValues, RecordValues]> = [
  // Réunion de famille by Bazille (Q325981): two photographs of the painting.
  ['picture', { imageUrl: file('A') }, { imageUrl: file('B'), imageCredit: CREDIT }, { imageUrl: [file('A'), file('B')] }, { imageUrl: file('B'), imageCredit: CREDIT }],
  // The Mauritshuis: its Dutch and its English address.
  ['website', { website: 'https://www.mauritshuis.nl' }, { website: 'https://www.mauritshuis.nl/en/' },
    { website: ['https://www.mauritshuis.nl', 'https://www.mauritshuis.nl/en/'] }, { website: 'https://www.mauritshuis.nl/en/' }],
  // Le Suicidé by Manet (Q3227448): 1877 to 1881, and about 1877.
  ['made date', { made: ABOUT }, { made: RANGE }, { made: [ABOUT, RANGE] }, { made: RANGE }],
];

describe('a value an item states several times', () => {
  it.each(FACTS)("of a record's %s is the one held while the item states it, and the pick once it does not", (_fact, picked, held, stated, kept) => {
    expect(keptValues(picked, stated, held)).toEqual(kept);
    const pickAlone = Object.fromEntries(Object.entries(stated).map(([fact, values]) => [fact, values.slice(0, 1)]));
    expect(keptValues(picked, pickAlone, held)).toEqual({});
    // A reader that names none, and a record that holds none.
    expect(keptValues(picked, undefined, held)).toEqual({});
    expect(keptValues(picked, stated, {})).toEqual({});
  });

  it('leaves the pick, and what the run read with it, where it is the value held', () => {
    expect(keptValues({ imageUrl: file('A') }, { imageUrl: [file('A'), file('B')] }, { imageUrl: file('A'), imageCredit: CREDIT })).toEqual({});
  });

  it('decides each fact apart, and brings no credit to a picture accepted without one', () => {
    const picked = { imageUrl: file('A'), website: 'https://a.example/' };
    const stated = { imageUrl: [file('A'), file('B')], website: ['https://a.example/'] };
    expect(keptValues(picked, stated, { imageUrl: file('B'), website: 'https://gone.example/' })).toEqual({ imageUrl: file('B'), imageCredit: null });
  });

  it('compares a made date whole, its precision and its last date with it', () => {
    const stated = [year(1503), year(1500, { span: 'century' }), year(1503, { until: year(1506) })];
    expect(heldOrPicked('made', stated[0], stated, year(1503, { until: year(1506) }))).toEqual(stated[2]);
    expect(heldOrPicked('made', stated[0], stated, year(1500))).toBe(stated[0]);
  });

  it("answers the item's own statement of a portrait and an address, not the one held", () => {
    const portraits = [{ imageUrl: file('A'), statement: 'Q1$a' }, { imageUrl: file('B'), statement: 'Q1$b' }];
    expect(heldOrPicked('portrait', portraits[0], portraits, { imageUrl: file('B') })).toBe(portraits[1]);
    expect(heldOrPicked('portrait', portraits[0], portraits, { imageUrl: file('C') })).toBe(portraits[0]);
    const lines = [{ text: 'Londres 247', textEn: null }, { text: 'Allende 1', textEn: '1 Allende Street' }];
    expect(heldOrPicked('address', lines[0], lines, { text: 'Allende 1' })).toBe(lines[1]);
    expect(heldOrPicked('address', lines[0], lines, { text: 'Allende 2' })).toBe(lines[0]);
  });
});
