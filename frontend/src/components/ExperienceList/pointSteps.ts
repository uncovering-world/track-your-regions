/**
 * The steps an open part of a long object goes through (#1271): its object's
 * parts in the region, or, for a part outside it, the parts of its group of the
 * card's list — Italy's pile dwellings, from one of them.
 */

import { groupParts } from '../../utils/partGroups';

/**
 * Above this many places a card offers a search, a "with a photo" filter and
 * groups for the places outside the region (#1271): Prehistoric Pile Dwellings
 * around the Alps lists 111, and a flat list of 109 outside Aargau is a list
 * nobody reads. At ten or fewer, the list is already all of it.
 */
export const CARD_BROWSE_THRESHOLD = 10;

export interface PointSteps {
  ids: readonly number[];
  /** Where the steps go: `in Lombardy`. */
  within: string;
}

/**
 * `places` are the object's pins in the region's batch; `paths` the region path
 * of each, from the card's own read of its places (`cardPlacesQuery`, #657), or
 * undefined while that read has not answered. A part outside the region has no
 * steps until it has: a path not read is not a part placed in no region.
 */
export function pointStepsOf(
  places: readonly { id: number; in_region: boolean }[],
  pointId: number,
  regionName: string | undefined,
  paths: ReadonlyMap<number, string | null> | undefined,
): PointSteps | null {
  const inRegion = places.filter(loc => loc.in_region);
  if (inRegion.some(loc => loc.id === pointId)) {
    return { ids: inRegion.map(loc => loc.id), within: `in ${regionName ?? 'this region'}` };
  }
  if (places.length <= CARD_BROWSE_THRESHOLD || !paths) return null;
  const outside = places.filter(loc => !loc.in_region).map(loc => ({ ...loc, regionPath: paths.get(loc.id) ?? null }));
  const group = groupParts(outside).find(g => g.parts.some(loc => loc.id === pointId));
  return group ? { ids: group.parts.map(loc => loc.id), within: `in ${group.label}` } : null;
}
