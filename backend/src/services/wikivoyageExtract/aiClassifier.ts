/**
 * AI-based entity classification for depth-aware extraction.
 *
 * Classifies Wikivoyage page titles as country/grouping/sub_country
 * to determine recursion depth limits during tree building.
 */

import type OpenAI from 'openai';
import { getModelForFeature } from '../ai/aiSettingsService.js';
import { calculateCost } from '../ai/pricingService.js';
import { chatCompletion } from '../ai/chatCompletion.js';
import { logAIUsage } from '../ai/aiUsageLogger.js';
import { ADMIN_OUTPUT_CAPS } from '../ai/outputCaps.js';

export interface ClassificationResult {
  type: 'country' | 'grouping' | 'sub_country';
  area_km2: number | null;
  confidence: 'high' | 'medium' | 'low' | 'cached';
}

/** Cache key: "title|parent" → classification */
export type ClassificationCache = Map<string, { type: string; area_km2: number | null }>;

const VALID_TYPES = ['country', 'grouping', 'sub_country'];

const SYSTEM_PROMPT = `Classify this geographic entity for a travel region hierarchy.

Respond with JSON only:
{
  "type": "country" | "grouping" | "sub_country",
  "area_km2": <number or null>,
  "confidence": "high" | "medium" | "low"
}

Definitions:
- "country": sovereign country or self-governing territory (France, Puerto Rico, Hong Kong, Curaçao)
- "grouping": geographic/cultural grouping of multiple countries (Eastern Europe, Polynesia, Southeast Asia, Balkans)
- "sub_country": administrative region within a country (Bavaria, California, Provence, Hokkaido)

Key signal: if the entity's sub-regions are themselves countries or territories, it is a "grouping", not a "country". Look at the children list provided.

For "country", always provide area_km2 (approximate, in square kilometers).
For "grouping" and "sub_country", area_km2 should be null.`;

/**
 * Compute max allowed depth below a country based on its area.
 *
 * Tiers:
 * - ≤ 5K km²: 0 (leaf — tiny country, no sub-regions)
 * - 5K – 300K km²: 1 (regions only)
 * - 300K – 1M km²: 2 (regions + sub-regions)
 * - > 1M km²: 3 (deep hierarchy)
 */
export function computeMaxSubDepth(areaKm2: number): number {
  if (areaKm2 <= 5_000) return 0;
  if (areaKm2 <= 300_000) return 1;
  if (areaKm2 <= 1_000_000) return 2;
  return 3;
}

function cacheKey(title: string, parent: string): string {
  return `${title}|${parent}`;
}

function buildClassificationPrompt(title: string, parentName: string, childNames?: string[]): string {
  let message = `Entity: "${title}"\nAppears under: "${parentName}"`;
  if (childNames && childNames.length > 0) {
    message += `\nSub-regions: ${childNames.join(', ')}`;
  }
  return message;
}

function isValidClassification(parsed: ClassificationResult): boolean {
  if (!VALID_TYPES.includes(parsed.type)) return false;
  if (parsed.area_km2 !== null && (typeof parsed.area_km2 !== 'number' || !Number.isFinite(parsed.area_km2) || parsed.area_km2 < 0)) {
    return false;
  }
  return ['high', 'medium', 'low', 'cached'].includes(parsed.confidence);
}

/** The model's answer read as a classification, or null where it is empty, cut or of no known shape. */
function classificationOf(content: string | null | undefined): ClassificationResult | null {
  if (!content) return null;
  try {
    const parsed = JSON.parse(content) as ClassificationResult;
    return isValidClassification(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Best-effort telemetry — failures here must not invalidate a successful classification. */
async function logClassificationUsage(
  usage: { prompt_tokens: number; completion_tokens: number } | undefined,
  model: string,
  title: string,
  parentName: string,
  resultType: string,
): Promise<void> {
  if (!usage) return;
  try {
    const cost = calculateCost(usage.prompt_tokens, usage.completion_tokens, model);
    await logAIUsage({
      feature: 'extraction_classify',
      model,
      apiCalls: 1,
      promptTokens: usage.prompt_tokens,
      completionTokens: usage.completion_tokens,
      totalCost: cost.totalCost,
      description: `Classify "${title}" under "${parentName}" → ${resultType}`,
    });
  } catch (err) {
    console.warn('[WV Extract] Failed to log AI usage for classification', err instanceof Error ? err.message : err);
  }
}

/**
 * Classify a geographic entity using AI.
 *
 * Returns null if AI is unavailable (no OpenAI client).
 * Uses cache to avoid redundant API calls across re-extractions.
 */
export async function classifyEntity(
  openai: OpenAI | null,
  title: string,
  parentName: string,
  cache: ClassificationCache,
  childNames?: string[],
): Promise<ClassificationResult | null> {
  const key = cacheKey(title, parentName);

  const cached = cache.get(key);
  if (cached) {
    return {
      type: cached.type as ClassificationResult['type'],
      area_km2: cached.area_km2,
      confidence: 'cached',
    };
  }

  if (!openai) return null;

  const model = await getModelForFeature('extraction');
  const userMessage = buildClassificationPrompt(title, parentName, childNames);

  try {
    const response = await chatCompletion(openai, {
      model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
      temperature: 0,
      max_completion_tokens: ADMIN_OUTPUT_CAPS.classification,
      response_format: { type: 'json_object' },
    });

    // Paid for whether or not it can be read, an answer the output cap cut
    // included: counted before an unreadable one is dropped.
    const parsed = classificationOf(response.choices[0]?.message?.content);
    await logClassificationUsage(response.usage, model, title, parentName, parsed?.type ?? 'unread');
    if (!parsed) return null;

    cache.set(key, { type: parsed.type, area_km2: parsed.area_km2 });
    return parsed;
  } catch (err) {
    console.warn('[WV Extract] Classification failed for "%s":', title, err instanceof Error ? err.message : err);
    return null;
  }
}
