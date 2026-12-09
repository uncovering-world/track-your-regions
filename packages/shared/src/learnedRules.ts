/**
 * The learned rules' rules both sides apply.
 *
 * `LEARNED_RULE_TEXT_MAX` is the longest a learned rule's words may be: the
 * request schemas refuse a longer rule, a rule review's replacement and the
 * context it is saved under (`backend/src/types/learnedRuleSchemas.ts`), the
 * proposed rule's field stops there (`ProposedRulesList`), and the
 * re-extract's guidance, which is a rule's words too, is cut to it in the
 * prompt (`aiRegionParser.ts`, #2926).
 */

export const LEARNED_RULE_TEXT_MAX = 2000;
