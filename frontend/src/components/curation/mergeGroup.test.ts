/**
 * The near-places card's answers, per place to per pair (#2829), on groups
 * the development catalogue holds: Dzordzor's chapel paired with its site's
 * two list lines, and Tallinn's Old Town paired with three places around it.
 */

import { describe, expect, it } from 'vitest';
import {
  clustersOf, commonWords, groupHead, pairAnswers, partnersOf, prefilled, savedWords, shownPick, withPick,
  type GroupPair, type GroupPlace, type MergeGroup, type PlacePick,
} from './mergeGroup';

const place = (id: number, name: string): GroupPlace => ({
  id, name, kinds: [], partOf: null, imageUrl: null, imageCredit: null, latitude: null, longitude: null,
  wikidataItem: null, itemClaimed: false, wikidataLabel: null, wikidataDescription: null, nearestM: null,
});
const pair = (proposalId: number, placeA: number, placeB: number, exact = false): GroupPair => ({
  proposalId, placeA, placeB, distanceM: 21, nameSimilarity: 0.4, exact, reachM: 300, foundBy: 'words',
  matchedWords: null, sharedItem: null, proposedAt: '2026-12-09T08:00:00Z',
});
/** Every pair the same answer: what all apart and all one place write. */
const everyPair = (pairs: readonly GroupPair[], answer: 'one' | 'two') => pairs.map(one => ({ proposalId: one.proposalId, answer }));
const picks = (...entries: Array<[number, PlacePick]>) => new Map(entries);

const CHAPEL = 13954;
const MAIN = 41532;
const VILLAGE = 41533;
const DZORDZOR = [place(CHAPEL, 'Dzordzor Chapel'), place(MAIN, 'The main chapel (Dzordzor)'), place(VILLAGE, 'The Baran village (Dzordzor)')];
const DZORDZOR_PAIRS = [pair(61, CHAPEL, MAIN), pair(62, CHAPEL, VILLAGE)];

// A chain: the church with its tower, the tower with the Old Town; the church and the Old Town have no pair.
const [OLAF, TOWER, OLD_TOWN] = [101, 102, 103];
const TALLINN = [place(OLAF, "St Olaf's Church"), place(TOWER, "St Olaf's tower"), place(OLD_TOWN, 'Historic Centre (Old Town) of Tallinn')];
const TALLINN_PAIRS = [pair(71, OLAF, TOWER), pair(72, TOWER, OLD_TOWN)];

