/**
 * AI Settings Service
 *
 * Reads/writes AI model selections from the ai_settings table.
 * In-memory cache with 60s TTL to avoid DB round-trips on every AI call.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { inTransaction, pool } from '../../db/index.js';
import type { AiSettingsRow } from '../../db/schema.generated.js';
import type { ModelFeature, UnavailableMark, UnavailableSettingKey } from '@tyr/shared/aiSettings';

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

/** Per-feature default models (override the global default). */
const FEATURE_DEFAULTS: Partial<Record<ModelFeature, string>> = {
  cv_cluster_match: 'o4-mini',
  // The OpenAI half of the pair that reads a monument's dedication from its lead (ADR-0201): the model the
  // pair was measured with on #2472's 64 leads, 24 right and none wrong with Claude Haiku (#3086).
  lead_dedication: 'gpt-6-luna',
};

/** Each feature's own default model as the setting it stands for (`model.<feature>`), for a reader of the settings to show what runs. */
export function featureDefaultSettings(): Record<string, string> {
  return Object.fromEntries(Object.entries(FEATURE_DEFAULTS).map(([feature, model]) => [`model.${feature}`, model]));
}

/** Get the model ID configured for a feature. Uses per-feature default, then global default (gpt-4.1-mini). */
export async function getModelForFeature(feature: ModelFeature): Promise<string> {
  const settings = await loadCache();
  return settings.get(`model.${feature}`) ?? FEATURE_DEFAULTS[feature] ?? 'gpt-4.1-mini';
}

/** Get a raw setting value by key. */
export async function getSetting(key: string): Promise<string | undefined> {
  const settings = await loadCache();
  return settings.get(key);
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
