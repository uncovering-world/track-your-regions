import { describe, expect, it, vi } from 'vitest';
import type { Maker } from '@tyr/shared/makers';
import { attachMakers } from './attachMakers.js';
import { buildingRole, makersOfBuilding, makersOfStatements, type MakerStatement } from './makers.js';
import type { GatheredPlaces } from './gather.js';
import type { SparqlFn } from '../wikidataQueries.js';

// The Arc de Triomphe's (Q64436) four architects, with each P84 statement's start (P580) as the dump spells it.
const CHALGRIN: MakerStatement = { item: 'Q525487', label: 'Jean-François Chalgrin', role: 'architect', start: '+1806-00-00T00:00:00Z', nature: [] };
const GOUST: MakerStatement = { item: 'Q3260862', label: 'Louis-Robert Goust', role: 'architect', start: '+1811-00-00T00:00:00Z', nature: [] };
const HUYOT: MakerStatement = { item: 'Q3168208', label: 'Jean-Nicolas Huyot', role: 'architect', start: '+1823-00-00T00:00:00Z', nature: [] };
const BLOUET: MakerStatement = { item: 'Q3119629', label: 'Guillaume Abel Blouet', role: 'architect', start: '+1832-00-00T00:00:00Z', nature: [] };

const labels = (statements: MakerStatement[]) => makersOfStatements(statements).map(maker => maker.label);

