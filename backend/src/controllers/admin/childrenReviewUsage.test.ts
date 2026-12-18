/**
 * The import's children review asks a model twice: an audit, then an
 * enrichment of the children it names. The audit is paid for once it answers,
 * so it is logged before the enrichment asks: a refused or failed enrichment
 * leaves it counted, and the spending limit's check before the enrichment
 * reads it (#2930).
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { chatCompletion, logAIUsage, poolQuery, apiGet } = vi.hoisted(() => ({
  chatCompletion: vi.fn(),
  logAIUsage: vi.fn((_entry: unknown) => Promise.resolve(1)),
  poolQuery: vi.fn(),
  apiGet: vi.fn(),
}));

vi.mock('../../db/index.js', () => ({ pool: { query: (...args: unknown[]) => poolQuery(...args) } }));
vi.mock('../../services/ai/chatCompletion.js', () => ({ chatCompletion: (...args: unknown[]) => chatCompletion(...args) }));
vi.mock('../../services/ai/openaiService.js', () => ({ isOpenAIAvailable: () => true }));
vi.mock('../../services/ai/aiSettingsService.js', () => ({ DEFAULT_MODEL: 'gpt-5.4-mini', getModelForFeature: async () => 'gpt-4.1-mini' }));
vi.mock('../../services/ai/aiUsageLogger.js', () => ({ logAIUsage: (entry: unknown) => logAIUsage(entry) }));
vi.mock('../../services/ai/pricingService.js', () => ({
  calculateCost: (prompt: number, completion: number) => ({ totalCost: (prompt + completion) / 1e6 }),
}));
vi.mock('../../services/wikivoyageExtract/fetcher.js', () => ({
  WikivoyageFetcher: class { apiGet = apiGet; },
}));
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'error').mockImplementation(() => {});

import { aiSuggestChildren } from './wvImportAIController.js';

/** Karelia's page, as the review reads it: one region, its page and the Regions section. */
function karelia() {
  poolQuery
    .mockResolvedValueOnce({ rows: [{ id: 7002, name: 'Karelia', source_url: 'https://en.wikivoyage.org/wiki/Karelia' }] })
    .mockResolvedValueOnce({ rows: [] });
  apiGet
    .mockResolvedValueOnce({ parse: { sections: [{ line: 'Regions', index: '2' }] } })
    .mockResolvedValueOnce({ parse: { wikitext: { '*': '{{Regionlist|region1name=Ladoga Karelia}}' } } });
}

const answer = (content: unknown) => ({
  choices: [{ message: { content: JSON.stringify(content) } }],
  usage: { prompt_tokens: 1000, completion_tokens: 200 },
});

beforeEach(() => {
  vi.stubEnv('OPENAI_API_KEY', 'sk-test');
  chatCompletion.mockReset();
  logAIUsage.mockClear();
  poolQuery.mockReset();
  apiGet.mockReset();
});

describe('the children review', () => {
  it('logs its audit before the enrichment asks, so a failed enrichment leaves it counted', async () => {
    karelia();
    chatCompletion
      .mockResolvedValueOnce(answer({ actions: [{ type: 'add', name: 'Ladoga Karelia', reason: 'listed' }], analysis: 'One child missing.' }))
      .mockImplementationOnce(async () => {
        expect(logAIUsage).toHaveBeenCalledTimes(1);
        throw new Error('the enrichment failed');
      });

    await expect(aiSuggestChildren({ params: { worldViewId: 5 }, body: { regionId: 7002 } } as never)).rejects.toThrow();

    expect(logAIUsage).toHaveBeenCalledTimes(1);
    expect(logAIUsage.mock.calls[0][0]).toMatchObject({ feature: 'review_children', apiCalls: 1, promptTokens: 1000, completionTokens: 200 });
  });

  it('logs the enrichment on its own once it answers, so the two rows sum to the review', async () => {
    karelia();
    apiGet.mockResolvedValue({ query: { pages: {} } });
    chatCompletion
      .mockResolvedValueOnce(answer({ actions: [{ type: 'add', name: 'Ladoga Karelia', reason: 'listed' }], analysis: 'One child missing.' }))
      .mockResolvedValueOnce(answer({ enrichments: [{ name: 'Ladoga Karelia', wikivoyageTitle: null, wikidataQID: null }] }));

    const reviewed = await aiSuggestChildren({ params: { worldViewId: 5 }, body: { regionId: 7002 } } as never);

    expect(logAIUsage.mock.calls.map(([entry]) => entry)).toEqual([
      expect.objectContaining({ apiCalls: 1, promptTokens: 1000, completionTokens: 200 }),
      expect.objectContaining({ apiCalls: 1, promptTokens: 1000, completionTokens: 200 }),
    ]);
    expect(reviewed.stats).toMatchObject({ inputTokens: 2000, outputTokens: 400 });
  });
});
