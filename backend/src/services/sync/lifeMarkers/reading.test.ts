import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JevChoiceQuestion } from '../../jev/jevClient.js';
import { askJevChoice, JEV_MODEL, JevAnswerRefused, jevConfigured } from '../../jev/jevClient.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import { lifeQuestion, LIFE_QUESTION_VERSION, sentInscription } from '../../jev/lifeQuestion.js';
import { pairKey, type Pair } from './askPairs.js';
import { admits, readPairs } from './reading.js';
import type { AskedReading, KeptReading, ReadingStore } from './readingStore.js';

vi.mock('../../jev/jevClient.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../jev/jevClient.js')>(),
  jevConfigured: vi.fn(),
  askJevChoice: vi.fn(),
}));

const pair = (n: number): Pair => ({ person: `Q${n}`, name: `Person ${n}`, inscription: `lived here ${n}` });
const answer = (choice: string, confidence = 0.9) =>
  ({ choice, confidence, probabilities: { [choice]: confidence }, model: JEV_MODEL, inputTokens: 600 });

/** A store holding `held`, and what was kept in it. */
function storeOf(held: KeptReading[] = []): ReadingStore & { asked: AskedReading[] } {
  const asked: AskedReading[] = [];
  return { asked, kept: vi.fn().mockResolvedValue(held), keep: async (one) => { asked.push(one); } };
}

beforeEach(() => {
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoice).mockResolvedValue(answer('life'));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => { vi.resetAllMocks(); vi.restoreAllMocks(); });

describe('what an inscription is read as (ADR-0277)', () => {
  it('sends the person\'s name and the inscription as data, on one line, cut at 900 characters', () => {
    const question = lifeQuestion('Ada Lovelace', ' Ada\nLovelace \n lived here ');
    expect(question.state).toEqual({ person: 'Ada Lovelace', inscription: 'Ada Lovelace lived here' });
    expect(Object.keys(question.criteria)).toEqual(['life', 'passed', 'honour']);
    expect(question.instructions).not.toContain('Ada');
    const long = `${'a'.repeat(899)} ${'b'.repeat(50)}`;
    expect(sentInscription(long)).toBe('a'.repeat(899));
    // What is kept is what is sent, so a kept answer is found again.
    expect(sentInscription(sentInscription(long))).toBe(sentInscription(long));
    // Never within a character: a half of one would come back from the table as another.
    expect(sentInscription(`${'a'.repeat(899)}𠮷野`)).toBe(`${'a'.repeat(899)}𠮷`);
  });

  it('admits a life at 0.6 and nothing else', () => {
    expect(admits({ reading: 'life', confidence: 0.6 })).toBe(true);
    expect(admits({ reading: 'life', confidence: 0.599 })).toBe(false);
    expect(admits({ reading: 'passed', confidence: 1 })).toBe(false);
    expect(admits(undefined)).toBe(false);
  });

  it('asks only what no kept answer holds, and keeps what it asked', async () => {
    const store = storeOf([{ person: 'Q1', inscription: 'lived here 1', reading: 'honour', confidence: 0.8 }]);
    const read = await readPairs([pair(1), pair(2)], { store });
    expect(store.kept).toHaveBeenCalledWith(['Q1', 'Q2'], LIFE_QUESTION_VERSION, JEV_MODEL);
    expect(askJevChoice).toHaveBeenCalledTimes(1);
    expect(read).toEqual({
      byPair: new Map([
        [pairKey('Q1', 'lived here 1'), { reading: 'honour', confidence: 0.8 }], [pairKey('Q2', 'lived here 2'), { reading: 'life', confidence: 0.9 }],
      ]),
      why: null,
    });
    expect(store.asked).toEqual([{
      person: 'Q2', inscription: 'lived here 2', question: LIFE_QUESTION_VERSION, model: JEV_MODEL,
      reading: 'life', confidence: 0.9, probabilities: { life: 0.9 }, inputTokens: 600,
    }]);
  });

  it('asks again of an inscription a mapper corrected', async () => {
    const store = storeOf([{ person: 'Q1', inscription: 'lived her 1', reading: 'honour', confidence: 0.8 }]);
    const read = await readPairs([pair(1)], { store });
    expect(read.byPair.get(pairKey('Q1', 'lived here 1'))).toEqual({ reading: 'life', confidence: 0.9 });
  });

  it('asks once of two markers that say the same of one person', async () => {
    await readPairs([pair(1), pair(1)], { store: storeOf() });
    expect(askJevChoice).toHaveBeenCalledTimes(1);
  });

  it('leaves the pairs unread where Jev is not configured, the kept answers standing', async () => {
    vi.mocked(jevConfigured).mockReturnValue(false);
    const read = await readPairs([pair(1), pair(2)], { store: storeOf([{ person: 'Q1', inscription: 'lived here 1', reading: 'life', confidence: 0.8 }]) });
    expect([...read.byPair.keys()]).toEqual([pairKey('Q1', 'lived here 1')]);
    expect(read.why).toBe('not-configured');
    expect(askJevChoice).not.toHaveBeenCalled();
  });

  it('asks nothing more once the spending limit is reached', async () => {
    vi.mocked(askJevChoice).mockRejectedValue(new AISpendingLimitReached('day'));
    const read = await readPairs(Array.from({ length: 100 }, (_, i) => pair(i + 1)), { store: storeOf() });
    expect(read).toEqual({ byPair: new Map(), why: 'spending-limit' });
    // One ask a worker at most: those already in flight.
    expect(vi.mocked(askJevChoice).mock.calls.length).toBeLessThanOrEqual(12);
  });

  it('stops after a run of failures, and passes over a single one', async () => {
    vi.mocked(askJevChoice).mockRejectedValue(new Error('Jev answered 500'));
    const down = await readPairs(Array.from({ length: 100 }, (_, i) => pair(i + 1)), { store: storeOf() });
    expect(down).toEqual({ byPair: new Map(), why: 'failed' });
    expect(vi.mocked(askJevChoice).mock.calls.length).toBeLessThan(30);

    vi.mocked(askJevChoice).mockReset().mockImplementation(async (question: JevChoiceQuestion) => {
      if (question.state.person === 'Person 7') throw new Error('timeout');
      return answer('life');
    });
    const read = await readPairs(Array.from({ length: 50 }, (_, i) => pair(i + 1)), { store: storeOf() });
    expect(read.byPair.size).toBe(49);
    expect(read.why).toBe('failed');
  });

  it('keeps an answer outside its options for what it cost, and reads nothing from it', async () => {
    vi.mocked(askJevChoice).mockRejectedValue(new JevAnswerRefused('jev-other', 512));
    const store = storeOf();
    expect(await readPairs([pair(1)], { store })).toEqual({ byPair: new Map(), why: 'failed' });
    expect(store.asked).toMatchObject([{ person: 'Q1', reading: null, model: 'jev-other', inputTokens: 512 }]);
  });

  it('asks nothing more after a Cancel', async () => {
    let asked = 0;
    vi.mocked(askJevChoice).mockImplementation(async () => { asked += 1; return answer('life'); });
    await readPairs(Array.from({ length: 100 }, (_, i) => pair(i + 1)), { store: storeOf(), isCancelled: () => asked >= 12 });
    expect(asked).toBeLessThan(30);
  });
});
