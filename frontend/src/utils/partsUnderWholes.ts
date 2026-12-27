/**
 * Which places of a region's list stand under another place of it (#3268): the towers of *Seven
 * Sisters* that are skyscrapers of the list by themselves are read under the group, so one sight is
 * counted once.
 *
 * Read off `part_of`, which each row of the list carries, worked out by the server from the pins the map
 * draws. So a count of the region's places waits for no pins, and a region opened on its regions loads none.
 */

import type { Experience } from '../api/experiences';

type Listed = Pick<Experience, 'id' | 'kind_id' | 'kinds' | 'part_of'>;

const kindsOf = (place: Listed): readonly number[] => (place.kinds?.length ? place.kinds.map(kind => kind.kind_id) : [place.kind_id]);

/**
 * The places of `places` that are parts of others of them. In one kind, `kindId`, every such place is. Over
 * every kind (null) a part that is a sight of a kind its whole is not in stays on the list by itself:
 * Seville Cathedral is a place of worship, and its whole a World Heritage site.
 */
export function partsUnderWholes(places: readonly Listed[], kindId: number | null): ReadonlySet<number> {
  const byId = new Map(places.map(place => [place.id, place]));
  const isUnder = (part: Listed) => part.part_of?.some((id) => {
    const whole = byId.get(id);
    return whole !== undefined && isSameSight(kindsOf(part), kindsOf(whole), kindId);
  });
  return new Set(places.filter(isUnder).map(part => part.id));
}

function isSameSight(part: readonly number[], whole: readonly number[], kindId: number | null): boolean {
  return kindId === null ? part.every(kind => whole.includes(kind)) : part.includes(kindId) && whole.includes(kindId);
}
