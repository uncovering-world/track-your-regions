/**
 * How a reader reads the fields a run proposed for an object (#2650): one row
 * per field in `experience_sync_change_fields`, hanging on its change row.
 *
 * Every reader of a run's fields composes these rather than spelling the join,
 * so the shape the queue, the panel and the publish read is said once: the
 * field's name, the two values, its significance, which refusal kept it out
 * (`curatedConflict`, `held`) or why nobody was asked (`passedTheGate`), the
 * run that first asked it (`firstAsked`) and what it was read from
 * (`evidence`). A value the side held none of is left out, as a run's record
 * of it leaves it out (`undefined`, `changeRecorder.ts`).
 *
 * `ch` is the alias of an `experience_sync_changes` row in the caller's
 * statement; `where` a condition on the field row, aliased `cf`.
 */

export const CHANGE_FIELDS = 'experience_sync_change_fields';

/** A field row as the API and the publish read it: the record's shape of one field. */
const FIELD_OBJECT_SQL = `jsonb_build_object(
    'field', cf.field, 'significance', cf.significance,
    'curatedConflict', cf.curated_conflict, 'held', cf.held)
  || CASE WHEN cf.old IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('old', cf.old) END
  || CASE WHEN cf.new IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('new', cf.new) END
  || CASE WHEN cf.passed_as IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('passedTheGate', cf.passed_as) END
  || CASE WHEN cf.first_asked_sync_log_id IS NULL THEN '{}'::jsonb
          ELSE jsonb_build_object('firstAsked', cf.first_asked_sync_log_id) END
  || CASE WHEN cf.evidence IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('evidence', cf.evidence) END`;

/**
 * The change row's fields matching `where`, as a JSON list in the order of their
 * name, or NULL where none matches: the empty case is the caller's
 * to decide, as a card with nothing on it is no card.
 */
export function changeFieldsSql(ch: string, where = 'TRUE'): string {
  return `(SELECT jsonb_agg(${FIELD_OBJECT_SQL} ORDER BY cf.field)
             FROM ${CHANGE_FIELDS} cf WHERE cf.change_id = ${ch}.id AND (${where}))`;
}

/**
 * The change row's fields as a FROM item, one row each: the field row's
 * columns and, as `f`, its record's shape of one field, for a reader that walks
 * a run's fields with the rest of its statement around them.
 */
export function changeFieldEntriesSql(ch: string): string {
  return `(SELECT cf.*, ${FIELD_OBJECT_SQL} AS f FROM ${CHANGE_FIELDS} cf WHERE cf.change_id = ${ch}.id)`;
}

/** Whether the change row has a field matching `where`. */
export function hasChangeFieldSql(ch: string, where: string): string {
  return `EXISTS (SELECT 1 FROM ${CHANGE_FIELDS} cf WHERE cf.change_id = ${ch}.id AND (${where}))`;
}

/**
 * The run the newest question of this kind on the change row was first asked
 * in (ADR-0174), the date its card carries: the object's own fields' and its
 * parts' (`part_proposals()`), held or claimed. NULL where the row asks none.
 */
export function firstAskedSql(ch: string, refusal: 'held' | 'curatedConflict'): string {
  const flag = refusal === 'held' ? 'cf.held' : 'cf.curated_conflict';
  return `GREATEST(
    (SELECT max(cf.first_asked_sync_log_id) FROM ${CHANGE_FIELDS} cf WHERE cf.change_id = ${ch}.id AND ${flag}),
    (SELECT max(pp.first_asked) FROM part_proposals(${ch}.contents) pp WHERE pp.flag = '${refusal}'))`;
}
