/**
 * Shared constants and helpers for the ExperienceList components.
 */

import type { PersonGroup } from '../../utils/personRows';

export const OUT_OF_REGION_INITIAL = 3;

/**
 * How many of an object's in-region places an open card mounts before asking.
 *
 * Twenty is more than any card a reader meets in one look and far below the
 * serial sites that made this necessary: the Historic Centre of Saint Petersburg
 * carries 112 places, and mounting them all cost 432 ms and left the card's
 * hover trailing the pointer by several rows. Discover's panel virtualises the
 * same list; here the card's height is measured by the list's own virtualiser,
 * so a cap with a way past it is the shape that fits.
 */
export const IN_REGION_INITIAL = 20;
export const ARTWORKS_INITIAL_LIMIT = 10;

/**
 * Whether a hover names an in-region place the cap is currently hiding.
 *
 * Only a hover from the *map* can: it names a place, the place's row is what
 * draws it, and a row past `IN_REGION_INITIAL` was never mounted — so without
 * this the marker for the fiftieth of the Historic Centre's ninety-three places
 * highlighted nothing, and the list centred the object's row instead of the
 * place. A hover from the list can only have come from a row already on screen.
 */
export function hoverRevealsCappedPlace(
  inRegionIds: readonly number[],
  hoveredLocationId: number | null,
  hoverSource: 'marker' | 'list' | null,
): boolean {
  if (hoverSource !== 'marker' || hoveredLocationId === null) return false;
  return inRegionIds.indexOf(hoveredLocationId) >= IN_REGION_INITIAL;
}

export function resolveLocationColor(isLocationHovered: boolean, isVisited: boolean): string {
  if (isLocationHovered) return 'primary.main';
  if (isVisited) return 'text.secondary';
  return 'text.primary';
}

/** What a kind's sections say when none of its places was listed in the year read, and some were later. */
const noneListedThen = (year: number): string => `None was listed here in ${year}. Those listed later are below.`;

/**
 * The line above a kind's sections, both lists' (#2653): as of a past year, a
 * kind that listed none of its places then and holds what was listed later
 * says so; otherwise none.
 */
export function sectionsLead(
  year: number | null, listed: number, sections: readonly { section: string }[],
): string | null {
  return year !== null && listed === 0 && sections.some(s => s.section === 'not-yet') ? noneListedThen(year) : null;
}

/** Whether a person's head folds: only one with several places. */
export const foldsPlaces = (person: PersonGroup): boolean => person.places.length > 1;
