/**
 * Which places of a region's list stand under another place of it (#3268): the towers of *Seven
 * Sisters* that are skyscrapers of the list by themselves are read under the group, so one sight is
 * counted once.
 *
 * Read off the pins the region's batch lists under each place (`useRegionLocations`), the same the map
 * draws, so the list and the map hold one answer to what is a part of what.
 */

import type { Experience } from '../api/experiences';

type Listed = Pick<Experience, 'id' | 'kind_id' | 'kinds'>;

const kindsOf = (place: Listed): readonly number[] => (place.kinds?.length ? place.kinds.map(kind => kind.kind_id) : [place.kind_id]);

/**
 * The places of `places` that are parts of others of them. In one kind, `kindId`, every such place is. Over
 * every kind (null) a part that is a sight of a kind its whole is not in stays on the list by itself:
 * Seville Cathedral is a place of worship, and its whole a World Heritage site.
 */
export function partsUnderWholes(
  places: readonly Listed[], pinsByPlace: Readonly<Record<number, readonly { id: number }[]>>, kindId: number | null,
): ReadonlySet<number> {
  const byId = new Map(places.map(place => [place.id, place]));
  const under = new Set<number>();
  for (const whole of places) {
    for (const { id } of pinsByPlace[whole.id] ?? []) {
      const part = id === whole.id ? undefined : byId.get(id);
      if (part && isSameSight(kindsOf(part), kindsOf(whole), kindId)) under.add(id);
    }
  }
  return under;
}

function isSameSight(part: readonly number[], whole: readonly number[], kindId: number | null): boolean {
  return kindId === null ? part.every(kind => whole.includes(kind)) : part.includes(kindId) && whole.includes(kindId);
}
