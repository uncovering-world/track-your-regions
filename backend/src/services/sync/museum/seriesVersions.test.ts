/**
 * A museum that holds one version of a painting series shows the version in
 * place of the series (#1733, ADR-0225 decision 26), through the whole
 * pipeline: admission reads the series, and what the run writes names its
 * versions. The world is `pipelineFixture.ts` with the series below added to
 * it; their items are Wikidata's, and the museums are the fixture's.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { hereBy } from '../../../db/linkPeriodsWriter.js';
import { collectTier1Museums, type PipelineDeps, type PipelineResult } from './pipeline.js';
import { LOST_PAINTING, makeSparql, MUSEUM_CLASSES, PAINTING, WORKS, type FixtureWork } from './pipelineFixture.js';

vi.mock('../../dumps/readership/workReadership.js', () => ({
  readershipYear: vi.fn(async () => ({ months: ['2026-11-01'], editions: ['enwiki', 'dewiki'], fold: '' })),
  editionViews: vi.fn(async () => new Map()),
}));
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn(async () => ({ rows: [] })) } }));

const A = 'Q900301';
const B = 'Q900302';
const C = 'Q900303';
const D = 'Q900401';
const E = 'Q900402';
/** A museum the art test refuses, where the run writes works only as a recorded venue (#3236). */
const WAR_MUSEUM = 'Q900981';
/** An art museum that holds no work at the line, and that the run holds no record of. */
const ALMOST = 'Q900311';

type Statements = FixtureWork['statements'];
const at = (...venues: string[]): Statements => venues.map((venue) => ({ property: 'P195', venue }));
const once = (venue: string, until?: number): Statements => [{ property: 'P195', venue, ended: true, until }];

const series = (label: string, sitelinks: number, statements: Statements, more: Partial<FixtureWork> = {}): FixtureWork => ({
  label, sitelinks, cls: 'Q15727816', clsLabel: 'painting series', statements, ...more,
});
const version = (label: string, statements: Statements, more: Partial<FixtureWork> = {}): FixtureWork => ({
  label, sitelinks: 2, cls: PAINTING, clsLabel: 'painting', statements, ...more,
});

const DANCE = 'Q164517';
const DANCE_I = 'Q19883545';
const DANCE_II = 'Q21244925';
const SUNFLOWERS = 'Q157541';
const MUNICH = 'Q21948547';
const MELANCHOLY = 'Q17041052';
const WATSON = 'Q1787460';
const BLACK_PAINTINGS = 'Q1988253';
const MELUN = 'Q2589776';
const EMPIRE = 'Q2600695';
const CARD_PLAYERS = 'Q17277950';
const CARDS_A = 'Q17277953';
const CARDS_B = 'Q19911459';
const CARDS_ALMOST = 'Q900977';
const MAXIMILIAN = 'Q1212269';
const LITTLE_SERIES = 'Q900975';

