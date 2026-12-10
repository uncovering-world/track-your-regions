/**
 * The batch AI match as a run (#2930): each batch's call goes through
 * `chatCompletion`, asked of the spending limit first, and logs its usage
 * row; once the limit refuses a batch the run asks about no other batch, ends
 * with the limit named, and keeps what the earlier batches matched. The SDK,
 * the apply step and the leaves are stand-ins: 30 leaves, two batches of 25
 * and 5.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { chatCreate, logAIUsage, withinLimit, applyAIResults } = vi.hoisted(() => ({
  chatCreate: vi.fn(),
  logAIUsage: vi.fn(async (_entry: unknown) => 1),
  withinLimit: vi.fn(async () => {}),
  applyAIResults: vi.fn(async () => {}),
}));

vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: chatCreate } };
  },
}));
vi.mock('../../db/index.js', () => ({ pool: { query: vi.fn(), connect: vi.fn() } }));
vi.mock('../ai/openaiService.js', () => ({ isOpenAIAvailable: () => true }));
vi.mock('../ai/aiUsageLogger.js', () => ({ logAIUsage: (entry: unknown) => logAIUsage(entry) }));
vi.mock('../ai/spendingLimit.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../ai/spendingLimit.js')>(),
  assertWithinSpendingLimit: () => withinLimit(),
}));
vi.mock('./aiMatcherApply.js', () => ({ applyAIResults }));
vi.spyOn(console, 'log').mockImplementation(() => {});

import { pool } from '../../db/index.js';
import { AISpendingLimitReached } from '../ai/spendingLimit.js';
import { startAIMatching } from './aiMatcher.js';

const LEAVES = Array.from({ length: 30 }, (_, i) => ({
  id: 7000 + i, name: `Region ${i + 1}`, match_status: 'no_candidates', suggestions: [], ancestor_path: 'Eswatini',
}));

const answer = {
  choices: [{ message: { content: '[{"regionIndex": 1, "divisionId": null, "divisionName": "Hhohho", "confidence": "high", "reasoning": "r"}]' } }],
  usage: { prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500 },
};

async function run(worldViewId: number) {
  const progress = startAIMatching(worldViewId);
  await vi.waitFor(() => expect(progress.status).not.toBe('running'));
  return progress;
}

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'sk-test');
  vi.mocked(pool.query).mockReset().mockResolvedValue({ rows: LEAVES } as never);
  chatCreate.mockReset().mockResolvedValue(answer);
  logAIUsage.mockClear();
  withinLimit.mockReset();
  applyAIResults.mockClear();
});

describe('the batch AI match', () => {
  it('logs one usage row for each batch it asks about', async () => {
    const progress = await run(91);
    expect(progress.status).toBe('complete');
    expect(chatCreate).toHaveBeenCalledTimes(2);
    expect(logAIUsage).toHaveBeenCalledTimes(2);
    expect(logAIUsage).toHaveBeenNthCalledWith(1, expect.objectContaining({
      feature: 'matching', model: 'gpt-4.1-mini', apiCalls: 1, promptTokens: 2000, completionTokens: 500,
      description: 'Match 25 imported regions to GADM divisions',
    }));
  });

  it('stops asking at the spending limit\'s first refusal, and keeps what it matched', async () => {
    withinLimit.mockResolvedValueOnce(undefined).mockRejectedValue(new AISpendingLimitReached('month'));

    const progress = await run(92);

    expect(withinLimit).toHaveBeenCalledTimes(2);
    expect(chatCreate).toHaveBeenCalledTimes(1);
    expect(logAIUsage).toHaveBeenCalledTimes(1);
    expect(applyAIResults).toHaveBeenCalledTimes(1);
    expect(progress.status).toBe('failed');
    expect(progress.processedLeaves).toBe(25);
    expect(progress.statusMessage).toBe(
      "This month's AI spending limit is reached. The model was asked about 25 of 30 leaves, and the rest stay unresolved.",
    );
  });
});
