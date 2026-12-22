import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() }, rollbackQuietly: vi.fn() }));

import { questionFor } from './mergeProposalSuggestionController.js';
import { PAIR_QUESTION_VERSION } from './mergeProposalSuggestions.js';

/**
 * The question Jev is asked about a pair of near places (#1249), on
 * Mtskheta's shape (#1250): the Places of worship row Svetitskhoveli
 * Cathedral, and the part of the Historical Monuments of Mtskheta of the same
 * name 62 m off, which is in no kind of its own.
 */
const ANCHOR = {
  name: 'Svetitskhoveli Cathedral', kinds: ['Places of worship'], partOf: null, partOfReason: null, item: 'Q42587240', itemClaimed: true,
  countries: ['Georgia'], pairs: [],
};
const PAIR = {
  proposalId: 51, otherId: 37310, otherName: 'Svetitskhoveli Cathedral', otherKinds: [],
  otherPartOf: 'Historical Monuments of Mtskheta', otherPartOfReason: 'component' as const, otherItem: 'Q1152972', otherItemClaimed: true, otherCountries: ['Georgia'],
  distanceM: 62, similarity: 1, exact: false, foundBy: 'similar' as const, matchedWords: null, reachM: 300, asked: {}, stored: null,
};

describe('the question about a pair of near places', () => {
  it("says a part is a component of its site, never that it lies inside one, and the other place's kinds", () => {
    const { instructions } = questionFor(ANCHOR, PAIR);
    expect(instructions).toContain('"Svetitskhoveli Cathedral" is in Places of worship and has Wikidata item Q42587240.');
    expect(instructions).toContain('"Svetitskhoveli Cathedral" is a component of the World Heritage site "Historical Monuments of Mtskheta", in Georgia');
    expect(instructions).not.toContain('is in a component');
  });

  it('names both what a part with a kind of its own is in and the site it is a component of', () => {
    const { instructions } = questionFor(ANCHOR, { ...PAIR, otherKinds: ['Archaeology'] });
    expect(instructions).toContain('is a component of the World Heritage site "Historical Monuments of Mtskheta" and is in Archaeology');
  });

  it('calls a whole a World Heritage site only where the part is its component, and a cast a cast (#2861)', () => {
    // The Roland, which a curator made a part of Bremen's marketplace: the
    // marketplace is no World Heritage site, and the question must not say so.
    const roland = questionFor(ANCHOR, {
      ...PAIR, otherName: 'Roland (Bremen)', otherPartOf: 'Marketplace of Bremen', otherPartOfReason: 'curator',
    });
    expect(roland.instructions).toContain('"Roland (Bremen)" is a part of "Marketplace of Bremen", in Georgia');
    expect(roland.instructions).not.toContain('World Heritage site "Marketplace of Bremen"');
    const statement = questionFor(ANCHOR, { ...PAIR, otherPartOfReason: 'wikidata_part_of' });
    expect(statement.instructions).toContain('is a part of "Historical Monuments of Mtskheta"');
    // One of Maman's casts, which is the work wherever it stands.
    const cast = questionFor(ANCHOR, { ...PAIR, otherName: 'Maman (Bilbao)', otherPartOf: 'Maman', otherPartOfReason: 'copy' });
    expect(cast.instructions).toContain('"Maman (Bilbao)" is a cast of the work "Maman"');
  });

  it("says the words a containment stood on, a town's name alone as such (#2194)", () => {
    // Tallinn's Old Town beside Freedom Square: the one word the two names share is the town's.
    const tallinn = questionFor({ ...ANCHOR, name: 'Historic Centre (Old Town) of Tallinn' }, {
      ...PAIR, otherName: 'Freedom Square (Tallinn)', similarity: 0.19, foundBy: 'words', matchedWords: ['tallinn'],
    });
    expect(tallinn.instructions).toContain('The one significant word the two places\' names share is "tallinn". ');
    expect(tallinn.instructions).not.toContain('Every significant word');
    const abbey = questionFor(ANCHOR, { ...PAIR, foundBy: 'words', matchedWords: ['westminster', 'abbey'] });
    expect(abbey.instructions).toContain('Every significant word of one of the places\' names stands in one of the other\'s: "westminster", "abbey".');
    const unrecorded = questionFor(ANCHOR, { ...PAIR, foundBy: 'words', matchedWords: null });
    expect(unrecorded.instructions).toContain('Every significant word of one of the places\' names stands in one of the other\'s. ');
  });

  it('says whose item one shared item is: claimed by one place, by both, or by neither (#2194)', () => {
    // Q957628 is the Saint Stepanos Monastery's own and is carried by each of the ensemble's three components.
    const { instructions } = questionFor(
      { ...ANCHOR, name: 'Saint Stepanos Monastery', item: 'Q957628' },
      { ...PAIR, otherName: 'The main church (Monastery of Saint Stepanos Esemble)', otherItem: 'Q957628', otherItemClaimed: false },
    );
    expect(instructions).toContain('The Wikidata item Q957628 is "Saint Stepanos Monastery"\'s own; '
      + '"The main church (Monastery of Saint Stepanos Esemble)" carries it too, as several places do, and only refers to it.');
    expect(instructions).not.toContain('different Wikidata items');
    const both = questionFor({ ...ANCHOR, item: 'Q957628' }, { ...PAIR, otherItem: 'Q957628' });
    expect(both.instructions).toContain('Both claim the Wikidata item Q957628 as their own.');
    const neither = questionFor({ ...ANCHOR, item: 'Q957628', itemClaimed: false }, { ...PAIR, otherItem: 'Q957628', otherItemClaimed: false });
    expect(neither.instructions).toContain('Both carry the Wikidata item Q957628, neither as its own: several places carry it.');
  });
});