describe('makersOfStatements (#2651)', () => {
  it('lists the Arc de Triomphe\'s architects in the order they worked', () => {
    expect(labels([BLOUET, HUYOT, CHALGRIN, GOUST])).toEqual([
      'Jean-François Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Guillaume Abel Blouet',
    ]);
  });

  it('puts a statement with no start after the dated ones, in the order it was read', () => {
    const undated = (item: string, label: string): MakerStatement => ({ item, label, role: 'architect', start: undefined, nature: [] });
    expect(labels([undated('Q9450201', 'Second Read'), GOUST, undated('Q9450202', 'Third Read'), CHALGRIN]))
      .toEqual(['Jean-François Chalgrin', 'Louis-Robert Goust', 'Second Read', 'Third Read']);
  });

  it('orders within a role only, and keeps one maker once per role', () => {
    // The Lincoln Memorial (Q213559): Daniel Chester French its sculptor, Henry Bacon its architect, read twice.
    const french: MakerStatement = { item: 'Q720910', label: 'Daniel Chester French', role: 'creator', start: undefined, nature: [] };
    const bacon: MakerStatement = { item: 'Q2530379', label: 'Henry Bacon', role: 'architect', start: undefined, nature: [] };
    expect(makersOfStatements([french, bacon, bacon])).toEqual([
      { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' },
      { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' },
    ]);
  });
});

// The trades as the dev catalogue's subset held them on 2026-12-22, and their items.
const ARCHITECT = 'Q42973';
const PAINTER = 'Q1028181';
const SCULPTOR = 'Q1281618';
const CIVIL_ENGINEER = 'Q13582652';
const MONARCH = 'Q116';

describe('a maker held by attribution (ADR-0320)', () => {
  // Shōren-in (Q377386) names Sōami "allegedly".
  const soami: MakerStatement = { item: 'Q2746002', label: 'Sōami', role: 'creator', start: undefined, nature: ['Q32188232'] };
  const certain: Maker = { item: 'Q2746002', label: 'Sōami', role: 'creator' };

  it('is marked, and is left out where the attribution was taken back', () => {
    expect(makersOfStatements([soami])).toEqual([{ ...certain, attributed: true }]);
    expect(makersOfStatements([{ ...soami, nature: ['Q32188232', 'Q70918737'] }])).toEqual([]);
  });

  it('is certain where another statement of the role names them for certain, whichever was read first', () => {
    const sure = { ...soami, nature: [] };
    expect(makersOfStatements([soami, sure])).toEqual([certain]);
    expect(makersOfStatements([sure, soami])).toEqual([certain]);
    expect(makersOfStatements([soami, { ...sure, role: 'architect' }]))
      .toEqual([{ ...certain, attributed: true }, { ...certain, role: 'architect' }]);
  });

  it('keeps the mark under the role a building\'s creator is given', () => {
    const trades = new Map([['Q2746002', [ARCHITECT]]]);
    expect(makersOfBuilding([{ ...certain, attributed: true }], trades)).toEqual([{ ...certain, role: 'architect', attributed: true }]);
    expect(makersOfBuilding([{ ...certain, attributed: true }, { ...certain, role: 'architect' }], trades)).toEqual([{ ...certain, role: 'architect' }]);
  });
});

describe('a building\'s creators (#3376)', () => {
  it('are named by the trade that says what they did, and by no other', () => {
    expect(buildingRole([ARCHITECT])).toBe('architect'); // Libon, the Temple of Olympian Zeus
    expect(buildingRole([CIVIL_ENGINEER])).toBe('engineer'); // André Coyne, the Kariba Dam
    expect(buildingRole([SCULPTOR, PAINTER, ARCHITECT])).toBeNull(); // Michelangelo, the Sistine Chapel
    expect(buildingRole([PAINTER])).toBeNull(); // Suzuki Shōnen, Tenryū-ji
    expect(buildingRole([MONARCH])).toBeNull(); // Mindon Min, the Kuthodaw Pagoda
    expect(buildingRole([])).toBeNull(); // Fonderie Paccard, the Basilica of the Visitation
  });

  it('leave the makers whose role is stated as they are, each named once', () => {
    // The Feldkapelle names Peter Zumthor as its creator and as its architect, the Sagrada Família Gaudí and, as a creator, its first architect.
    const zumthor: Maker = { item: 'Q9450301', label: 'Peter Zumthor', role: 'architect' };
    const villar: Maker = { item: 'Q9450302', label: 'Francisco de Paula del Villar y Lozano', role: 'creator' };
    const trades = new Map([['Q9450301', [ARCHITECT]], ['Q9450302', [ARCHITECT]]]);
    expect(makersOfBuilding([{ ...zumthor, role: 'creator' }, zumthor], trades)).toEqual([zumthor]);
    expect(makersOfBuilding([villar, zumthor], trades)).toEqual([zumthor, { ...villar, role: 'architect' }]);
    expect(makersOfBuilding([villar], new Map())).toEqual([]);
  });
});

describe('attachMakers (#2712)', () => {
  // Saint Peter's Square (Q83425) and its architect Bernini (Q160538), as the dev catalogue's subset
  // holds them, with his English article; the second maker is the fixture's own item, with none.
  const SQUARE = 'Q83425';
  const BERNINI: Maker = { item: 'Q160538', label: 'Gian Lorenzo Bernini', role: 'architect' };
  const UNLINKED: Maker = { item: 'Q9450201', label: 'Fixture Fountain-maker', role: 'architect' };
  const BERNINI_ARTICLE = 'https://en.wikipedia.org/wiki/Gian_Lorenzo_Bernini';

  const gathered = (): GatheredPlaces => ({
    shares: new Map([[{} as never, { facts: new Map([[SQUARE, { makers: [BERNINI, UNLINKED] }]]) } as never]]),
    pooled: 1,
    classes: new Set(),
  });
  // The live door's answer to the English articles question: Bernini's sitelink alone.
  const door = () => vi.fn<SparqlFn>(async () => [{
    e: { value: `http://www.wikidata.org/entity/${BERNINI.item}` },
    article: { value: BERNINI_ARTICLE },
  }]);
  const runOf = (sparql: SparqlFn) => ({ sparql, phase: () => undefined, step: () => Promise.resolve() });

  it('gives each maker the English article its item has, and leaves one with none plain', async () => {
    const records = [{ qid: SQUARE } as { qid: string; makers?: Maker[] }];
    await attachMakers(records, { gathered: gathered(), run: runOf(door()) }, null);
    expect(records[0].makers).toEqual([{ ...BERNINI, article: BERNINI_ARTICLE }, UNLINKED]);
  });

  it('asks once per item for the pass, whichever kind\'s records ask after it', async () => {
    const sparql = door();
    const pass = gathered();
    const publicArt = [{ qid: SQUARE } as { qid: string; makers?: Maker[] }];
    const monuments = [{ qid: SQUARE } as { qid: string; makers?: Maker[] }];
    await attachMakers(publicArt, { gathered: pass, run: runOf(sparql) }, null);
    await attachMakers(monuments, { gathered: pass, run: runOf(sparql) }, null);
    expect(sparql).toHaveBeenCalledTimes(1);
    expect(monuments[0].makers?.[0].article).toBe(BERNINI_ARTICLE);
    // Each record holds its own copy: the gather's list is left as it was read.
    expect(pass.shares.values().next().value?.facts.get(SQUARE)?.makers).toEqual([BERNINI, UNLINKED]);
  });

  it('asks a building\'s creators for their trades once for the pass, and nothing of a work\'s (#3376)', async () => {
    const TENRYUJI = 'Q9450401';
    const shonen: Maker = { item: 'Q9450402', label: 'Suzuki Shōnen', role: 'creator' };
    const pass: GatheredPlaces = {
      shares: new Map([[{} as never, { facts: new Map([[TENRYUJI, { makers: [shonen] }]]) } as never]]), pooled: 1, classes: new Set(),
    };
    const sparql = vi.fn<SparqlFn>(async (query) => (query.includes('wdt:P106')
      ? [{ entity: { value: `http://www.wikidata.org/entity/${shonen.item}` }, item: { value: `http://www.wikidata.org/entity/${PAINTER}` } }] : []));
    const read = async (works: ReadonlySet<string> | null) => {
      const records = [{ qid: TENRYUJI } as { qid: string; makers?: Maker[] }];
      await attachMakers(records, { gathered: pass, run: runOf(sparql) }, works);
      return records[0].makers;
    };
    expect(await read(new Set())).toEqual([]);
    expect(await read(new Set())).toEqual([]);
    expect(sparql.mock.calls.filter(([query]) => query.includes('wdt:P106'))).toHaveLength(1);
    // The same item as a place of Public art, read by its own run and by another kind's.
    expect(await read(null)).toEqual([shonen]);
    expect(await read(new Set([TENRYUJI]))).toEqual([shonen]);
  });
});
