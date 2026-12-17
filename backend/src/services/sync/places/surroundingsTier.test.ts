/**
 * The surroundings tier over a kind (ADR-0171, #2178): the cut first over the
 * kind's share of the pass's surroundings pool, the kind's rule over the survivors
 * read by id, a landmark of the surroundings tier with the cut's note; nothing
 * where the run read the live service and no pool could be read.
 */

import { why, type AdmissionCode } from '@tyr/shared/admission';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const gatherModule = vi.hoisted(() => ({ gatherPlaces: vi.fn(), shareOf: vi.fn() }));
vi.mock('./gather.js', () => gatherModule);
const standingModule = vi.hoisted(() => ({ subsetStandingFacts: vi.fn() }));
vi.mock('../subset/standing.js', () => standingModule);

import { mergeSurroundings, withNearby, surroundingsGroupKey, surroundingsGroups, surroundingsLandmark, surroundingsReader, type SurroundingsKind } from './surroundingsTier.js';
import { SURROUNDINGS_CUT } from './surroundingsCut.js';
import type { SurroundingsPool } from './surroundingsPool.js';
import type { PoolEntity } from '../publicArt/queries.js';

const TOWER = 'Q12518';
const CHURCH = 'Q16970';
const entity = (qid: string, label: string, sitelinks: number): PoolEntity => ({
  qid, label, description: null, lat: 44.49, lon: 11.35, onEarth: true, imageUrl: null, itemPictures: [],
  sitelinks, articleUrl: null, website: null,
});
const kind = { name: 'towers', trees: vi.fn(), poolClasses: vi.fn(), readsContainers: false };
const BELL = 'Q200334';
const trees = { tower: new Set([TOWER, BELL]), types: { 'bell-tower': new Set([BELL]) } };
const surroundings: SurroundingsKind<typeof trees> = {
  kind: kind as never,
  classesOf: (t) => t.tower,
  // The rule's own type: a bell tower before a plain tower, as towerType files them; a tower of no type is a 'tower'.
  typeOf: (classes, t) => (classes.some((c) => t.types['bell-tower'].has(c)) ? 'bell-tower' : 'tower'),
  verdict: (e, share) => ((share.facts.get(e.qid)?.classes ?? []).includes(TOWER)
    ? { pass: true, type: 'tower' } : { pass: false, why: why('not-this-kind', { label: 'mast' }) }),
  logPrefix: '[test]',
};
const run = { sparql: vi.fn(), phase: vi.fn(), step: vi.fn() };
const sparql = vi.fn();
const gathered = { shares: new Map([[kind, { trees }]]), pooled: 0 };
const around = {
  groupSize: 30, topEditions: [40, 30, 28, 26, 25, 22, 20, 18, 16, 15], topGuideEditions: [3, 2, 2, 1, 1],
  topReaders: [60_000, 40_000, 30_000, 20_000, 15_000, 12_000, 10_000, 9_000, 8_500, 8_200],
};
// The pass's pool: four towers and a church; the church is another kind's candidate and sets the references with the rest.
const row = (qid: string, cls: string, editions: number, guideEditions: number, readers = 5_000) => ({
  qid, editions, guideEditions, readers, classes: [cls], lat: 44.49, lon: 11.35,
});
const pool: SurroundingsPool = {
  rows: new Map([
    ['Q1', row('Q1', TOWER, 40, 3, 60_000)], ['Q2', row('Q2', TOWER, 9, 1, 8_000)], ['Q3', row('Q3', TOWER, 7, 0)],
    ['Q4', row('Q4', TOWER, 12, 2, 6_000)], ['Q5', row('Q5', CHURCH, 30, 2, 40_000)],
  ]),
  around: new Map([['all', new Map([['Q1', around], ['Q2', around], ['Q3', around], ['Q4', around], ['Q5', around]])]]),
  seconds: 1,
};
const ON = { ...SURROUNDINGS_CUT, enabled: true };

