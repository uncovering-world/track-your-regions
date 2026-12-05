/** Where a shadowed place meets the view, counted before its cards are read. */
import { bboxIntersectsSql, type Bbox } from '../../db/bboxEnvelopes.js';
import { pinsShownSql } from '../../db/placePins.js';
import { standsOnGroundSql } from '../../db/readerPredicates.js';

/** Over `e` and `scope_regions`; box at $2–$5, whole zoom at $6. */
export function tailInViewSql(box: Bbox): string {
  const intersects = (geometry: string) => bboxIntersectsSql(geometry, box, { west: 2, south: 3, east: 4, north: 5 });
  // A pin is in the region where its place is placed there, as the locations
  // batch's `in_region` reads it, so the count is the map's: a whole's pins in
  // the region, or every one of them where none is.
  const inRegion = (pin: string) => `EXISTS (SELECT 1 FROM experience_regions vr
                            WHERE vr.experience_id = ${pin}.id AND vr.region_id IN (SELECT id FROM scope_regions))`;
  const anyInRegion = `EXISTS (SELECT 1 FROM ${pinsShownSql('e.id', 'vr_pin')} WHERE ${inRegion('vr_pin')})`;
  return `CASE WHEN ${standsOnGroundSql('e')}
               THEN CASE WHEN e.shape_min_zoom <= $6
                         THEN ${intersects('ground_drawn(e.shape, e.boundary, e.path)')}
                         ELSE ${intersects('e.pin')} END
               ELSE EXISTS (SELECT 1 FROM ${pinsShownSql('e.id', 'vp')}
                             WHERE (${inRegion('vp')} OR NOT ${anyInRegion}) AND ${intersects('vp.pin')}) END`;
}
