/**
 * The batch AI match reads the model's JSON into the results the apply step
 * writes from (`aiMatchResultsOf`). The apply step trims every name inside one
 * transaction per batch, so a name the model wrote as anything but a string
 * would throw there and fail the whole run: the reader keeps only what it can
 * read.
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));

const { aiMatchResultsOf } = await import('./aiMatcher.js');

// Wikivoyage's Eswatini, which GADM lists as Swaziland, and Donbas, which is
// two oblasts.
const BATCH = [{ id: 101 }, { id: 102 }];

describe('the batch AI match reads the model\'s answer', () => {
  it('reads a well-formed answer as it was written', () => {
    expect(aiMatchResultsOf([{
      regionIndex: 2,
      divisionId: null,
      divisionName: "Donets'k",
      alternativeNames: ['Donetsk Oblast'],
      additionalDivisions: [{ name: "Luhans'k", alternativeNames: ['Luhansk Oblast'] }],
      confidence: 'high',
      reasoning: 'Donbas is the Donetsk and Luhansk oblasts.',
    }], BATCH, false)).toEqual([{
      regionId: 102,
      divisionId: null,
      divisionName: "Donets'k",
      alternativeNames: ['Donetsk Oblast'],
      additionalDivisions: [{ name: "Luhans'k", alternativeNames: ['Luhansk Oblast'] }],
      confidence: 'high',
      reasoning: 'Donbas is the Donetsk and Luhansk oblasts.',
    }]);
  });

  it('leaves out every name that is not a string, so none reaches the apply step\'s trim', () => {
    const results = aiMatchResultsOf([{
      regionIndex: 1,
      divisionName: 42,
      alternativeNames: ['Swaziland', null, 7],
      additionalDivisions: [{ name: 3 }, null, 'Hhohho', { name: 'Hhohho', alternativeNames: 'Hhohho District' }],
      confidence: 'medium',
      reasoning: { text: 'Eswatini is Swaziland in GADM' },
    }], BATCH, false);

    expect(results).toEqual([{
      regionId: 101,
      divisionId: null,
      divisionName: null,
      alternativeNames: ['Swaziland'],
      additionalDivisions: [{ name: 'Hhohho', alternativeNames: [] }],
      confidence: 'medium',
      reasoning: '',
    }]);
    for (const result of results) {
      for (const name of [result.divisionName ?? '', ...result.alternativeNames,
        ...result.additionalDivisions.flatMap(d => [d.name, ...d.alternativeNames])]) {
        expect(typeof name).toBe('string');
      }
    }
  });

  it('drops an entry whose region is outside the batch or whose confidence is not one of the three', () => {
    expect(aiMatchResultsOf([
      { regionIndex: 3, divisionName: 'Swaziland', confidence: 'high' },
      { regionIndex: 0, divisionName: 'Swaziland', confidence: 'high' },
      { regionIndex: '1', divisionName: 'Swaziland', confidence: 'high' },
      { regionIndex: 1, divisionName: 'Swaziland', confidence: 'certain' },
      'Swaziland',
      null,
    ], BATCH, true)).toEqual([]);
  });

  it('answers nothing for JSON that is not a list', () => {
    expect(aiMatchResultsOf({ regionIndex: 1, divisionName: 'Swaziland', confidence: 'high' }, BATCH, true)).toEqual([]);
    expect(aiMatchResultsOf(null, BATCH, true)).toEqual([]);
  });

  it('keeps a low-confidence answer only when the single-region match asks for it', () => {
    const answer = [{ regionIndex: 1, divisionName: 'Swaziland', confidence: 'low', reasoning: 'a guess' }];
    expect(aiMatchResultsOf(answer, BATCH, false)).toEqual([]);
    expect(aiMatchResultsOf(answer, BATCH, true)).toHaveLength(1);
  });
});
