/**
 * The other World Heritage sites a candidate item for a component says it is
 * part of (#1944): a structural contradiction in the Wikidata evidence, which
 * the candidate card warns about and no batch confirms.
 *
 * An item states its whole as its own `P361`, or as the `P361` qualifier of a
 * World Heritage designation (`P1435`, the reading `partsOfSites` takes a part
 * from). Where that whole is the item of another site in the catalogue, the
 * item says it belongs elsewhere: the Church of Saint Simeon Stylites, offered
 * for 1348-001 of the Ancient Villages of Northern Syria, names Crac des
 * Chevaliers in both, and the church of Achao, offered for a church of Chiloé,
 * names Rio de Janeiro in its designation. The item is often the right one and
 * Wikidata wrong, so this is shown, never refused. A whole that is the site's
 * own item is no contradiction, under whatever number Wikidata gives it: the
 * Jesuit Missions' parts carry 291 under the site's item, which states 275.
 * It reads the local Wikidata subset, so it finds nothing before the subset's
 * first build.
 */

import { MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID, kindRecordSql } from './membership.js';
import { PART_OF_SITE_ITEM, WORLD_HERITAGE_SITE_ITEM } from '../services/sync/heritageStatements.js';
import { STANDING } from '../services/sync/subset/entities.js';

/**
 * The wholes an item states, read as `partsOfSites`
 * (`services/sync/subset/componentItems.ts`) reads a part from them: its own
 * `P361` among its best statements, or the `P361` qualifier of a World
 * Heritage designation (`P1435`) of any rank but deprecated with no end time
 * (`STANDING`). The `P361` must state no end time either, which
 * `partsOfSites` does not ask: a whole the item was part of before a
 * renomination or a split is no contradiction. `BEST` is spelled here over
 * the workbench schema, which a route's query names; `STANDING` names no
 * table.
 */
function wholesNamedSql(item: string): string {
  return `(SELECT whole.value_item AS parent
             FROM workbench.wikidata_claims whole
            WHERE whole.subject = ${item} AND whole.property = 'P361'
              AND whole.value_item IS NOT NULL AND ${STANDING('whole')}
              AND NOT EXISTS (SELECT 1 FROM workbench.wikidata_claims better
                               WHERE better.subject = whole.subject AND better.property = 'P361' AND better.rank > whole.rank)
           UNION
           SELECT qualified.parent
             FROM workbench.wikidata_claims designation
            CROSS JOIN LATERAL jsonb_array_elements_text(designation.qualifiers->'P361') AS qualified(parent)
            WHERE designation.subject = ${item} AND designation.property = 'P1435'
              AND designation.value_item IN ('${WORLD_HERITAGE_SITE_ITEM}', '${PART_OF_SITE_ITEM}')
              AND jsonb_typeof(designation.qualifiers->'P361') = 'array' AND ${STANDING('designation')})`;
}

/**
 * The other items Wikidata gives the component's own reference to (#1944), on
 * the candidate `p` (an `experience_component_item_proposals` alias) offered
 * for the record `rec`, as the finder kept them: a jsonb array of
 * `{ item, label }`, empty where none does. They hold only while they were read
 * for the reference the record states now (`carriersFor` in the proposal's
 * evidence): a component the list renumbered since the pass, or a proposal kept
 * before the pass recorded which reference, has none until the next pass reads
 * it, as any candidate a pass has not read is told nothing of them. The card's
 * warning, the batch rule and Jev's question all read this.
 */
export function referenceCarriersSql(p: string, rec: string): string {
  return `(CASE WHEN ${p}.evidence->>'carriersFor' = ${rec}.external_id
                THEN COALESCE(${p}.reference_carriers, '[]'::jsonb) ELSE '[]'::jsonb END)`;
}

/**
 * The other World Heritage sites the item `item`, offered for the record
 * `rec`, says it is part of, as a jsonb array of `{ item, name }`: the whole's
 * Wikidata item and the site's name, by name; empty where it names none.
 * A site is found by containment (`@>`), which the GIN index on
 * `source_records.wikidata_items` answers; `= ANY(...)` would read every
 * World Heritage site once per candidate (#2728).
 */
export function candidateOtherSitesSql(item: string, rec: string): string {
  return `COALESCE((SELECT jsonb_agg(jsonb_build_object('item', other.parent, 'name', other.name) ORDER BY other.name, other.parent)
      FROM (SELECT DISTINCT named.parent, site.name
              FROM ${wholesNamedSql(item)} named
              JOIN ${MEMBERSHIPS} site_rec
                ON site_rec.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND ${kindRecordSql('site_rec')}
               AND site_rec.wikidata_items @> ARRAY[named.parent::text]
              JOIN experiences site ON site.id = site_rec.experience_id AND site.merged_into_id IS NULL
             WHERE site.id <> ${rec}.whole_id
               AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own
                                WHERE own.experience_id = ${rec}.whole_id AND own.source_id = ${WORLD_HERITAGE_SOURCE_ID}
                                  AND named.parent = ANY(own.wikidata_items))) other),
    '[]'::jsonb)`;
}
