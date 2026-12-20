/**
 * The near-places card's answers, per place to per pair (#2829), on groups
 * the development catalogue holds: Dzordzor's chapel paired with its site's
 * two list lines, and Tallinn's Old Town paired with three places around it.
 */

import { describe, expect, it } from 'vitest';
import {
  clustersOf, groupHead, joinsPartsOfOneWhole, pairAnswers, partnersOf, partsOfOneWhole, picksAmong, regionWords, savedWords,
  sharedRuns, shownPick, withPick,
  type GroupPair, type GroupPlace, type MergeGroup, type PlacePick,
} from './mergeGroup';

const place = (id: number, name: string, regionNames: string[] = []): GroupPlace => ({
  id, name, kinds: [], partOf: null, imageUrl: null, imageCredit: null, latitude: null, longitude: null,
  wikidataItem: null, itemClaimed: false, wikidataLabel: null, wikidataDescription: null, nearestM: null, regionNames,
});
const pair = (proposalId: number, placeA: number, placeB: number, exact = false): GroupPair => ({
  proposalId, placeA, placeB, distanceM: 21, nameSimilarity: 0.4, exact, reachM: 300, foundBy: 'words',
  matchedWords: null, sharedItem: null, statement: null, proposedAt: '2026-12-09T08:00:00Z',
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

  it('answers every other pair between a part and its whole as two places, a merge closing none of them', () => {
    // 3 a part of 1, and 2 the same place as 3: the part is written once, on the pair the pick named.
    const triangle = [pair(71, 1, 2), pair(72, 1, 3), pair(73, 2, 3)];
    const places = [place(1, 'Place 1'), place(2, 'Place 2'), place(3, 'Place 3')];
    expect(pairAnswers(places, triangle, picks([3, { kind: 'part', of: 1 }], [2, { kind: 'same', other: 3 }]))).toEqual([
      { proposalId: 71, answer: 'two' },
      { proposalId: 72, answer: 'part_of', partId: 3 },
      { proposalId: 73, answer: 'one' },
    ]);
  });
});

describe('a group a refetch made smaller (#2829)', () => {
  // Another curator answered the tower's pairs: the church and the Old Town are left, and no pair joins them.
  const left = [TALLINN[0], TALLINN[2]];
  const held = picks([TOWER, { kind: 'same', other: OLAF }], [OLD_TOWN, { kind: 'same', other: TOWER }]);

  it('joins nothing through a place that left the group', () => {
    expect(clustersOf([OLAF, OLD_TOWN], held)).toEqual(new Map([[OLAF, OLAF], [OLD_TOWN, OLD_TOWN]]));
  });

  it('drops the picks by a place that left, and those naming it', () => {
    const leftPairs = [pair(73, OLAF, OLD_TOWN)];
    expect(picksAmong(held, left, leftPairs)).toEqual(new Map());
    const kept = picks([OLD_TOWN, { kind: 'part', of: OLAF }]);
    expect(picksAmong(kept, left, leftPairs)).toEqual(kept);
  });

  it('drops a pick whose pair another curator closed, though both its places stay', () => {
    // The church's pair with the tower was answered elsewhere; the tower stays through its pair with the Old Town.
    const pick = picks([TOWER, { kind: 'same', other: OLAF }], [OLD_TOWN, { kind: 'same', other: TOWER }]);
    expect(picksAmong(pick, TALLINN, [TALLINN_PAIRS[1]])).toEqual(picks([OLD_TOWN, { kind: 'same', other: TOWER }]));
  });
});

describe('two parts of one whole (#2829)', () => {
  // The main chapel and the Baran village are two lines of the Armenian Monastic Ensembles of Iran.
  const whole = { id: 900, name: 'Armenian Monastic Ensembles of Iran', ref: null, kinds: ['World Heritage Sites'] };
  const lines = [DZORDZOR[0], { ...DZORDZOR[1], partOf: { ...whole, ref: '1262-007' } }, { ...DZORDZOR[2], partOf: { ...whole, ref: '1262-008' } }];

  it('names the places that are parts of one whole, and none where no two are', () => {
    expect(partsOfOneWhole(lines).map(one => one.id)).toEqual([MAIN, VILLAGE]);
    expect(partsOfOneWhole(DZORDZOR)).toEqual([]);
  });

  it('refuses a same place as that would join them, through the other picks, and allows one of them', () => {
    const chapelIsMain = picks([MAIN, { kind: 'same', other: CHAPEL }]);
    expect(joinsPartsOfOneWhole(lines, chapelIsMain, VILLAGE, CHAPEL)).toBe(true);
    expect(joinsPartsOfOneWhole(lines, new Map(), VILLAGE, CHAPEL)).toBe(false);
    // The main chapel's own pick gives way to its new one, so it may move.
    expect(joinsPartsOfOneWhole(lines, chapelIsMain, MAIN, CHAPEL)).toBe(false);
  });
});

