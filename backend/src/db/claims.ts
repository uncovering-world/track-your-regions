/**
 * A curator's claims on a row, read and written in one spelling (ADR-0225
 * decision 7, narrowing ADR-0029 decision 5).
 *
 * A claim is the field's value plus the field's name in the row's
 * `curated_fields`, a list of words checked against the closed lists of
 * `CLAIM_FIELDS` (`@tyr/shared/placeFields`, the CHECKs of `db/init/02-gate.sql`).
 * Four tables hold one: `experiences`, `source_records`, `experience_locations`
 * and `treasures`. Every reader asks it here, so whether the Colosseum's
 * curator-placed point is kept is the same question in the run's upsert, the
 * queue and the place card.
 *
 * The field is a literal of the closed list, interpolated as one: never a
 * value from a request. A field named at run time is bound as a parameter and
 * passed as its placeholder (`$3`), which the helpers take as it stands.
 */

/** A field, as SQL: a literal of the closed list, or a placeholder (`$3`). */
function fieldSql(field: string): string {
  if (/^\$\d+(::[a-z]+)?$/.test(field)) return `${field}::varchar`;
  if (!/^[a-z_]+(\.[A-Za-z]+)?$/.test(field)) throw new Error(`Not a claim field: ${field}`);
  return `'${field}'`;
}

/**
 * Whether the row `alias` holds a claim on `field`.
 *
 * @param alias SQL alias of a row of a table that holds claims (`e`, `m`, `el`)
 */
export function claimedSql(alias: string, field: string): string {
  return `(${fieldSql(field)} = ANY(${alias}.curated_fields))`;
}

/** Whether the row `alias` holds a claim on any of `fields`, or on any of a bound list (`$3`). */
export function anyClaimedSql(alias: string, fields: readonly string[] | string): string {
  if (typeof fields === 'string') return `(${alias}.curated_fields && ${fields}::varchar[])`;
  return `(${alias}.curated_fields && ARRAY[${fields.map(fieldSql).join(', ')}]::varchar[])`;
}

/**
 * The claims of the row `alias` with `field` among them, once: what a claiming
 * write sets `curated_fields` to.
 */
export function withClaimSql(alias: string, field: string): string {
  const named = fieldSql(field);
  return `(CASE WHEN ${named} = ANY(${alias}.curated_fields) THEN ${alias}.curated_fields
               ELSE array_append(${alias}.curated_fields, ${named}) END)`;
}

/** The claims of the row `alias` without `field`: what releasing it sets `curated_fields` to. */
export function withoutClaimSql(alias: string, field: string): string {
  return `array_remove(${alias}.curated_fields, ${fieldSql(field)})`;
}
