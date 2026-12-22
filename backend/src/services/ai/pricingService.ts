/**
 * Pricing Service for OpenAI API costs
 *
 * Loads pricing information from CSV file and provides cost calculation.
 * Can auto-update from litellm's community-maintained pricing database.
 */

import { z } from 'zod/v4';
import { ANSWER_MEGABYTES, readJsonAnswer } from '../outsideAnswer.js';
import type { PricingUpdated } from '../../api/responses/adminAi.js';
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { userAgent } from '../../config/userAgent.js';

export interface ModelPricing {
  model: string;
  inputPer1M: number;
  cachedInputPer1M: number | null;
  outputPer1M: number;
  serviceTier: string;
}

// Cache for pricing data
const pricingCache: Map<string, ModelPricing> = new Map();
let pricingLoaded = false;

/**
 * Load pricing data from CSV file
 */
export function loadPricing(): void {
  if (pricingLoaded) return;

  try {
    const __filename = fileURLToPath(import.meta.url);
    const __dirname = dirname(__filename);
    const csvPath = join(__dirname, '..', '..', 'data', 'openai_api_model_costs.csv');

    const content = readFileSync(csvPath, 'utf-8');
    const lines = content.split('\n');

    // Skip header
    for (let i = 1; i < lines.length; i++) {

      const line = lines[i].trim();
      if (!line) continue;

      const parts = line.split(',');
      if (parts.length < 7) continue;

      const [category, serviceTier, model, , inputStr, cachedInputStr, outputStr] = parts;

      // Only load text_tokens category and standard tier (or batch as fallback)
      if (category !== 'text_tokens') continue;

      const input = parseFloat(inputStr) || 0;
      const cachedInput = cachedInputStr ? parseFloat(cachedInputStr) : null;
      const output = parseFloat(outputStr) || 0;

      // Prefer standard tier, but use batch if standard not available
      const key = model;
      const existing = pricingCache.get(key);

      if (!existing || serviceTier === 'standard') {
        pricingCache.set(key, {
          model,
          inputPer1M: input,
          cachedInputPer1M: cachedInput,
          outputPer1M: output,
          serviceTier,
        });
      }
    }

    console.log(`💰 Loaded pricing for ${pricingCache.size} models`);
    pricingLoaded = true;
  } catch (error) {
    console.error('❌ Failed to load pricing data:', error instanceof Error ? error.message : error);
    // Set up some default pricing as fallback
    setDefaultPricing();
    pricingLoaded = true;
  }
}

/**
 * Set default pricing as fallback: the AI features' default models, priced
 * from OpenAI's price page on 18 December 2026 (#3140).
 */
function setDefaultPricing(): void {
  const defaults: ModelPricing[] = [
    { model: 'gpt-5.4', inputPer1M: 2.5, cachedInputPer1M: 0.25, outputPer1M: 15.0, serviceTier: 'default' },
    { model: 'gpt-5.4-mini', inputPer1M: 0.75, cachedInputPer1M: 0.075, outputPer1M: 4.5, serviceTier: 'default' },
    { model: 'gpt-6-luna', inputPer1M: 0.1, cachedInputPer1M: 0.01, outputPer1M: 0.5, serviceTier: 'default' },
  ];

  for (const pricing of defaults) {
    pricingCache.set(pricing.model, pricing);
  }
}

/**
 * Get pricing for a specific model
 */
export function getModelPricing(modelId: string): ModelPricing | null {
  loadPricing();

  // Try exact match first
  if (pricingCache.has(modelId)) {
    return pricingCache.get(modelId)!;
  }

  // Try to find a matching model by prefix
  for (const [key, pricing] of pricingCache) {
    if (modelId.startsWith(key) || key.startsWith(modelId)) {
      return pricing;
    }
  }

  return null;
}

/**
 * Whether `modelId` is a model the pricing table names as it stands, the ones
 * the AI Settings page offers. Only such a model may be chosen (#2931): the
 * lookup's prefix match and its default rate would price any other id, and the
 * AI spending limit would count it at a guess.
 */