describe('the surroundings tier over a kind', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // The survivors asked by id: Q2 is a tower, Q4 is typed a mast there.
    gatherModule.gatherPlaces.mockResolvedValue('gathered-by-id');
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q2', entity('Q2', 'Asinelli Tower', 9)], ['Q4', entity('Q4', 'A mast', 12)]]),
        facts: new Map([['Q2', { classes: [TOWER] }], ['Q4', { classes: ['Q5622819'] }]]) }
      : gathered.shares.get(k as never)));
  });

  it('admits by the cut over the kind\'s rows, then by the kind\'s rule over the survivors read by id, and marks the tier', async () => {
    const reader = surroundingsReader(surroundings, ON);
    expect([...reader.classes(gathered as never)]).toEqual([TOWER, BELL]);
    const { items, filtered, skipped } = await reader.arrivals(run, sparql, gathered as never, new Set(['Q1']), pool, new Set());
    expect(skipped).toBeUndefined();
    // The world tier's row was never a candidate; the church is not of this kind; Q3 (7 editions, no guide) is under the cut.
    const [, requests] = gatherModule.gatherPlaces.mock.calls[0];
    expect([...requests[0].admitted]).toEqual(['Q2', 'Q4']);
    expect(requests[0].kind.poolClasses()).toEqual({ broad: [], narrow: [] });
    expect(items.map((i) => [i.qid, i.tier, i.type])).toEqual([['Q2', 'surroundings', 'tower']]);
    expect(items[0].admissionWhy).toMatchObject({ code: 'admitted-surroundings', evidence: { by: ['guides'], radius: 150, neighbours: 30 } });
    expect(filtered).toEqual([{ externalId: 'Q4', name: 'A mast', why: why('not-this-kind', { label: 'mast' }) }]);
  });

  it('asks the survivors by id with no candidate of the kind\'s editions, but with what they attach to the facts (#2037)', async () => {
    const attach = vi.fn();
    const withEditions = { ...kind, editions: { enter: vi.fn(async () => [entity('Q9', 'A group of casts', 30)]), attach } };
    const byIdShare = gatherModule.shareOf.getMockImplementation()!;
    gatherModule.shareOf.mockImplementation((g: unknown, k: unknown) => (k === withEditions ? { trees } : byIdShare(g, k)));
    await surroundingsReader({ ...surroundings, kind: withEditions as never }, ON)
      .arrivals(run, sparql, gathered as never, new Set(['Q1']), pool, new Set());
    const [, requests] = gatherModule.gatherPlaces.mock.calls[0];
    expect(await requests[0].kind.editions.enter(run)).toEqual([]);
    expect(requests[0].kind.editions.attach).toBe(attach);
  });

  it('measures against the readers\' floor the pool\'s year yields, not the count the rank yielded when derived (ADR-0184)', async () => {
    // A year so read that its floor is 10,000: the Asinelli's 8,000 readers and the mast's 6,000 are under it.
    const { items } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), { ...pool, minReaders: 10_000 }, new Set());
    expect(items).toEqual([]);
    expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
  });

  it('reads nothing where the run read the live service and no pool could be read, and says why', async () => {
    const result = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(), null, new Set());
    expect(result.items).toEqual([]);
    expect(result.skipped).toMatch(/local subset alone/);
    expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
  });

  it('reads nothing where no year of readers could be read, and says why, so its rows keep their standing', async () => {
    const unread: SurroundingsPool = { rows: new Map(), around: new Map(), seconds: 0, unread: 'No year of readers is read' };
    const result = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(), unread, new Set(['Q3']));
    expect(result).toEqual({ items: [], filtered: [], skipped: 'No year of readers is read' });
    expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
  });

  it('refuses a tunnel the cut admits where no guide uses it, and admits one a guide uses (ADR-0175)', async () => {
    // Rostock's Warnow Tunnel (Q646091) clears the cut by its nine editions, and no Wikivoyage edition uses it;
    // the Finse Tunnel (Q5450940) is used by the English Wikivoyage.
    const tunnels: SurroundingsKind<typeof trees> = { ...surroundings, verdict: () => ({ pass: true, type: 'tunnel' }) };
    const bored: SurroundingsPool = {
      rows: new Map([['Q646091', row('Q646091', TOWER, 9, 0, 12_698)], ['Q5450940', row('Q5450940', TOWER, 5, 1, 5_320)]]),
      around: new Map([['all', new Map([
        ['Q646091', { groupSize: 1_013, topEditions: [12, 12, 11, 11, 9, 9, 9, 7, 7, 6], topGuideEditions: [5, 4, 3, 3, 2, 2, 2, 2, 2, 2],
          topReaders: [20_583, 16_442, 16_301, 14_016, 13_699, 13_665, 13_452, 12_956, 12_698, 11_627] }],
        ['Q5450940', { groupSize: 97, topEditions: [36, 20, 12, 10, 7, 7, 6, 6, 6, 6], topGuideEditions: [3, 2, 2, 1, 1, 1, 1, 1, 1, 1],
          topReaders: [232_735, 41_825, 18_831, 9_521, 7_587, 5_320, 5_293, 3_966, 3_015, 2_758] }],
      ])]]),
      seconds: 0,
    };
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q646091', entity('Q646091', 'Warnow Tunnel', 9)], ['Q5450940', entity('Q5450940', 'Finse Tunnel', 5)]]),
        facts: new Map() }
      : gathered.shares.get(k as never)));
    const { items, filtered } = await surroundingsReader(tunnels, ON).arrivals(run, sparql, gathered as never, new Set(), bored, new Set());
    expect(items.map((i) => [i.qid, i.type])).toEqual([['Q5450940', 'tunnel']]);
    expect(filtered).toEqual([{ externalId: 'Q646091', name: 'Warnow Tunnel', why: { code: 'needs-a-guide', evidence: { type: 'tunnel', held: false, unread: false } } }]);
  });

  it('refuses a bridge no guide uses unless a heritage designation holds, read of those bridges alone (#2324)', async () => {
    // The Luding Bridge (Q1873911), a protected historic site, and the Astoria–Megler Bridge (Q706082), a crossing:
    // neither is used by a Wikivoyage edition; the Pont des Amours (Q3397523) is.
    const bridges: SurroundingsKind<typeof trees> = { ...surroundings, verdict: () => ({ pass: true, type: 'bridge' }) };
    const around = { groupSize: 500, topEditions: [9, 9, 8, 8, 7, 7, 6, 6, 5, 5], topGuideEditions: [2, 2, 1, 1, 1, 1, 1, 1, 1, 1],
      topReaders: [20_000, 19_000, 18_000, 17_000, 16_000, 15_000, 14_000, 13_000, 12_000, 11_000] };
    const crossings: SurroundingsPool = {
      rows: new Map([['Q1873911', row('Q1873911', TOWER, 13, 0, 23_238)], ['Q706082', row('Q706082', TOWER, 10, 0, 56_301)], ['Q3397523', row('Q3397523', TOWER, 5, 2, 9_000)]]),
      around: new Map([['all', new Map([['Q1873911', around], ['Q706082', around], ['Q3397523', around]])]]),
      seconds: 0,
    };
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q1873911', entity('Q1873911', 'Luding Bridge', 13)], ['Q706082', entity('Q706082', 'Astoria–Megler Bridge', 10)], ['Q3397523', entity('Q3397523', 'Pont des Amours', 5)]]),
        facts: new Map() }
      : gathered.shares.get(k as never)));
    standingModule.subsetStandingFacts.mockResolvedValue(new Map([['Q1873911', { heritage: true }], ['Q706082', { heritage: false }]]));
    const { items, filtered } = await surroundingsReader(bridges, ON).arrivals(run, sparql, gathered as never, new Set(), crossings, new Set());
    expect(items.map((i) => i.qid).sort()).toEqual(['Q1873911', 'Q3397523']);
    expect(filtered).toEqual([{ externalId: 'Q706082', name: 'Astoria–Megler Bridge', why: { code: 'needs-a-guide', evidence: { type: 'bridge', held: false, unread: false } } }]);
    // Asked of the two no guide uses, never of the one a guide does.
    expect(standingModule.subsetStandingFacts).toHaveBeenCalledWith(['Q1873911', 'Q706082']);
  });

  describe('where no Wikivoyage usage is built (ADR-0175 decision 6)', () => {
    // The Finse Tunnel (Q5450940) and the Eschbach Dam (Q896077), held by the guides alone, with the medians of their
    // admission notes on the dev catalogue (the lists schematic); Rostock's Warnow Tunnel (Q646091), never admitted,
    // clears the editions test. Without the build the pool counts no guide, the neighbours' as the candidates'.
    const FINSE = 'Q5450940';
    const ESCHBACH = 'Q896077';
    const WARNOW = 'Q646091';
    const finseAround = { groupSize: 1_089, topEditions: [36, 30, 24, 20, 17, 15, 12, 10, 9, 8], topGuideEditions: [],
      topReaders: [232_735, 120_000, 80_000, 50_000, 36_000, 30_235, 20_000, 15_000, 10_000, 9_000] };
    const eschbachAround = { groupSize: 28_467, topEditions: [60, 50, 40, 30, 25, 23, 22, 20, 18, 16], topGuideEditions: [],
      topReaders: [2_000_000, 900_000, 500_000, 300_000, 170_000, 156_714, 140_000, 120_000, 110_000, 100_000] };
    const warnowAround = { groupSize: 1_013, topEditions: [12, 12, 11, 11, 9, 9, 9, 7, 7, 6], topGuideEditions: [],
      topReaders: [20_583, 16_442, 16_301, 14_016, 13_699, 13_665, 13_452, 12_956, 12_698, 11_627] };
    const unbuilt: SurroundingsPool = {
      rows: new Map([
        [FINSE, row(FINSE, TOWER, 5, 0, 5_320)], [ESCHBACH, row(ESCHBACH, TOWER, 5, 0, 6_774)], [WARNOW, row(WARNOW, TOWER, 9, 0, 12_698)],
      ]),
      around: new Map([['all', new Map([[FINSE, finseAround], [ESCHBACH, eschbachAround], [WARNOW, warnowAround]])]]),
      seconds: 0,
      unreadGuides: 'No Wikivoyage usage is built',
    };
    // What the Bridges source last read of them: a guide used both held places.
    const memory = { bars: null, readers: new Map(), guided: new Map([[FINSE, true], [ESCHBACH, true], [WARNOW, true]]) };
    const typed: SurroundingsKind<typeof trees> = { ...surroundings, verdict: (e) => ({ pass: true, type: e.qid === ESCHBACH ? 'dam' : 'tunnel' }) };
    beforeEach(() => {
      gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
        ? { trees, pool: new Map([[FINSE, entity(FINSE, 'Finse Tunnel', 5)], [ESCHBACH, entity(ESCHBACH, 'Eschbach Dam', 5)], [WARNOW, entity(WARNOW, 'Warnow Tunnel', 9)]]),
          facts: new Map() }
        : gathered.shares.get(k as never)));
    });

    it('keeps the tunnel and the dam it holds by their guides as last read, and says in its line that it read them from memory', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const { items, filtered } = await surroundingsReader(typed, ON)
        .arrivals(run, sparql, gathered as never, new Set(), unbuilt, new Set([FINSE, ESCHBACH]), memory);
      expect(items.map((i) => [i.qid, i.type])).toEqual([[FINSE, 'tunnel'], [ESCHBACH, 'dam']]);
      expect(items[0].admissionWhy).toMatchObject({ code: 'kept-surroundings-unread', evidence: { unread: 'guides', radius: 150, neighbours: 1_089, guidedAsLastRead: true } });
      // The Warnow Tunnel enters by its editions, and is no sight while nothing the run read says a guide uses it.
      expect(filtered).toEqual([{ externalId: WARNOW, name: 'Warnow Tunnel', why: { code: 'needs-a-guide', evidence: { type: 'tunnel', held: false, unread: true } } }]);
      expect(log.mock.calls.map(([line]) => String(line)).some((line) => line.includes('no Wikivoyage usage is built, so the guides of the places it holds are as last read'))).toBe(true);
      log.mockRestore();
    });

    it('admits no new place by a guide: the Finse Tunnel, not held, is no candidate the cut passes', async () => {
      const { items, filtered } = await surroundingsReader(typed, ON)
        .arrivals(run, sparql, gathered as never, new Set([WARNOW]), unbuilt, new Set(), memory);
      expect(items).toEqual([]);
      expect(filtered).toEqual([]);
      expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
    });

    it('lets a held tunnel no guide used when last read fall with the cut\'s reason', async () => {
      const { items, filtered } = await surroundingsReader(typed, ON).arrivals(run, sparql, gathered as never, new Set([WARNOW]), unbuilt,
        new Set([FINSE]), { ...memory, guided: new Map([[FINSE, false]]) });
      expect(items).toEqual([]);
      expect(filtered).toEqual([{ externalId: FINSE, name: 'Finse Tunnel', why: { code: 'below-surroundings-cut', evidence: expect.objectContaining({ guidedAsLastRead: false }) } }]);
    });

    it('reads the build, not the memory, where the build is in place', async () => {
      // The same places with their guides read: the Warnow Tunnel, guided in memory, is refused by what the build reads.
      const built: SurroundingsPool = {
        rows: new Map([[FINSE, row(FINSE, TOWER, 5, 1, 5_320)], [WARNOW, row(WARNOW, TOWER, 9, 0, 12_698)]]),
        around: new Map([['all', new Map([
          [FINSE, { ...finseAround, topGuideEditions: [5, 4, 4, 3, 3, 3, 3, 2, 2, 2] }],
          [WARNOW, { ...warnowAround, topGuideEditions: [5, 4, 3, 3, 2, 2, 2, 2, 2, 2] }],
        ])]]),
        seconds: 0,
      };
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const { items, filtered } = await surroundingsReader(typed, ON).arrivals(run, sparql, gathered as never, new Set(), built, new Set([FINSE]), memory);
      expect(items.map((i) => [i.qid, i.admissionWhy?.code, i.admissionWhy?.evidence.by])).toEqual([[FINSE, 'admitted-surroundings', ['guides']]]);
      expect(filtered).toEqual([{ externalId: WARNOW, name: 'Warnow Tunnel', why: { code: 'needs-a-guide', evidence: { type: 'tunnel', held: false, unread: false } } }]);
      expect(log.mock.calls.map(([line]) => String(line)).some((line) => line.includes('as last read'))).toBe(false);
      log.mockRestore();
    });
  });

  describe('a kind that reads the venues around its places (ADR-0192)', () => {
    const lively = { ...surroundings, venues: true };
    // Q3, seven editions and no guide, is under every reference; the ten liveliest towers around it have 46.5 venues at the median.
    const area = { groupSize: 30, topVenues: [70, 60, 55, 50, 48, 45, 40, 38, 35, 30] };
    type Read = { unread: string } | { counts: Map<string, number>; around: Map<string, unknown>; along?: Map<string, { metres: number; venues: number; artery: boolean }>; arteries?: Set<string> };
    const withVenues = (venues: Read): SurroundingsPool => ({
      ...pool, venues: 'unread' in venues ? venues : { along: new Map(), arteries: new Set(), ...venues } as SurroundingsPool['venues'],
    });
    beforeEach(() => {
      gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
        ? { trees, pool: new Map([['Q3', entity('Q3', 'Torre degli Azzoguidi', 7)]]), facts: new Map([['Q3', { classes: [TOWER] }]]) }
        : gathered.shares.get(k as never)));
    });

    it('has the pool count venues around its own classes alone, and a kind that reads none has none counted', () => {
      expect([...surroundingsReader(lively, ON).venueClasses(gathered as never)]).toEqual([TOWER, BELL]);
      expect([...surroundingsReader(surroundings, ON).venueClasses(gathered as never)]).toEqual([]);
    });

    it('reads along its line only a place of a type the kind names, and nothing for a kind that names none (ADR-0194)', () => {
      const lined = surroundingsReader({ ...lively, venueLineTypes: ['bell-tower'] }, ON).venueLine(gathered as never);
      expect(lined([BELL])).toBe(true);
      expect(lined([TOWER])).toBe(false);
      expect(surroundingsReader(lively, ON).venueLine(gathered as never)([BELL])).toBe(false);
    });

    it('admits a place by the venues around it, with the count and the reference on the card', async () => {
      const read = withVenues({ counts: new Map([['Q3', 40]]), around: new Map([['Q3', area]]) });
      const { items } = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), read, new Set());
      expect(items.map((i) => i.qid)).toEqual(['Q3']);
      expect(items[0].admissionWhy).toMatchObject({
        code: 'admitted-surroundings',
        evidence: { by: ['venues'], venues: 40, venueRadiusM: 200, venueNeighbours: 30, best: 10, radius: 150, venueReference: 46.5 },
      });
      // The same pool read for a kind that reads no venues leaves Q3 under the cut.
      const { items: none } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1', 'Q2', 'Q4']), read, new Set());
      expect(none).toEqual([]);
    });

    it('reads a street along its line, in venues per 100 m against the streets read so (ADR-0194)', async () => {
      // Bergmannstraße's shape: 1,308 m of line, 59 venues along it; the area is the streets read along their lines.
      const alongArea = { groupSize: 30, topVenues: [9, 8, 7, 6, 5, 5, 4, 4, 4, 3], along: true };
      const read = withVenues({
        counts: new Map([['Q3', 4.5]]), around: new Map([['Q3', alongArea]]),
        along: new Map([['Q3', { metres: 1308, venues: 59, artery: false }]]),
      });
      const { items } = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), read, new Set());
      expect(items.map((i) => i.qid)).toEqual(['Q3']);
      expect(items[0].admissionWhy).toMatchObject({
        code: 'admitted-surroundings',
        evidence: { by: ['venues'], venues: 4.5, venuesAlongMetres: 1_308, venueNeighbours: 30, best: 10, radius: 150, venueReference: 5 },
      });
    });

    it('never admits by its venues a place the source refused that has no surroundings read, as it admits no newcomer so (#2650)', async () => {
      const read = withVenues({ counts: new Map([['Q3', 40]]), around: new Map([['Q3', area]]) });
      const unplaced: SurroundingsPool = { ...read, around: new Map() };
      const memory = { bars: null, readers: new Map(), guided: new Map(), refused: { world: new Set<string>(), surroundings: new Set(['Q3']) } };
      const { items, filtered } = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), unplaced, new Set(), memory);
      expect(items).toEqual([]);
      // Neither admitted nor refused by the cut: the sweep says why of it.
      expect(filtered.map((f) => f.externalId)).not.toContain('Q3');
    });

    it('lets no artery in by the venues along it, however lively', async () => {
      const alongArea = { groupSize: 30, topVenues: [9, 8, 7, 6, 5, 5, 4, 4, 4, 3], along: true };
      const read = withVenues({
        counts: new Map([['Q3', 9]]), around: new Map([['Q3', alongArea]]),
        along: new Map([['Q3', { metres: 2766, venues: 249, artery: true }]]), arteries: new Set(['Q3']),
      });
      const { items } = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1', 'Q2', 'Q4']), read, new Set());
      expect(items).toEqual([]);
    });

    it('admits nothing by them where the layer keeps none, and says why in its line', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const unread = withVenues({ unread: 'The OpenStreetMap layer in place was cut before it kept the cafés' });
      const { items } = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1', 'Q2', 'Q4']), unread, new Set());
      expect(items).toEqual([]);
      expect(log.mock.calls.flat().join('\n')).toContain('; The OpenStreetMap layer in place was cut before it kept the cafés');
      log.mockRestore();
    });

    it('keeps a place it holds by the venues while they are unread, and lets one it holds by another test fall', async () => {
      const unread = withVenues({ unread: 'The OpenStreetMap layer in place was cut before it kept the cafés' });
      const memory = { bars: null, readers: new Map(), guided: new Map(), venued: new Set(['Q3']) };
      const kept = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1', 'Q2', 'Q4']), unread, new Set(['Q3']), memory);
      expect(kept.items.map((i) => [i.qid, i.admissionWhy?.code === 'kept-surroundings-unread' && i.admissionWhy.evidence.unread === 'venues'])).toEqual([['Q3', true]]);
      const fell = await surroundingsReader(lively, ON).arrivals(run, sparql, gathered as never, new Set(['Q1', 'Q2', 'Q4']), unread, new Set(['Q3']),
        { ...memory, venued: new Set() });
      expect(fell.items).toEqual([]);
      expect(fell.filtered.map((f) => f.externalId)).toEqual(['Q3']);
    });
  });

  it('reads nothing while the switch is off, and says why', async () => {
    const result = await surroundingsReader(surroundings, { ...ON, enabled: false }).arrivals(run, sparql, gathered as never, new Set(), pool, new Set());
    expect(result.items).toEqual([]);
    expect(result.skipped).toMatch(/switched off/);
    expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
  });

  it('names the neighbourhoods the cut reads: the whole pool, the kind, or one group per type the rule files', () => {
    expect(surroundingsGroups(surroundings, trees, ON)).toEqual([{ key: 'all', classes: null }]);
    expect(surroundingsGroups(surroundings, trees, { ...ON, neighbours: 'kind' })).toEqual([{ key: 'towers', classes: trees.tower }]);
    // Each class goes to the type the rule files a place of it under: the plain tower class to 'tower', the bell tower to 'bell-tower'.
    expect(surroundingsGroups(surroundings, trees, { ...ON, neighbours: 'type' })).toEqual([
      { key: 'towers:tower', classes: new Set([TOWER]) }, { key: 'towers:bell-tower', classes: new Set([BELL]) },
    ]);
    // A place of both classes is the rule's: a bell tower, never two groups.
    expect(surroundingsGroupKey(surroundings, trees, [TOWER, BELL], { ...ON, neighbours: 'type' })).toBe('towers:bell-tower');
    // A tower of no named type is measured among the plain towers, as the rule files it.
    expect(surroundingsGroupKey(surroundings, trees, [TOWER], { ...ON, neighbours: 'type' })).toBe('towers:tower');
    expect(surroundingsGroupKey(surroundings, trees, [TOWER], { ...ON, neighbours: 'kind' })).toBe('towers');
  });

  it('refuses a row it admitted before that no longer clears the cut, with the cut\'s reason', async () => {
    // Q3 (7 editions, no guide) was a surroundings-tier row; it is asked about by id for its label and refused by the cut.
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q2', entity('Q2', 'Asinelli Tower', 9)], ['Q3', entity('Q3', 'Torre Prendiparte', 7)], ['Q4', entity('Q4', 'A mast', 12)]]),
        facts: new Map([['Q2', { classes: [TOWER] }], ['Q4', { classes: ['Q5622819'] }]]) }
      : gathered.shares.get(k as never)));
    const { items, filtered } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), pool, new Set(['Q3']));
    const [, requests] = gatherModule.gatherPlaces.mock.calls[0];
    expect([...requests[0].admitted].sort()).toEqual(['Q2', 'Q3', 'Q4']);
    expect(items.map((i) => i.qid)).toEqual(['Q2']);
    expect(filtered.find((f) => f.externalId === 'Q3')).toEqual({
      externalId: 'Q3', name: 'Torre Prendiparte', why: { code: 'below-surroundings-cut', evidence: expect.objectContaining({ radius: 150 }) },
    });
  });

  it('refuses a row it held that has no surroundings any more with the cut\'s reason, not the sweep\'s', async () => {
    // Q6, a held surroundings-tier tower, now has one Wikipedia edition: the pool holds it, no surroundings were read for it.
    const thinned: SurroundingsPool = {
      ...pool,
      rows: new Map([...pool.rows, ['Q6', row('Q6', TOWER, 1, 0)]]),
    };
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q2', entity('Q2', 'Asinelli Tower', 9)], ['Q4', entity('Q4', 'A mast', 12)], ['Q6', entity('Q6', 'Torre Scappi', 1)]]),
        facts: new Map([['Q2', { classes: [TOWER] }], ['Q4', { classes: ['Q5622819'] }]]) }
      : gathered.shares.get(k as never)));
    const { filtered } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), thinned, new Set(['Q6']));
    expect(filtered.find((f) => f.externalId === 'Q6')).toEqual({
      externalId: 'Q6', name: 'Torre Scappi', why: { code: 'under-surroundings-editions', evidence: { editions: 1, floor: 2 } },
    });
  });

  it('names a row the source holds refused in this tier with the cut\'s reason, as a refusal that stands (#2650)', async () => {
    // Q3 (7 editions) and Q6 (1 edition, no surroundings read) were refused before; neither is held, both are named again.
    const thinned: SurroundingsPool = { ...pool, rows: new Map([...pool.rows, ['Q6', row('Q6', TOWER, 1, 0)]]) };
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q2', entity('Q2', 'Asinelli Tower', 9)], ['Q3', entity('Q3', 'Torre Prendiparte', 7)],
        ['Q4', entity('Q4', 'A mast', 12)], ['Q6', entity('Q6', 'Torre Scappi', 1)]]),
        facts: new Map([['Q2', { classes: [TOWER] }], ['Q4', { classes: ['Q5622819'] }]]) }
      : gathered.shares.get(k as never)));
    const memory = { bars: null, readers: new Map(), guided: new Map(), refused: { world: new Set<string>(), surroundings: new Set(['Q3', 'Q6']) } };
    const { filtered } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), thinned, new Set(), memory);
    expect(filtered.find((f) => f.externalId === 'Q3')).toEqual({
      externalId: 'Q3', name: 'Torre Prendiparte', why: { code: 'below-surroundings-cut', evidence: expect.objectContaining({ radius: 150 }) }, standing: true,
    });
    expect(filtered.find((f) => f.externalId === 'Q6')).toEqual({
      externalId: 'Q6', name: 'Torre Scappi', why: { code: 'under-surroundings-editions', evidence: { editions: 1, floor: 2 } }, standing: true,
    });
    // What it refuses of the survivors is news, as before: the mast was never held.
    expect(filtered.find((f) => f.externalId === 'Q4')?.standing).toBeUndefined();
  });

  it('measures what the kind names beside its classes, and hands its rule which survivors those are (#2171)', async () => {
    // Q9, Mount Rushmore as the pool holds it: typed a mountain, named by the kind's entrance.
    const MOUNTAIN = 'Q8502';
    const named: SurroundingsPool = {
      ...pool,
      rows: new Map([...pool.rows, ['Q9', row('Q9', MOUNTAIN, 20, 2, 30_000)]]),
      around: new Map([['all', new Map([...pool.around.get('all')!, ['Q9', around]])]]),
    };
    gatherModule.shareOf.mockImplementation((g: unknown, k: { name?: string }) => (g === 'gathered-by-id'
      ? { trees, pool: new Map([['Q2', entity('Q2', 'Asinelli Tower', 9)], ['Q9', entity('Q9', 'Mount Rushmore', 20)]]),
        facts: new Map([['Q2', { classes: [TOWER] }], ['Q9', { classes: [MOUNTAIN] }]]) }
      : gathered.shares.get(k as never)));
    const context = vi.fn(async (_survivors: readonly PoolEntity[], _share: unknown, _sparql: unknown, filed: ReadonlySet<string>) => filed);
    const byEntrance: SurroundingsKind<typeof trees, ReadonlySet<string>> = {
      ...surroundings,
      named: () => new Set(['Q9']),
      context,
      verdict: (e, _share, filed) => (filed.has(e.qid)
        ? { pass: true, type: 'tower', why: why('named-by-category', { category: ['Monuments and memorials in Utah'] }) }
        : { pass: true, type: 'tower' }),
    };
    const reader = surroundingsReader(byEntrance, ON);
    expect([...reader.named(gathered as never)]).toEqual(['Q9']);
    const { items } = await reader.arrivals(run, sparql, gathered as never, new Set(['Q1']), named, new Set());
    const [, requests] = gatherModule.gatherPlaces.mock.calls[0];
    expect([...requests[0].admitted].sort()).toEqual(['Q2', 'Q4', 'Q9']);
    expect([...context.mock.calls[0][3]]).toEqual(['Q9']);
    // The rule's evidence beside the cut's, under the cut's code.
    expect(items.find((i) => i.qid === 'Q9')?.admissionWhy).toMatchObject({
      code: 'admitted-surroundings', evidence: { category: ['Monuments and memorials in Utah'] },
    });
    // Without the entrance, a mountain is no candidate of the kind.
    gatherModule.gatherPlaces.mockClear();
    await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), named, new Set());
    expect([...gatherModule.gatherPlaces.mock.calls[0][1][0].admitted].sort()).toEqual(['Q2', 'Q4']);
  });

  it('puts what the kind names beside its classes in the kind\'s group, and in the type of a place of none of its classes', () => {
    const byEntrance = { ...surroundings, named: () => new Set(['Q9']) };
    const items = new Set(['Q9']);
    expect(surroundingsGroups(byEntrance, trees, { ...ON, neighbours: 'kind' }, items))
      .toEqual([{ key: 'towers', classes: trees.tower, items }]);
    expect(surroundingsGroups(byEntrance, trees, { ...ON, neighbours: 'type' }, items)).toEqual([
      { key: 'towers:tower', classes: new Set([TOWER]), items }, { key: 'towers:bell-tower', classes: new Set([BELL]) },
    ]);
  });

  it('says how the cut refused a place, for a world refusal to keep beside its own (#2179)', async () => {
    const { nearby } = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), pool, new Set());
    // Q3, the tower the cut leaves out: its figures, the median of the best around it, and the line each test was read at.
    expect(nearby?.('Q3')).toMatchObject({ code: 'below-surroundings-cut', evidence: {
      editions: 7, guideEditions: 0, editionsReference: 23.5, editionsLine: 23.5, guideLine: 0.5,
    } });
    // Q2, which the cut lets in, keeps nothing: a world refusal of it stands for another rule's.
    expect(nearby?.('Q2')).toBeNull();
    // The church is another kind's, and an item outside the pool was read by nothing.
    expect(nearby?.('Q5')).toBeNull();
    expect(nearby?.('Q404')).toBeNull();
    // A tower under the cut's languages was never measured: the floor it is under is its verdict.
    const under = { ...pool, rows: new Map([...pool.rows, ['Q6', row('Q6', TOWER, 1, 0)]]) };
    const read = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), under, new Set());
    expect(read.nearby?.('Q6')).toEqual(why('under-surroundings-editions', { editions: 1, floor: ON.minLanguages }));
    // One over the floors but never measured had no neighbours counted: it is not "too few", it is unread.
    const unmeasured = { ...pool, rows: new Map([...pool.rows, ['Q7', row('Q7', TOWER, 50, 0, 60_000)]]) };
    const over = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(['Q1']), unmeasured, new Set());
    expect(over.nearby?.('Q7')).toBeNull();
  });

  it('asks nothing by id when no candidate clears the cut', async () => {
    const thin: SurroundingsPool = { ...pool, around: new Map([['all', new Map()]]) };
    const result = await surroundingsReader(surroundings, ON).arrivals(run, sparql, gathered as never, new Set(), thin, new Set());
    expect(result).toEqual({ items: [], filtered: [], nearby: expect.any(Function) });
    expect(gatherModule.gatherPlaces).not.toHaveBeenCalled();
  });
});

