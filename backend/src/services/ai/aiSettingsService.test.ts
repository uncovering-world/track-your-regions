/**
 * The AI settings read is one statement behind a 60 s cache, and the write is
 * an upsert on the key that drops the cache. These pin the SQL each sends and
 * the cache's two promises: a warm read sends nothing, a write makes the next
 * read go back to the table.
 *
 * The cache is module state, so every test loads a fresh copy of the module.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../db/index.js', () => {
  const query = vi.fn();
  // A write's transaction sends on the same mocked client, so one list holds every statement.
  return { pool: { query }, inTransaction: vi.fn(async (work: (client: { query: typeof query }) => Promise<unknown>) => work({ query })) };
});

type Query = ReturnType<typeof vi.fn>;
const load = () => import('./aiSettingsService.js');

let mockedQuery: Query;
let service: Awaited<ReturnType<typeof load>>;

beforeEach(async () => {
  vi.resetModules();
  const { pool } = await import('../../db/index.js');
  // The mocked pool outlives the module reset; its calls are cleared here.
  mockedQuery = pool.query as unknown as Query;
  mockedQuery.mockReset();
  mockedQuery.mockResolvedValue({ rows: [] });
  service = await load();
});

describe('reading a setting', () => {
  it('selects key and value from ai_settings once and serves the rest from the cache', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ key: 'model.extraction', value: 'gpt-x' }] });

    expect(await service.getModelForFeature('extraction')).toBe('gpt-x');
    expect(await service.getSetting('model.extraction')).toBe('gpt-x');
    expect(await service.getAllSettings()).toEqual({ 'model.extraction': 'gpt-x' });

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[] | undefined];
    expect(sql).toMatch(/SELECT key, value FROM ai_settings/);
    expect(params).toBeUndefined();
  });

  it('falls back to the per-feature default, then the global one', async () => {
    expect(await service.getModelForFeature('cv_cluster_match')).toBe('gpt-5.4-mini');
    expect(await service.getModelForFeature('rule_review')).toBe(service.DEFAULT_MODEL);
    expect(await service.getSetting('absent')).toBeUndefined();
  });

  it('runs a feature whose chosen model OpenAI retired on its default, and keeps the choice stored (#3140)', async () => {
    // The module the service reads, as this test's fresh copy of the service loaded it.
    const retirement = await import('./modelRetirement.js');
    mockedQuery.mockResolvedValue({ rows: [{ key: 'model.extraction', value: 'gpt-4.1' }, { key: 'model.rule_review', value: 'gpt-4.1-mini' }] });
    retirement.recordModelList([{ id: 'gpt-4.1', shutdownDate: '2027-01-14' }, { id: 'gpt-5.4-mini', shutdownDate: null }]);

    // gpt-4.1 is listed and not yet shut down; gpt-4.1-mini is no longer listed at all.
    vi.useFakeTimers({ now: Date.parse('2027-01-13T12:00:00Z') });
    expect(await service.getModelForFeature('extraction')).toBe('gpt-4.1');
    expect(await service.getModelForFeature('rule_review')).toBe(service.DEFAULT_MODEL);
    vi.setSystemTime(Date.parse('2027-01-14T00:00:00Z'));
    expect(await service.getModelForFeature('extraction')).toBe(service.DEFAULT_MODEL);
    vi.useRealTimers();
    expect(await service.getSetting('model.extraction')).toBe('gpt-4.1');
  });

  it('names each feature default as the setting it stands for, so the panel shows the model a run uses', () => {
    expect(service.featureDefaultSettings()).toMatchObject({
      'model.cv_cluster_match': 'gpt-5.4-mini', 'model.lead_dedication': 'gpt-6-luna', 'model.extraction': service.DEFAULT_MODEL,
    });
  });
});

describe('updateSetting', () => {
  it('upserts on the key with the value as the only parameters', async () => {
    await service.updateSetting('model.extraction', 'gpt-y');

    const [sql, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(sql).toMatch(/INSERT INTO ai_settings \(key, value, updated_at\)/);
    expect(sql).toMatch(/ON CONFLICT \(key\) DO UPDATE SET value = EXCLUDED\.value, updated_at = NOW\(\)/);
    expect(params).toEqual(['model.extraction', 'gpt-y']);
  });

  it('clears the mark of an unserved model with a new choice of the feature\'s model, and only then (#3086)', async () => {
    await service.updateSetting('model.lead_dedication', 'gpt-5.4-mini');
    expect(mockedQuery.mock.calls[1]).toEqual(['DELETE FROM ai_settings WHERE key = $1', ['unavailable.lead_dedication']]);

    mockedQuery.mockClear();
    await service.updateSetting('cv_pipeline_implementation', 'python');
    expect(mockedQuery.mock.calls.filter(([sql]) => /^DELETE/.test(String(sql)))).toHaveLength(0);
  });

  it('writes the mark a run leaves as the model, the reason and when (#3086)', async () => {
    await service.recordModelUnavailable('lead_dedication', { model: 'gpt-5-mini', reason: '404 deprecated' });
    const [, params] = mockedQuery.mock.calls[0] as [string, unknown[]];
    expect(params[0]).toBe('unavailable.lead_dedication');
    expect(JSON.parse(String(params[1]))).toMatchObject({ model: 'gpt-5-mini', reason: '404 deprecated', at: expect.any(String) });
  });

  it('drops the cache, so the next read goes back to the table', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [{ key: 'model.extraction', value: 'gpt-x' }] });
    await service.getSetting('model.extraction');

    await service.updateSetting('model.extraction', 'gpt-y');
    mockedQuery.mockResolvedValueOnce({ rows: [{ key: 'model.extraction', value: 'gpt-y' }] });

    expect(await service.getSetting('model.extraction')).toBe('gpt-y');
    const selects = mockedQuery.mock.calls.filter(([sql]) => /^SELECT/.test(String(sql)));
    expect(selects).toHaveLength(2);
  });
});
