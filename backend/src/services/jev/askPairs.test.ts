/** What a run's own limit does to its questions (`RunSpend`, ADR-0317); the rest of `askPairs` is held by its two readers' tests. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: {} }));
vi.mock('./jevClient.js', () => ({ jevConfigured: () => true }));

import { AISpendingLimitReached } from '../ai/spendingLimit.js';
import { askPairs, type AskedPerson, type PairQuestion } from './askPairs.js';
import { isSpent, runSpend, usdOfTokens } from './jevSpend.js';

/** Tokens of a call that costs a tenth of a dollar. */
const TEN_CENTS = 0.1 * 1_000_000 / 0.042;

const people = (n: number): AskedPerson[] => Array.from({ length: n }, (_, i) => ({ person: `Q${i + 1}`, name: `Person ${i + 1}` }));
const answers = vi.fn(async () => ({ readings: [true], inputTokens: TEN_CENTS, keep }));
const keep = vi.fn(async () => undefined);
const question = (kept: string[] = []): PairQuestion<AskedPerson, boolean> => ({
  keyOf: ({ person }) => person, kept: async () => new Map(kept.map(person => [person, true])), ask: answers,
});

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

describe('a run with a spending limit of its own', () => {
  it('asks nothing more once it is spent, keeps what it was answered, and says why the rest is unread', async () => {
    const spend = runSpend(0.5);
    const { byPair, why } = await askPairs(people(100), question(), { spend });
    expect(why).toBe('run-limit');
    // The fifth answer spends it, with the eleven other calls of the dozen under way.
    expect(answers.mock.calls.length).toBeLessThanOrEqual(5 + 11);
    expect(byPair.size).toBe(answers.mock.calls.length);
    expect(keep).toHaveBeenCalledTimes(byPair.size);
    expect(spend.calls).toBe(byPair.size);
    expect(usdOfTokens(spend.inputTokens)).toBeCloseTo(0.1 * byPair.size);
  });

  it('shares it between its questions: the second asks nothing where the first spent it, and still reads what is kept', async () => {
    const spend = runSpend(0.3);
    await askPairs(people(3), question(), { spend });
    answers.mockClear();
    const { byPair, why } = await askPairs(people(3), question(['Q2']), { spend });
    expect(answers).not.toHaveBeenCalled();
    expect([...byPair.keys()]).toEqual(['Q2']);
    expect(why).toBe('run-limit');
  });

  it('is not said to be the reason where the last answer spends it and nothing is left', async () => {
    const spend = runSpend(0.3);
    expect((await askPairs(people(3), question(), { spend })).why).toBeNull();
    expect(isSpent(spend)).toBe(true);
  });

  it('counts a call that failed, and none that the AI spending limit refused', async () => {
    const spend = runSpend(0.5);
    answers.mockRejectedValueOnce(new Error('Jev answered 500'));
    expect((await askPairs(people(1), question(), { spend })).why).toBe('failed');
    expect(spend).toMatchObject({ calls: 1, inputTokens: 0 });
    answers.mockRejectedValueOnce(new AISpendingLimitReached('day'));
    expect((await askPairs(people(1), question(), { spend })).why).toBe('spending-limit');
    expect(spend.calls).toBe(1);
  });

  it('is none where the source gives it none', async () => {
    const { byPair, why } = await askPairs(people(100), question(), {});
    expect([byPair.size, why]).toEqual([100, null]);
  });
});
