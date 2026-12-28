/**
 * The finds dug up at a site, and where each of them is shown (#894).
 *
 * A find is a museum's treasure carrying a find spot (`found_at_item`) — the Wikidata
 * discovery place the museum door stores (ADR-0058 decision 3) — and the site
 * rows those names point at are places of the Archaeology kind (`type =
 * 'site'`). Both halves are in the catalogue and, until this read, nothing
 * joined them: a traveller at Mycenae could not read that the Mask of Agamemnon
 * is in Athens, and the Rosetta Stone's row named Fort Julien as words.
 *
 * Exact match, and only that: `found_at_item` equals the id on one of the site's
 * memberships (`source_records.external_id`). A find
 * filed under a place *inside* a site — the tomb of Tutankhamun rather than the
 * Valley of the Kings, the House of the Faun rather than Pompeii — is not
 * reached, because following that relation is a source read of the spot's own
 * item, and this read is built from rows the two doors already write.
 */

import type { z } from 'zod/v4';
import type { SiteFindsResponse } from '../../api/responses/experiences.js';
import type { idParamSchema } from '../../types/index.js';
import { pictureShapeSql } from '../../db/pictureShapes.js';
import { pool } from '../../db/index.js';
import { MEMBERSHIPS, kindRecordSql, placeOfferedSql } from '../../db/membership.js';
import { siteFindOf, type SiteFindRow } from './experienceAnswerRows.js';
import { madeJsonSql } from '../../db/workColumns.js';
import { readerRegionsJsonSql } from './readerRegions.js';
// What a find of a site on view is, shared with the count on the site's row in
// a region's list, so "3 finds on view" and this list cannot disagree (#907).
import { dugUpAtSql, findOfSiteSql, venuesShowingSql } from './siteFinds.js';

/**
 * Get the finds of a place: dug up there, or taken from it by a curator's
 * confirmed link (#2242)
 * GET /api/experiences/:id/finds
 *
 * Stateless, like `/search`: every row is one a reader may open, and the same
 * to every caller. A find is listed only through a museum a reader may be sent
 * to (`siteFinds.ts`: the museum admitted and passed and still standing, the
 * link the source still places and a curator has passed, the work itself
 * passed) — and each museum carries the regions that name it to a reader (`readerRegionsJsonSql`),
 * which is what makes "shown at the Louvre" a link rather than a name. A site
 * nobody may see, a row with no find dug up there or linked to it, and an id
 * that names nothing all answer the same empty list, so the route confirms no existence.
 *
 * A site that no longer stands is not one nobody may see: a dig flooded by a
 * dam or built over is shown to a reader who asks for what is gone, and what
 * was found there is still on view — which is exactly what its card should
 * say. So the site is gated on its acceptance alone, as the count on its row
 * in a region's list is (`findsOnViewCountSql`); the museum still has to
 * stand, since a find is listed only where a traveller can go and see it.
 *
 * The way back stays closed on purpose: a find on its museum's list names a
 * lost dig as words, not a link (`found_at_site` in
 * `experienceTreasureController.ts` keeps `placeStandsSql`). A region's list
 * holds a lost place only in its kind's section at the end, closed until the
 * reader opens it, so a link from a museum would send a reader to an address
 * whose card the list does not show them.
 *
 * A museum in two kinds can be two rows until the catalogue merges them
 * (#1247) — the Naples museum holds the Farnese Hercules as an art museum and
 * as an archaeology museum — and a find shown at one building must not name it
 * twice: the venues are one per
 * `external_id`, the row of the site's own kind preferred, since that is the
 * list a traveller collecting archaeology is reading.
 */
export async function getSiteFinds(
  { params: { id: experienceId } }: { params: z.output<typeof idParamSchema> },
): Promise<SiteFindsResponse> {

  const result = await pool.query<SiteFindRow>(`
    SELECT
      t.id, t.external_id, t.name, t.treasure_type, ${madeJsonSql('t')} AS made, t.image_url,
      t.is_iconic, t.sitelinks_count,
      -- Whose photograph, for the same reason every list of works carries it
      -- (ADR-0043): a share of Commons files ask that the author be named
      -- wherever the picture appears, and this list shows it.
      t.metadata->'imageCredit' AS image_credit,
      ${pictureShapeSql('t')} AS image_shape,
      (SELECT COALESCE(json_agg(json_build_object(
                'id', v.id, 'name', v.name, 'kind_id', v.kind_id,
                'regions', ${readerRegionsJsonSql('v.id')})
              ORDER BY v.name, v.id), '[]'::json)
       FROM (
         SELECT DISTINCT ON (svm.external_id) sv.id, sv.name, svk.id AS kind_id
         ${venuesShowingSql('t')}
         -- One row per building; one sharing a kind with the site first, then
         -- the id, so the choice is total.
         ORDER BY svm.external_id,
                  EXISTS (SELECT 1 FROM ${MEMBERSHIPS} venue_kind
                            JOIN ${MEMBERSHIPS} site_kind ON site_kind.kind_id = venue_kind.kind_id
                           WHERE venue_kind.experience_id = sv.id AND site_kind.experience_id = e.id
                             AND ${kindRecordSql('venue_kind')}) DESC,
                  sv.id
       ) v) AS shown_at,
      -- Dug up here by the find's own item, or from here by a curator's link
      -- (#2242): a relief cut from a standing temple was not dug up, and the
      -- card says so. The find's item wins where both hold.
      CASE WHEN ${dugUpAtSql('e', 't')} THEN 'dug_up' ELSE 'from_site' END AS relation
    FROM experiences e
    JOIN treasures t ON ${findOfSiteSql('e', 't')}
    WHERE e.id = $1
      AND ${placeOfferedSql('e')}
    ORDER BY t.sitelinks_count DESC, t.id
  `, [experienceId]);

  return {
    experienceId,
    finds: result.rows.map(siteFindOf),
    total: result.rows.length,
  };
}
