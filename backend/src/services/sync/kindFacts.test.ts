import { describe, expect, it } from 'vitest';
import { KIND_FACT_KEYS, splitKindFacts, withOwnFacts } from './kindFacts.js';

describe('a run record split between the place and its membership', () => {
  it('keeps the place\'s own keys on the place and a kind\'s on its membership', () => {
    // A monument's record: the item and the website are the place's whichever
    // kind offers it; the year and the makers are Monuments & memorials'
    // (ADR-0153). What its rule read is no key of the record (`ruleReads.ts`).
    const { place, facts } = splitKindFacts({
      wikidataQid: 'Q215380', website: 'https://example.org', sitelinksCount: 40,
      year: 1591, creators: ['Muhammad Quli Qutb Shah'],
    });
    expect(place).toEqual({ wikidataQid: 'Q215380', website: 'https://example.org', sitelinksCount: 40 });
    expect(facts).toEqual({ year: 1591, creators: ['Muhammad Quli Qutb Shah'] });
    expect(KIND_FACT_KEYS).not.toEqual(expect.arrayContaining(['wikidataClasses']));
    expect(KIND_FACT_KEYS).not.toEqual(expect.arrayContaining(['tier']));
  });

  it('keeps UNESCO\'s page on the place, and no key of the inscription among a kind\'s facts (#2648)', () => {
    // Kathmandu Valley's record: the page is about the site; what the List
    // says of it is held in its inscription's own tables, never in facts.
    const { place, facts } = splitKindFacts({ unescoUrl: 'https://whc.unesco.org/en/list/121' });
    expect(place).toEqual({ unescoUrl: 'https://whc.unesco.org/en/list/121' });
    expect(facts).toEqual({});
    expect(KIND_FACT_KEYS).not.toEqual(expect.arrayContaining(['dateInscribed']));
  });

  it('reads the run\'s own facts back over the place, so a diff compares what the run sent', () => {
    expect(withOwnFacts({ wikidataQid: 'Q1' }, { year: 1900 })).toEqual({ wikidataQid: 'Q1', year: 1900 });
    expect(withOwnFacts({ wikidataQid: 'Q1' }, {})).toEqual({ wikidataQid: 'Q1' });
    expect(withOwnFacts(null, null)).toBeNull();
    expect(withOwnFacts(null, { year: 1900 })).toEqual({ year: 1900 });
  });
});
