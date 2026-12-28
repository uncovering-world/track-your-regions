/**
 * What a curator refused of a place's own fields (`experience_held_decisions`),
 * as everyone who must not show it, write it or ask about it again reads it.
 *
 * A refusal is about the place it was given for. A record a separation took to
 * a place of its own (ADR-0144) leaves the refusals of its values behind, so a
 * curator is asked about them there (ADR-0344); until they answer, no writer
 * may take such a value for one nobody has turned down.
 */

import { MAKERS_FIELD } from '@tyr/shared/makers';

/**
 * Whether a curator's standing answer (`answered`, a jsonb value) is about
 * the value a field row proposes (`proposed`, possibly SQL NULL), an SQL
 * expression. By value, as every answer is matched, and the makers as a set
 * (`maker_keys()`, `sameMakers`): the live service answers a list in no fixed
 * order, and a curator who kept The Thinker's foundry as *Cast by* against the run's
 * reading is not asked again when the same reading comes in another order.
 * COALESCE because a proposal can carry no value at all, which the answer
 * stores as a jsonb null.
 */
export function answeredValueSql(field: string, answered: string, proposed: string): string {
  const value = `COALESCE(${proposed}, 'null'::jsonb)`;
  return `(CASE WHEN ${field} = '${MAKERS_FIELD}' THEN maker_keys(${answered}) IS NOT DISTINCT FROM maker_keys(${value})
               ELSE ${answered} = ${value} END)`;
}

/** The answer `d` is about one of its place's own fields, not a part, a work or a kind's type. */
const OF_OWN_FIELD = (d: string) => `${d}.record_id IS NULL AND ${d}.treasure_id IS NULL AND ${d}.source_id IS NULL`;

/** It is a refusal of one. */
const REFUSES_OWN_FIELD = `${OF_OWN_FIELD('d')} AND d.answer = 'refused'`;

/**
 * The place `place` and those it was separated from, one after another, while
 * they stand apart: nearest first by `steps`, the separations between. A merge
 * takes a place's answers and records to the place it is folded into, so the
 * way goes on through one both ways, and the two are equally near; `seen` ends
 * it where it leads back.
 */
const separatedFromSql = (place: string): string => `(WITH RECURSIVE line (id, steps, seen) AS (
            SELECT ${place}, 0, ARRAY[${place}]
            UNION ALL
            SELECT next.id, line.steps + next.apart, line.seen || next.id FROM line
             CROSS JOIN LATERAL (
               SELECT sep.original_id AS id, 1 AS apart FROM experience_separations sep
                WHERE sep.separated_id = line.id AND sep.undone_at IS NULL
               UNION SELECT folded.merged_into_id, 0 FROM experiences folded
                WHERE folded.id = line.id AND folded.merged_into_id IS NOT NULL
               UNION SELECT within.id, 0 FROM experiences within WHERE within.merged_into_id = line.id) next
             WHERE next.id <> ALL (line.seen))
          SELECT id, steps FROM line)`;

/**
 * The answer `d` refuses a value of the place `place` (an SQL id): one given
 * for it, or, where nobody has answered about that field of it, for the
 * nearest place it was separated from that has an answer. A place folded into
 * another speaks for nothing: the answers a merge left on it are those the
 * surviving place had its own to (`moveHeldDecisions`).
 */
export const refusalForPlaceSql = (place: string): string => `(${REFUSES_OWN_FIELD}
         AND d.experience_id IN (SELECT id FROM ${separatedFromSql(place)} AS own_or_left)
         AND d.experience_id = (SELECT its.experience_id FROM ${separatedFromSql(place)} AS near
                                  JOIN experiences holder ON holder.id = near.id AND holder.merged_into_id IS NULL
                                  JOIN experience_held_decisions its ON its.experience_id = near.id
                                 WHERE its.field = d.field AND ${OF_OWN_FIELD('its')}
                                 ORDER BY near.steps LIMIT 1))`;

/**
 * The fields, as a change names them, in which the record `m` reports the very
 * value a curator refused for the place `place`: an array.
 */
export const refusedFieldsSql = (m: string, place: string): string => `ARRAY(
      SELECT d.field::text FROM experience_held_decisions d
        JOIN (VALUES ('name', to_jsonb(${m}.reported_name)), ('subtitle', to_jsonb(${m}.reported_subtitle)),
                     ('imageUrl', to_jsonb(${m}.reported_image_url)), ('metadata.imageCredit', ${m}.reported_image_credit),
                     ('location', CASE WHEN ${m}.reported_location IS NOT NULL THEN jsonb_build_object(
                        'lon', ST_X(${m}.reported_location), 'lat', ST_Y(${m}.reported_location)) END),
                     ('metadata.wikipediaUrl', to_jsonb(${m}.reported_wikipedia_url)),
                     ('metadata.website', to_jsonb(${m}.reported_website)), ('${MAKERS_FIELD}', ${m}.reported_makers)
             ) AS said(field, value) ON said.field = d.field
       WHERE ${refusalForPlaceSql(place)}
         AND ${answeredValueSql('d.field', 'd.value', 'said.value')})`;
