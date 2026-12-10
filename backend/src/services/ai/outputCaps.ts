/**
 * How many tokens a model may write in one answer, per admin call that had
 * no cap of its own (#2954). The rate limit and the spending limit bound how
 * many calls are made and what they cost together; a cap bounds one answer.
 *
 * Each is sized from the longest answer `ai_usage_log` holds for its feature
 * with wide room: a reasoning model (gpt-5-mini, o4-mini, which an admin may
 * pick under AI Settings) spends its reasoning inside the same cap. An answer
 * the cap cuts is counted, then read as a malformed one, which every call
 * already handles.
 * The other calls set their caps beside the call: the web search
 * (`WEB_SEARCH_MAX_OUTPUT_TOKENS`), the vision and AI match, the children and
 * hierarchy reviews, the AI geocode and the dedication pair.
 */
export const ADMIN_OUTPUT_CAPS = {
  /** O2: one region's group, its confidence and its reasoning. */
  groupSuggestion: 4_000,
  /** O3: a batch of up to 20 regions, each with its group and reasoning. */
  groupSuggestionBatch: 8_000,
  /** O4: a description for each group of a world view. */
  groupDescriptions: 8_000,
  /** O14: a suggestion for each learned rule, and a summary. */
  ruleReview: 8_000,
  /** O15: every region of a page's Regions section; the longest answer here. */
  extraction: 16_000,
  /** O16: one entity's type and area (28 tokens at most so far). */
  classification: 2_000,
  /** O17 and O18: one question with its options, or one answer's rule and guidance. */
  interview: 4_000,
} as const;
