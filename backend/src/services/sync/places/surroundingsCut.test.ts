/**
 * ADR-0171's cut over a candidate's surroundings, with ADR-0175's tests and
 * stay and ADR-0181's neighbourhood and shares: the three references off the
 * best of a place's neighbours, the group floors, the languages and readers a
 * place needs, the types that need a guide, the stay of a held place, and the
 * note a curator reads. The real places' neighbourhoods are the review's
 * (#2297: the places of their own density within 150 km, over the subset of
 * 2026-10-19 and the readership year to 2026-09).
 */

import { describe, it, expect } from 'vitest';
import { medianOf, needsAGuide, standsByVenues, surroundingsVerdict, SURROUNDINGS_CUT, yearCut, type Surroundings } from './surroundingsCut.js';

// A schematic of a Kyoto temple's neighbours: editions 60, 55, 50, 44, 40, 36, 33, 30, 28, 26 (median 38);
// guide use 8, 7, 6, 6, 5, 5, 4, 4, 3, 3 (median 5, a quarter of it 1.25); readers median 300,000.
// The places leading each list are named as the pool names them (#2783), under the fixture's own items.
const kyoto: Surroundings = {
  groupSize: 195,
  topEditions: [60, 55, 50, 44, 40, 36, 33, 30, 28, 26],
  topGuideEditions: [8, 7, 6, 6, 5, 5, 4, 4, 3, 3],
  topReaders: [2_000_000, 1_500_000, 900_000, 600_000, 400_000, 200_000, 150_000, 120_000, 100_000, 90_000],
  tops: {
    editions: { item: 'Q9900001', name: 'Kinkaku-ji' },
    guides: { item: 'Q9900002', name: 'Kiyomizu-dera' },
    readers: { item: 'Q9900001', name: 'Kinkaku-ji' },
  },
};
/** The tops `kyoto` keeps as evidence. */
const KYOTO_TOPS = {
  editionsTop: 60, editionsTopItem: 'Q9900001', editionsTopName: 'Kinkaku-ji',
  readersTop: 2_000_000, readersTopItem: 'Q9900001', readersTopName: 'Kinkaku-ji',
  guidesTop: 8, guidesTopItem: 'Q9900002', guidesTopName: 'Kiyomizu-dera',
};
const read = 5_000;

describe('medianOf', () => {
  it('reads the middle of an odd list and the mean of the two middles of an even one, in any order', () => {
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([60, 26, 40, 30])).toBe(35);
    expect(medianOf([])).toBeNull();
  });
});

