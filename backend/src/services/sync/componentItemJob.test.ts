import { describe, expect, it } from 'vitest';
import { heldSentence, sureSentence } from './componentItemJob.js';

/**
 * The closing line of the *Find component items* pass, where it answers on
 * Jev's sure readings: the refusals counted beside the acceptances (#3139,
 * ADR-0271), whatever either number is.
 */
describe("the closing line's clause on Jev's sure readings", () => {
  it('counts the candidates recorded as the same place and refused as another place, side by side', () => {
    expect(sureSentence({ accepted: 3, refused: 4, sites: 5, leftForNextPass: 0 }))
      .toBe(". Answered without a curator on Jev's sure reading, on 5 sites: 3 recorded as the same place, 4 refused as another place");
    expect(sureSentence({ accepted: 0, refused: 1, sites: 1, leftForNextPass: 2 }))
      .toBe(". Answered without a curator on Jev's sure reading, on 1 site: 0 recorded as the same place, 1 refused as another place"
        + '. Left for the next pass: 2');
  });

  it('says nothing where the pass did not answer on readings', () => {
    expect(sureSentence(null)).toBe('');
  });
});

describe('the clause on the items held by a component\'s number (ADR-0301)', () => {
  const NOTHING = { read: 0, left: 0, kept: 1404, refused: 0, separated: 0, released: [], places: [] };

  it('says what was read, refused, parted and taken off, and nothing where nothing was asked or changed', () => {
    expect(heldSentence(NOTHING)).toBeNull();
    expect(heldSentence({ ...NOTHING, released: [728], places: [728] })).toBe('1 component left without that item');
    expect(heldSentence({ read: 1, left: 0, kept: 0, refused: 1, separated: 1, released: [728], places: [728, 30001] })).toBe(
      "Jev read 1 item held by a component's number, 1 refused as another place, 1 place of another kind separated from a component, "
        + '1 component left without that item',
    );
  });
});
