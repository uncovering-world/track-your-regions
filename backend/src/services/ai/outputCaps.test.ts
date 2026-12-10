/**
 * Every admin model call that had no output cap now sends one (#2954): the
 * rate limit and the spending limit bound how many calls are made and what
 * they cost together, and only a cap bounds what one answer may cost. Each
 * case drives the call as its route does and reads what it sent the model.
 */

import type OpenAI from 'openai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawModelResult } from './openaiShared.js';

const invokeModel = vi.fn<(system: string, user: string, options: { maxOutputTokens: number }) => Promise<RawModelResult>>();
const chatCompletion = vi.fn();

vi.mock('./openaiShared.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./openaiShared.js')>()),
  getOpenAIClient: () => ({}),
  invokeModel: (system: string, user: string, options: { maxOutputTokens: number }) => invokeModel(system, user, options),
}));
vi.mock('./chatCompletion.js', () => ({ chatCompletion: (...args: unknown[]) => chatCompletion(...args) }));
const logAIUsage = vi.fn((_entry: unknown) => Promise.resolve());
vi.mock('./aiUsageLogger.js', () => ({ logAIUsage: (entry: unknown) => logAIUsage(entry) }));
vi.mock('./aiSettingsService.js', () => ({ getModelForFeature: () => Promise.resolve('gpt-4.1-mini') }));
vi.mock('./learnedRulesService.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./learnedRulesService.js')>()),
  getRules: () => Promise.resolve([]),
  getAllRules: () => Promise.resolve([
    { id: 7, feature: 'extraction', ruleText: 'Keep the islands as one region.', context: null, createdAt: '2026-11-02T10:00:00.000Z' },
    { id: 9, feature: 'extraction', ruleText: 'Keep island groups whole.', context: null, createdAt: '2026-11-20T10:00:00.000Z' },
  ]),
  buildLearnedRulesPrompt: () => Promise.resolve(''),
}));
vi.spyOn(console, 'log').mockImplementation(() => {});

import { ADMIN_OUTPUT_CAPS } from './outputCaps.js';
import { suggestGroupForRegion, suggestGroupsForMultipleRegions } from './openaiGroupSuggestion.js';
import { generateGroupDescriptions } from './openaiGroupDescriptions.js';
import { reviewRules } from './ruleReviewService.js';
import { createExtractionAccumulator, extractRegionsWithAI } from '../wikivoyageExtract/aiRegionParser.js';
import { classifyEntity } from '../wikivoyageExtract/aiClassifier.js';
import { formulateQuestion, processAnswer } from '../wikivoyageExtract/aiInterviewer.js';

const GROUPS = ['Central Russia', 'Volga Region', 'Siberia'];
const NO_OPENAI = {} as OpenAI;

/** The cap the last chat call sent. */
function sentCap(): unknown {
  return (chatCompletion.mock.calls.at(-1)?.[1] as { max_completion_tokens?: unknown }).max_completion_tokens;
}

/** The cap the last call through `invokeModel` was given. */
function invokedCap(): unknown {
  return invokeModel.mock.calls.at(-1)?.[2].maxOutputTokens;
}

beforeEach(() => {
  invokeModel.mockReset().mockResolvedValue({
    content: '{}', promptTokens: 400, completionTokens: 60, totalTokens: 460, webSearchWasUsed: false,
  });
  logAIUsage.mockClear();
  chatCompletion.mockReset().mockResolvedValue({
    choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 400, completion_tokens: 60, total_tokens: 460 },
  });
});

describe('the world-view editor\'s AI assist', () => {
  it('caps one region\'s suggestion (O2)', async () => {
    await suggestGroupForRegion('Russia > Tatarstan', 'Tatarstan', GROUPS, 'Russia').catch(() => undefined);
    expect(invokedCap()).toBe(ADMIN_OUTPUT_CAPS.groupSuggestion);
  });

  it('caps each batch of suggestions (O3)', async () => {
    await suggestGroupsForMultipleRegions([{ path: 'Russia > Tatarstan', name: 'Tatarstan' }], GROUPS, 'Russia');
    expect(invokedCap()).toBe(ADMIN_OUTPUT_CAPS.groupSuggestionBatch);
  });

  it('caps the groups\' descriptions (O4)', async () => {
    await generateGroupDescriptions(GROUPS);
    expect(invokedCap()).toBe(ADMIN_OUTPUT_CAPS.groupDescriptions);
  });
});

describe('the learned rules\' review', () => {
  it('caps the review (O14)', async () => {
    await reviewRules();
    expect(sentCap()).toBe(ADMIN_OUTPUT_CAPS.ruleReview);
  });
});

describe('the Wikivoyage extraction', () => {
  it('caps the region parser (O15)', async () => {
    await extractRegionsWithAI('East Frisian Islands', '==Regions==\n* [[Borkum]]', NO_OPENAI, createExtractionAccumulator());
    expect(sentCap()).toBe(ADMIN_OUTPUT_CAPS.extraction);
  });

  it('caps the classifier (O16)', async () => {
    await classifyEntity(NO_OPENAI, 'Borkum', 'East Frisian Islands', new Map());
    expect(sentCap()).toBe(ADMIN_OUTPUT_CAPS.classification);
  });

  it('caps the interviewer\'s question and its reading of the answer (O17, O18)', async () => {
    await formulateQuestion('East Frisian Islands', ['Split the islands?'], [], NO_OPENAI, createExtractionAccumulator());
    expect(sentCap()).toBe(ADMIN_OUTPUT_CAPS.interview);
    await processAnswer(
      'East Frisian Islands', { text: 'Split the islands?', options: [] } as never, 'Keep them together',
      ['Split the islands?'], [], NO_OPENAI, createExtractionAccumulator(),
    );
    expect(chatCompletion).toHaveBeenCalledTimes(2);
    expect(sentCap()).toBe(ADMIN_OUTPUT_CAPS.interview);
  });
});

// A reasoning model that spends the whole cap reasoning answers nothing, and
// an answer the cap cuts is no JSON; both were paid for, so each is counted
// before it is read as the malformed answer it is.
describe('an answer the cap left empty', () => {
  const EMPTY = { content: null, promptTokens: 400, completionTokens: 4_000, totalTokens: 4_400, webSearchWasUsed: false };

  it('is counted by one region\'s suggestion before it fails (O2)', async () => {
    invokeModel.mockResolvedValueOnce(EMPTY);
    await expect(suggestGroupForRegion('Russia > Tatarstan', 'Tatarstan', GROUPS, 'Russia')).rejects.toThrow('Empty response');
    expect(logAIUsage).toHaveBeenCalledWith(expect.objectContaining({ completionTokens: 4_000 }));
  });

  it('is counted by the groups\' descriptions before they fail (O4)', async () => {
    invokeModel.mockResolvedValueOnce(EMPTY);
    await expect(generateGroupDescriptions(GROUPS)).rejects.toThrow('Empty response');
    expect(logAIUsage).toHaveBeenCalledWith(expect.objectContaining({ completionTokens: 4_000 }));
  });

  it.each([null, '{"type": "reg'])('is counted by the classifier, which then classifies nothing (O16): %s', async (content) => {
    chatCompletion.mockResolvedValueOnce({
      choices: [{ message: { content } }], usage: { prompt_tokens: 300, completion_tokens: 2_000, total_tokens: 2_300 },
    });
    expect(await classifyEntity(NO_OPENAI, 'Borkum', 'East Frisian Islands', new Map())).toBeNull();
    expect(logAIUsage).toHaveBeenCalledWith(expect.objectContaining({ feature: 'extraction_classify', completionTokens: 2_000 }));
  });
});
