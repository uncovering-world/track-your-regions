import { describe, expect, it } from 'vitest';
import { datedYears, readCuts, type CutOptions, type PartEvidence } from './cuts.js';

/** The parts' answers weighed together with the order of their numbers (#3562, ADR-0322). */

const YEARS = [1984, 2005];
const says = (original: number, later: number): PartEvidence => ({ years: YEARS, said: { 1984: original, 2005: later } });
const silent: PartEvidence = { years: YEARS, said: { 1984: 0, 2005: 0 } };
const inOrder: CutOptions = { unnamed: false, ordered: true, whole: true };
const dated = (parts: PartEvidence[], options: Partial<CutOptions> = {}, years = YEARS) =>
  datedYears(parts, readCuts(parts, years, { ...inOrder, ...options }));

/** The same weighing by listing every way: each part in the order or out of it, some part being an original on a whole list. */
function byEveryWay(parts: number[][], outOfOrder: number, whole: boolean): number[][] {
  const decisions = parts[0].length;
  const byPart = parts.map(() => Array<number>(decisions).fill(0));
  let all = 0;
  const walk = (at: number, place: number, chosen: number[], weight: number): void => {
    if (at === parts.length) {
      if (whole && !chosen.includes(0)) return;
      all += weight;
      chosen.forEach((decision, part) => { byPart[part][decision] += weight; });
      return;
    }
    for (let next = place; next < decisions; next += 1) {
      for (let given = 0; given < decisions; given += 1) {
        const chance = outOfOrder / decisions + (given === next ? 1 - outOfOrder : 0);
        walk(at + 1, next, [...chosen, given], weight * chance * parts[at][given]);
      }
    }
  };
  walk(0, 0, [], 1);
  return byPart.map((row) => row.map((share) => share / all));
}

describe('the weighing', () => {
  it.each([true, false])('is that of every way to cut the list, one by one, the list whole: %s', (whole) => {
    const given = [[0.7, 0.2, 0.1], [0.4, 0.3, 0.3], [0.5, 0.1, 0.4], [0.1, 0.3, 0.6]];
    const years = [1980, 1990, 2000];
    // Every answer leaves each decision its floor, so the ways are listed over what the weighing makes of them.
    const floored = given.map((row) => row.map((share) => 0.99 * share + 0.01 / 3));
    const parts = given.map((row) => ({ years, said: Object.fromEntries(row.map((share, at) => [years[at], share])) }));
    const listed = byEveryWay(floored, 0.05, whole);
    readCuts(parts, years, { ...inOrder, whole, outOfOrder: 0.05 }).forEach(({ year, sure }, part) => {
      const best = Math.max(...listed[part]);
      expect(year).toBe(years[listed[part].indexOf(best)]);
      expect(sure).toBeCloseTo(best, 10);
    });
  });

  it('stays finite over a list as long as the Roman frontiers\'', () => {
    const parts = Array.from({ length: 420 }, (_one, at) => (at < 210 ? says(0.95, 0.02) : says(0.02, 0.95)));
    expect(dated(parts)).toEqual(parts.map((_one, at) => (at < 210 ? 1984 : 2005)));
    // And where the articles say the very opposite of the order, all along it.
    const against = Array.from({ length: 600 }, (_one, at) => (at < 300 ? says(0.01, 0.99) : says(0.99, 0.01)));
    expect(readCuts(against, YEARS, inOrder).filter(({ sure }) => !(sure > 0 && sure <= 1))).toEqual([]);
  });
});

describe('the years given', () => {
  it('follow a weak answer that the neighbours bear out, as on Gaudí\'s works', () => {
    expect(dated([says(0.98, 0), says(0.6, 0.2), says(0.97, 0), says(0, 0.98)])).toEqual([1984, 1984, 1984, 2005]);
    expect(dated([says(0.98, 0), says(0.6, 0.2)], { ordered: false })).toEqual([1984, null]);
  });

  it('are surer of a part said to be the inscription\'s where no other is, and only on a whole list', () => {
    const parts = [says(0.6, 0.35), says(0.01, 0.98), says(0.01, 0.98)];
    expect(dated(parts)).toEqual([1984, 2005, 2005]);
    expect(dated(parts, { whole: false })).toEqual([null, 2005, 2005]);
  });

  it('are not turned into the inscription\'s where every part is said to have come later', () => {
    expect(dated([says(0.02, 0.9)])).toEqual([null]);
    expect(dated([says(0.02, 0.97), says(0.02, 0.97), says(0.02, 0.97)])[0]).toBeNull();
    // A curator's 2005 on one of them says nothing against what is read of the other.
    expect(dated([{ years: [2005], said: null }, says(0.02, 0.97)])).toEqual([2005, null]);
  });

  it('are what the articles say of the parts left once an original has left the list', () => {
    expect(dated([says(0.01, 0.98), says(0.01, 0.98)], { whole: false })).toEqual([2005, 2005]);
    expect(dated([says(0.01, 0.98)], { whole: false })).toEqual([2005]);
  });

  it('let a part the articles speak of clearly stand out of the order, and only there', () => {
    const parts = [says(0.01, 0.99), says(0.01, 0.99), says(0.99, 0.01), says(0.01, 0.99)];
    expect(dated(parts)[3]).toBe(2005);
    expect(dated(parts)[2]).toBe(1984);
    expect(readCuts(parts, YEARS, { ...inOrder, outOfOrder: 0 })[2].year).not.toBe(readCuts(parts, YEARS, inOrder)[2].year);
  });

  it('take a silent part between two of one year, and none at an end of the list, as on Andrefana', () => {
    const [original, added] = [says(0.99, 0), says(0, 0.99)];
    expect(dated([original, silent, original, added])).toEqual([1984, 1984, 1984, 2005]);
    expect(dated([silent, silent, silent, original, silent])).toEqual([null, null, null, 1984, null]);
    expect(dated([original, silent, added])).toEqual([1984, null, 2005]);
  });

  it('are not known for a decision UNESCO\'s years do not name, as in Lima', () => {
    const other: PartEvidence = { years: YEARS, said: { 1984: 0, 2005: 0 }, other: 0.98 };
    expect(dated([says(0.98, 0), other, other], { unnamed: true })).toEqual([1984, null, null]);
    expect(readCuts([says(0.98, 0), other], YEARS, { ...inOrder, unnamed: true })[1]).toMatchObject({ year: null });
  });

  it('keep a part within the years its number or the runs leave it', () => {
    const known: PartEvidence = { years: [1984], said: null };
    expect(dated([known, says(0, 0.99)])).toEqual([1984, 2005]);
    expect(dated([says(0.9, 0.05), { years: [2005], said: { 1984: 0.99, 2005: 0 } }])).toEqual([1984, 2005]);
  });

  it('take no neighbour\'s word where two parts share one number, as on Koutammakou', () => {
    expect(dated([says(0.98, 0), silent, says(0.98, 0)], { ordered: false })).toEqual([1984, null, 1984]);
  });
});