describe('the cut over a kind before its rule, as a dry run of a class change reads it (#3095)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    gatherModule.gatherPlaces.mockResolvedValue('gathered-by-id');
    gatherModule.shareOf.mockImplementation((g: unknown, k: unknown) => (g === 'gathered-by-id'
      ? { trees, pool: new Map(), facts: new Map() } : gathered.shares.get(k as never)));
  });
  const standingsOf = (read: ReadonlyMap<string, { standing: string; why: { code: string } }>) =>
    [...read].map(([qid, { standing, why: { code } }]) => [qid, standing, code]);

  it('leaves each row of the kind\'s classes in or out as the run takes its survivors, the world tier\'s rows and other kinds\' aside', async () => {
    const reader = surroundingsReader(surroundings, ON);
    // The Asinelli (Q2) and the mast (Q4) clear the guide line; Q3, with 7 editions and no guide, is under every line.
    expect(standingsOf(reader.standings(gathered as never, new Set(['Q1']), pool, new Set()))).toEqual([
      ['Q2', 'in', 'admitted-surroundings'], ['Q3', 'out', 'below-surroundings-cut'], ['Q4', 'in', 'admitted-surroundings'],
    ]);
    // The run's survivors are the same rows: asked by id, they are the ones the cut let in.
    await reader.arrivals(run, sparql, gathered as never, new Set(['Q1']), pool, new Set());
    expect([...gatherModule.gatherPlaces.mock.calls[0][1][0].admitted]).toEqual(['Q2', 'Q4']);
  });

  it('measures at the readers\' floor of the pool\'s year (ADR-0184), and reads nothing of a pool that was not read', () => {
    const reader = surroundingsReader(surroundings, ON);
    const busy = reader.standings(gathered as never, new Set(['Q1']), { ...pool, minReaders: 10_000 }, new Set());
    expect(standingsOf(busy).map(([, standing, code]) => [standing, code])).toEqual(Array(3).fill(['out', 'under-surroundings-readers']));
    const unread: SurroundingsPool = { ...pool, unread: 'No year of readers is read' };
    expect(reader.standings(gathered as never, new Set(), unread, new Set()).size).toBe(0);
  });

  it('reads a place the tier holds at its stay lines', () => {
    // Q3, held, is read at 0.8 of the editions reference of 23.5: a line of 18.8, which its 7 editions do not reach.
    const held = surroundingsReader(surroundings, ON).standings(gathered as never, new Set(['Q1']), pool, new Set(['Q3']));
    expect(held.get('Q3')?.standing).toBe('out');
    expect(held.get('Q3')?.why.evidence.editionsLine).toBeCloseTo(18.8, 2);
  });
});

