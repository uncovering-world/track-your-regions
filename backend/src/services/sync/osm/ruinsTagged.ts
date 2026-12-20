/**
 * #3135, ADR-0267 decision 4: which items an OpenStreetMap object that carries
 * them tags as a ruin, one of the three signals that tell a place's remains
 * (`places/gone.ts`, `remainsTold`). A ruin is told by `historic=ruins`, by
 * `ruins=*` other than `no` (a mapper saying the opposite), by
 * `building=ruins`, or by a `ruins:*` key, OpenStreetMap's lifecycle prefix
 * for what a feature was before it fell: St. Nicholas Church in Hamburg is
 * `historic=church` with `ruins=yes`, the Genbaku Dome `building=ruins`.
 *
 * Read off the local layer (`osm_objects`, ADR-0134), whose objects keep every
 * tag, for the items a run reads the lifetimes of, as the ruins near a place
 * are (`namedRuinsNear.ts`). With no layer in place nothing is read (null): a
 * run then reports no view of the places' ruins, and the ones they hold stay.
 */

import { pool } from '../../../db/index.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { isQid } from '../wikidataUtils.js';

/** The items among those asked whose object is tagged a ruin; null where no layer is in place. */
export type RuinsTagged = ReadonlySet<string> | null;

/** How a run reads the tags: the layer's, or none in a test that reads no layer. */
export type RuinsTaggedReader = (qids: readonly string[]) => Promise<RuinsTagged>;

export const ruinsTaggedInLayer: RuinsTaggedReader = async (qids) => {
  if (!(await layerState())) return null;
  const asked = [...new Set(qids.filter(isQid))];
  if (asked.length === 0) return new Set();
  const result = await pool.query<{ wikidata: string }>(
    `SELECT DISTINCT wikidata FROM osm_objects
      WHERE wikidata = ANY($1::text[])
        AND (tags->>'historic' = 'ruins' OR tags->>'building' = 'ruins'
             OR (tags ? 'ruins' AND tags->>'ruins' <> 'no')
             OR EXISTS (SELECT 1 FROM jsonb_object_keys(tags) AS k(key) WHERE k.key LIKE 'ruins:%'))`,
    [asked],
  );
  return new Set(result.rows.map((row) => row.wikidata));
};