describe('surroundingsVerdict', () => {
  it('admits a place two guides use where the best are used by five, whatever its editions', () => {
    const v = surroundingsVerdict({ editions: 7, guideEditions: 2, readers: read }, kyoto);
    expect(v.in).toBe(true);
    if (v.in) {
      expect(v.reference).toEqual({ editions: 38, guide: 5, readers: 300_000 });
      expect(v.why).toEqual({ code: 'admitted-surroundings', evidence: {
        by: ['guides'], radius: 150, neighbours: 195, best: 10, editions: 7, readers: 5_000, guideEditions: 2,
        editionsReference: 38, readersReference: 300_000, guideReference: 5,
        // The lines each test was read at: the references at the register's shares.
        editionsLine: 38, readersLine: 450_000, guideLine: 1.25,
        // The best place around by each test, which the card's strip runs to.
        ...KYOTO_TOPS,
        editionsMinimum: 2, readersMinimum: 3_000,
      } });
    }
    // One guide is under a quarter of the reference (ADR-0181; ADR-0175 read half).
    expect(surroundingsVerdict({ editions: 7, guideEditions: 1, readers: read }, kyoto).in).toBe(false);
  });

  it('admits a place no guide uses when its editions reach the median of the best', () => {
    const v = surroundingsVerdict({ editions: 38, guideEditions: 0, readers: read }, kyoto);
    expect(v.in).toBe(true);
    if (v.in) expect(v.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['editions'] } });
  });

  it('names both doors when both open', () => {
    const v = surroundingsVerdict({ editions: 40, guideEditions: 2, readers: read }, kyoto);
    expect(v.in && v.why.code === 'admitted-surroundings' && v.why.evidence.by).toEqual(['editions', 'guides']);
  });

  it('admits by its readers at one and a half times the median of the best, and not at the median itself', () => {
    expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 450_000 }, kyoto).in).toBe(true);
    expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 449_999 }, kyoto).in).toBe(false);
  });

  it('refuses a place under every reference, with the numbers', () => {
    const v = surroundingsVerdict({ editions: 9, guideEditions: 0, readers: read }, kyoto);
    expect(v).toEqual({ in: false, why: { code: 'below-surroundings-cut', evidence: {
      radius: 150, neighbours: 195, best: 10, editions: 9, readers: 5_000, guideEditions: 0,
      editionsReference: 38, readersReference: 300_000, guideReference: 5,
      editionsLine: 38, readersLine: 450_000, guideLine: 1.25, ...KYOTO_TOPS,
      editionsMinimum: 2, readersMinimum: 3_000,
    } } });
  });

  it('keeps the best place around by each test as it leads the list the reference is read off, never one beyond it', () => {
    const { why: kept } = surroundingsVerdict({ editions: 9, guideEditions: 0, readers: read }, kyoto);
    // Each top is the head of its list: the strip's far end is a place within the radius.
    expect([kept.evidence.editionsTop, kept.evidence.readersTop, kept.evidence.guidesTop])
      .toEqual([kyoto.topEditions[0], kyoto.topReaders[0], kyoto.topGuideEditions[0]]);
  });

  it('keeps a top with no name where the pool read none, and none where no place around carries the figure', () => {
    const quiet: Surroundings = { ...kyoto, topGuideEditions: [], tops: { editions: { item: 'Q9900001', name: null } } };
    const { why: kept } = surroundingsVerdict({ editions: 9, guideEditions: 0, readers: read }, quiet);
    expect(kept.evidence).toMatchObject({
      editionsTop: 60, editionsTopItem: 'Q9900001', editionsTopName: null,
      // The list leads with a place the pool named no item of.
      readersTop: 2_000_000, readersTopItem: null, readersTopName: null,
      guidesTop: null, guidesTopItem: null, guidesTopName: null,
    });
  });

  it('keeps no guides top where no guide\'s use is read, so none reads as no guide around', () => {
    const { why: kept } = surroundingsVerdict({ editions: 9, guideEditions: null, readers: read }, kyoto);
    expect(kept.evidence).not.toHaveProperty('guidesTop');
    expect(kept.evidence).toMatchObject({ editionsTop: 60, readersTop: 2_000_000 });
  });

  it('refuses a place with one Wikipedia edition whatever its surroundings', () => {
    expect(surroundingsVerdict({ editions: 1, guideEditions: 4, readers: read }, kyoto)).toEqual({
      in: false, why: { code: 'under-surroundings-editions', evidence: { editions: 1, floor: 2 } },
    });
  });

  it('reads the guide test whole among five places and the editions test at a raised line under twenty-five', () => {
    // Eight neighbours of a Dakar mosque. The guide test reads at its share (floor 5): the Grande Mosquée, used by
    // three editions where the best are used by three, enters.
    const dakar: Surroundings = { groupSize: 8, topEditions: [30, 12, 10, 9, 7, 5, 4, 3], topGuideEditions: [5, 4, 3, 3, 1], topReaders: [40_000, 9_000, 4_000] };
    const v = surroundingsVerdict({ editions: 10, guideEditions: 3, readers: read }, dakar);
    expect(v.in && v.why.evidence.by).toEqual(['guides']);
    // The same place with no guide: its 10 editions reach the median of the best (8), but not the line a group of
    // eight asks, 8 × √(25/8) (ADR-0266).
    const w = surroundingsVerdict({ editions: 10, guideEditions: 0, readers: read }, dakar);
    expect(w).toMatchObject({ in: false, why: { code: 'below-surroundings-cut', evidence: { editionsReference: 8, editionsLine: 14.14 } } });
  });

  it('refuses where fewer neighbours than the smaller floor share the place\'s density', () => {
    const island: Surroundings = { groupSize: 4, topEditions: [30, 12, 10, 9], topGuideEditions: [5, 4], topReaders: [20_000] };
    expect(surroundingsVerdict({ editions: 10, guideEditions: 3, readers: read }, island)).toEqual({
      in: false, why: { code: 'too-few-neighbours', evidence: { neighbours: 4, radius: 150, floor: 5, editions: 10, readers: 5_000, editionsMinimum: 2, readersMinimum: 3_000 } },
    });
  });

  it('reads the guide reference over the places a guide uses at all, so a sparse guide is a small reference', () => {
    // Twenty-five places, three used by a guide: the reference is the median of those three.
    const sparse: Surroundings = { groupSize: 25, topEditions: [20, 18, 15, 12, 11, 10, 9, 8, 7, 6], topGuideEditions: [2, 1, 1], topReaders: [90_000, 50_000] };
    const v = surroundingsVerdict({ editions: 4, guideEditions: 1, readers: read }, sparse);
    expect(v.in).toBe(true);
    if (v.in) expect(v.reference).toEqual({ editions: 10.5, guide: 1, readers: 70_000 });
  });

  it('says so when no place around is used by any guide, and the editions test alone decides', () => {
    const unguided: Surroundings = { ...kyoto, topGuideEditions: [] };
    const v = surroundingsVerdict({ editions: 10, guideEditions: 0, readers: read }, unguided);
    expect(v.in).toBe(false);
    if (!v.in) expect(v.why.evidence.guideReference).toBeNull();
  });

  it('sets no editions reference where no place around is read in any edition, and says so', () => {
    const unread: Surroundings = { groupSize: 30, topEditions: [], topGuideEditions: [2, 1], topReaders: [] };
    const v = surroundingsVerdict({ editions: 3, guideEditions: 0, readers: read }, unread);
    expect(v.in).toBe(false);
    if (!v.in) expect(v.why.evidence.editionsReference).toBeNull();
  });

  it('reads the editions and Wikivoyage tests whole for a place it holds', () => {
    // One guide against Kyoto's five: under a quarter (1.25), and over the 1.0 a stay share on the guide test would ask.
    expect(surroundingsVerdict({ editions: 7, guideEditions: 1, readers: read }, kyoto, SURROUNDINGS_CUT, true).in).toBe(false);
  });

  it('takes its numbers from the register, the readers\' floor as a rank of the year\'s items, and is on (ADR-0175 decision 3, ADR-0181, ADR-0184)', () => {
    expect(SURROUNDINGS_CUT).toEqual({
      enabled: true, neighbours: 'all', radiusKm: 150, densityNeighbours: 20, densityRatio: 4, best: 10,
      guideShare: 0.25, editionsShare: 1, readersShare: 1.5, guideGroupFloor: 5, editionsGroupFloor: 25, readersGroupFloor: 25,
      thinGroupMinimum: 5, thinGroupExponent: 0.5,
      minLanguages: 2, minReaders: 3_000, minReadersRank: 889_568, guideForTypes: ['tunnel', 'dam', 'lock', 'bridge'], heritageForTypes: ['bridge'], stayReadersShare: 0.8, stayEditionsShare: 0.8,
      venueRadiusM: 200, venueLineM: 25, venueLineMinM: 50, venueShare: 0.5, venueGroupFloor: 25,
    });
  });
});

