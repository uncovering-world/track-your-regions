/**
 * The AI spending limit (#2930): a ceiling per day and one per month, in US
 * dollars, on what the OpenAI, Anthropic and Jev calls cost (`getLimitedSpend`):
 * the first two as `ai_usage_log` holds them (`getSpendSoFar`), Jev's as its
 * answers' tables do (`getJevSpendSoFar`, #2955).
 *
 * Each ceiling is an AI setting (`SPENDING_LIMIT_KEYS`), set by an admin in
 * the AI Settings page's *Spending limits* card (`setSpendingLimits`); unset
 * is no ceiling, which is the default. The check
 * (`assertWithinSpendingLimit`) runs before every new paid call, at the one
 * door each provider's SDK is called through: `chatCompletion` for OpenAI's
 * chat, the web search in `openaiShared.ts` and Claude's half of the
 * dedication pair (`leadDedicationModels.ts`). `modelCallDoors.test.ts`
 * holds every SDK call to those three files. Jev asks it once per ask
 * (`askJevChoices`).
 *
 * The check reads what is logged, so the calls in flight when the spend
 * passes a ceiling are still answered, and paid for.
 */

import { ReaderFacingError } from '../../api/readerFacingError.js';
import { getAllSettings, writeSettings } from './aiSettingsService.js';
import { getSpendSoFar } from './aiUsageLogger.js';
import { getJevSpendSoFar } from '../jev/jevSpend.js';

export type SpendingPeriod = 'day' | 'month';

/** The AI settings each ceiling is kept under, in US dollars. */
export const SPENDING_LIMIT_KEYS: Readonly<Record<SpendingPeriod, string>> = {
  day: 'spending_limit.day_usd',
  month: 'spending_limit.month_usd',
};

/** Each ceiling in US dollars, or null where none is set. */
export interface SpendingLimits {
  day: number | null;
  month: number | null;
}

const LIMIT_REACHED: Readonly<Record<SpendingPeriod, string>> = {
  day: "Today's AI spending limit is reached.",
  month: "This month's AI spending limit is reached.",
};

/**
 * A paid call refused because the spend has reached a ceiling. A route answers
 * it as a 429 with its sentence, and a batch or a run stops asking at it.
 */
export class AISpendingLimitReached extends ReaderFacingError {
  override name = 'AISpendingLimitReached';
  readonly statusCode = 429;
  readonly code = 'spending_limit';
  /** What was reached, in one sentence, for a run's status to carry. */
  readonly reached: string;

  constructor(readonly period: SpendingPeriod) {
    super(`${LIMIT_REACHED[period]} An admin can raise it under AI Settings.`);
    this.reached = LIMIT_REACHED[period];
  }
}

/** A stored ceiling as a number of dollars, or null where it is unset or reads as none. */
function limitOf(value: string | undefined): number | null {
  if (value === undefined) return null;
  const usd = Number(value);
  return Number.isFinite(usd) && usd >= 0 ? usd : null;
}

export async function getSpendingLimits(): Promise<SpendingLimits> {
  // Both from one read of the settings, so a change committed between two
  // reads never yields a pair that was never set.
  const settings = await getAllSettings();
  const day = settings[SPENDING_LIMIT_KEYS.day];
  const month = settings[SPENDING_LIMIT_KEYS.month];
  return { day: limitOf(day), month: limitOf(month) };
}

/**
 * Write both ceilings in one transaction: a number sets one, null clears it.
 * A failed write keeps both as they were, so it never leaves a ceiling unset.
 */
export async function setSpendingLimits(limits: SpendingLimits): Promise<void> {
  await writeSettings({
    [SPENDING_LIMIT_KEYS.day]: limits.day === null ? null : String(limits.day),
    [SPENDING_LIMIT_KEYS.month]: limits.month === null ? null : String(limits.month),
  });
}

/** What the limit is held to today and this month, in US dollars: every model call, and Jev's. */
export async function getLimitedSpend(): Promise<{ today: number; thisMonth: number }> {
  const [calls, jev] = await Promise.all([getSpendSoFar(), getJevSpendSoFar()]);
  return { today: calls.today + jev.today, thisMonth: calls.thisMonth + jev.thisMonth };
}

/**
 * Refuses a new paid call once today's or this month's spend has reached its
 * ceiling, the month's first, since waiting for tomorrow does not lift it.
 * With no ceiling set it reads nothing but the cached settings.
 *
 * @throws AISpendingLimitReached
 */
export async function assertWithinSpendingLimit(): Promise<void> {
  const limits = await getSpendingLimits();
  if (limits.day === null && limits.month === null) return;
  const spend = await getLimitedSpend();
  if (limits.month !== null && spend.thisMonth >= limits.month) throw new AISpendingLimitReached('month');
  if (limits.day !== null && spend.today >= limits.day) throw new AISpendingLimitReached('day');
}
