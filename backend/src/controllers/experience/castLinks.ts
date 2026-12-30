/**
 * A work cast more than once, read from both ends (ADR-0355): the museums that
 * hold one of its casts, on the work's card, and the other casts, on the
 * museum's work. The tie is the work's item, which its cast group holds in the
 * registry and the museum's work carries (`placeWorkTiesSql`), so nothing is
 * stored for it: *The Burghers of Calais* in Calais, London and Stanford, and
 * the Musée Rodin's own.
 */

import { rowKindJoinSql } from '../../db/membership.js';
import { linkedForReaderSql, placeClaimableSql, publishedContentSql } from '../../db/readerPredicates.js';
import { TODAY } from '../../db/readDays.js';
import { castGroupSql, placeWorkTiesSql } from '../../db/visits.js';
import { readerRegionsJsonSql } from './readerRegions.js';

/** The place under the alias `place`, shown under the kind of `kind`, as the JSON a link to it is built from. */
function linkedPlaceJsonSql(place: string, kind: string): string {
  const id = `${place}.id`;
  return `json_build_object('id', ${id}, 'name', ${place}.name, 'kind_id', ${kind}.id, 'regions', ${readerRegionsJsonSql(id)})`;
}

/**
 * The museums where a reader finds a cast of the work `place` (an int
 * expression), by name, as a JSON array of linked places: those whose offered
 * work is one object with it. Empty on a place that is no cast group.
 */
export function castMuseumsJsonSql(place: string): string {
  return `(SELECT COALESCE(json_agg(held.link ORDER BY held.name, held.id), '[]'::json)
             FROM (SELECT DISTINCT ON (cm_v.id) cm_v.id, cm_v.name, ${linkedPlaceJsonSql('cm_v', 'cm_k')} AS link
                     FROM ${placeWorkTiesSql()} cm_tie
                     JOIN treasures cm_t ON cm_t.id = cm_tie.work_id
                     JOIN experience_treasures cm_et ON cm_et.treasure_id = cm_t.id
                     JOIN experiences cm_v ON cm_v.id = cm_et.experience_id
                     ${rowKindJoinSql('cm_v', 'cm_m', 'cm_k', TODAY)}
                    WHERE cm_tie.place_id = ${place} AND ${castGroupSql(place)}
                      AND ${linkedForReaderSql('cm_v', 'cm_et')} AND ${publishedContentSql('cm_t')}
                    ORDER BY cm_v.id) held)`;
}

/**
 * The work whose cast the museum `venue` holds as its work `work` (int
 * expressions), as JSON: the work's own card, and where its other casts
 * stand, those with a pin first and then those at other museums. Null on a
 * work that is no cast group, or whose card a reader is not shown.
 */
export function otherCastsJsonSql(work: string, venue: string): string {
  return `(SELECT json_build_object(
                    'work', ${linkedPlaceJsonSql('oc_w', 'oc_k')},
                    'stands_at', ARRAY(
                      SELECT stands.name FROM (
                        SELECT oc_c.name, 0 AS nth, oc_c.id FROM experience_parts oc_p JOIN experiences oc_c ON oc_c.id = oc_p.part_id
                         WHERE oc_p.whole_id = oc_w.id AND oc_p.reason = 'copy' AND ${placeClaimableSql('oc_c')}
                        UNION
                        SELECT oc_v.name, 1, oc_v.id FROM experience_treasures oc_et JOIN experiences oc_v ON oc_v.id = oc_et.experience_id
                         WHERE oc_et.treasure_id = ${work} AND oc_v.id <> ${venue} AND ${linkedForReaderSql('oc_v', 'oc_et')}
                      ) stands ORDER BY stands.nth, stands.name, stands.id))
             FROM ${placeWorkTiesSql()} oc_tie
             JOIN experiences oc_w ON oc_w.id = oc_tie.place_id
             ${rowKindJoinSql('oc_w', 'oc_m', 'oc_k', TODAY)}
            WHERE oc_tie.work_id = ${work} AND ${castGroupSql('oc_w.id')} AND ${placeClaimableSql('oc_w')}
            ORDER BY oc_w.id LIMIT 1)`;
}
