import { describe, expect, it } from 'vitest';
import { answerMergeProposalsBodySchema } from './index.js';

const body = (one: Record<string, unknown>) => answerMergeProposalsBodySchema.safeParse({ answers: [{ proposalId: 903, ...one }] });

/** What a curator's answer to a pair may send (#1249, #2126): each answer names only the place it needs. */
describe('the pair answer body', () => {
  it('takes the same place as one of its parts only with the part it names, and that part with no other answer', () => {
    expect(body({ answer: 'one_with_part', withPartId: 37374 }).success).toBe(true);
    expect(body({ answer: 'one_with_part' }).success).toBe(false);
    expect(body({ answer: 'one', withPartId: 37374 }).success).toBe(false);
    expect(body({ answer: 'part_of', partId: 15044, withPartId: 37374 }).success).toBe(false);
  });

  it('takes part of only with the part it names', () => {
    expect(body({ answer: 'part_of', partId: 14736 }).success).toBe(true);
    expect(body({ answer: 'part_of' }).success).toBe(false);
    expect(body({ answer: 'two', partId: 14736 }).success).toBe(false);
  });
});
