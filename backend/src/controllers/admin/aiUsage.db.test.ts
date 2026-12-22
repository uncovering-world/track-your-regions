/**
 * The usage page's limits against PostgreSQL (#2930): `GET /api/admin/ai/usage`
 * answers the AI spending limits an admin set through
 * `PUT /api/admin/ai/spending-limits` beside today's and this month's spend,
 * as the limit counts it (`spendingLimit.db.test.ts`): the logged calls',
 * and with Jev's added, the spend the limits are held to (#2955). The fixture's rows carry
 * a feature of their own; the limits are put back as they were.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { getSpendSoFar, logAIUsage } from '../../services/ai/aiUsageLogger.js';
import { JEV_ASKED_TABLES, getJevSpendSoFar } from '../../services/jev/jevSpend.js';
import { SPENDING_LIMIT_KEYS, setSpendingLimits } from '../../services/ai/spendingLimit.js';
import { getAIUsage, updateSpendingLimits } from './aiController.js';

const FEATURE = 'usage_page_spec';
const KEYS = Object.values(SPENDING_LIMIT_KEYS);

let saved: Array<{ key: string; value: string }> = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM ai_usage_log WHERE feature = $1', [FEATURE]);
  await setSpendingLimits({ day: null, month: null });
}

beforeAll(async () => {
  saved = (await pool.query<{ key: string; value: string }>('SELECT key, value FROM ai_settings WHERE key = ANY($1)', [KEYS])).rows;
  await clear();
});
afterAll(async () => {
  await clear();
  for (const { key, value } of saved) await pool.query('INSERT INTO ai_settings (key, value) VALUES ($1, $2)', [key, value]);
  await pool.end();
});

describe('the usage page', () => {
  it('answers no limit where none is set', async () => {
    expect((await getAIUsage()).spendingLimits).toEqual({ day: null, month: null });
  });

  it('answers the limits an admin set beside today\'s and this month\'s spend', async () => {
    expect(await updateSpendingLimits({ body: { day: 5, month: 50 } })).toEqual({ day: 5, month: 50 });
    await logAIUsage({ feature: FEATURE, model: 'gpt-4.1-mini', apiCalls: 1, promptTokens: 1000, completionTokens: 100, totalCost: 0.75 });
    const usage = await getAIUsage();
    expect(usage.spendingLimits).toEqual({ day: 5, month: 50 });
    const { today, thisMonth } = await getSpendSoFar();
    expect(usage.today).toBeCloseTo(today, 6);
    expect(usage.thisMonth).toBeCloseTo(thisMonth, 6);
    const jev = await getJevSpendSoFar();
    expect(usage.limitedSpend.today).toBeCloseTo(today + jev.today, 6);
    expect(usage.limitedSpend.thisMonth).toBeCloseTo(thisMonth + jev.thisMonth, 6);
  });

  it('clears one limit and keeps the other', async () => {
    expect(await updateSpendingLimits({ body: { day: null, month: 50 } })).toEqual({ day: null, month: 50 });
    expect((await getAIUsage()).spendingLimits).toEqual({ day: null, month: 50 });
  });

  it('counts every table that keeps what a Jev answer cost toward the limit', async () => {
    const { rows } = await pool.query<{ table_name: string }>(`
      SELECT table_name FROM information_schema.columns
       WHERE table_schema IN ('public', 'workbench') AND column_name IN ('input_tokens', 'asked_at')
       GROUP BY table_name HAVING count(*) = 2
       ORDER BY table_name`);
    expect(rows.map((row) => row.table_name)).toEqual([...JEV_ASKED_TABLES].sort());
  });
});