export function isPricedModel(modelId: string): boolean {
  loadPricing();
  return pricingCache.has(modelId);
}

/**
 * Calculate cost for given token usage
 * @param webSearchUsed - if true, adds web search tool cost (per search)
 */
export function calculateCost(
  promptTokens: number,
  completionTokens: number,
  modelId: string,
  webSearchUsed: boolean = false
): { inputCost: number; outputCost: number; webSearchCost: number; totalCost: number; pricing: ModelPricing | null } {
  const pricing = getModelPricing(modelId);

  // Web search costs ~$25-30 per 1000 searches for most models
  // Approximating at $0.03 per search (based on OpenAI's Responses API pricing)
  const WEB_SEARCH_COST_PER_CALL = 0.03;

  if (!pricing) {
    // Use a reasonable default if model not found
    const defaultRate = { input: 1.0, output: 4.0 };
    const inputCost = (promptTokens / 1_000_000) * defaultRate.input;
    const outputCost = (completionTokens / 1_000_000) * defaultRate.output;
    const webSearchCost = webSearchUsed ? WEB_SEARCH_COST_PER_CALL : 0;
    return {
      inputCost,
      outputCost,
      webSearchCost,
      totalCost: inputCost + outputCost + webSearchCost,
      pricing: null,
    };
  }

  const inputCost = (promptTokens / 1_000_000) * pricing.inputPer1M;
  const outputCost = (completionTokens / 1_000_000) * pricing.outputPer1M;
  const webSearchCost = webSearchUsed ? WEB_SEARCH_COST_PER_CALL : 0;

  return {
    inputCost,
    outputCost,
    webSearchCost,
    totalCost: inputCost + outputCost + webSearchCost,
    pricing,
  };
}

/**
 * Get all loaded pricing data (exported for tests)
 */
export function getAllPricing(): ModelPricing[] {
  loadPricing();
  return Array.from(pricingCache.values());
}

// ─── Remote pricing update ──────────────────────────────────────────────────

const LITELLM_PRICING_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';

/** The one outbound call in the codebase that did not say who was making it. */
const PRICING_USER_AGENT = userAgent({ purpose: 'model pricing update' });
const PRICING_TIMEOUT_MS = 30000;

/** The prices of one model, whichever provider sells it. */
const liteLLMEntrySchema = z.object({
  input_cost_per_token: z.number().nullish(),
  output_cost_per_token: z.number().nullish(),
  cache_read_input_token_cost: z.number().nullish(),
  litellm_provider: z.string().nullish(),
  mode: z.string().nullish(),
});
type LiteLLMEntry = z.output<typeof liteLLMEntrySchema>;

/** The list: an entry per model, each held to its shape on its own, so an odd one leaves out itself alone. */
const priceListSchema = z.record(z.string(), z.unknown());

interface OpenAIModelEntry {
  model: string;
  inputPer1M: number;
  cachedInputPer1M: number | null;
  outputPer1M: number;
}

/**
 * Filter and map a single litellm entry into an OpenAI text model record.
 * Returns null if the entry should be skipped.
 */
function mapLiteLLMEntry(key: string, entry: LiteLLMEntry): OpenAIModelEntry | null {
  if (entry.litellm_provider !== 'openai') return null;
  if (entry.mode !== 'chat' && entry.mode !== 'completion') return null;
  if (!entry.input_cost_per_token || !entry.output_cost_per_token) return null;
  // Skip dated model variants (e.g., gpt-4o-2024-05-13) — keep only base names
  if (/\d{4}-\d{2}-\d{2}/.test(key)) return null;

  return {
    model: key,
    inputPer1M: Math.round(entry.input_cost_per_token * 1_000_000 * 1000) / 1000,
    cachedInputPer1M: entry.cache_read_input_token_cost
      ? Math.round(entry.cache_read_input_token_cost * 1_000_000 * 1000) / 1000
      : null,
    outputPer1M: Math.round(entry.output_cost_per_token * 1_000_000 * 1000) / 1000,
  };
}

