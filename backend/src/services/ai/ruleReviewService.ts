/**
 * Rule Review Service
 *
 * Uses AI to analyze learned rules for duplicates, contradictions, and
 * suggests consolidation. Returns structured suggestions for admin review.
 */

import { ReviewSuggestion, type RuleReviewResult } from '../../api/responses/adminAi.js';
import { getAllRules, PREDEFINED_RULES } from './learnedRulesService.js';
import { getModelForFeature } from './aiSettingsService.js';
import { chatCompletion } from './chatCompletion.js';
import { calculateCost } from './pricingService.js';
import { logAIUsage } from './aiUsageLogger.js';
import { getOpenAIClient } from './openaiShared.js';
import { ADMIN_OUTPUT_CAPS } from './outputCaps.js';

const REVIEW_SYSTEM = `You review a set of learned rules used in AI prompts for a Wikivoyage region extraction system.

Analyze the rules for:
1. DUPLICATES — rules that say essentially the same thing (even with different wording)
2. CONTRADICTIONS — rules that give conflicting guidance
3. OBSOLETE — rules that are too specific or no longer useful

For each group of issues, suggest a consolidation action:
- For duplicates: keep the best-worded one, delete the rest. Optionally improve the kept rule's wording.
- For contradictions: keep the most recent (highest ID = latest), delete the conflicting older ones.
- For obsolete/overly-specific rules: mark for deletion.

Return JSON:
{
  "suggestions": [
    {
      "type": "merge",
      "description": "Rules 1, 2, 5 all say not to split when subregions lack pages",
      "deleteIds": [2, 5],
      "keepId": 1,
      "replacementText": "Don't split regions into subregions when fewer than half have dedicated Wikivoyage pages." or null
    }
  ],
  "summary": "Found 15 rules. 7 are duplicates. Suggests consolidating to 8 unique rules.",
  "consolidatedCount": 8
}

Rules:
- keepId MUST be one of the rule IDs from the input
- deleteIds MUST NOT include keepId
- Every rule ID should appear in at most ONE suggestion
- Be conservative: if two rules are similar but cover different nuances, don't merge them
- replacementText should be concise and generic (not page-specific)

Return ONLY JSON, no markdown fencing.`;

/**
 * One suggestion out of the model's JSON, key by key, or null where it names no
 * learned rule to keep. The model numbers the rules as the prompt listed them,
 * and those numbers are mapped back to rule ids here.
 */
function suggestionOf(entry: unknown, seqToDbId: Map<number, number>): ReviewSuggestion | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const s = entry as Record<string, unknown>;
  const keepId = typeof s.keepId === 'number' ? seqToDbId.get(s.keepId) : undefined;
  if (keepId === undefined) return null;
  const type = ReviewSuggestion.shape.type.safeParse(s.type);
  return {
    type: type.success ? type.data : 'merge',
    description: typeof s.description === 'string' ? s.description : '',
    deleteIds: (Array.isArray(s.deleteIds) ? s.deleteIds : [])
      .filter((id): id is number => typeof id === 'number' && id !== s.keepId && seqToDbId.has(id))
      .map(id => seqToDbId.get(id) as number),
    keepId,
    replacementText: typeof s.replacementText === 'string' ? s.replacementText : null,
  };
}

/** The review out of the model's JSON, key by key: nothing holds what a model writes to a shape. */
function reviewOf(parsed: unknown, seqToDbId: Map<number, number>, ruleCount: number): RuleReviewResult {
  const answer = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
  const suggestions = (Array.isArray(answer.suggestions) ? answer.suggestions : [])
    .map(entry => suggestionOf(entry, seqToDbId))
    .filter((suggestion): suggestion is ReviewSuggestion => suggestion !== null);
  return {
    suggestions,
    summary: typeof answer.summary === 'string' ? answer.summary : `Found ${suggestions.length} suggestion(s).`,
    consolidatedCount: typeof answer.consolidatedCount === 'number' && Number.isInteger(answer.consolidatedCount)
      ? answer.consolidatedCount
      : ruleCount - suggestions.reduce((n, suggestion) => n + suggestion.deleteIds.length, 0),
  };
}

export async function reviewRules(): Promise<RuleReviewResult> {
  const allRules = await getAllRules();

  if (allRules.length < 2) {
    return {
      suggestions: [],
      summary: allRules.length === 0
        ? 'No rules to review.'
        : 'Only one rule exists — nothing to consolidate.',
      consolidatedCount: allRules.length,
    };
  }

  const model = await getModelForFeature('rule_review');
  const openai = getOpenAIClient();
  if (!openai) {
    return {
      suggestions: [],
      summary: 'OpenAI is not configured — rule review unavailable.',
      consolidatedCount: allRules.length,
    };
  }

  // Sequential numbering: predefined 1..P, learned P+1..P+L (matches frontend table)
  const predefinedCount = PREDEFINED_RULES.length;
  const seqToDbId = new Map<number, number>();
  allRules.forEach((r, i) => {
    seqToDbId.set(predefinedCount + i + 1, r.id);
  });

  const predefinedText = PREDEFINED_RULES
    .map((r, i) => `[#${i + 1}] (BUILT-IN, feature: ${r.feature}) ${r.ruleText}`)
    .join('\n');

  const learnedText = allRules
    .map((r, i) => {
      const contextSuffix = r.context ? ` (context: ${r.context})` : '';
      return `[#${predefinedCount + i + 1}] (learned, feature: ${r.feature}) ${r.ruleText}${contextSuffix}`;
    })
    .join('\n');

  const firstLearnedSeq = predefinedCount + 1;
  const lastLearnedSeq = predefinedCount + allRules.length;

  const userContent = `Review these learned rules for duplicates, contradictions, and obsolete entries.

BUILT-IN RULES (cannot be changed — for reference only):
${predefinedText}

LEARNED RULES (can be deleted/merged — review these, #${firstLearnedSeq}–#${lastLearnedSeq}):
${learnedText}

Important: Only suggest changes to LEARNED rules (#${firstLearnedSeq}+). If a learned rule duplicates a built-in rule, suggest deleting the learned rule as obsolete.`;

  const response = await chatCompletion(openai, {
    model,
    temperature: 0.1,
    max_completion_tokens: ADMIN_OUTPUT_CAPS.ruleReview,
    messages: [
      { role: 'system', content: REVIEW_SYSTEM },
      { role: 'user', content: userContent },
    ],
  });

  const promptTokens = response.usage?.prompt_tokens ?? 0;
  const completionTokens = response.usage?.completion_tokens ?? 0;
  const cost = calculateCost(promptTokens, completionTokens, model, false);

  logAIUsage({
    feature: 'rule_review',
    model,
    description: `Review ${allRules.length} learned rules`,
    apiCalls: 1,
    promptTokens,
    completionTokens,
    totalCost: cost.totalCost,
  }).catch(err => console.warn('[Rule Review] Failed to log usage:', err instanceof Error ? err.message : err));

  const text = response.choices[0]?.message?.content?.trim() ?? '{}';
  const jsonStr = text.replace(/^```json?\n?/, '').replace(/\n?```$/, '');

  try {
    return reviewOf(JSON.parse(jsonStr), seqToDbId, allRules.length);
  } catch {
    console.warn('[Rule Review] Failed to parse AI response:', text.slice(0, 200));
    return {
      suggestions: [],
      summary: 'AI review failed to produce valid results. Try again.',
      consolidatedCount: allRules.length,
    };
  }
}