describe('per place to per pair (#2829)', () => {
  it('writes each pair two places where every place is its own', () => {
    expect(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, picks())).toEqual([
      { proposalId: 61, answer: 'two' }, { proposalId: 62, answer: 'two' },
    ]);
    expect(everyPair(DZORDZOR_PAIRS, 'two')).toEqual(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, picks()));
  });

  it('writes each pair one place where all are one', () => {
    expect(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, picks([MAIN, { kind: 'same', other: CHAPEL }], [VILLAGE, { kind: 'same', other: CHAPEL }])))
      .toEqual(everyPair(DZORDZOR_PAIRS, 'one'));
  });

  it('makes the chapel and its main line one place and keeps the village apart', () => {
    expect(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, picks([MAIN, { kind: 'same', other: CHAPEL }]))).toEqual([
      { proposalId: 61, answer: 'one' }, { proposalId: 62, answer: 'two' },
    ]);
  });

  it('reads the same place as through a chain, both ways', () => {
    // The church is the same place as the tower, and the Old Town the same place as the tower: all three are one.
    const chain = picks([OLAF, { kind: 'same', other: TOWER }], [OLD_TOWN, { kind: 'same', other: TOWER }]);
    expect(new Set(clustersOf(TALLINN.map(one => one.id), chain).values())).toEqual(new Set([OLAF]));
    expect(pairAnswers(TALLINN, TALLINN_PAIRS, chain)).toEqual(everyPair(TALLINN_PAIRS, 'one'));
  });

  it('writes a part on the pair the pick named, with the part named, and two places elsewhere', () => {
    const village = picks([VILLAGE, { kind: 'part', of: CHAPEL }]);
    expect(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, village)).toEqual([
      { proposalId: 61, answer: 'two' }, { proposalId: 62, answer: 'part_of', partId: VILLAGE },
    ]);
    // The tower is the church's, and the Old Town is the same place as the tower: the Old Town and
    // the tower are one place, and that place is a part of the church, written once.
    const tallinn = picks([TOWER, { kind: 'part', of: OLAF }], [OLD_TOWN, { kind: 'same', other: TOWER }]);
    expect(pairAnswers(TALLINN, TALLINN_PAIRS, tallinn)).toEqual([
      { proposalId: 71, answer: 'part_of', partId: TOWER }, { proposalId: 72, answer: 'one' },
    ]);
  });

  it('offers a place only the places it has a pair with', () => {
    expect(partnersOf(CHAPEL, DZORDZOR_PAIRS)).toEqual([MAIN, VILLAGE]);
    expect(partnersOf(VILLAGE, DZORDZOR_PAIRS)).toEqual([CHAPEL]);
    expect(partnersOf(OLAF, TALLINN_PAIRS)).toEqual([TOWER]);
  });

  it('shows the same place as on both places, and undoes it from either', () => {
    const main = picks([MAIN, { kind: 'same', other: CHAPEL }]);
    expect(shownPick(CHAPEL, main)).toEqual({ kind: 'same', other: MAIN });
    expect(shownPick(VILLAGE, main)).toEqual({ kind: 'own' });
    const undone = withPick(main, CHAPEL, { kind: 'own' });
    expect(pairAnswers(DZORDZOR, DZORDZOR_PAIRS, undone)).toEqual(everyPair(DZORDZOR_PAIRS, 'two'));
    // A part of the other undoes the other's same place as this one.
    expect(shownPick(MAIN, withPick(main, CHAPEL, { kind: 'part', of: MAIN }))).toEqual({ kind: 'own' });
  });

  it('opens the menus on the exact pairs and those Jev is very sure of', () => {
    expect(prefilled([pair(61, CHAPEL, MAIN, true), pair(62, CHAPEL, VILLAGE)], id => id === 62)).toEqual(picks(
      [MAIN, { kind: 'same', other: CHAPEL }], [VILLAGE, { kind: 'same', other: CHAPEL }],
    ));
  });
});

describe("the card's words", () => {
  it('names what a save records', () => {
    expect(savedWords(DZORDZOR, picks())).toBe('3 places, each its own');
    expect(savedWords(DZORDZOR, picks([MAIN, { kind: 'same', other: CHAPEL }])))
      .toBe('Dzordzor Chapel and The main chapel (Dzordzor) are one place');
    expect(savedWords(DZORDZOR, picks([MAIN, { kind: 'same', other: CHAPEL }], [VILLAGE, { kind: 'same', other: CHAPEL }])))
      .toBe('the 3 places are one place');
    expect(savedWords(DZORDZOR, picks([VILLAGE, { kind: 'part', of: CHAPEL }])))
      .toBe('The Baran village (Dzordzor) a part of Dzordzor Chapel');
    const many = Array.from({ length: 6 }, (_, i) => place(200 + i, `Place ${i}`));
    expect(savedWords(many, picks([201, { kind: 'same', other: 200 }], [203, { kind: 'same', other: 202 }])))
      .toBe('4 places made 2, 2 apart');
    expect(savedWords(many, picks([201, { kind: 'part', of: 200 }], [202, { kind: 'part', of: 200 }])))
      .toBe('2 places made parts, 3 apart');
  });

  it('heads the card with the words every name holds, else the spread', () => {
    expect(commonWords(DZORDZOR.map(one => one.name))).toBe('Dzordzor');
    expect(commonWords(TALLINN.map(one => one.name))).toBeNull();
    expect(commonWords(["St Olaf's Church", "St Olaf's tower"])).toBe("St Olaf's");
    // Small words alone name nothing.
    expect(commonWords(['The Tower of London', 'The Shard'])).toBeNull();
    const group = (places: GroupPlace[], spreadM: number | null): MergeGroup => ({ places, pairs: [], spreadM });
    expect(groupHead(group(DZORDZOR, 21))).toBe('3 places at Dzordzor');
    expect(groupHead(group(TALLINN, 320))).toBe('3 places within 320 m');
  });
});
