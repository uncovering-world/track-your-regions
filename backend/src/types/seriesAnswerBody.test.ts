import { describe, expect, it } from 'vitest';
import { seriesAnswerBodySchema } from './partSchemas.js';

/** What a curator's answer to the series question may send (#2126): each answer names only what it needs. */
describe('the series answer body', () => {
  it('takes the same place only with the place it names, and that place with no other answer', () => {
    expect(seriesAnswerBodySchema.safeParse({ answer: 'same_place', sameAs: 14132 }).success).toBe(true);
    expect(seriesAnswerBodySchema.safeParse({ answer: 'same_place' }).success).toBe(false);
    expect(seriesAnswerBodySchema.safeParse({ answer: 'not_series', sameAs: 14132 }).success).toBe(false);
    expect(seriesAnswerBodySchema.safeParse({ answer: 'series', members: [15436], sameAs: 14132 }).success).toBe(false);
  });

  it('takes members for a group of places alone', () => {
    expect(seriesAnswerBodySchema.safeParse({ answer: 'series', members: [15436] }).success).toBe(true);
    expect(seriesAnswerBodySchema.safeParse({ answer: 'same_place', sameAs: 14132, members: [15436] }).success).toBe(false);
  });
});
