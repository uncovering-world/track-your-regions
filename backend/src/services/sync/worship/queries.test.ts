/**
 * What Places of worship reads a museum as (#2746): the classes the works
 * kinds' venue rule reads, `MUSEUM_CLASS_ROOTS`, and not the tree under museum
 * alone, which does not reach the historic house museum.
 */

import { describe, it, expect } from 'vitest';
import { whyLine } from '../whyLine.js';
import type { QueryRunner } from '../wikidataQueries.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { fetchWorshipTrees } from './queries.js';
import { worshipVerdict } from './worshipTest.js';
import { WORSHIP_ROOT } from './classes.js';
import { SACRED_PLACE_ROOT } from './holyPlaces.js';

const MUSEUM = 'Q33506';
const ART_MUSEUM = 'Q207694';
const HISTORIC_HOUSE_MUSEUM = 'Q2087181';
const ARTISTS_HOME_MUSEUM = 'Q11982370';
const CASTLE = 'Q23413';
const CHAPEL = 'Q108325';
const CASTLE_CHAPEL = 'Q1015103';
const FILIAL_CHURCH = 'Q1129743';
const JESUIT_CHURCH = 'Q56395672';
const CHURCH = 'Q16970';
const ASHRAM = 'Q466449';

/**
 * Wikidata's trees as the subset of 2026-11-23 holds them: the historic house
 * museum is an instance of museum and no subclass of it, so the tree under
 * museum does not reach it. A root not named here answers with itself alone.
 */
const TREES: Record<string, string[]> = {
  [MUSEUM]: [MUSEUM, ART_MUSEUM],
  [HISTORIC_HOUSE_MUSEUM]: [HISTORIC_HOUSE_MUSEUM, ARTISTS_HOME_MUSEUM],
  [WORSHIP_ROOT]: [WORSHIP_ROOT, CHAPEL, CASTLE_CHAPEL],
  [CHAPEL]: [CHAPEL, CASTLE_CHAPEL, FILIAL_CHURCH, JESUIT_CHURCH, ASHRAM],
  [CHURCH]: [CHURCH, CHAPEL, CASTLE_CHAPEL, FILIAL_CHURCH, JESUIT_CHURCH, ASHRAM],
  [FILIAL_CHURCH]: [FILIAL_CHURCH, JESUIT_CHURCH],
};

const ENTITY = 'http://www.wikidata.org/entity/';

/** A runner whose every question must take a step the run made before it; `unpaced` counts those that found none. */
function runner(): QueryRunner & { unpaced: () => number } {
  let ready = 0;
  let unpaced = 0;
  return {
    sparql: (query: string): Promise<SparqlBinding[]> => {
      if (ready > 0) ready--;
      else unpaced++;
      const root = /wdt:P279\* wd:(Q\d+)/.exec(query)?.[1];
      if (!root) throw new Error(`not a class-tree question: ${query}`);
      return Promise.resolve((TREES[root] ?? [root]).map((c) => ({ c: { value: `${ENTITY}${c}` } })));
    },
    phase: () => {},
    step: () => { ready = 1; return Promise.resolve(); },
    unpaced: () => unpaced,
  };
}

const windsor = { label: 'Windsor Castle', classes: [CASTLE, HISTORIC_HOUSE_MUSEUM] };

describe('fetchWorshipTrees: what a museum is', () => {
  it('reads a historic house museum as a museum, though the tree under museum does not reach it', async () => {
    const trees = await fetchWorshipTrees(runner());
    expect([MUSEUM, ART_MUSEUM, HISTORIC_HOUSE_MUSEUM, ARTISTS_HOME_MUSEUM].filter((c) => !trees.museums.has(c))).toEqual([]);
  });

  it('hands a holy object kept in a historic house museum to the house, as the Pergamon Altar to its museum', async () => {
    // The subset of 2026-11-23 holds no holy object located in a historic house
    // museum; this is the rule's shape, which the tree under museum alone breaks.
    const trees = await fetchWorshipTrees(runner());
    const verdict = worshipVerdict({
      qid: 'Q1', classes: [SACRED_PLACE_ROOT], onEarth: true, lat: 51.4839, lon: -0.6044, locatedIn: [windsor],
    }, trees);
    expect(verdict.pass ? 'pass' : whyLine(verdict.why)).toBe('inside-a-venue: containerLabel Windsor Castle, holder museum');
  });

  it('keeps St George\'s Chapel, a building of worship inside Windsor Castle, a place of worship', async () => {
    // A building is never handed to the place it stands in: only a holy object is.
    const trees = await fetchWorshipTrees(runner());
    const verdict = worshipVerdict({
      qid: 'Q2449634', classes: [CASTLE_CHAPEL], onEarth: true, lat: 51.4838, lon: -0.6075, locatedIn: [windsor],
    }, trees);
    expect(verdict).toEqual({ pass: true, type: 'chapel' });
  });

  it('steps the runner before every question, each museum root included', async () => {
    const run = runner();
    await fetchWorshipTrees(run);
    expect(run.unpaced()).toBe(0);
  });
});

describe('fetchWorshipTrees: what a type is', () => {
  it('leaves out of the chapels the churches Wikidata files under them, and an ashram out of both (#3375)', async () => {
    const { types } = await fetchWorshipTrees(runner());
    const chapels = types.get('chapel');
    expect(chapels?.has(CASTLE_CHAPEL)).toBe(true);
    expect(chapels?.has(FILIAL_CHURCH)).toBe(false);
    expect(chapels?.has(JESUIT_CHURCH)).toBe(false);
    expect(types.get('church')?.has(JESUIT_CHURCH)).toBe(true);
    expect([...types].filter(([, classes]) => classes.has(ASHRAM))).toEqual([]);
  });
});