describe('yearCut', () => {
  it('reads the floor the pool\'s year yields in place of the count the rank yielded when derived, and the cut as it is without one (ADR-0184)', () => {
    expect(yearCut(SURROUNDINGS_CUT, 2_728)).toEqual({ ...SURROUNDINGS_CUT, minReaders: 2_728 });
    expect(yearCut(SURROUNDINGS_CUT, undefined)).toBe(SURROUNDINGS_CUT);
  });
});

// Real places, as the review read them: the ten best of the places of their own density within 150 km of each.
// Wat Maha That Wora Wihan in Ratchaburi (Q13020799), a hundred kilometres west of Bangkok:
// two Wikipedia editions, no guide, 7,724 readers a year.
const ratchaburi: Surroundings = {
  groupSize: 1_975,
  topEditions: [27, 22, 14, 13, 13, 11, 10, 10, 9, 9],
  topGuideEditions: [4, 4, 3, 2, 2, 2, 2, 2, 1, 1],
  topReaders: [76_390, 71_629, 68_602, 54_937, 42_872, 39_994, 36_586, 34_372, 33_971, 23_907],
};
// Wat Suwannaram in Bangkok Noi (Q1416391): four editions, three guides, 7,617 readers; Bangkok's best set the references.
const bangkokNoi: Surroundings = {
  groupSize: 1_254,
  topEditions: [47, 44, 42, 27, 26, 25, 24, 20, 19, 19],
  topGuideEditions: [7, 7, 6, 6, 4, 4, 4, 4, 4, 4],
  topReaders: [322_973, 276_939, 228_947, 190_354, 137_417, 99_545, 88_611, 85_162, 84_244, 82_269],
};
// Ottawa's Peace Tower (Q3533602): six editions, no guide, 23,645 readers a year, among the best of its own neighbours.
const ottawa: Surroundings = {
  groupSize: 168,
  topEditions: [33, 22, 18, 16, 14, 12, 9, 9, 8, 8],
  topGuideEditions: [4, 4, 3, 2, 2, 2, 2, 2, 2, 2],
  topReaders: [43_499, 34_633, 30_913, 23_645, 21_535, 19_771, 18_199, 17_685, 17_334, 15_801],
};
// The Skopje Clock Tower (Q1131501): ten editions, two guides, 2,862 readers a year.
const skopje: Surroundings = {
  groupSize: 805,
  topEditions: [32, 29, 28, 27, 27, 27, 24, 23, 23, 22],
  topGuideEditions: [6, 6, 5, 5, 5, 5, 5, 5, 5, 5],
  topReaders: [38_963, 35_133, 34_656, 30_476, 30_324, 26_925, 26_027, 24_951, 24_212, 22_993],
};

