/**
 * The AI spending limit against PostgreSQL (#2930): the spend it is held to is
 * the sum of `ai_usage_log.total_cost` since midnight and since the first of
 * the month, as the usage page counts it, and the ceilings are AI settings an
 * admin sets and clears. The fixture's rows carry a feature of their own, and
 * every ceiling is set above what the database already holds, so whatever else
 * is logged there does not move the answer.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeSettings } from './aiSettingsService.js';
import { getSpendSoFar, logAIUsage } from './aiUsageLogger.js';
import {
  AISpendingLimitReached, assertWithinSpendingLimit, getSpendingLimits, setSpendingLimits, SPENDING_LIMIT_KEYS,
} from './spendingLimit.js';

const FEATURE = 'spending_limit_spec';
const KEYS = Object.values(SPENDING_LIMIT_KEYS);

/** A logged call of this spec's own, costing `usd`. */
const spend = (usd: number) => logAIUsage({
  feature: FEATURE, model: 'gpt-4.1-mini', apiCalls: 1, promptTokens: 1000, completionTokens: 100, totalCost: usd,
});

let saved: Array<{ key: string; value: string }> = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM ai_usage_log WHERE feature = $1', [FEATURE]);
  await setSpendingLimits({ day: null, month: null });
}

beforeAll(async () => {
  saved = (await pool.query<{ key: string; value: string }>('SELECT key, value FROM ai_settings WHERE key = ANY($1)', [KEYS])).rows;
});
beforeEach(clear);
afterAll(async () => {
  await clear();
  for (const { key, value } of saved) await pool.query('INSERT INTO ai_settings (key, value) VALUES ($1, $2)', [key, value]);
  await pool.end();
});

describe('with no limit set', () => {
  it('refuses nothing, whatever has been spent', async () => {
    await spend(9_999);
    expect(await getSpendingLimits()).toEqual({ day: null, month: null });
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
  });
});

describe('the spend a limit is held to', () => {
  it('counts this month\'s logged calls and not last month\'s', async () => {
    const before = await getSpendSoFar();
    await spend(1.25);
    await pool.query(
      `INSERT INTO ai_usage_log (feature, model, api_calls, total_cost, created_at)
       VALUES ($1, 'gpt-4.1-mini', 1, 40, date_trunc('month', CURRENT_DATE) - interval '1 day')`,
      [FEATURE],
    );
    const after = await getSpendSoFar();
    expect(after.thisMonth - before.thisMonth).toBeCloseTo(1.25, 6);
    expect(after.today - before.today).toBeCloseTo(1.25, 6);
  });
});

describe('with a limit set', () => {
  it('refuses a call once this month\'s spend reaches the month\'s limit', async () => {
    const { thisMonth } = await getSpendSoFar();
    await setSpendingLimits({ day: null, month: thisMonth + 1 });

    await spend(0.5);
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();

    await spend(0.5);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'month', statusCode: 429 });
  });

  it('refuses a call once today\'s spend reaches the day\'s limit', async () => {
    const { today } = await getSpendSoFar();
    await setSpendingLimits({ day: today + 0.25, month: null });

    await spend(0.3);
    await expect(assertWithinSpendingLimit()).rejects.toBeInstanceOf(AISpendingLimitReached);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'day' });
  });

  // Both ceilings are one write: a failed one keeps the old pair rather than
  // leaving the day's cleared and the month's never set.
  it('keeps both ceilings as they were when a write of the pair fails', async () => {
    await setSpendingLimits({ day: 0, month: null });
    // The second key's value is one Postgres refuses (a NUL byte), so the
    // write fails after the day's ceiling was already cleared inside it.
    await expect(writeSettings({ [SPENDING_LIMIT_KEYS.day]: null, [SPENDING_LIMIT_KEYS.month]: '10\u0000' })).rejects.toThrow();
    await expect(getSpendingLimits()).resolves.toEqual({ day: 0, month: null });
  });

  it('lifts the refusal once an admin clears the limit', async () => {
    await setSpendingLimits({ day: 0, month: null });
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'day' });
    await setSpendingLimits({ day: null, month: null });
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
  });
});
