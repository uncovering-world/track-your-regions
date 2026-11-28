/**
 * What a person or the catalogue did, as the curation log records it (ADR-0040 d7, #863, #2634). In the repository this
 * is packages/shared/src/curationLog.ts (@tyr/shared/curationLog), under the model's acts: an act on a record, a
 * statement, a question or an identifier, never an edit of a column, so its words are not today's. scripts/db-fields.mjs
 * emits curation_log's act and reason-code CHECKs and the acts curation_log_reason_required names from here, so the
 * schema keeps no copy written by hand (ADR-0065).
 */

/**
 * `curation_log.act`: an arrival or a version accepted or refused, a statement made or withdrawn, a rank, an answer to a
 * question, an item candidate, a gone region or a cycle, a merge, a separation, a hand-over, an undo, a word on an
 * identifier, and a traveller's ticks moved with a merge.
 */
export const CURATION_LOG_ACTS = [
  'arrival_accepted', 'arrival_refused', 'version_accepted', 'version_refused', 'stated', 'withdrew',
  'ranked', 'question_answered', 'candidate_answered', 'merged', 'separated', 'handed_over',
  'region_answered', 'cycle_answered', 'undone', 'identifier_settled', 'ticks_moved',
] as const;
export type CurationLogAct = (typeof CURATION_LOG_ACTS)[number];

/**
 * `curation_log.reason_code`: the short list a curator picks the why of an act from, one tap, free text only beside a
 * code (#863). 'never-built' is "Gone or not built" for a project never built: a standing place that ended is its stood
 * statement's end with its source, so no code says gone.
 */
export const CURATION_REASON_CODES = [
  'not-this-kind', 'not-worth-a-visit', 'not-one-place', 'wrong-place', 'duplicate', 'source-text', 'missing-from-rule',
  'never-gone', 'never-built', 'rebuilt', 'other',
] as const;
export type CurationReasonCode = (typeof CURATION_REASON_CODES)[number];

/**
 * The acts a curator's row carries a reason code for: every refusal, withdrawal, statement (an override, a work's
 * correction, a crowding pin), rank, word on an identifier and undo. An acceptance takes none, and nor does an answer:
 * the answer, from its ask's closed list, is its why, and a merge, a separation or a hand-over follows such an answer
 * or the statement it moves.
 */
export const REASON_REQUIRED_ACTS = [
  'arrival_refused', 'version_refused', 'withdrew', 'stated', 'ranked', 'undone', 'identifier_settled',
] as const satisfies readonly CurationLogAct[];

/**
 * The one exception: a part added to its whole or taken out of it from the Parts section, a statement or withdrawal of
 * this field naming the whole, is immediate with Undo and takes no code (its reason is optional).
 */
export const REASON_FREE_PART = {
  acts: ['stated', 'withdrew'],
  field: 'part_of',
} as const satisfies { acts: readonly CurationLogAct[]; field: string };