describe('the surroundings tier on real places (ADR-0175 decision 3, ADR-0181)', () => {
  it('refuses a temple no guide names where its neighbours of its density are read far more', () => {
    // Within 150 km of Ratchaburi, the places of its density reach Bangkok's outer districts: the best are read 41,433 times.
    const v = surroundingsVerdict({ editions: 2, guideEditions: 0, readers: 7_724 }, ratchaburi);
    expect(v.in).toBe(false);
    if (!v.in) expect(v.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { radius: 150, neighbours: 1_975, readersReference: 41_433, readers: 7_724 } });
  });

  it('measures a Bangkok temple against Bangkok\'s best: its readers are far under them, and the guides let it in', () => {
    const v = surroundingsVerdict({ editions: 4, guideEditions: 3, readers: 7_617 }, bangkokNoi);
    expect(v.in).toBe(true);
    if (v.in) {
      expect(v.reference).toEqual({ editions: 25.5, guide: 4, readers: 118_481 });
      expect(v.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['guides'] } });
    }
    // With no guide, the same temple stays out: 7,617 readers against a neighbourhood the Grand Palace leads.
    expect(surroundingsVerdict({ editions: 4, guideEditions: 0, readers: 7_617 }, bangkokNoi).in).toBe(false);
  });

  it('asks 3,000 readers a year of a new place whatever its tests, and 2,400 of a place it holds', () => {
    // The Skopje Clock Tower passes the guide test (two guides, over a quarter of a median of five) and is read 2,862 times.
    const tower = { editions: 10, guideEditions: 2, readers: 2_862 };
    expect(surroundingsVerdict(tower, skopje)).toEqual({ in: false, why: { code: 'under-surroundings-readers', evidence: { editions: 10, editionsMinimum: 2, readersMinimum: 3_000, readers: 2_862, floor: 3_000, held: false } } });
    const held = surroundingsVerdict(tower, skopje, SURROUNDINGS_CUT, true);
    expect(held.in && held.why).toMatchObject({ code: 'stays-surroundings', evidence: { by: ['guides'] } });
    expect(surroundingsVerdict({ ...tower, readers: 2_300 }, skopje, SURROUNDINGS_CUT, true)).toEqual({
      in: false, why: { code: 'under-surroundings-readers', evidence: { editions: 10, editionsMinimum: 2, readersMinimum: 2_400, readers: 2_300, floor: 2_400, held: true } },
    });
  });

  it('keeps a place it holds while its readers reach 0.8 of the readers share, and lets no new one in there', () => {
    // Ottawa's median is 20,653 readers: a new place needs 1.5 times it (30,979.5), a held one 1.2 times it (24,783.6).
    // The Peace Tower, read 23,645 times, is under both.
    const peace = { editions: 6, guideEditions: 0, readers: 23_645 };
    expect(surroundingsVerdict(peace, ottawa).in).toBe(false);
    expect(surroundingsVerdict(peace, ottawa, SURROUNDINGS_CUT, true).in).toBe(false);
    // A tower of the same neighbourhood read 26,000 times stays where it is held, and does not enter new.
    const read26 = { ...peace, readers: 26_000 };
    expect(surroundingsVerdict(read26, ottawa).in).toBe(false);
    const held = surroundingsVerdict(read26, ottawa, SURROUNDINGS_CUT, true);
    expect(held.in).toBe(true);
    if (held.in) expect(held.why).toMatchObject({ code: 'stays-surroundings', evidence: { by: ['readers'], readersShare: 1.2, editionsShare: 0.8 } });
  });

  it('keeps a place it holds while its editions reach 0.8 of the reference, as a pool that gains a class moves it (ADR-0187)', () => {
    // Wat Wang Wiwekaram at Sangkhla Buri: 5 editions, and the median of its ten best rose from 5 to 5.5
    // when Mueang Sing (9 editions) joined its neighbours at 149 km. Its readers stay under both shares.
    const sangkhla: Surroundings = {
      groupSize: 41, topEditions: [9, 8, 7, 6, 6, 5, 5, 5, 4, 4], topGuideEditions: [1], topReaders: [40_000, 20_000, 12_000, 10_217, 9_000],
    };
    const wat = { editions: 5, guideEditions: 0, readers: 4_602 };
    expect(surroundingsVerdict(wat, sangkhla).in).toBe(false);
    const held = surroundingsVerdict(wat, sangkhla, SURROUNDINGS_CUT, true);
    expect(held.in).toBe(true);
    if (held.in) expect(held.why).toMatchObject({ code: 'stays-surroundings', evidence: { by: ['editions'] } });
    // Four editions are under 0.8 of the reference too: the Chaliang temple beside Si Satchanalai falls.
    expect(surroundingsVerdict({ ...wat, editions: 4 }, sangkhla, SURROUNDINGS_CUT, true).in).toBe(false);
  });

  it('keeps the line each test was read at: a held place\'s stay lines, and the raised lines of a group under the floor (#2179, ADR-0266)', () => {
    // The Peace Tower held at Ottawa falls under its stay lines: 0.8 of the editions median, 1.2 times the readers median.
    const peace = surroundingsVerdict({ editions: 6, guideEditions: 0, readers: 23_645 }, ottawa, SURROUNDINGS_CUT, true);
    expect(peace).toMatchObject({ in: false, why: { code: 'below-surroundings-cut', evidence: { readersLine: 24_783.6 } } });
    const sparse: Surroundings = { groupSize: 10, topEditions: [9, 8], topGuideEditions: [2], topReaders: [40_000] };
    const v = surroundingsVerdict({ editions: 9, guideEditions: 2, readers: 5_000 }, sparse);
    // Ten places around: the guide line is a quarter of its median, the editions and readers lines are raised by √(25/10).
    expect(v.why.evidence).toMatchObject({ editionsLine: 13.44, readersLine: 94_868.33, guideLine: 0.5 });
  });
});

// A schematic group whose editions median is 11 and readers median 10,000, at any size: only the size moves.
const groupOf = (groupSize: number): Surroundings => ({
  groupSize,
  topEditions: [20, 18, 16, 14, 12, 10, 9, 8, 7, 6],
  topGuideEditions: [],
  topReaders: [16_000, 14_000, 12_000, 11_000, 10_500, 9_500, 9_000, 8_000, 7_000, 6_000],
});
const noGuide = { guideEditions: 0, readers: read };

