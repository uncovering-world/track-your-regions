/**
 * The AI spending limit's decision (#2930): with no ceiling set nothing is read
 * of the usage log and nothing is refused; a ceiling the spend has reached
 * refuses, the month's before the day's; a stored value that is no amount
 * reads as no ceiling; Jev's spend counts beside the logged calls' (#2955).
 * The settings, the usage log and Jev's tables are stand-ins here;
 * `spendingLimit.db.test.ts` asks the same of the tables.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const settings = new Map<string, string>();
vi.mock('./aiSettingsService.js', () => ({
  getAllSettings: vi.fn(async () => Object.fromEntries(settings)),
  writeSettings: vi.fn(async (changes: Record<string, string | null>) => {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) settings.delete(key);
      else settings.set(key, value);
    }
  }),
}));
vi.mock('./aiUsageLogger.js', () => ({ getSpendSoFar: vi.fn() }));
vi.mock('../jev/jevSpend.js', () => ({ getJevSpendSoFar: vi.fn() }));

import { getSpendSoFar } from './aiUsageLogger.js';
import { getJevSpendSoFar } from '../jev/jevSpend.js';
import {
  AISpendingLimitReached, assertWithinSpendingLimit, getSpendingLimits, setSpendingLimits, SPENDING_LIMIT_KEYS,
} from './spendingLimit.js';

const spent = (today: number, thisMonth: number) => vi.mocked(getSpendSoFar).mockResolvedValue({ today, thisMonth });
const jevSpent = (today: number, thisMonth: number) => vi.mocked(getJevSpendSoFar).mockResolvedValue({ today, thisMonth });

beforeEach(() => {
  settings.clear();
  vi.mocked(getSpendSoFar).mockReset();
  vi.mocked(getJevSpendSoFar).mockReset();
  jevSpent(0, 0);
});

describe('with no limit set', () => {
  it('refuses nothing and reads nothing of the usage log', async () => {
    spent(1_000, 10_000);
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
    expect(getSpendSoFar).not.toHaveBeenCalled();
    expect(getJevSpendSoFar).not.toHaveBeenCalled();
  });

  it('reads a stored value that is no amount as no limit', async () => {
    settings.set(SPENDING_LIMIT_KEYS.month, 'fifty dollars');
    settings.set(SPENDING_LIMIT_KEYS.day, '-5');
    expect(await getSpendingLimits()).toEqual({ day: null, month: null });
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
  });
});

describe('with a limit set', () => {
  it('counts Jev\'s spend beside the logged calls\'', async () => {
    await setSpendingLimits({ day: 5, month: 50 });
    spent(4.99, 20);
    jevSpent(0.01, 0.01);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'day' });
    jevSpent(0.009, 0.009);
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
  });

  it('lets a call through while the spend is under it', async () => {
    await setSpendingLimits({ day: 5, month: 50 });
    spent(4.99, 49.99);
    await expect(assertWithinSpendingLimit()).resolves.toBeUndefined();
  });

  it('refuses once the month has reached its limit', async () => {
    await setSpendingLimits({ day: null, month: 50 });
    spent(0, 50);
    const refusal = await assertWithinSpendingLimit().catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(AISpendingLimitReached);
    expect(refusal).toMatchObject({
      period: 'month', statusCode: 429, code: 'spending_limit',
      message: "This month's AI spending limit is reached. An admin can raise it under AI Settings.",
    });
  });

  it('refuses once today has reached its limit, with the month still under its own', async () => {
    await setSpendingLimits({ day: 5, month: 50 });
    spent(5.01, 20);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'day' });
  });

  it('names the month where both are reached, since tomorrow does not lift it', async () => {
    await setSpendingLimits({ day: 5, month: 50 });
    spent(6, 51);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'month' });
  });

  it('refuses every call under a limit of nothing', async () => {
    await setSpendingLimits({ day: 0, month: null });
    spent(0, 0);
    await expect(assertWithinSpendingLimit()).rejects.toMatchObject({ period: 'day' });
  });
});

describe('setting the limits', () => {
  it('writes a number and clears a null', async () => {
    await setSpendingLimits({ day: 2.5, month: 40 });
    expect(await getSpendingLimits()).toEqual({ day: 2.5, month: 40 });
    await setSpendingLimits({ day: null, month: 40 });
    expect(settings.has(SPENDING_LIMIT_KEYS.day)).toBe(false);
    expect(await getSpendingLimits()).toEqual({ day: null, month: 40 });
  });
});
