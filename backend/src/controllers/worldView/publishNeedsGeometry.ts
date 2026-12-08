/**
 * A world view is made visible to everyone only once every region in it has
 * something on the map (#2631): bricks or an outline, `region_placeable()`
 * (ADR-0219 decision 7). A region with neither is a name a traveller could
 * read in a list and find nowhere on the map, could not tick, and could not
 * carry a tick from to another view.
 *
 * Only the move from hidden to visible is refused. Hiding a view, or editing
 * a visible one's name or description, never is: a visible view that loses a
 * region's geometry afterwards is the Catalogue Checks' to report
 * (`public-view-region-without-geometry`), not this refusal's.
 */

import { pool } from '../../db/index.js';
import type { RegionsRow } from '../../db/schema.generated.js';
import { Refusal } from '../../middleware/errorHandler.js';

/** The most regions a refusal names; the rest are counted in `total`. */
const REGIONS_NAMED = 50;

/** Why a refusal was sent, for the settings dialog to branch on. */
const REGIONS_WITHOUT_GEOMETRY = 'regions-without-geometry';

/** A region with nothing on the map, and how many the view holds. */
type HollowRegionRow = Pick<RegionsRow, 'id' | 'name'> & { total: number };

/**
 * Refuses making `worldViewId` visible while it is hidden and any of its
 * regions holds neither bricks nor an outline. The refusal answers 409 with
 * the sentence, `code`, `total` and the first `REGIONS_NAMED` regions by
 * name, each `{ id, name }`. A view already visible, and the default view,
 * which holds no regions, pass.
 */
export async function refuseHollowPublish(worldViewId: number): Promise<void> {
  const { rows } = await pool.query<HollowRegionRow>(
    `SELECT r.id, r.name, (count(*) OVER ())::int AS total
       FROM world_views w
       JOIN regions r ON r.world_view_id = w.id
      WHERE w.id = $1
        AND NOT w.is_public
        AND NOT region_placeable(r.id)
      ORDER BY r.name, r.id
      LIMIT $2`,
    [worldViewId, REGIONS_NAMED],
  );
  if (rows.length === 0) return;
  const total = rows[0].total;
  throw new Refusal(409, {
    error: `This world view cannot be made visible while ${total.toLocaleString('en')} of its regions `
      + `${total === 1 ? 'has' : 'have'} nothing on the map.`,
    code: REGIONS_WITHOUT_GEOMETRY,
    total,
    regions: rows.map(({ id, name }) => ({ id, name })),
  });
}