/**
 * Extract OpenAI text model pricing entries from a raw litellm pricing map. An
 * entry of another shape is left out, as a model the list does not price is.
 */
function extractOpenAIModels(data: Record<string, unknown>): OpenAIModelEntry[] {
  const models: OpenAIModelEntry[] = [];
  for (const [key, entry] of Object.entries(data)) {
    const fitted = liteLLMEntrySchema.safeParse(entry);
    const mapped = fitted.success ? mapLiteLLMEntry(key, fitted.data) : null;
    if (mapped) models.push(mapped);
  }
  return models;
}

/**
 * Build CSV content for the given OpenAI pricing entries.
 */
function buildPricingCsv(models: OpenAIModelEntry[]): string {
  const header = 'category,service_tier,model,unit,input_usd_per_1M,cached_input_usd_per_1M,output_usd_per_1M';
  const lines = [header];
  for (const m of [...models].sort((a, b) => a.model.localeCompare(b.model))) {
    const cached = m.cachedInputPer1M !== null ? m.cachedInputPer1M.toString() : '';
    lines.push(`text_tokens,standard,${m.model},USD_per_1M_tokens,${m.inputPer1M},${cached},${m.outputPer1M}`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Persist pricing CSV to disk next to this module's data directory.
 */
function writePricingCsv(csv: string): void {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = dirname(__filename);
  const csvPath = join(__dirname, '..', '..', 'data', 'openai_api_model_costs.csv');
  writeFileSync(csvPath, csv, 'utf-8');
}

/**
 * What a reload did to the prices: models priced for the first time, and models
 * priced before whose input, cached-input or output price moved.
 */
export function pricingChanges(
  before: ReadonlyMap<string, ModelPricing>,
  after: ReadonlyMap<string, ModelPricing>,
): { added: number; changed: number } {
  let added = 0;
  let changed = 0;
  for (const [model, now] of after) {
    const was = before.get(model);
    if (!was) added++;
    else if (was.inputPer1M !== now.inputPer1M
      || was.cachedInputPer1M !== now.cachedInputPer1M
      || was.outputPer1M !== now.outputPer1M) changed++;
  }
  return { added, changed };
}

/**
 * Fetch latest OpenAI pricing from litellm's community-maintained database,
 * update the local CSV, and reload the in-memory cache.
 *
 * Returns { modelsUpdated, modelsAdded } counts.
 */
export async function updatePricingFromRemote(): Promise<PricingUpdated> {
  // Named, with a deadline: it is somebody else's file on somebody else's CDN,
  // and a hung socket here would hold an admin request open indefinitely.
  const response = await fetch(LITELLM_PRICING_URL, {
    headers: { 'User-Agent': PRICING_USER_AGENT },
    signal: AbortSignal.timeout(PRICING_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch pricing: ${response.status} ${response.statusText}`);
  }

  const data = await readJsonAnswer(response, {
    service: 'LiteLLM\'s price list', schema: priceListSchema, megabytes: ANSWER_MEGABYTES.priceList,
  });
  const openaiModels = extractOpenAIModels(data);

  if (openaiModels.length === 0) {
    throw new Error('No OpenAI models found in remote pricing data');
  }

  writePricingCsv(buildPricingCsv(openaiModels));

  // Count changes
  const oldCount = pricingCache.size;
  const oldPricing = new Map(pricingCache);

  // Reload cache
  pricingLoaded = false;
  pricingCache.clear();
  loadPricing();

  const { added, changed } = pricingChanges(oldPricing, pricingCache);

  console.log(`💰 Pricing updated: ${pricingCache.size} models (was ${oldCount}, +${added} new, ${changed} repriced)`);

  return {
    modelsUpdated: changed,
    modelsAdded: added,
    totalModels: pricingCache.size,
  };
}