describe('a group under the editions and readers tests\' floor (ADR-0266)', () => {
  it('judges a place among 25 places or more exactly as before: its line is its share of the median', () => {
    for (const size of [25, 195]) {
      expect(surroundingsVerdict({ ...noGuide, editions: 11 }, groupOf(size))).toMatchObject({
        in: true, why: { evidence: { by: ['editions'], editionsLine: 11, readersLine: 15_000 } },
      });
      expect(surroundingsVerdict({ ...noGuide, editions: 10 }, groupOf(size)).in).toBe(false);
      expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 15_000 }, groupOf(size)).in).toBe(true);
      expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 14_999 }, groupOf(size)).in).toBe(false);
    }
    // One place fewer no longer closes the tests: the line rises by 2 %, so the median itself falls short.
    expect(surroundingsVerdict({ ...noGuide, editions: 11 }, groupOf(24))).toMatchObject({
      in: false, why: { code: 'below-surroundings-cut', evidence: { neighbours: 24, editionsLine: 11.23 } },
    });
  });

  it('reads a group of ten at the median times √(25/10), and a group of five at √5 times it', () => {
    // Among 10: editions line 11 × 1.58 = 17.39, readers line 1.5 × 10,000 × 1.58 = 23,717.
    expect(surroundingsVerdict({ ...noGuide, editions: 18 }, groupOf(10))).toMatchObject({
      in: true, why: { evidence: { by: ['editions'], editionsLine: 17.39, readersLine: 23_717.08 } },
    });
    expect(surroundingsVerdict({ ...noGuide, editions: 17 }, groupOf(10)).in).toBe(false);
    expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 23_718 }, groupOf(10)).in).toBe(true);
    expect(surroundingsVerdict({ editions: 3, guideEditions: 0, readers: 23_717 }, groupOf(10)).in).toBe(false);
    // Among 5: editions line 11 × 2.24 = 24.6.
    expect(surroundingsVerdict({ ...noGuide, editions: 25 }, groupOf(5))).toMatchObject({
      in: true, why: { evidence: { by: ['editions'], editionsLine: 24.6 } },
    });
    expect(surroundingsVerdict({ ...noGuide, editions: 24 }, groupOf(5)).in).toBe(false);
  });

  it('reads no group under five, however far a place stands out in it', () => {
    expect(surroundingsVerdict({ editions: 200, guideEditions: 0, readers: 1_000_000 }, groupOf(4))).toMatchObject({
      in: false, why: { code: 'too-few-neighbours', evidence: { neighbours: 4, floor: 5 } },
    });
    expect(surroundingsVerdict({ editions: 200, guideEditions: 0, readers: 1_000_000 }, groupOf(5)).in).toBe(true);
  });

  it('keeps a place it holds at 0.8 of the raised line', () => {
    // Among 10 the editions stay line is 0.8 × 17.39 = 13.91.
    expect(surroundingsVerdict({ ...noGuide, editions: 14 }, groupOf(10), SURROUNDINGS_CUT, true)).toMatchObject({
      in: true, why: { code: 'stays-surroundings', evidence: { by: ['editions'], editionsLine: 13.91 } },
    });
    expect(surroundingsVerdict({ ...noGuide, editions: 13 }, groupOf(10), SURROUNDINGS_CUT, true).in).toBe(false);
  });

  it('lets in the Basílica of Higüey, the first sight of its town among five places, and not a shrine a little less read', () => {
    // The Basílica Catedral Nuestra Señora de la Altagracia (Q4868422) on the dev catalogue of 2026-12-17, the lists
    // schematic: five places of its density within 150 km, an editions median of 1.5 and a readers median of 9,250.
    const higuey: Surroundings = { groupSize: 5, topEditions: [10, 2, 1, 1], topGuideEditions: [], topReaders: [17_852, 648] };
    const basilica = { editions: 10, guideEditions: 0, readers: 17_852 };
    expect(surroundingsVerdict(basilica, higuey)).toMatchObject({
      in: true, reference: { editions: 1.5, readers: 9_250 },
      // 1.5 × √5 = 3.35 editions; 1.5 × 9,250 × √5 = 31,025 readers, which its 17,852 do not reach.
      why: { code: 'admitted-surroundings', evidence: { by: ['editions'], editionsLine: 3.35, readersLine: 31_025.44 } },
    });
    expect(surroundingsVerdict({ ...basilica, editions: 3 }, higuey)).toMatchObject({
      in: false, why: { code: 'below-surroundings-cut', evidence: { editionsLine: 3.35 } },
    });
  });
});

// Two places the tier holds by the guides alone, with the medians of their admission notes on the dev catalogue
// (the lists schematic): the Finse Tunnel (Q5450940), on the Bergen Line, used by the English Wikivoyage, and the
// Eschbach Dam (Q896077) in Remscheid, used by the German and English ones.
const finse: Surroundings = {
  groupSize: 1_089,
  topEditions: [36, 30, 24, 20, 17, 15, 12, 10, 9, 8],
  topGuideEditions: [5, 4, 4, 3, 3, 3, 3, 2, 2, 2],
  topReaders: [232_735, 120_000, 80_000, 50_000, 36_000, 30_235, 20_000, 15_000, 10_000, 9_000],
};
const eschbach: Surroundings = {
  groupSize: 28_467,
  topEditions: [60, 50, 40, 30, 25, 23, 22, 20, 18, 16],
  topGuideEditions: [7, 6, 5, 4, 4, 3, 3, 2, 2, 2],
  topReaders: [2_000_000, 900_000, 500_000, 300_000, 170_000, 156_714, 140_000, 120_000, 110_000, 100_000],
};
const finseTunnel = { editions: 5, readers: 5_320 };
const eschbachDam = { editions: 5, readers: 6_774 };

