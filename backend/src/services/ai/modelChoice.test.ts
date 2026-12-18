/**
 * Which model an admin may choose, and what happens when OpenAI stops listing
 * the one chosen (#2931). The pricing table is the real one; the SDK is a
 * stand-in that lists models.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { modelsList } = vi.hoisted(() => ({ modelsList: vi.fn() }));

vi.mock('openai', () => ({
  default: class {
    models = { list: modelsList };
  },
}));
vi.spyOn(console, 'log').mockImplementation(() => {});
vi.spyOn(console, 'warn').mockImplementation(() => {});

import { CV_PIPELINE_SETTING, JEV_COMPONENT_RUNS_SETTING } from '@tyr/shared/aiSettings';
import { aiSettingKeyParamSchema } from '../../types/index.js';
import { requireOfferedModel, requirePricedModel, requireSettingValue, requireWebSearchModel } from './modelChoice.js';
import {
  canSearchTheWeb, fetchAvailableModelsFromAPI, getModel, getWebSearchModel, initOpenAI, setModel, setWebSearchModel,
  unlistedSelectedModels,
} from './openaiShared.js';

const listed = (...ids: string[]) => ({ data: ids.map((id, i) => ({ id, created: 1_700_000_000 + i })) });

describe('choosing a model', () => {
  it('takes a model the pricing table names', () => {
    expect(() => requirePricedModel('gpt-4.1')).not.toThrow();
    expect(() => requirePricedModel('o4-mini')).not.toThrow();
  });

  it('refuses a model with no price, a snapshot of a priced one included', () => {
    expect(() => requirePricedModel('gpt-made-up')).toThrow(expect.objectContaining({ statusCode: 400 }));
    expect(() => requirePricedModel('gpt-4.1-2099-01-01')).toThrow(/has no price/);
  });

  it('takes only a priced model that can search the web for the web-search model', () => {
    expect(() => requireWebSearchModel('gpt-4.1')).not.toThrow();
    expect(() => requireWebSearchModel('o4-mini')).toThrow(/cannot search the web/);
    expect(() => requireWebSearchModel('gpt-4o-audio-preview')).toThrow(/cannot search the web/);
  });

  it('reads a web-search model and its dated snapshots, never a sibling that shares its prefix', () => {
    expect(canSearchTheWeb('gpt-4.1')).toBe(true);
    expect(canSearchTheWeb('gpt-4.1-2025-04-14')).toBe(true);
    expect(canSearchTheWeb('gpt-4.1-nano')).toBe(false);
    expect(canSearchTheWeb('gpt-4.1-nano-2025-04-14')).toBe(false);
    expect(canSearchTheWeb('gpt-4o-audio-preview')).toBe(false);
    expect(canSearchTheWeb('gpt-4o-realtime-preview')).toBe(false);
  });

  it('holds each setting to its own values', () => {
    expect(() => requireSettingValue(CV_PIPELINE_SETTING, 'python')).not.toThrow();
    expect(() => requireSettingValue(CV_PIPELINE_SETTING, 'gpt-4.1')).toThrow(/javascript or python/);
    expect(() => requireSettingValue(JEV_COMPONENT_RUNS_SETTING, 'off')).not.toThrow();
    expect(() => requireSettingValue(JEV_COMPONENT_RUNS_SETTING, 'gpt-4.1')).toThrow(/on or off/);
    expect(() => requireSettingValue('model.rule_review', 'gpt-5-mini')).not.toThrow();
    expect(() => requireSettingValue('model.rule_review', 'python')).toThrow(/has no price/);
  });
});

describe('the settings an admin writes', () => {
  it('are a feature\'s model, the CV pipeline or the switch on Jev\'s own runs, never a key nothing reads', () => {
    expect(aiSettingKeyParamSchema.safeParse({ key: 'model.rule_review' }).success).toBe(true);
    expect(aiSettingKeyParamSchema.safeParse({ key: CV_PIPELINE_SETTING }).success).toBe(true);
    expect(aiSettingKeyParamSchema.safeParse({ key: JEV_COMPONENT_RUNS_SETTING }).success).toBe(true);
    expect(aiSettingKeyParamSchema.safeParse({ key: 'model.matching' }).success).toBe(false);
    expect(aiSettingKeyParamSchema.safeParse({ key: 'spending_limit.day_usd' }).success).toBe(false);
  });
});

describe('the models OpenAI lists', () => {
  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    initOpenAI();
    setModel('gpt-4.1');
    setWebSearchModel('gpt-4.1');
  });

  it('offers only the listed models that have a price', async () => {
    modelsList.mockResolvedValue(listed('gpt-4.1', 'gpt-made-up', 'gpt-5-mini'));
    const offered = await fetchAvailableModelsFromAPI();
    expect(offered.map(m => m.id)).toEqual(['gpt-5-mini', 'gpt-4.1']);
    expect(unlistedSelectedModels()).toEqual([]);
  });

  it('keeps a selected model OpenAI stopped listing, and names it', async () => {
    modelsList.mockResolvedValue(listed('gpt-5-mini', 'gpt-4o'));
    await fetchAvailableModelsFromAPI();
    expect(getModel()).toBe('gpt-4.1');
    expect(getWebSearchModel()).toBe('gpt-4.1');
    expect(unlistedSelectedModels()).toEqual(['gpt-4.1']);
  });

  it('offers no model past the shutdown date OpenAI lists, and names a selected one as gone (#3140)', async () => {
    modelsList.mockResolvedValue({ data: [
      { id: 'gpt-4.1', created: 1_700_000_000, shutdown_date: '2027-01-14' },
      { id: 'gpt-5.4', created: 1_700_000_001, shutdown_date: null },
    ] });
    vi.useFakeTimers({ now: Date.parse('2027-01-14T09:00:00Z') });
    try {
      expect((await fetchAvailableModelsFromAPI()).map(m => m.id)).toEqual(['gpt-5.4']);
      expect(unlistedSelectedModels()).toEqual(['gpt-4.1']);
      expect(() => requireSettingValue('model.rule_review', 'gpt-4.1')).toThrow(/OpenAI has retired gpt-4.1/);
      expect(() => requireSettingValue('model.rule_review', 'gpt-5.4')).not.toThrow();
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the editor\'s choice to the models it offers, and counts any listed model as listed', async () => {
    modelsList.mockResolvedValue(listed('gpt-4.1', 'o4-mini', 'gpt-4o-audio-preview'));
    await fetchAvailableModelsFromAPI();
    expect(() => requireOfferedModel('gpt-4.1')).not.toThrow();
    expect(() => requireOfferedModel('o4-mini')).toThrow(/not among the chat models/);
    setModel('o4-mini');
    expect(unlistedSelectedModels()).toEqual([]);
  });
});
