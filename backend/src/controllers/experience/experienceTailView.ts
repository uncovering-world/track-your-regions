/** Where a shadowed place meets the view, counted before its cards are read. */
import { bboxIntersectsSql, type Bbox } from '../../db/bboxEnvelopes.js';
import { somePointShownSql } from '../../db/placePoints.js';
import { hasPinSql, shownPointSql, standsOnGroundSql } from '../../db/readerPredicates.js';

/** Over `e` and `scope_regions`; box at $2–$5, whole zoom at $6. */
export function tailInViewSql(box: Bbox): string {
  const intersects = (geometry: string) => bboxIntersectsSql(geometry, box, { west: 2, south: 3, east: 4, north: 5 });
  // A point is in the region where its own place is placed there, as the
  // locations batch's `in_region` reads it, so the count is the map's.
  const inRegion = `EXISTS (SELECT 1 FROM experience_regions vr
                            WHERE vr.experience_id = vp.experience_id AND vr.region_id IN (SELECT id FROM scope_regions))`;
  const shown = shownPointSql('vp');
  const anyInRegion = somePointShownSql('e.id', 'vp', `${shown} AND ${inRegion}`);
  const represented = `${shown} AND (${inRegion} OR NOT ${anyInRegion})`;
  const anyShown = somePointShownSql('e.id', 'vp', shown);
  return `CASE WHEN ${standsOnGroundSql('e')}
               THEN ${anyShown} AND CASE WHEN e.shape_min_zoom <= $6
                         THEN ${intersects('ground_drawn(e.shape, e.boundary, e.path)')}
                         ELSE ${intersects('e.pin')} END
               WHEN ${anyShown}
               THEN ${somePointShownSql('e.id', 'vp', `${represented} AND ${intersects('vp.location')}`)}
               ELSE ${hasPinSql('e')} AND ${intersects('e.pin')} END`;
}