describe('the cut where no Wikivoyage usage is built (ADR-0175 decision 6)', () => {
  it('admits by the guides with the build in place, as the catalogue holds them', () => {
    expect(surroundingsVerdict({ ...finseTunnel, guideEditions: 1 }, finse)).toEqual({
      in: true, reference: { editions: 16, guide: 3, readers: 33_117.5 },
      why: { code: 'admitted-surroundings', evidence: {
        by: ['guides'], radius: 150, neighbours: 1_089, best: 10, editions: 5, readers: 5_320, guideEditions: 1,
        editionsReference: 16, readersReference: 33_117.5, guideReference: 3,
        editionsLine: 16, readersLine: 49_676.25, guideLine: 0.75,
        // The schematic names no place: each list's head is kept with no item.
        editionsTop: 36, editionsTopItem: null, editionsTopName: null, readersTop: 232_735, readersTopItem: null, readersTopName: null,
        guidesTop: 5, guidesTopItem: null, guidesTopName: null,
        editionsMinimum: 2, readersMinimum: 3_000,
      } },
    });
    const dam = surroundingsVerdict({ ...eschbachDam, guideEditions: 2 }, eschbach, SURROUNDINGS_CUT, true);
    expect(dam.in && dam.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['guides'], radius: 150, neighbours: 28_467, guideReference: 3.5, guideEditions: 2 } });
  });

  it('keeps a held place a guide used when last read, and one no build was ever read for, naming the test it could not read', () => {
    const tunnel = surroundingsVerdict({ ...finseTunnel, guideEditions: null, guidedAsLastRead: true }, { ...finse, topGuideEditions: [] }, SURROUNDINGS_CUT, true);
    expect(tunnel).toEqual({
      in: true, reference: { editions: 16, guide: null, readers: 33_117.5 },
      why: { code: 'kept-surroundings-unread', evidence: {
        unread: 'guides', radius: 150, neighbours: 1_089, best: 10, editions: 5, readers: 5_320, guideEditions: null,
        editionsReference: 16, readersReference: 33_117.5, guideReference: null, guidedAsLastRead: true,
        // A held place is read at its stay lines; no guide's use is read, so the guide test has none.
        editionsLine: 12.8, readersLine: 39_741, guideLine: null,
        // No guide's use is read, so no guides top is kept either.
        editionsTop: 36, editionsTopItem: null, editionsTopName: null, readersTop: 232_735, readersTopItem: null, readersTopName: null,
        editionsMinimum: 2, readersMinimum: 2_400,
      } },
    });
    const dam = surroundingsVerdict({ ...eschbachDam, guideEditions: null, guidedAsLastRead: true }, eschbach, SURROUNDINGS_CUT, true);
    expect(dam.in && dam.why).toMatchObject({ code: 'kept-surroundings-unread', evidence: { unread: 'guides' } });
    // The neighbours' guide editions the pool counted without a build are no reading either: no reference is set off them.
    expect(dam.in && dam.reference.guide).toBeNull();
    const neverRead = surroundingsVerdict({ ...eschbachDam, guideEditions: null, guidedAsLastRead: null }, eschbach, SURROUNDINGS_CUT, true);
    expect(neverRead.in && neverRead.why).toMatchObject({ code: 'kept-surroundings-unread', evidence: { unread: 'guides', guidedAsLastRead: null } });
  });

  it('lets a held place no guide used when last read fall by the tests it read, and says so', () => {
    const v = surroundingsVerdict({ ...finseTunnel, guideEditions: null, guidedAsLastRead: false }, finse, SURROUNDINGS_CUT, true);
    expect(v).toEqual({ in: false, why: { code: 'below-surroundings-cut', evidence: expect.objectContaining({ guideEditions: null, guidedAsLastRead: false }) } });
  });

  it('keeps no held place in an area too small for the guides\' test, which the build would not read either', () => {
    const small: Surroundings = { ...finse, groupSize: 4 };
    expect(surroundingsVerdict({ ...finseTunnel, guideEditions: null, guidedAsLastRead: true }, small, SURROUNDINGS_CUT, true).in).toBe(false);
  });

  it('admits no new place by a guide, and a new one by the tests it read', () => {
    // A new place two guides use where the best are used by five passes the guides' test alone with the build, and nothing without it.
    expect(surroundingsVerdict({ editions: 7, guideEditions: 2, readers: read }, kyoto).in).toBe(true);
    const v = surroundingsVerdict({ editions: 7, guideEditions: null, readers: read }, kyoto);
    expect(v).toEqual({ in: false, why: { code: 'below-surroundings-cut', evidence: expect.objectContaining({ guideEditions: null }) } });
    // A guide mark as last read lets no new place in.
    expect(surroundingsVerdict({ editions: 7, guideEditions: null, readers: read, guidedAsLastRead: true }, kyoto).in).toBe(false);
    // Its editions still admit it.
    const editions = surroundingsVerdict({ editions: 38, guideEditions: null, readers: read }, kyoto);
    expect(editions.in && editions.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['editions'] } });
  });
});

describe('the types that need a guide', () => {
  it('refuses a tunnel, a dam, a lock or a bridge no Wikivoyage edition uses, and lets one a guide uses through', () => {
    // Rostock's Warnow Tunnel: nine editions, 12,698 readers, no guide.
    expect(needsAGuide('tunnel', { guideEditions: 0 })).toEqual({ code: 'needs-a-guide', evidence: { type: 'tunnel', held: false, unread: false } });
    // The Kurobe Dam, used by the Bengali, English and Japanese Wikivoyages; the Finse Tunnel by the English one.
    expect(needsAGuide('dam', { guideEditions: 3 })).toBeNull();
    expect(needsAGuide('tunnel', { guideEditions: 1 })).toBeNull();
    expect(needsAGuide('lock', { guideEditions: 0 })).not.toBeNull();
    // The Astoria–Megler Bridge, a crossing no guide uses, is refused (#2324); an aqueduct needs none.
    expect(needsAGuide('bridge', { guideEditions: 0 })).toEqual({ code: 'needs-a-guide', evidence: { type: 'bridge', held: false, unread: false } });
    expect(needsAGuide('aqueduct', { guideEditions: 0 })).toBeNull();
  });

  it('counts a heritage designation as a guide for a bridge alone (#2324)', () => {
    // The Luding Bridge, a Major Historical and Cultural Site Protected at the National Level that no guide uses.
    expect(needsAGuide('bridge', { guideEditions: 0 }, false, SURROUNDINGS_CUT, true)).toBeNull();
    expect(needsAGuide('bridge', { guideEditions: null }, false, SURROUNDINGS_CUT, true)).toBeNull();
    // A listed dam still needs a guide: the exception is the bridge's.
    expect(needsAGuide('dam', { guideEditions: 0 }, false, SURROUNDINGS_CUT, true)).not.toBeNull();
  });

  it('reads a held one by its guide as last read where no usage is built, and lets no new one in (ADR-0175 decision 6)', () => {
    // The Finse Tunnel and the Eschbach Dam, held, a guide using each when last read: they stay.
    expect(needsAGuide('tunnel', { guideEditions: null, guidedAsLastRead: true }, true)).toBeNull();
    expect(needsAGuide('dam', { guideEditions: null, guidedAsLastRead: true }, true)).toBeNull();
    // Held and never read by a build: unknown, never no guide.
    expect(needsAGuide('dam', { guideEditions: null, guidedAsLastRead: null }, true)).toBeNull();
    // Held, and no guide used it when last read: it falls as it would have then.
    expect(needsAGuide('lock', { guideEditions: null, guidedAsLastRead: false }, true))
      .toEqual({ code: 'needs-a-guide', evidence: { type: 'lock', held: true, unread: true, guidedAsLastRead: false } });
    // New: nothing the run read says a guide uses it.
    expect(needsAGuide('tunnel', { guideEditions: null }))
      .toEqual({ code: 'needs-a-guide', evidence: { type: 'tunnel', held: false, unread: true } });
    expect(needsAGuide('bridge', { guideEditions: null })).not.toBeNull();
  });
});

