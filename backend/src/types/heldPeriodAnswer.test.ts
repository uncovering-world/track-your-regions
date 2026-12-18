/**
 * A held list's answer that says its ruin stood (#3135, ADR-0267): taken only
 * beside a no to the place's own standing, the answer the review card's "Yes,
 * its ruin stood" sends; a ruin is the place's condition, never a kind's.
 */

import { describe, expect, it } from 'vitest';
import { heldPeriodAnswerBodySchema } from './index.js';

const ANSWER = {
  recordId: 7, ofMembership: false, says: 'stood', answer: 'no', ruinStood: true, reasonCode: 'place-history',
  expected: { askedAt: '2026-12-01T00:00:00.000Z' },
};

describe('heldPeriodAnswerBodySchema with ruinStood', () => {
  it('is taken on a no to the place\'s standing', () => {
    expect(heldPeriodAnswerBodySchema.safeParse(ANSWER).success).toBe(true);
  });

  it('is refused with a yes, on a kind\'s own standing, and on any other list', () => {
    for (const other of [{ answer: 'yes' }, { ofMembership: true }, { says: 'used' }]) {
      expect(heldPeriodAnswerBodySchema.safeParse({ ...ANSWER, ...other }).success).toBe(false);
    }
  });
});
