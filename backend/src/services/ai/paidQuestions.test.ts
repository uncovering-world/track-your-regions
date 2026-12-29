import { describe, expect, it, vi } from 'vitest';

vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(async () => ({ rows: [{ id: 1 }] })) } }));

import { pool } from '../../db/index.js';
import { logAIUsage } from './aiUsageLogger.js';
import { countingPaidQuestions, countPaidQuestions, paidQuestionsOfRun, togetherPaid } from './paidQuestions.js';

const usage = (model: string, apiCalls: number, totalCost: number) =>
  logAIUsage({ feature: 'lead_dedication', model, apiCalls, promptTokens: 1, completionTokens: 1, totalCost });

describe('what a run pays for', () => {
  it('counts nothing outside a run', () => {
    countPaidQuestions('jev-1.16.0', 1, 0.5);
    expect(paidQuestionsOfRun()).toBeUndefined();
  });

  it('adds up what the usage log is given, by model, apart from a run beside it', async () => {
    const [one, other] = await Promise.all([
      countingPaidQuestions(async () => {
        await usage('gpt-a', 25, 0.25);
        await usage('claude-b', 2, 0.5);
        await usage('gpt-a', 5, 0.5);
        return paidQuestionsOfRun();
      }),
      countingPaidQuestions(async () => { await usage('gpt-a', 1, 1); return paidQuestionsOfRun(); }),
    ]);
    expect(one).toEqual({ 'gpt-a': { calls: 30, usd: 0.75 }, 'claude-b': { calls: 2, usd: 0.5 } });
    expect(other).toEqual({ 'gpt-a': { calls: 1, usd: 1 } });
  });

  it('leaves out calls whose usage was not written, since its caller logs them again', async () => {
    vi.mocked(pool.query).mockRejectedValueOnce(new Error('down') as never);
    const paid = await countingPaidQuestions(async () => {
      await usage('gpt-a', 3, 0.3).catch(() => undefined);
      await usage('gpt-a', 3, 0.3);
      return paidQuestionsOfRun();
    });
    expect(paid).toEqual({ 'gpt-a': { calls: 3, usd: 0.3 } });
  });

  it('puts two spends together model by model', () => {
    expect(togetherPaid({ a: { calls: 1, usd: 1 } }, { a: { calls: 2, usd: 0.5 }, b: { calls: 1, usd: 2 } }))
      .toEqual({ a: { calls: 3, usd: 1.5 }, b: { calls: 1, usd: 2 } });
  });
});
