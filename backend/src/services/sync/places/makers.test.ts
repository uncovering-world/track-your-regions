import { describe, expect, it, vi } from 'vitest';
import type { Maker } from '@tyr/shared/makers';
import { attachMakers, makersOfStatements, type MakerStatement } from './makers.js';
import type { GatheredPlaces } from './gather.js';
import type { SparqlFn } from '../wikidataQueries.js';

// The Arc de Triomphe's (Q64436) four architects, with each P84 statement's start (P580) as the dump spells it.
const CHALGRIN: MakerStatement = { item: 'Q525487', label: 'Jean-François Chalgrin', role: 'architect', start: '+1806-00-00T00:00:00Z' };
const GOUST: MakerStatement = { item: 'Q3260862', label: 'Louis-Robert Goust', role: 'architect', start: '+1811-00-00T00:00:00Z' };
const HUYOT: MakerStatement = { item: 'Q3168208', label: 'Jean-Nicolas Huyot', role: 'architect', start: '+1823-00-00T00:00:00Z' };
const BLOUET: MakerStatement = { item: 'Q3119629', label: 'Guillaume Abel Blouet', role: 'architect', start: '+1832-00-00T00:00:00Z' };

const labels = (statements: MakerStatement[]) => makersOfStatements(statements).map(maker => maker.label);

describe('makersOfStatements (#2651)', () => {
  it('lists the Arc de Triomphe\'s architects in the order they worked', () => {
    expect(labels([BLOUET, HUYOT, CHALGRIN, GOUST])).toEqual([
      'Jean-François Chalgrin', 'Louis-Robert Goust', 'Jean-Nicolas Huyot', 'Guillaume Abel Blouet',
    ]);
  });

  it('puts a statement with no start after the dated ones, in the order it was read', () => {
    const undated = (item: string, label: string): MakerStatement => ({ item, label, role: 'architect', start: undefined });
    expect(labels([undated('Q9450201', 'Second Read'), GOUST, undated('Q9450202', 'Third Read'), CHALGRIN]))
      .toEqual(['Jean-François Chalgrin', 'Louis-Robert Goust', 'Second Read', 'Third Read']);
  });

  it('orders within a role only, and keeps one maker once per role', () => {
    // The Lincoln Memorial (Q213559): Daniel Chester French its sculptor, Henry Bacon its architect, read twice.
    const french: MakerStatement = { item: 'Q720910', label: 'Daniel Chester French', role: 'creator', start: undefined };
    const bacon: MakerStatement = { item: 'Q2530379', label: 'Henry Bacon', role: 'architect', start: undefined };
    expect(makersOfStatements([french, bacon, bacon])).toEqual([
      { item: 'Q720910', label: 'Daniel Chester French', role: 'creator' },
      { item: 'Q2530379', label: 'Henry Bacon', role: 'architect' },
    ]);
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
    await attachMakers(records, { gathered: gathered(), run: runOf(door()) });
    expect(records[0].makers).toEqual([{ ...BERNINI, article: BERNINI_ARTICLE }, UNLINKED]);
  });

  it('asks once per item for the pass, whichever kind\'s records ask after it', async () => {
    const sparql = door();
    const pass = gathered();
    const publicArt = [{ qid: SQUARE } as { qid: string; makers?: Maker[] }];
    const monuments = [{ qid: SQUARE } as { qid: string; makers?: Maker[] }];
    await attachMakers(publicArt, { gathered: pass, run: runOf(sparql) });
    await attachMakers(monuments, { gathered: pass, run: runOf(sparql) });
    expect(sparql).toHaveBeenCalledTimes(1);
    expect(monuments[0].makers?.[0].article).toBe(BERNINI_ARTICLE);
    // Each record holds its own copy: the gather's list is left as it was read.
    expect(pass.shares.values().next().value?.facts.get(SQUARE)?.makers).toEqual([BERNINI, UNLINKED]);
  });
});