describe('merging the surroundings tier into the run', () => {
  const row = (qid: string) => ({ qid });
  const refusal = (qid: string, code: AdmissionCode) => ({ externalId: qid, name: qid, why: why(code) });

  it('keeps the cut\'s verdict beside a refusal under every world bar, the world\'s figures winning (#2179)', () => {
    // Aqua Claudia: the world tier refuses it at 24 editions; the cut measured it against the best within 150 km.
    const aqua = { externalId: 'Q1', name: 'Aqua Claudia', why: why('below-world-bars', { editions: 24, readers: 45_185, guide: false }) };
    const near = why('below-surroundings-cut', { editions: 24, readers: 45_000, editionsReference: 60, editionsLine: 60 });
    const items: { qid: string }[] = [];
    const filtered = [aqua, refusal('Q2', 'not-this-kind')];
    mergeSurroundings(items, filtered, { items: [], filtered: [], nearby: (qid) => (qid === 'Q404' ? null : near) }, (i) => i.qid);
    expect(filtered[0].why).toEqual(why('below-world-bars', {
      editions: 24, readers: 45_185, guide: false, editionsReference: 60, editionsLine: 60, nearby: 'below-surroundings-cut',
    }));
    // A refusal for what the place is says nothing of its fame nearby.
    expect(filtered[1].why).toEqual(why('not-this-kind'));
    expect(withNearby({ ...aqua, externalId: 'Q404' }, () => null).why).toBe(aqua.why);
  });

  it('never admits and refuses the same place in one pass, and lists a refusal once', () => {
    // The world line refused Q2 ('below the line'); the surroundings tier admits it. Q4 was refused by both.
    const items = [row('Q1')];
    const filtered = [refusal('Q2', 'below-world-bars'), refusal('Q4', 'not-this-kind')];
    mergeSurroundings(items, filtered, { items: [row('Q2')], filtered: [refusal('Q4', 'not-this-kind'), refusal('Q5', 'below-surroundings-cut')] }, (i) => i.qid);
    expect(items.map((i) => i.qid)).toEqual(['Q1', 'Q2']);
    expect(filtered.map((f) => f.externalId)).toEqual(['Q4', 'Q5']);
  });

  it('lists a refusal both tiers name as news where the world\'s only stands (#2650)', () => {
    // Q8 the world bars refused before and name again; the surroundings tier's rule refuses it now, which is a change.
    const filtered = [{ ...refusal('Q8', 'below-world-bars'), standing: true as const }];
    mergeSurroundings([row('Q1')], filtered, { items: [], filtered: [refusal('Q8', 'needs-a-guide')] }, (i) => i.qid);
    expect(filtered).toEqual([refusal('Q8', 'needs-a-guide')]);
  });

  it('leaves a row the surroundings tier holds as it stands when the run did not read that tier (ADR-0175 decision 6)', () => {
    // Q6, a surroundings-tier tower, is refused by the world rule this run; the surroundings step was switched off.
    const filtered = [refusal('Q6', 'not-this-kind'), refusal('Q4', 'not-this-kind')];
    mergeSurroundings([row('Q1')], filtered, { items: [], filtered: [], skipped: 'switched off' }, (i) => i.qid, new Set(['Q6']));
    expect(filtered.map((f) => f.externalId)).toEqual(['Q4']);
    // Read, the same refusal stands: the tier that holds the row was asked.
    const read = [refusal('Q6', 'not-this-kind')];
    mergeSurroundings([row('Q1')], read, { items: [], filtered: [] }, (i) => i.qid, new Set(['Q6']));
    expect(read.map((f) => f.externalId)).toEqual(['Q6']);
  });
});

describe('a landmark of the surroundings tier', () => {
  it('carries what the kind\'s rule answered beside its type — the artwork answer — and the tier', () => {
    const row = surroundingsLandmark(entity('Q7', 'Fontana della Terrina', 4), ['Q483453'],
      { pass: true, type: 'fountain', artwork: true }, why('admitted-surroundings', { by: ['guides'] }));
    expect(row).toMatchObject({ qid: 'Q7', type: 'fountain', artwork: true, tier: 'surroundings', admissionWhy: why('admitted-surroundings', { by: ['guides'] }) });
  });

  it('keeps the place\'s defaults where the rule answers a type alone', () => {
    const row = surroundingsLandmark(entity('Q8', 'Torre Prendiparte', 3), [TOWER], { pass: true, type: 'tower' }, null);
    expect(row).toMatchObject({ artwork: false, tier: 'surroundings' });
  });
});
