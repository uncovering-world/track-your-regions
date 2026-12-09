/**
 * A learned rule's words, as a request may send them: an admin typing a rule,
 * an admin saving the rule the extraction interview proposed, and a rule
 * review's replacement text all hold one bound (#2926). `rule_text` is a TEXT
 * column, so the bound is not a width: it is the refuse-the-absurd bound every
 * other free-text request field carries, and it keeps what every later
 * extraction's prompt reads to the size of a rule (`LEARNED_RULE_TEXT_MAX`,
 * `@tyr/shared/learnedRules`). `index.ts` re-exports this
 * module, so a route imports these from the barrel.
 */

import { z } from 'zod/v4';
import { COLUMN_WIDTHS } from '../db/schema.generated.js';
import { LEARNED_RULE_TEXT_MAX } from '@tyr/shared/learnedRules';
import { bodyRowIdSchema } from './rowId.js';

/** A rule's words, trimmed, never empty. */
export const learnedRuleTextSchema = z.string().trim().min(1).max(LEARNED_RULE_TEXT_MAX);

/** `POST /api/admin/ai/rules` — a rule an admin types. */
export const addLearnedRuleBodySchema = z.object({
  feature: z.string().trim().min(1).max(COLUMN_WIDTHS.ai_learned_rules.feature),
  ruleText: learnedRuleTextSchema,
  // context is a TEXT column too, held to the same bound of free text.
  context: z.string().max(LEARNED_RULE_TEXT_MAX).optional(),
});

/** `POST /api/admin/ai/rules/apply-review` — one suggestion of a rule review, as the panel sends it back. */
export const applyRuleReviewBodySchema = z.object({
  keepId: bodyRowIdSchema,
  deleteIds: z.array(bodyRowIdSchema),
  // The kept rule's new words, held to a rule's bound; empty leaves them as they are.
  replacementText: z.string().trim().max(LEARNED_RULE_TEXT_MAX).nullable().optional(),
});
