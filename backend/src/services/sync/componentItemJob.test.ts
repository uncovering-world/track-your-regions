import { describe, expect, it } from 'vitest';
import { sureSentence } from './componentItemJob.js';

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