const WORLD: Record<string, FixtureWork> = {
  // One version named by the series, the other naming it. The first was at D before.
  [DANCE]: series('Dance', 30, at(A, B), { year: 1910, parts: [DANCE_I] }),
  [DANCE_I]: version('Dance (I)', [...at(A), ...once(D, 1963)], { year: 1909, artists: ['Henri Matisse'] }),
  [DANCE_II]: version('Dance II', at(B), { year: 1910, partOf: [DANCE] }),
  // Its versions: one at C, one at a museum the series is not written at, one lost from A, and a book.
  [SUNFLOWERS]: series('Sunflowers', 40, at(A, C), { parts: [MUNICH, 'Q21948567', 'Q11770758', 'Q900970'] }),
  [MUNICH]: version('Sunflowers (Munich version)', at(C)),
  Q21948567: version('Sunflowers (London version)', at(D)),
  Q11770758: version('Vase with Five Sunflowers', at(A), { classes: [{ qid: PAINTING, label: 'painting' }, { qid: LOST_PAINTING, label: 'lost painting' }] }),
  Q900970: version('A Book of Sunflowers', at(A), { cls: 'Q571', clsLabel: 'book' }),
  // Two versions at E, and one that has left D.
  [MELANCHOLY]: series('Melancholy', 25, at(D, E), { parts: ['Q18889829', 'Q18890480', 'Q18890479'] }),
  Q18889829: version('Evening. Melancholy', at(E)),
  Q18890480: version('Melancholy', at(E)),
  Q18890479: version('Melancholy of 1893', once(D)),
  // Below the line, admitted by its readers.
  [WATSON]: series('Watson and the Shark', 15, at(B, C), { parts: ['Q19851208', 'Q19851209'] }),
  Q19851208: version('Watson in B', at(B)),
  Q19851209: version('Watson in C', at(C)),
  // In one museum alone, and one object split between two.
  [BLACK_PAINTINGS]: series('Black Paintings', 27, at(A), { parts: ['Q900971'] }),
  Q900971: version('Saturn', at(A)),
  [MELUN]: series('Melun Diptych', 24, at(A, B), {
    parts: ['Q900972'], classes: [{ qid: 'Q15727816', label: 'painting series' }, { qid: 'Q475476', label: 'diptych' }],
  }),
  Q900972: version('Right panel', at(A)),
  // At a museum the run admits and at one it only holds a record of, with a version famous enough to be in the pool.
  [EMPIRE]: series('The Empire of Lights', 26, at(A, WAR_MUSEUM), { parts: ['Q900973', 'Q900974'] }),
  Q900973: version('The Empire of Lights, 1954', at(WAR_MUSEUM)),
  Q900974: version('The Empire of Lights, 1953', at(A), { sitelinks: 12, broadRoot: PAINTING }),
  // Placed nowhere itself: a version at A, one at B by its own word, one at a museum the run only holds a record of,
  // one at a museum nothing else admits, one nowhere. The first was at C before.
  [CARD_PLAYERS]: series('The Card Players', 35, [], { parts: [CARDS_A, CARDS_B, 'Q28126478', 'Q46276042', CARDS_ALMOST] }),
  [CARDS_A]: version('The Card Players in A', [...at(A), ...once(C, 1953)]),
  [CARDS_B]: version('The Card Players in B', at(B)),
  Q28126478: version('The Card Players at war', at(WAR_MUSEUM)),
  [CARDS_ALMOST]: version('The Card Players at Almost Gallery', at(ALMOST)),
  Q46276042: version('The Card Players in private hands', []),
  // Placed nowhere, and so is its version.
  [MAXIMILIAN]: series('The Execution of Emperor Maximilian', 24, [], { parts: ['Q26756023'] }),
  Q26756023: version('The Execution', []),
  // Placed nowhere, and below the line.
  [LITTLE_SERIES]: series('A Little Series', 12, [], { parts: ['Q900976'] }),
  Q900976: version('A little version', at(A)),
};

beforeAll(() => { Object.assign(WORKS, WORLD); });
beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); });

const run = (deps: Partial<PipelineDeps> = {}) => collectTier1Museums({
  sparql: makeSparql(), previousPlacements: {}, museumClasses: MUSEUM_CLASSES, recorded: new Set([WAR_MUSEUM]), ...deps,
});
const contentsOf = (out: PipelineResult, venue: string) =>
  [...out.items, ...out.unwritten].find((item) => item.qid === venue)?.artworks ?? [];
/** The works of this file's world at a venue. */
const shownAt = (out: PipelineResult, venue: string) =>
  contentsOf(out, venue).map((work) => work.externalId).filter((qid) => WORLD[qid]).sort();

