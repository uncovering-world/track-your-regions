/**
 * The review queue's card for a place some component of which the list placed
 * only roughly (#1853, `roughRecordOpenSql`): one card per place answering for
 * such components (`recordAnswererSql`: the serial site, or a part with a kind
 * of its own), a row per component's record, with what says where it may
 * really stand. Each hint carries where it comes from and how far from the
 * component's place: `item`, `osm-ref` and `osm-name` as the *Find component
 * items* pass worked them out (`pointHints.ts`, `experience_point_hints`), and
 * `candidate`, an item the component-item finder proposes for it and nobody
 * has answered, which no other component holds (`candidateHintsSql`), read
 * from its proposal. A candidate within `COPIED_COORDINATE_M` of the place's
 * coordinate is that coordinate copied and is left out, as the pass leaves out
 * its own.
 *
 * The answer is the curator's correction of the component's place: a hint's
 * coordinate, one placed by hand, or the list's coordinate kept, each a claim
 * on the place's coordinate, which closes the question.
 */

import type { QueryResult } from 'pg';
import { pool } from '../../db/index.js';
import { recordsAnsweredUnderSql, rowKindJoinSql } from '../../db/membership.js';
import { recordRoughSql } from '../../db/placePins.js';
import { lifecycleSelectSql } from '../../db/readerPredicates.js';
import { TODAY } from '../../db/readDays.js';
import { SITE_POINTS } from './reviewQueueComponentItems.js';
import { objectContextSelectSql } from './reviewQueueContext.js';
import { approximatePointAskedSql, approximatePointsOpenSql, candidateHintsSql } from './reviewQueuePredicates.js';
import { namesAskedSql } from '../../services/sync/pointHints.js';

/**
 * The candidate items that are hints of the component record `rec` of the
 * place `pl`, as the hint rows of `HINTS`: what the component-items card reads
 * to find the *Where is it?* card's reading of one of its candidates
 * (`candidateReading.ts`).
 */
export const CANDIDATE_HINTS = `
  SELECT 'candidate' AS source, p.wikidata_item AS ref, p.item_label AS label, p.item_location AS at,
         round(ST_Distance(p.item_location::geography, pl.location::geography))::int AS metres, NULL::jsonb AS tags
    ${candidateHintsSql('p', 'rec', 'pl')}`;

/**
 * Every hint of the component record `rec` of the place `pl`, with its
 * distance from the place and, for an OpenStreetMap object, its tags: what the
 * card lists and what Jev is asked about (`pointHintSuggestionController.ts`).
 */
export const HINTS = `
  SELECT h.source, h.ref, h.label, h.location AS at, h.metres, h.tags
    FROM experience_point_hints h WHERE h.record_id = rec.id
  UNION ALL ${CANDIDATE_HINTS}`;

/** A component's hints, the component's own reference first, nearest first within each source. */
const HINTS_OF_RECORD = `(SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'source', h.source, 'ref', h.ref, 'label', h.label,
           'latitude', ST_Y(h.at), 'longitude', ST_X(h.at), 'metres', h.metres)
         ORDER BY array_position(ARRAY['osm-ref', 'party', 'item', 'candidate', 'osm-name'], h.source), h.metres), '[]'::jsonb)
       FROM (${HINTS}) h)`;

/** Every component the place answers for asked about (`hinted`) or listed (not), in the list's order, with its hints. */
const approximatePoints = (hinted: boolean) => `(SELECT jsonb_agg(jsonb_build_object(
           'recordId', rec.id,
           'placeId', pl.id,
           'name', pl.name,
           'ref', rec.external_id,
           'latitude', ST_Y(pl.location),
           'longitude', ST_X(pl.location),
           'reason', ${recordRoughSql('rec', 'pl')},
           'hints', ${HINTS_OF_RECORD},
           -- Asked of the full OpenStreetMap from the card with the place's
           -- name and coordinate as they are (pointNamesakes.ts, #2243): the
           -- card offers the question only where it has not been.
           'namesAsked', EXISTS (SELECT 1 FROM experience_point_name_asks a
                                  WHERE a.record_id = rec.id AND ${namesAskedSql('a', 'pl')}))
         ORDER BY rec.listing_ordinal NULLS LAST, rec.id)
       FROM ${recordsAnsweredUnderSql('e.id', 'rec')}
       JOIN experiences pl ON pl.id = rec.experience_id
      WHERE ${approximatePointAskedSql(hinted, 'rec', 'pl')})`;

/**
 * The cards of `ids`: the components something says where they may stand on
 * `approximate-points`, the ones nothing does on `approximate-unhinted`
 * (#1903), which the same card answers by keeping or placing each by hand.
 */
export async function queryApproximatePoints(ids: number[], hinted = true): Promise<QueryResult> {
  return pool.query(`
    SELECT e.id, mk.external_id, e.name, mk.kind_id, kd.name AS kind_name, mk.type AS kind_type,
           ${lifecycleSelectSql()}, ${objectContextSelectSql()},
           '${hinted ? 'approximate-points' : 'approximate-unhinted'}' AS kind, NULL::jsonb AS proposed,
           ${approximatePoints(hinted)} AS approximate_points,
           ${SITE_POINTS} AS site_points
      FROM experiences e
      ${rowKindJoinSql('e', 'mk', 'kd', TODAY)}
     WHERE e.id = ANY($1::int[])
       AND ${approximatePointsOpenSql('e', hinted)}
     ORDER BY e.id
  `, [ids]);
}