describe('picks the catalogue cannot hold together (#2829)', () => {
  // The backend refuses a place both one with another and the whole of a part, read before anything is written.
  const triangle = [pair(71, 1, 2), pair(72, 1, 3), pair(73, 2, 3)];
  const places = [place(1, 'Place 1'), place(2, 'Place 2'), place(3, 'Place 3')];
  const shown = (next: ReadonlyMap<number, PlacePick>) => [1, 2, 3].map(id => shownPick(id, next));

  it('gives way to a new part: the whole is the same place as no other', () => {
    const next = withPick(picks([2, { kind: 'same', other: 1 }]), 3, { kind: 'part', of: 2 });
    expect(shown(next)).toEqual([{ kind: 'own' }, { kind: 'own' }, { kind: 'part', of: 2 }]);
    expect(pairAnswers(places, triangle, next)).toEqual([
      { proposalId: 71, answer: 'two' },
      { proposalId: 72, answer: 'two' },
      { proposalId: 73, answer: 'part_of', partId: 3 },
    ]);
  });

  it('gives way to a new same place as: the place it joins to a whole drops the part', () => {
    const next = withPick(picks([3, { kind: 'part', of: 2 }]), 2, { kind: 'same', other: 1 });
    expect(shown(next)).toEqual([{ kind: 'same', other: 2 }, { kind: 'same', other: 1 }, { kind: 'own' }]);
    expect(pairAnswers(places, triangle, next)).toEqual([
      { proposalId: 71, answer: 'one' }, { proposalId: 72, answer: 'two' }, { proposalId: 73, answer: 'two' },
    ]);
  });

  it('reads a chain of same place as: a part of its own chain undoes the chain, never becomes a merge', () => {
    const chain = withPick(picks([1, { kind: 'same', other: 2 }]), 2, { kind: 'same', other: 3 });
    const next = withPick(chain, 3, { kind: 'part', of: 1 });
    expect(shown(next)).toEqual([{ kind: 'own' }, { kind: 'own' }, { kind: 'part', of: 1 }]);
    expect(pairAnswers(places, triangle, next)).toEqual([
      { proposalId: 71, answer: 'two' },
      { proposalId: 72, answer: 'part_of', partId: 3 },
      { proposalId: 73, answer: 'two' },
    ]);
  });

  it('keeps a part whose own places are one: two records of the part may be one place', () => {
    const next = withPick(picks([3, { kind: 'part', of: 1 }]), 2, { kind: 'same', other: 3 });
    expect(shown(next)).toEqual([{ kind: 'own' }, { kind: 'same', other: 3 }, { kind: 'part', of: 1 }]);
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

  it('finds the runs of words every name holds, the longest first', () => {
    expect(sharedRuns(DZORDZOR.map(one => one.name))).toEqual(['Dzordzor']);
    expect(sharedRuns(TALLINN.map(one => one.name))).toEqual([]);
    expect(sharedRuns(["St Olaf's Church", "St Olaf's tower"])).toEqual(["St Olaf's", "Olaf's"]);
    expect(sharedRuns(['Tower of London', 'Tower Bridge (London)'])).toEqual(['Tower', 'London']);
    // Small words alone name nothing.
    expect(sharedRuns(['The Tower of London', 'The Shard'])).toEqual([]);
  });
});

/**
 * The card's head and region line (#3263), on the groups the development
 * queue held on 2026-12-20, each place with its regions narrowest first and
 * the group with the smallest region holding every place, as the reader gives them.
 */
describe("the near-places card's head and region line (#3263)", () => {
  const group = (places: GroupPlace[], spreadM: number | null, commonRegion: string | null): MergeGroup =>
    ({ places, pairs: [], spreadM, commonRegion, wholes: [] });
  const LIMES = group([
    place(1104, 'Frontiers of the Roman Empire – The Lower German Limes', [
      'Utrecht', 'Zuid-Holland', 'Gelderland', 'Rheinland-Pfalz', 'Nordrhein-Westfalen', 'Netherlands', 'Germany', 'Europe',
    ]),
    place(17384, 'Saalburg Roman Fort', ['Hessen', 'Germany', 'Europe']),
  ], null, 'Germany');
  const PORTALEGRE = ['Portalegre', 'Portugal', 'Europe'];
  const GARCA = group([place(2413, 'Fort of Garça', PORTALEGRE), place(17510, 'Nossa Senhora da Graça Fort', PORTALEGRE)], 0, 'Portalegre');
  const LONDON = ['England', 'United Kingdom', 'Europe'];
  const TOWER = group([place(5766, 'Tower of London', LONDON), place(18832, 'Tower Bridge (London)', LONDON)], 295, 'England');
  const AQUEDUCT = group([
    place(2806, 'Pontcysyllte Aqueduct and Canal', ['Wales', 'United Kingdom', 'Europe']),
    place(19927, 'Chirk Aqueduct', ['Wales', 'England', 'United Kingdom', 'Europe']),
  ], 5060, 'Wales');
  const MADRID = ['Comunidad de Madrid', 'Spain', 'Europe'];
  const PRADO = group([
    place(1218, 'Paseo del Prado and Buen Retiro, a landscape of Arts and Sciences', MADRID),
    place(20218, 'Paseo del Prado', MADRID),
    place(21796, 'Museo del Prado', MADRID),
  ], 541, 'Comunidad de Madrid');
  const TUSI = group([
    place(1729, 'Site of Tangya Tusi Domain', ['Hubei', 'China', 'Asia']),
    place(1731, 'Site of Hailongtun Tusi Fortress', ['Guizhou', 'China', 'Asia']),
    place(17805, 'Tusi Sites (China)', ['Hunan', 'China', 'Asia']),
  ], 335516, 'China');
  const FARS = ['Fars', 'Iran', 'Asia'];
  const FIRUZABAD = group([place(1489, 'Firuzabad: Ardashir Khurreh', FARS), place(18214, 'Gor', FARS)], 0, 'Fars');
  const AZARBAIJAN = ['West Azarbaijan', 'Iran', 'Asia'];
  const DZORDZOR_GROUP = group(DZORDZOR.map(one => ({ ...one, regionNames: AZARBAIJAN })), 21, 'West Azarbaijan');

  it('heads a group by the smallest region holding every place, never by a word the names only share', () => {
    expect(groupHead(LIMES)).toBe('2 places in Germany');
    expect(groupHead(AQUEDUCT)).toBe('2 places in Wales');
    expect(groupHead(PRADO)).toBe('3 places in Comunidad de Madrid');
    expect(groupHead(TUSI)).toBe('3 places in China');
  });

  it('keeps the words the names share where they name the ground, as a name in brackets or a region', () => {
    expect(groupHead(DZORDZOR_GROUP)).toBe('3 places at Dzordzor');
    // "Tower" is what the two are; "(London)" a locality one name says it stands at.
    expect(groupHead(TOWER)).toBe('2 places at London');
    // Where London is also a region holding both, they stand in it.
    expect(groupHead({ ...TOWER, places: TOWER.places.map(one => ({ ...one, regionNames: ['London', ...LONDON] })) }))
      .toBe('2 places in London');
    // A region holding every place names the ground too.
    const tallinn = group(TALLINN.map(one => ({ ...one, regionNames: ['Tallinn', 'Harjumaa', 'Estonia'] })), 320, 'Tallinn');
    expect(groupHead({ ...tallinn, places: [place(1, 'Tallinn Town Hall', ['Tallinn']), place(2, 'Tallinn Old Town', ['Tallinn'])] }))
      .toBe('2 places in Tallinn');
    expect(groupHead(tallinn)).toBe('3 places in Tallinn');
  });

  it('says two places on one point stand at one point, never within 0 m', () => {
    expect(groupHead(FIRUZABAD)).toBe('2 places at one point in Fars');
    expect(groupHead(GARCA)).toBe('2 places at one point in Portalegre');
    expect(groupHead({ ...FIRUZABAD, commonRegion: null })).toBe('2 places at one point');
  });

  it('heads a group no region holds whole by its spread', () => {
    expect(groupHead(group(TALLINN, 320, null))).toBe('3 places within 320 m');
    expect(groupHead({ ...LIMES, commonRegion: null })).toBe('2 places near each other');
  });

  it("names every place's regions, narrowest first, each once", () => {
    // Saalburg stands in Hessen, not in the Netherlands.
    expect(regionWords(LIMES.places)).toBe('Utrecht, Hessen, Zuid-Holland, Germany');
    expect(regionWords(TUSI.places)).toBe('Hubei, Guizhou, Hunan, China');
    expect(regionWords(AQUEDUCT.places)).toBe('Wales, United Kingdom, England');
    expect(regionWords(DZORDZOR_GROUP.places)).toBe('West Azarbaijan, Iran');
    expect(regionWords([place(1, 'Somewhere', ['Europe'])])).toBe('Europe');
    expect(regionWords([place(1, 'Nowhere')])).toBe('');
  });
});