describe('a painting series held at several museums', () => {
  it('is shown at each by the version that hangs there, with its own name, year and makers', async () => {
    const out = await run();

    expect(contentsOf(out, A).find((work) => work.externalId === DANCE_I)).toMatchObject({
      name: 'Dance (I)', treasureType: 'painting', artists: ['Henri Matisse'], made: { year: 1909 }, versionOf: [DANCE],
    });
    expect(contentsOf(out, B).find((work) => work.externalId === DANCE_II)).toMatchObject({ name: 'Dance II', made: { year: 1910 } });
    expect(shownAt(out, A)).not.toContain(DANCE);
    expect(shownAt(out, B)).toEqual(['Q19851208', CARDS_B, DANCE_II, MELUN].sort());
    expect(out.replaced).toEqual(expect.arrayContaining([DANCE]));
  });

  it('stays at a museum that holds no version, and a version elsewhere is not added', async () => {
    const out = await run();

    expect(shownAt(out, A)).toContain(SUNFLOWERS);
    expect(shownAt(out, C)).toContain(MUNICH);
    expect(shownAt(out, C)).not.toContain(SUNFLOWERS);
    // The London version hangs at D, where the series is not written; the lost one and the book stand for nothing.
    expect(shownAt(out, D)).toEqual([MELANCHOLY]);
    expect(out.replaced).not.toContain(SUNFLOWERS);
  });

  it('gives a museum every version it holds, and none that has left it', async () => {
    const out = await run();

    expect(shownAt(out, E)).toEqual(['Q18889829', 'Q18890480']);
    // The version that left D is not listed there as gone, beside the series, and neither is another series'.
    expect(shownAt(out, D)).toEqual([MELANCHOLY]);
  });

  it('is as famous in its versions as it is itself, and Iconic where its readers made it so', async () => {
    const out = await run({ openDoor: async () => ({ opened: new Map([[WATSON, { views: 90000, burst: false }]]), bar: 50000, exit: 40000 }) });

    expect(contentsOf(out, A).find((work) => work.externalId === DANCE_I)?.sitelinksCount).toBe(30);
    expect(contentsOf(out, C).find((work) => work.externalId === 'Q19851209')).toMatchObject({ sitelinksCount: 15, readIconic: true });
    expect(contentsOf(out, C).find((work) => work.externalId === MUNICH)?.readIconic).toBeUndefined();
  });

  it('still admits its museums, which are admitted for the series', async () => {
    const out = await run();

    expect(out.items.find((item) => item.qid === C)?.admittedFor).toEqual({ qid: SUNFLOWERS, label: 'Sunflowers' });
    expect(shownAt(out, C)).not.toContain(SUNFLOWERS);
  });

  it('is replaced at a museum the run holds a record of and does not write, and by a version the pool holds, once', async () => {
    const out = await run();

    expect(out.items.map((item) => item.qid)).not.toContain(WAR_MUSEUM);
    expect(shownAt(out, WAR_MUSEUM)).toEqual(['Q28126478', 'Q900973']);
    expect(contentsOf(out, A).filter((work) => work.externalId === 'Q900974')).toMatchObject([{ sitelinksCount: 26, versionOf: [EMPIRE] }]);
    expect(shownAt(out, A)).not.toContain(EMPIRE);
  });

  it('is no loss to the run, and a second run moves nothing', async () => {
    const before = { [DANCE]: [A, B], [SUNFLOWERS]: [A, C] };
    const first = await run({ previousPlacements: before });

    expect(first.diff).toEqual({ moved: [], gained: [], lost: [], dropped: [] });
    // Seen, for the floor at the venues the run does not write.
    expect(first.placedToday).toEqual(expect.arrayContaining([DANCE, DANCE_I]));

    const left: Record<string, string[]> = {};
    for (const item of first.items) {
      // As the next run reads them: a work linked as gone from a museum is not placed there.
      for (const { externalId, linkPeriods } of item.artworks) {
        if (hereBy(linkPeriods)) left[externalId] = [...left[externalId] ?? [], item.qid];
      }
    }
    const second = await run({ previousPlacements: left });
    expect(second.diff).toEqual({ moved: [], gained: [], lost: [], dropped: [] });
    expect(second.items.map((item) => [item.qid, item.artworks])).toEqual(first.items.map((item) => [item.qid, item.artworks]));
  });
});

describe('a famous painting series that stands nowhere itself', () => {
  it('brings each version to the museum that holds it, as famous as the series', async () => {
    const out = await run();

    expect(contentsOf(out, A).find((work) => work.externalId === CARDS_A)).toMatchObject({ name: 'The Card Players in A', sitelinksCount: 35 });
    expect(shownAt(out, B)).toContain(CARDS_B);
    expect(shownAt(out, WAR_MUSEUM)).toContain('Q28126478');
    // Nothing of the series was on show there, so the version meets the gate as any new work (ADR-0340 decision 3).
    expect(contentsOf(out, A).find((work) => work.externalId === CARDS_A)?.versionOf).toBeUndefined();
    expect(out.replaced).not.toContain(CARD_PLAYERS);
  });

  it('is no question to a curator, unless its versions stand nowhere either', async () => {
    const out = await run();
    const asked = out.unplacedWorks?.map((work) => work.item);

    expect(asked).toContain(MAXIMILIAN);
    expect(asked).not.toContain(CARD_PLAYERS);
  });

  it('admits no museum, and one below the line brings nothing', async () => {
    const out = await run();

    // The version there would be over the line by the fame of its series.
    expect([...out.items, ...out.unwritten].map((item) => item.qid)).not.toContain(ALMOST);
    expect(shownAt(out, A)).not.toContain('Q900976');
  });

  it('lists a version at a museum it left, as any other work', async () => {
    const out = await run();

    expect(contentsOf(out, C).find((work) => work.externalId === CARDS_A)).toMatchObject({ linkPeriods: [{ ended: true, until: { year: 1953 } }] });
  });
});

describe('what is no series of versions', () => {
  it('is untouched: a series in one museum, a diptych split between two, a print in three', async () => {
    const out = await run();

    expect(shownAt(out, A)).toEqual(expect.arrayContaining([BLACK_PAINTINGS, MELUN]));
    expect(shownAt(out, A)).not.toContain('Q900971');
    expect(shownAt(out, A)).not.toContain('Q900972');
    for (const venue of [D, E, 'Q900403']) expect(contentsOf(out, venue).map((work) => work.externalId)).toContain('Q900250');
  });

  it('costs no question where no series is held at two museums or stands nowhere', async () => {
    const world = { ...WORKS };
    for (const qid of Object.keys(WORLD)) delete WORKS[qid];
    try {
      const sparql = makeSparql();
      await run({ sparql });
      expect(sparql.mock.calls.filter(([query]) => query.includes('VALUES ?series'))).toEqual([]);
    } finally {
      Object.assign(WORKS, world);
    }
  });
});
