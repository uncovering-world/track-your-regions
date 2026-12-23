/**
 * What each kind of a region offers to narrow by (#589, #3361): its id, the types
 * its places hold with how many each, whether some of them are of people known
 * worldwide (`narrowingOffer`), and how many places it holds. Read off the
 * region's whole list of places, not the part the map's view leaves, so a pan
 * never takes a chip away from under a choice.
 */

import { NOT_NARROWED, narrowingOffer, type Narrowing, type NarrowingOffer, type TypedRow } from './typeChoices';

export interface KindTypeEntry {
  kindId: number;
  offer: NarrowingOffer;
  /** How many places the kind holds, whatever it is narrowed to. */
  size: number;
}

interface PlaceKinds extends TypedRow {
  kind_name?: string | null;
  kinds?: ReadonlyArray<{ kind_id: number; kind_name: string; type: string | null }> | null;
}

/**
 * Per kind name, what its places offer, given what the reader `chose` there: a
 * place counts once under each of its kinds, as that kind's types (`typesOf`).
 */
export function kindTypeIndex(
  places: ReadonlyArray<PlaceKinds>, chosen: ReadonlyMap<string, Narrowing>,
): Map<string, KindTypeEntry> {
  const rows = new Map<string, { kindId: number; types: TypedRow[] }>();
  for (const place of places) {
    const kinds = place.kinds ?? [{ kind_id: place.kind_id, kind_name: place.kind_name ?? '', type: place.type ?? null }];
    for (const kind of kinds) {
      const entry = rows.get(kind.kind_name) ?? { kindId: kind.kind_id, types: [] };
      entry.types.push({
        kind_id: kind.kind_id, type: kind.type, marked_lives: place.marked_lives, person_known_worldwide: place.person_known_worldwide,
      });
      rows.set(kind.kind_name, entry);
    }
  }
  return new Map([...rows].map(([name, { kindId, types }]) =>
    [name, { kindId, offer: narrowingOffer(types, chosen.get(name) ?? NOT_NARROWED), size: types.length }]));
}

/**
 * What the list and the map narrow each kind by: the reader's choices its places
 * still offer. A kind narrowed by nothing is absent.
 */
export function effectiveNarrowings(index: ReadonlyMap<string, KindTypeEntry>): Map<string, Narrowing> {
  return new Map([...index].map(([name, { offer }]): [string, Narrowing] => [name, offer.active])
    .filter(([, { type, worldwide }]) => type !== null || worldwide));
}
