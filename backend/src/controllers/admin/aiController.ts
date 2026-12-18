/**
 * AI Admin Controller
 *
 * Endpoints for AI settings and usage dashboard.
 */

import type { z } from 'zod/v4';
import type {
  AISettings,
  AISettingSaved,
  AISpendingLimits,
  AIUsageSummary,
  LearnedRule,
  LearnedRuleDeleted,
  LearnedRules,
  PricingUpdated,
  ReviewSuggestionApplied,
  RuleReviewResult,
} from '../../api/responses/adminAi.js';
import { failure, notFound } from '../../middleware/errorHandler.js';
import type {
  addLearnedRuleBodySchema, aiRuleIdParamSchema, aiSettingKeyParamSchema, aiSettingValueBodySchema,
  aiSpendingLimitsBodySchema, applyRuleReviewBodySchema,
} from '../../types/index.js';
import { featureDefaultSettings, getAllSettings, updateSetting } from '../../services/ai/aiSettingsService.js';
import { getUsageSummary } from '../../services/ai/aiUsageLogger.js';
import { getLimitedSpend, getSpendingLimits, setSpendingLimits } from '../../services/ai/spendingLimit.js';
import { getAllPricing, updatePricingFromRemote } from '../../services/ai/pricingService.js';
import { requireSettingValue } from '../../services/ai/modelChoice.js';
import { getAllRules, addRule, deleteRule, updateRuleText, deleteRules, PREDEFINED_RULES } from '../../services/ai/learnedRulesService.js';
import { reviewRules } from '../../services/ai/ruleReviewService.js';
import { isOpenAIAvailable, readModelListIfStale } from '../../services/ai/openaiShared.js';
import { isRetiredModel } from '../../services/ai/modelRetirement.js';

export async function getAISettings(): Promise<AISettings> {
  // Which models are retired is read off OpenAI's list, no older than an hour (#3140).
  await readModelListIfStale();
  const defaults = featureDefaultSettings();
  // A feature with no stored choice shows its default, the model it runs on.
  const settings = { ...defaults, ...await getAllSettings() };
  const models = getAllPricing().filter(p => !isRetiredModel(p.model))
    .map(p => ({ id: p.model, inputPer1M: p.inputPer1M, outputPer1M: p.outputPer1M }));
  const retired = [...new Set(Object.keys(defaults).map(key => settings[key]))].filter(model => isRetiredModel(model));
  return { settings, models, defaults, retired };
}

export async function updateAISetting(
  { params: { key }, body: { value } }: {
    params: z.output<typeof aiSettingKeyParamSchema>; body: z.output<typeof aiSettingValueBodySchema>;
  },
): Promise<AISettingSaved> {
  requireSettingValue(key, value);
  await updateSetting(key, value);
  return { ok: true };
}

/** What the AI features have cost, with the spending limits the spend is held to (#2930). */
export async function getAIUsage(): Promise<AIUsageSummary> {
  const [summary, spendingLimits, limitedSpend] = await Promise.all([getUsageSummary(), getSpendingLimits(), getLimitedSpend()]);
  return { ...summary, spendingLimits, limitedSpend };
}

/** Set or clear both AI spending limits, and answer them as they now stand. */
export async function updateSpendingLimits(
  { body }: { body: z.output<typeof aiSpendingLimitsBodySchema> },
): Promise<AISpendingLimits> {
  await setSpendingLimits(body);
  return getSpendingLimits();
}

export async function updatePricing(): Promise<PricingUpdated> {
  try {
    return await updatePricingFromRemote();
  } catch (err) {
    console.error('[AI] Pricing update failed:', err);
    throw failure('Could not fetch model prices from the provider.', 502);
  }
}

export async function getLearnedRules(): Promise<LearnedRules> {
  const rules = await getAllRules();
  return { learned: rules, predefined: PREDEFINED_RULES };
}

export async function addLearnedRule(
  { body: { feature, ruleText, context } }: { body: z.output<typeof addLearnedRuleBodySchema> },
): Promise<LearnedRule> {
  return addRule(feature, ruleText, context);
}

export async function deleteLearnedRule(
  { params: { id } }: { params: z.output<typeof aiRuleIdParamSchema> },
): Promise<LearnedRuleDeleted> {
  const deleted = await deleteRule(id);
  if (!deleted) throw notFound('Rule not found');
  return { ok: true };
}

export async function reviewLearnedRules(): Promise<RuleReviewResult> {
  if (!isOpenAIAvailable()) {
    throw failure('OpenAI is not configured — rule review unavailable', 503);
  }
  return reviewRules();
}

export async function applyRuleReviewSuggestion(
  { body: suggestion }: { body: z.output<typeof applyRuleReviewBodySchema> },
): Promise<ReviewSuggestionApplied> {
  // Update the kept rule's text if a replacement was provided. Abort the
  // delete step if the keep rule doesn't exist — otherwise we'd remove the
  // deleteIds rules with no surviving canonical replacement.
  if (suggestion.replacementText) {
    const updated = await updateRuleText(suggestion.keepId, suggestion.replacementText);
    if (!updated) {
      throw notFound(`Rule ${suggestion.keepId} not found — aborting before deleting other rules`);
    }
  }

  // Delete the duplicate/conflicting rules
  const deletedCount = await deleteRules(suggestion.deleteIds);

  return { ok: true, deletedCount };
}
