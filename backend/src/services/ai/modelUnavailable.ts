/**
 * A model the provider no longer serves (#3086): OpenAI answers a retired or
 * unknown model with 404 (`gpt-5-mini` since December 2026), and Anthropic
 * does the same. Every later call to that model fails the same way, so a pass
 * stops asking it, says so on its run, and leaves the mark AI Settings shows
 * (`recordModelUnavailable` in `aiSettingsService.ts`).
 */

/** Whether a provider's error says the model asked for is not served. */
export function isModelUnavailable(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 404;
}

/** A model a pass found unserved, and the provider's words for why. */
export interface UnavailableModel {
  model: string;
  reason: string;
}