/**
 * One question per sentence frame `questionFor` can say, options included: the
 * whole's words by how a part belongs, each rule that finds a pair, each way
 * two items can stand to each other, and the words said where a fact is missing.
 */
const EVERY_FRAME = [
  questionFor(ANCHOR, PAIR),
  questionFor(
    { ...ANCHOR, kinds: [], item: null, itemClaimed: false },
    { ...PAIR, otherPartOf: null, otherPartOfReason: null, otherItem: null, otherItemClaimed: false, otherCountries: [], exact: true },
  ),
  questionFor({ ...ANCHOR, partOf: 'Bremen Marketplace', partOfReason: 'curator' as const }, { ...PAIR, otherPartOfReason: 'copy' }),
  questionFor(ANCHOR, { ...PAIR, otherKinds: ['Archaeology'], otherPartOfReason: 'wikidata_part_of', foundBy: 'outline' }),
  questionFor(ANCHOR, { ...PAIR, foundBy: 'words', matchedWords: null }),
  questionFor(ANCHOR, { ...PAIR, foundBy: 'words', matchedWords: ['mtskheta'] }),
  questionFor(ANCHOR, { ...PAIR, foundBy: 'words', matchedWords: ['svetitskhoveli', 'cathedral'] }),
  ...[[true, true], [true, false], [false, true], [false, false]].map(([itemClaimed, otherItemClaimed]) => (
    questionFor({ ...ANCHOR, itemClaimed }, { ...PAIR, otherItem: ANCHOR.item, otherItemClaimed })
  )),
];

/** The wording of each version of the question, as a digest of `EVERY_FRAME`. */
const WORDING_OF: Record<number, string> = {
  1: '063a52c198e93e8aceb6445d259e3a448f53e8fc846a25730c6deaeeed748c03',
};

describe("the question's version", () => {
  it('moves with its wording, since a judgement is kept for, and the catalogue answers on, the question asked', () => {
    const wording = createHash('sha256').update(JSON.stringify(EVERY_FRAME)).digest('hex');
    expect(
      wording,
      'The question to Jev reads otherwise: raise PAIR_QUESTION_VERSION and hold its new wording here under the new number. '
      + 'The catalogue answers no pair until the rule is measured on it (sureNearPairs.ts).',
    ).toBe(WORDING_OF[PAIR_QUESTION_VERSION]);
  });
});