// Bauman Street in Kazan (Q1593247), the city's pedestrian heart, which the run of 2026-11-03 refused: its neighbours
// of its own density as that run's note read them (805 places, editions at a median of 17.5, readers 14,357.5, guides 2),
// and Kazan's streets and squares around it as the measurement of #2311 counted their cafés, restaurants and bars.
const kazan: Surroundings = {
  groupSize: 805,
  topEditions: [30, 25, 20, 18, 18, 17, 15, 14, 12, 10],
  topGuideEditions: [4, 3, 3, 2, 2, 2, 2, 1, 1, 1],
  topReaders: [40_000, 30_000, 25_000, 20_000, 15_000, 13_715, 12_000, 11_000, 10_000, 9_000],
  venues: { groupSize: 680, topVenues: [72, 69, 68, 57, 54, 53, 52, 41, 30, 27] },
};
const bauman = { editions: 8, guideEditions: 0, readers: 16_086, venues: 69 };

describe('the venue test of a kind that reads the venues around its places (ADR-0192)', () => {
  it('lets in a walked street fame misses, by the cafés, restaurants and bars around it, and says so on the card', () => {
    // Without the venues Bauman Street is under every reference: 8 editions against 17.5, 16,086 readers against 21,536.
    expect(surroundingsVerdict({ ...bauman, venues: undefined }, kazan).in).toBe(false);
    const v = surroundingsVerdict(bauman, kazan);
    expect(v.in).toBe(true);
    if (v.in) {
      expect(v.reference).toEqual({ editions: 17.5, guide: 2, readers: 14_357.5, venues: 53.5 });
      expect(v.why).toMatchObject({ code: 'admitted-surroundings', evidence: {
        by: ['venues'], venues: 69, venueRadiusM: 200, venueNeighbours: 680, best: 10, radius: 150, venueReference: 53.5, artery: false,
      } });
    }
  });

  it('refuses a quiet street whatever its fame lacks: Majakowskiring, Pankow\'s villa street, has no café within 200 m', () => {
    // Berlin's streets and squares, as the measurement counted them: the ten liveliest at a median of 73.
    const berlin: Surroundings = { ...kazan, venues: { groupSize: 9_031, topVenues: [107, 95, 94, 76, 74, 72, 71, 70, 69, 65] } };
    const v = surroundingsVerdict({ editions: 9, guideEditions: 0, readers: 9_000, venues: 0 }, berlin);
    expect(v.in).toBe(false);
    if (!v.in) expect(v.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { venues: 0, venueRadiusM: 200, venueNeighbours: 9_031, venueReference: 73 } });
    // Bergmannstraße, 54 against half of 73, enters by them.
    expect(surroundingsVerdict({ editions: 4, guideEditions: 0, readers: 9_000, venues: 54 }, berlin).in).toBe(true);
  });

  it('reads the test only in an area of 25 places of the kind, and keeps a held place at 0.8 of the share', () => {
    expect(surroundingsVerdict(bauman, { ...kazan, venues: { groupSize: 24, topVenues: kazan.venues!.topVenues } }).in).toBe(false);
    // Half of 53.5 is 26.75 for a new street; 0.8 of that, 21.4, for one the tier holds.
    const quieter = { ...bauman, venues: 22 };
    expect(surroundingsVerdict(quieter, kazan).in).toBe(false);
    const held = surroundingsVerdict(quieter, kazan, SURROUNDINGS_CUT, true);
    expect(held.in).toBe(true);
    if (held.in) expect(held.why).toMatchObject({ code: 'stays-surroundings', evidence: { by: ['venues'], venueShare: 0.4 } });
  });

  it('reads a street along its line against the streets read so, and lets no artery in by the venues along it (ADR-0194)', () => {
    // Bauman Street read along its line: 7 venues per 100 m, against Kazan's streets read along theirs.
    const kazanAlong: Surroundings = { ...kazan, venues: { groupSize: 120, topVenues: [12, 11, 10, 9, 9, 8, 8, 7, 7, 6], along: true } };
    const walked = surroundingsVerdict({ ...bauman, venues: 7, venuesAlong: { metres: 1_200 } }, kazanAlong);
    expect(walked.in).toBe(true);
    if (walked.in) {
      expect(walked.why).toMatchObject({ code: 'admitted-surroundings', evidence: {
        by: ['venues'], venues: 7, venuesAlongMetres: 1_200, venueNeighbours: 120, best: 10, radius: 150, venueReference: 8.5,
      } });
    }
    // An artery as lively is driven through: the venue test lets it in by nothing, and says why.
    const artery = surroundingsVerdict({ ...bauman, venues: 9, venuesAlong: { metres: 2_766 }, artery: true }, kazanAlong);
    expect(artery.in).toBe(false);
    if (!artery.in) expect(artery.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { venues: 9, venuesAlongMetres: 2_766, artery: true } });
    // Read at its point, where too few lines around make a reference, an artery is still let in by nothing.
    // The doors test the line itself, half the median's 1.2298 per 100 m; only the evidence keeps it to two
    // places, so a street a hair under it stays out though it is over the 0.61 kept.
    const fine: Surroundings = { ...kazan, venues: { groupSize: 120, topVenues: [3, 3, 3, 3, 1.2298, 1.2298, 1, 1, 1, 1], along: true } };
    const hair = surroundingsVerdict({ ...bauman, venues: 0.6145, venuesAlong: { metres: 1_200 } }, fine);
    expect(hair.in).toBe(false);
    if (!hair.in) expect(hair.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { venues: 0.6145, venueLine: 0.61 } });
    const atPoint = surroundingsVerdict({ ...bauman, venues: 400, artery: true }, kazan);
    expect(atPoint.in).toBe(false);
    if (!atPoint.in) expect(atPoint.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { venues: 400, venuesAlongMetres: null, artery: true } });
  });

  it('reads no venue where the layer in place keeps none: nothing enters by them, and a place the tier holds by them keeps its place', () => {
    const unread = { ...bauman, venues: null };
    const v = surroundingsVerdict(unread, kazan);
    expect(v.in).toBe(false);
    if (!v.in) expect(v.why).toMatchObject({ code: 'below-surroundings-cut', evidence: { venues: null, venueReference: null } });
    const held = surroundingsVerdict({ ...unread, venuedAsLastRead: true }, kazan, SURROUNDINGS_CUT, true);
    expect(held.in && held.why).toMatchObject({ code: 'kept-surroundings-unread', evidence: { unread: 'venues', venues: null } });
    // A place the tier holds by another test falls by the tests the run read: the unread one keeps no place it never held it.
    expect(surroundingsVerdict({ ...unread, venuedAsLastRead: false }, kazan, SURROUNDINGS_CUT, true).in).toBe(false);
  });

  it('keeps a street it holds by the venues with the venue test\'s note, where neither the guides nor the venues are read', () => {
    // A guide used it when last read too: kept by the guides' note, it would lose the mark the next run reads it by.
    const unreadBoth = { ...bauman, guideEditions: null, guidedAsLastRead: true, venues: null, venuedAsLastRead: true };
    const held = surroundingsVerdict(unreadBoth, kazan, SURROUNDINGS_CUT, true);
    expect(held.in && standsByVenues(held.why)).toBe(true);
  });

  it('lets the venue test decide a place too few neighbours of its own density measure, by its own area', () => {
    // Three places of its density within 150 km: under every other test's floor, while 680 streets and squares stand around it.
    const thin: Surroundings = { ...kazan, groupSize: 3 };
    const v = surroundingsVerdict(bauman, thin);
    expect(v.in && v.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['venues'], radius: 150, neighbours: 3 } });
    // Without an area of its own the venue test decides nothing, and the floor refuses as before.
    expect(surroundingsVerdict(bauman, { ...thin, venues: { groupSize: 24, topVenues: kazan.venues!.topVenues } })).toEqual({
      in: false, why: { code: 'too-few-neighbours', evidence: { neighbours: 3, radius: 150, floor: 5, editions: 8, readers: 16_086, editionsMinimum: 2, readersMinimum: 3_000 } },
    });
    // A held street that stood by the venues is kept while they are unread, its density neighbours gone or not.
    const held = surroundingsVerdict({ ...bauman, venues: null, venuedAsLastRead: true }, { ...thin, venues: undefined }, SURROUNDINGS_CUT, true);
    expect(held.in && held.why).toMatchObject({ code: 'kept-surroundings-unread', evidence: { unread: 'venues' } });
  });

  it('tells from a place\'s recorded reason whether it last stood by the venue test', () => {
    const note = (v: ReturnType<typeof surroundingsVerdict>) => v.why;
    expect(standsByVenues(note(surroundingsVerdict(bauman, kazan)))).toBe(true);
    expect(standsByVenues(note(surroundingsVerdict({ ...bauman, venues: 22 }, kazan, SURROUNDINGS_CUT, true)))).toBe(true);
    expect(standsByVenues(note(surroundingsVerdict({ ...bauman, venues: null, venuedAsLastRead: true }, kazan, SURROUNDINGS_CUT, true)))).toBe(true);
    // A street in by its readers carries its venue count in the evidence, and did not stand by the venues.
    const read = surroundingsVerdict({ ...bauman, readers: 30_000, venues: 5 }, kazan);
    expect(read.in && read.why).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['readers'], venues: 5, venueRadiusM: 200 } });
    expect(standsByVenues(note(read))).toBe(false);
    // A kind's rule may read its own evidence into the cut's, which leaves the cut's code and doors as they are.
    const named = { ...note(surroundingsVerdict(bauman, kazan)), evidence: { ...note(surroundingsVerdict(bauman, kazan)).evidence, category: ['Streets in Kazan'] } };
    expect(standsByVenues(named)).toBe(true);
    expect(standsByVenues(null)).toBe(false);
  });

  it('leaves a kind that reads no venues as it was: no venue reference, no venue clause', () => {
    const v = surroundingsVerdict({ editions: 4, guideEditions: 3, readers: 7_617 }, bangkokNoi);
    expect(v.in && v.reference).toEqual({ editions: 25.5, guide: 4, readers: 118_481 });
    expect(v.in && 'venues' in v.why.evidence).toBe(false);
  });
});

