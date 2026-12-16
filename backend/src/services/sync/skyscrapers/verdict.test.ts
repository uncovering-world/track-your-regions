/**
 * What Skyscrapers admits and what it leaves to another kind (#1857), asked
 * on real entities with the classes the Wikidata subset of 2026-12-07 gave
 * them.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import { skyscraperVerdict, type SkyscraperFacts, type SkyscraperTrees } from './kind.js';
import { SKYSCRAPERS_DECLARATION } from './classes.js';

const SKYSCRAPER = 'Q11303';
const SUPERTALL = 'Q104829543';
const OFFICE_BUILDING = 'Q1021645';
const HOTEL = 'Q27686';
const MIXED_USE = 'Q4298922';
const LANDMARK = 'Q2319498';
const OBSERVATION_TOWER = 'Q1440300';
const TELEVISION_TOWER = 'Q11166728';
const AAAAA = 'Q6838244';
const CHURCH_BUILDING = 'Q16970';
const METHODIST_CATHEDRAL = 'Q58081921';
const HIGH_RISE = 'Q18142';
const SEVEN_SISTERS = 'Q521935';
const VERTICAL_CAMPUS = 'Q122228860';
const CASINO = 'Q133215';
const CASINO_HOTEL = 'Q6043159';

const none = new Set<string>();
const trees: SkyscraperTrees = {
  place: new Set([SKYSCRAPER, SUPERTALL, HIGH_RISE, SEVEN_SISTERS]),
  types: {},
  kills: { proposed: none, underConstruction: none },
  others: {
    observationTower: new Set([OBSERVATION_TOWER]),
    televisionTower: new Set([TELEVISION_TOWER]),
    worship: new Set([CHURCH_BUILDING, METHODIST_CATHEDRAL]),
    casino: new Set([CASINO, CASINO_HOTEL]),
  },
  noClass: {}, shared: {}, named: {},
};

const at = (classes: string[]): SkyscraperFacts => ({ classes, onEarth: true, lat: 1, lon: 1 });

describe('what Skyscrapers asks by', () => {
  it('asks by the skyscraper tree, which Towers never reads, by the bare high-rise and by the Seven Sisters', () => {
    expect(SKYSCRAPERS_DECLARATION.pool.map((root) => root.qid)).toEqual([SKYSCRAPER]);
    expect(SKYSCRAPERS_DECLARATION.place).toEqual({ roots: [SKYSCRAPER], classes: [HIGH_RISE, SEVEN_SISTERS] });
  });
});

describe('skyscraperVerdict', () => {
  it.each([
    ['the Chrysler Building', [SKYSCRAPER]],
    ['the Burj Khalifa, an architectural landmark too', [SKYSCRAPER, LANDMARK]],
    ['the Empire State Building, an office building too', [OFFICE_BUILDING, SKYSCRAPER]],
    ['the Ryugyong Hotel, a hotel and a mixed-use development too', [SKYSCRAPER, HOTEL, MIXED_USE]],
    ['the Burj Al Arab, a high-rise and a hotel and nothing narrower', [HIGH_RISE, HOTEL]],
    ['Eureka Tower, a high-rise and nothing else', [HIGH_RISE]],
    ['the main building of Moscow State University, one of the Seven Sisters', [SEVEN_SISTERS, LANDMARK, VERTICAL_CAMPUS]],
  ])('admits %s', (_name, classes) => {
    expect(skyscraperVerdict(at(classes), trees)).toEqual({ pass: true, type: 'skyscraper' });
  });

  it.each([
    ['the Oriental Pearl Tower, which Towers files as an observation tower',
      [SKYSCRAPER, OBSERVATION_TOWER, TELEVISION_TOWER, AAAAA],
      why('not-this-kind', { class: 'Q1440300', label: 'observation tower' })],
    ['the Chicago Temple Building, a church at the top of a skyscraper',
      [CHURCH_BUILDING, SKYSCRAPER, METHODIST_CATHEDRAL],
      why('not-this-kind', { class: 'Q1370598', label: 'place of worship' })],
    ['the Bellagio, a skyscraper, a casino and a hotel', [SKYSCRAPER, CASINO, HOTEL],
      why('not-this-kind', { class: 'Q133215', label: 'casino' })],
    ['Marina Bay Sands, a hotel, a casino hotel and a high-rise', [HOTEL, CASINO_HOTEL, HIGH_RISE],
      why('not-this-kind', { class: 'Q133215', label: 'casino' })],
    ['an office building no skyscraper or high-rise class names', [OFFICE_BUILDING], why('no-class')],
  ])('refuses %s', (_name, classes, reason) => {
    expect(skyscraperVerdict(at(classes), trees)).toEqual({ pass: false, why: reason });
  });

  it('refuses a skyscraper with no point on Earth', () => {
    expect(skyscraperVerdict({ classes: [SKYSCRAPER], onEarth: true, lat: null, lon: null }, trees))
      .toEqual({ pass: false, why: why('no-coordinate') });
  });
});
