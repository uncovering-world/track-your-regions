/**
 * The model calls that wrote no usage row until #2930 write one now, through
 * `chatCompletion`: the curator's AI geocode and the import's vision match.
 * The SDK is a stand-in that answers with tokens; what is checked is the row
 * each call logs and that the call was asked of the spending limit first.
 * (The import's batch match is checked in `aiMatcher.run.test.ts`.)
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { chatCreate, logAIUsage, withinLimit } = vi.hoisted(() => ({
  chatCreate: vi.fn(),
  logAIUsage: vi.fn(async (_entry: unknown) => 1),
  withinLimit: vi.fn(async () => {}),
}));

vi.mock('openai', () => ({
  default: class {
    chat = { completions: { create: chatCreate } };
  },
}));
vi.mock('./pricingService.js', () => ({
  loadPricing: () => {},
  calculateCost: (prompt: number, completion: number) => ({
    inputCost: prompt / 1e6, outputCost: completion / 1e6, webSearchCost: 0, totalCost: (prompt + completion) / 1e6,
  }),
}));
vi.mock('./aiSettingsService.js', () => ({ getModelForFeature: vi.fn(async () => 'gpt-4o') }));
vi.mock('./aiUsageLogger.js', () => ({ logAIUsage: (entry: unknown) => logAIUsage(entry) }));
vi.mock('./spendingLimit.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./spendingLimit.js')>(),
  assertWithinSpendingLimit: () => withinLimit(),
}));
vi.spyOn(console, 'log').mockImplementation(() => {});

import { geocodeDescription, initOpenAI, matchDivisionsByVision } from './openaiService.js';
import { AISpendingLimitReached } from './spendingLimit.js';

const answer = (content: string) => ({
  choices: [{ message: { content } }],
  usage: { prompt_tokens: 1200, completion_tokens: 300, total_tokens: 1500 },
});

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'sk-test');
  initOpenAI();
  chatCreate.mockReset();
  logAIUsage.mockClear();
  withinLimit.mockReset();
});

describe('the AI geocode', () => {
  it('logs its call under geocode, without the curator\'s description, and caps its answer', async () => {
    chatCreate.mockResolvedValue(answer('{"lat": 48.8584, "lng": 2.2945, "name": "Eiffel Tower", "confidence": "high"}'));

    const place = await geocodeDescription('the iron tower on the Champ de Mars');

    expect(place).toMatchObject({ name: 'Eiffel Tower', confidence: 'high' });
    expect(withinLimit).toHaveBeenCalledTimes(1);
    expect(logAIUsage).toHaveBeenCalledTimes(1);
    expect(logAIUsage).toHaveBeenCalledWith(expect.objectContaining({
      feature: 'geocode', apiCalls: 1, promptTokens: 1200, completionTokens: 300, totalCost: 0.0015,
    }));
    expect(JSON.stringify(logAIUsage.mock.calls[0][0])).not.toContain('Champ de Mars');
    expect((chatCreate.mock.calls[0] as unknown[])[0]).toMatchObject({ max_completion_tokens: 4000 });
  });

  it('asks nothing and logs nothing past the spending limit', async () => {
    withinLimit.mockRejectedValue(new AISpendingLimitReached('day'));
    await expect(geocodeDescription('Eiffel Tower')).rejects.toBeInstanceOf(AISpendingLimitReached);
    expect(chatCreate).not.toHaveBeenCalled();
    expect(logAIUsage).not.toHaveBeenCalled();
  });
});

describe('the vision match', () => {
  const DIVISIONS = [{ id: 501, name: 'Hhohho' }, { id: 502, name: 'Manzini' }];

  it('goes through chatCompletion and logs its call under vision_match', async () => {
    chatCreate.mockResolvedValue(answer('{"inside": [1], "outside": [2], "unclear": [], "reasoning": "north"}'));

    const result = await matchDivisionsByVision('Northern Eswatini', 'https://upload.wikimedia.org/map.png', 'data:image/png;base64,AA', DIVISIONS);

    expect(result.suggestedIds).toEqual([501]);
    expect(withinLimit).toHaveBeenCalledTimes(1);
    // chatCompletion bounds the call with its abort signal, which the SDK called directly had not.
    expect((chatCreate.mock.calls[0] as unknown[])[1]).toEqual({ signal: expect.any(AbortSignal) });
    expect(logAIUsage).toHaveBeenCalledWith(expect.objectContaining({
      feature: 'vision_match', model: 'gpt-4o', apiCalls: 1, promptTokens: 1200, completionTokens: 300,
    }));
  });

  it('logs an empty answer too, since it was paid for', async () => {
    chatCreate.mockResolvedValue(answer(''));
    await expect(matchDivisionsByVision('Northern Eswatini', 'https://upload.wikimedia.org/map.png', 'data:image/png;base64,AA', DIVISIONS))
      .rejects.toThrow('Empty response');
    expect(logAIUsage).toHaveBeenCalledTimes(1);
  });
});
