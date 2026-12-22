/**
 * AI Settings Service
 *
 * Reads/writes AI model selections from the ai_settings table.
 * In-memory cache with 60s TTL to avoid DB round-trips on every AI call.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { inTransaction, pool } from '../../db/index.js';
import type { AiSettingsRow } from '../../db/schema.generated.js';
import {
  JEV_COMPONENT_RUNS_SETTING, MODEL_FEATURES, type ModelFeature, type UnavailableMark, type UnavailableSettingKey,
} from '@tyr/shared/aiSettings';
import { isRetiredModel } from './modelRetirement.js';

const CACHE_TTL_MS = 60_000;
let cache: Map<string, string> | null = null;
let cacheTime = 0;

async function loadCache(): Promise<Map<string, string>> {
  const now = Date.now();
  if (cache && now - cacheTime < CACHE_TTL_MS) return cache;

  const { rows } = await pool.query<Pick<AiSettingsRow, 'key' | 'value'>>(
    'SELECT key, value FROM ai_settings',
  );
  cache = new Map(rows.map(r => [r.key, r.value]));
  cacheTime = now;
  return cache;
}

function invalidateCache(): void {
  cache = null;
}

/**
 * The model a feature with no default of its own runs on: the current model of
 * gpt-4.1-mini's tier, which OpenAI retires on 2027-01-14 (#3140). Not
 * measured: no feature that falls back to it has a sample to measure on.
 */
export const DEFAULT_MODEL = 'gpt-5.4-mini';

/**
 * Per-feature default models (override the global default). ADR-0265: a default
 * moves only by a measurement on the feature's own sample, recorded on the issue
 * that moves it, and before its provider's shutdown date.
 */
const FEATURE_DEFAULTS: Partial<Record<ModelFeature, string>> = {
  // The current model of o4-mini's tier, which OpenAI no longer lists (#3140). Not measured.
  cv_cluster_match: 'gpt-5.4-mini',
  // The OpenAI half of the pair that reads a monument's dedication from its lead (ADR-0201): the model the
  // pair was measured with on #2472's 64 leads, 24 right and none wrong with Claude Haiku (#3086).
  lead_dedication: 'gpt-6-luna',
};

/** The model `feature` runs on with no choice of an admin's: its own default, or `DEFAULT_MODEL`. */
export function featureDefault(feature: ModelFeature): string {
  return FEATURE_DEFAULTS[feature] ?? DEFAULT_MODEL;
}

/** Every feature's default model as the setting it stands for (`model.<feature>`), for a reader of the settings to show what runs. */
export function featureDefaultSettings(): Record<string, string> {
  return Object.fromEntries(MODEL_FEATURES.map(feature => [`model.${feature}`, featureDefault(feature)]));
}

/**
 * The model a feature runs on: the admin's choice, unless OpenAI has retired
 * it (#3140), and otherwise the feature's default. A retired choice stays
 * stored, and AI Settings shows it as retired until an admin picks another.
 */
export async function getModelForFeature(feature: ModelFeature): Promise<string> {
  const settings = await loadCache();
  const chosen = settings.get(`model.${feature}`);
  return chosen && !isRetiredModel(chosen) ? chosen : featureDefault(feature);
}

/** Get a raw setting value by key. */
export async function getSetting(key: string): Promise<string | undefined> {
  const settings = await loadCache();
  return settings.get(key);
}

/** Whether Jev reads component candidates (#3138) and near places (#3370) by itself, the ones it is sure of answered: on unless an admin turned it off. */
export async function jevComponentRunsOn(): Promise<boolean> {
  return (await getSetting(JEV_COMPONENT_RUNS_SETTING)) !== 'off';
}

/** Get all AI settings (for admin page). */
export async function getAllSettings(): Promise<Record<string, string>> {
  const settings = await loadCache();
  return Object.fromEntries(settings);
}

/**
 * Update a single AI setting. A feature's new model clears the mark a run left
 * that its old one is no longer served (#3086), in the same transaction.
 */
export async function updateSetting(key: string, value: string): Promise<void> {
  const feature = key.startsWith('model.') ? key.slice('model.'.length) : null;
  await writeSettings({ [key]: value, ...(feature ? { [`unavailable.${feature}`]: null } : {}) });
}

/**
 * Marks that the provider no longer serves the model a run asked for a
 * feature (#3086), for AI Settings to show beside the feature's model until an
 * admin picks another or a later run is answered by it.
 */
export async function recordModelUnavailable(feature: ModelFeature, mark: Omit<UnavailableMark, 'at'>): Promise<void> {
  const key: UnavailableSettingKey = `unavailable.${feature}`;
  await writeSettings({ [key]: JSON.stringify({ ...mark, at: new Date().toISOString() } satisfies UnavailableMark) });
}

/** Clears the mark of an unserved model, once a run was answered by the feature's model. */
export async function clearModelUnavailable(feature: ModelFeature): Promise<void> {
  const key: UnavailableSettingKey = `unavailable.${feature}`;
  if ((await loadCache()).has(key)) await writeSettings({ [key]: null });
}

/**
 * Writes several settings in one transaction: a string sets a key, null
 * deletes it. A failed write leaves every key as it was.
 */
export async function writeSettings(changes: Record<string, string | null>): Promise<void> {
  await inTransaction(async (client) => {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) {
        await client.query('DELETE FROM ai_settings WHERE key = $1', [key]);
      } else {
        await client.query(
          `INSERT INTO ai_settings (key, value, updated_at)
           VALUES ($1, $2, NOW())
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
          [key, value],
        );
      }
    }
  });
  invalidateCache();
}
