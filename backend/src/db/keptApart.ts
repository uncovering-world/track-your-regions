/**
 * Whether a curator has said that two of some places are not one place (#3428):
 * what no automatic join may answer the other way (ADR-0046 decision 4,
 * ADR-0144). Three acts say so, and each stands until a curator takes it back:
 *
 * - a merge undone (`experience_merges`), which is the word that the two are
 *   not one;
 * - *two places* answered on a near pair (`experience_merge_proposals`). The
 *   catalogue's own *two places* is no such word: it rests on the two holding
 *   different items, which an item that arrives on both changes;
 * - a kind's record separated into a place of its own
 *   (`experience_separations`). The catalogue's own separation (ADR-0301) is no
 *   such word: it rests on the item refused for the part, which a curator may
 *   take back.
 *
 * The two are found by their places, never by the row of the question, and a
 * word on a place folded into one of them holds for what that place became part
 * of: both readers below follow the folds. This is
 * the one statement of the rule: the join of two places on one item, its merge,
 * and the join of a famous person's marker with their house all read it here.
 */

import type { PoolClient } from 'pg';
import { separatedByCatalogueSql } from './separations.js';

/** Every pair of places a curator said are two, as `one` and `other`, in no order. */
const KEPT_APART = `(
    SELECT survivor_id AS one, folded_id AS other FROM experience_merges WHERE undone_at IS NOT NULL
     UNION ALL
    SELECT place_a, place_b FROM experience_merge_proposals WHERE answer = 'two' AND NOT answered_by_catalogue
     UNION ALL
    SELECT original_id, separated_id FROM experience_separations sep WHERE undone_at IS NULL AND NOT ${separatedByCatalogueSql('sep')})`;

/** The places a curator said the place `id` (an SQL expression) is not, as an `int[]`, with what each has become part of. */
export const placesApartFromSql = (id: string): string => `ARRAY(
  WITH RECURSIVE kept (one, other) AS ${KEPT_APART},
  held (id) AS (
    SELECT ${id}
     UNION
    SELECT folded.id FROM held JOIN experiences folded ON folded.merged_into_id = held.id),
  away (id) AS (
    SELECT kept.one + kept.other - held.id FROM held JOIN kept ON held.id IN (kept.one, kept.other)
     UNION
    SELECT gone.merged_into_id FROM away JOIN experiences gone ON gone.id = away.id WHERE gone.merged_into_id IS NOT NULL)
  SELECT away.id FROM away WHERE away.id <> ${id})`;

/** Whether a curator keeps two of the places `ids` (an SQL `int[]`) apart. */
export const curatorKeepsApartSql = (ids: string): string => `EXISTS (
  WITH RECURSIVE held (place, id) AS (
    SELECT place, place FROM unnest(${ids}) AS place
     UNION
    SELECT held.place, folded.id FROM held JOIN experiences folded ON folded.merged_into_id = held.id)
  SELECT 1
    FROM held one JOIN ${KEPT_APART} apart ON apart.one = one.id JOIN held other ON other.id = apart.other
   WHERE other.place <> one.place)`;

/**
 * Whether a curator keeps two places apart, asked under the locks the caller
 * holds on both: a run chose what it joins before it took them, and a curator
 * may have answered since.
 */
export async function curatorKeepsApart(client: Pick<PoolClient, 'query'>, first: number, second: number): Promise<boolean> {
  const { rows } = await client.query<{ apart: boolean }>(`SELECT ${curatorKeepsApartSql('$1::int[]')} AS apart`, [[first, second]]);
  return rows[0].apart;
}

/** Whether the catalogue's own join of two places on one item is refused (`curatorKeepsApart`). A curator's own merge never is. */
export async function joinKeptApart(
  client: Pick<PoolClient, 'query'>, reason: string, first: number, second: number,
): Promise<boolean> {
  return reason === 'equal_wikidata_item' && curatorKeepsApart(client, first, second);
}
