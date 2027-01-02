/**
 * Builds the marker set the map renders — one pin per place a reader may go
 * to, in-region when the object has any there. Below the heatmap threshold the
 * same set is what the density is computed from, so the heat now says where the
 * *places* are rather than where their objects were pinned.
 *
 * A module of its own so it can be exercised without a map. The marker set is a
 * pure function of the experiences, their locations and which kind groups are
 * expanded, and it is what the list-to-map hover resolves an experience against
 * — a marker that is not built is a row whose hover does nothing.
 */

import type { Experience, ExperienceLocation, HeldGround } from '../../api/experiences';
import type { GroundedPlace } from './groundLayers';
import { locationLabel, pinLabel } from '../../utils/locationLabel';
import { dotWords, type DotWords } from './dotWords';
import { ownPoint } from '../../utils/placePosition';
import { nameInKind, placeKindNames } from '../../utils/placeKinds';
import { keeps, type Narrowing } from '../../utils/typeChoices';

const NOT_ONE_NARROWED: ReadonlyMap<string, Narrowing> = new Map();
const NO_GROUNDS: Readonly<Record<number, HeldGround>> = {};

/**
 * The places an object is drawn as: the ones in this region, or all of them when
 * none is.
 *
 * Every surface asks this — the builder, the highlight layer, the fly-to, the
 * list's view filter — and each answering it privately is how they drift apart:
 * an object with five places of which one is in region draws one pin, and a
 * fly-to that framed all five would take the reader away from it.
 *
 * Everything out of region is what a curator's hand assignment looks like:
 * `assignExperienceToRegion` writes `experience_regions` and nothing else, and
 * the reason to assign by hand is that spatial containment missed the point.
 * Drawing nothing for those left the row without a marker, so hovering it painted
 * nothing and left the previous row's ring standing in for it.
 */
export function representablePlaces(
  locations: ExperienceLocation[] | undefined,
): ExperienceLocation[] {
  if (!locations || locations.length === 0) return [];
  const inRegion = locations.filter(loc => loc.in_region);
  return inRegion.length > 0 ? inRegion : locations;
}

export interface MarkerData {
  id: string;
  /** The place the pin opens: the pin's own place where it is listed, else the object that lists it. */
  experienceId: number;
  /**
   * Every listed object the pin is a place of, the one it opens first. One
   * place is one pin (#2122): Seville Cathedral is a place of worship of its own
   * and a part of its World Heritage site, and both rows hover and select it.
   */
  experienceIds: readonly number[];
  /** The place the pin is, as the batch's row names it (ADR-0232 decision 3); null for a stand-in at the object's coordinate. */
  locationId: number | null;
  experience: Experience;
  longitude: number;
  latitude: number;
  locationName: string | null;
  /** What the label at the pin and its card call it (`dotWords`). */
  words: DotWords;
  /** The batch's row a pin draws, for its own picture (#1270); null for a stand-in at the object's coordinate. */
  location?: ExperienceLocation | null;
  /**
   * The outline or line the place stands on in place of a coordinate (#2652):
   * the pin is drawn below its zoom and the ground from it, once the view has
   * read the outline or line (ADR-0241). The object's own, or the one of its
   * places this pin is (ADR-0242). Absent on a pin drawn at every zoom.
   */
  ground?: HeldGround;
}

/** Whether a pin is of any of these places, whichever of its objects it opens first. */
export const isPinOfAny = ({ experienceIds }: Pick<MarkerData, 'experienceIds'>, placeIds: ReadonlySet<number>): boolean =>
  experienceIds.some(id => placeIds.has(id));

/**
 * Whether the map draws a place: while one of its kinds is on screen, the one the reader chose or
 * any, and is not narrowed to a type the place is not of there (#589, #3361). A row cached from
 * before the `kinds` field is judged by its own; one with an empty list is on no map (#1275).
 */
export function isPlaceShown(
  exp: Experience, onlyKindId: number | null, kindNarrowings: ReadonlyMap<string, Narrowing>,
): boolean {
  const kinds = exp.kinds ?? [{ kind_id: exp.kind_id, kind_name: exp.kind_name || 'Experiences', type: exp.type }];
  return kinds.some((kind) => {
    if (onlyKindId !== null && kind.kind_id !== onlyKindId) return false;
    const by = kindNarrowings.get(kind.kind_name);
    return by === undefined || keeps(by, { ...kind, marked_lives: exp.marked_lives, person_known_worldwide: exp.person_known_worldwide });
  });
}

/**
 * The pin of a place whose points the region's batch does not hold — not loaded
 * yet, or loaded and empty for this row — at the place's own coordinate. `[]`
 * is not `undefined`, so a guard on `!locations` alone dropped such a row with
 * no marker and no error, which is a row whose hover does nothing.
 *
 * None for a whole: it has no coordinate a traveller can go to (#2122), only
 * its places, and they are drawn once the batch holds them.
 */
function standInMarkers(exp: Experience): MarkerData[] {
  const own = ownPoint(exp);
  if (!own) return [];
  return [{
    id: String(exp.id),
    experienceId: exp.id,
    experienceIds: [exp.id],
    locationId: null,
    experience: exp,
    longitude: own[0],
    latitude: own[1],
    locationName: null,
    words: dotWords(exp, null, 1),
  }];
}

/**
 * A pin per place, which is what an object is (ADR-0028 decision 1). Drawing one
 * of them made Gondwana's forty components a single dot a reader had to click to
 * learn anything from, and which dot that was — the lowest-ordinal in-region
 * place — was a question the builder had to answer and nobody could see.
 *
 * One of the object's places standing on its own outline (`grounds`, keyed by
 * the place) is its pin until that outline's zoom and the outline from it
 * (ADR-0242): Britz's Hufeisensiedlung among the Berlin estates. The object's
 * own pin, where a whole holds one, stays a pin over its outline.
 */
function placeMarkers(
  exp: Experience, places: ExperienceLocation[], objectPoints: number, grounds: Readonly<Record<number, HeldGround>>,
): MarkerData[] {
  return places.map(loc => {
    const ground = loc.id === exp.id ? undefined : grounds[loc.id];
    return {
      id: `${exp.id}-${loc.id}`,
      experienceId: exp.id,
      experienceIds: [exp.id],
      locationId: loc.id,
      experience: exp,
      longitude: ground ? ground.pin[0] : loc.longitude,
      latitude: ground ? ground.pin[1] : loc.latitude,
      // The one rule a pin and a highlight dot share (#1268).
      locationName: pinLabel(loc, objectPoints),
      // At its own pin the object is itself, whatever the row calls the point
      words: dotWords(exp, loc.own_pin ? null : loc, objectPoints),
      location: loc,
      ...(ground ? { ground } : {}),
    };
  });
}

/**
 * The one pin of a place standing on its own outline or line (ADR-0218 decision
 * 5): at its pin, which the database put on the outline's surface or on the
 * line nearest its middle. It is the place's own pin, so the row listing it
 * (`own_pin`) folds into it, and it is never "about here": it stands on the
 * place's own ground.
 */
function groundPin(exp: Experience, ground: HeldGround, locations: ExperienceLocation[] | undefined): MarkerData {
  const own = locations?.find(loc => loc.own_pin) ?? (locations?.length === 1 ? locations[0] : undefined);
  return {
    id: String(exp.id),
    experienceId: exp.id,
    experienceIds: [exp.id],
    locationId: own?.id ?? null,
    experience: exp,
    longitude: ground.pin[0],
    latitude: ground.pin[1],
    locationName: null,
    words: dotWords(exp, null, 1),
    location: own ? { ...own, approximate: null } : null,
    ground,
  };
}

/**
 * Adds a pin, or folds it into the pin already drawn for its place. One place
 * two listed objects show — a part that is a place of its own kind too — is one
 * pin, and it opens the place itself (#2122): the object
 * the region's batch lists it under as its own pin (`own_pin`), not the one
 * that lists it for a place below it (#2534). Whether either is made of parts
 * does not tell them apart once a part is a whole itself. Where neither row
 * says it is the owner, the pin opens the object drawn first.
 */
function drawOnce(byPlace: Map<number | string, MarkerData>, pin: MarkerData): void {
  // A stand-in at the object's own coordinate names no place, so nothing else is its pin.
  const key = pin.locationId ?? pin.id;
  const earlier = byPlace.get(key);
  if (!earlier) {
    byPlace.set(key, pin);
    return;
  }
  const ownFirst = pin.location?.own_pin === true && earlier.location?.own_pin !== true;
  const [kept, other] = ownFirst ? [pin, earlier] : [earlier, pin];
  byPlace.set(key, {
    ...kept,
    experienceIds: ownFirst ? [pin.experienceId, ...earlier.experienceIds] : [...earlier.experienceIds, pin.experienceId],
    words: withWhole(kept, other),
  });
}

/** A place that is listed by itself says the whole that lists it too, as its other parts do. */
function withWhole(kept: MarkerData, other: MarkerData): DotWords {
  const isOwnPin = kept.location?.own_pin === true || kept.locationId === kept.experienceId;
  if (!isOwnPin || kept.words.under !== null || !other.words.isPart) return kept.words;
  return { ...kept.words, under: other.words.under };
}

export function buildExperienceMarkers(
  experiences: Experience[],
  locationsByExperience: Record<number, ExperienceLocation[]>,
  onlyKindId: number | null = null,
  kindNarrowings: ReadonlyMap<string, Narrowing> = NOT_ONE_NARROWED,
  grounds: Readonly<Record<number, HeldGround>> = NO_GROUNDS,
): MarkerData[] {
  // No cap. A cap silently breaks the list-to-map hover for everything past it:
  // the highlight resolves an experience through this set and returns without a
  // sound when it is absent. A region with 200 experiences had hover working for
  // the first hundred rows and doing nothing at all for the rest.
  //
  // The heatmap is what makes the full set affordable to *render* below its
  // threshold; above it every place is drawn as its own marker. Hover costs one
  // scan of this array either way — it resolves markers directly rather than
  // searching what the map currently draws.
  const byPlace = new Map<number | string, MarkerData>();
  for (const exp of experiences) {
    if (!isPlaceShown(exp, onlyKindId, kindNarrowings)) continue;

    const locations = locationsByExperience[exp.id];
    // A place standing on its own ground is one pin there; a whole of parts
    // keeps its parts' pins beside its outline (#2122), each of them standing
    // on its own ground where it does (ADR-0242).
    const ground = exp.has_parts ? undefined : grounds[exp.id];
    if (ground) {
      drawOnce(byPlace, groundPin(exp, ground, locations));
      continue;
    }
    const pins = locations?.length
      ? placeMarkers(exp, representablePlaces(locations), locations.length, grounds)
      : standInMarkers(exp);
    for (const pin of pins) drawOnce(byPlace, pin);
  }

  return [...byPlace.values()];
}

/**
 * The pins built on `held`, each with the outline or line its ground has in `read`. A pin stands where it
 * stood; the one whose ground is unchanged is the same object, so what is kept by pin holds.
 */
export function withOutlines(
  pins: MarkerData[], held: Readonly<Record<number, HeldGround>>, read: Readonly<Record<number, HeldGround>>,
): MarkerData[] {
  const outlined = new Map<HeldGround, HeldGround>();
  for (const [id, ground] of Object.entries(held)) {
    const now = read[Number(id)];
    if (now && now !== ground) outlined.set(ground, now);
  }
  if (outlined.size === 0) return pins;
  return pins.map((pin) => {
    const ground = pin.ground && outlined.get(pin.ground);
    return ground ? { ...pin, ground } : pin;
  });
}

/**
 * The places drawn as their outline or line (#2652), under the same rule as
 * their pins (`isPlaceShown`).
 * A whole of parts is drawn as its own outline where it holds one, its parts'
 * pins over it, and each of its places standing on its own outline as that
 * outline, among the places its pins are drawn for (ADR-0242): the Berlin
 * Modernism Housing Estates are seven outlines, never one.
 *
 * The selected place is drawn whatever kind is chosen: a search opens one of another kind,
 * and near its own ground it has no other mark.
 */
export function buildGroundedPlaces(
  experiences: Experience[],
  grounds: Readonly<Record<number, HeldGround>>,
  locationsByExperience: Readonly<Record<number, ExperienceLocation[]>>,
  onlyKindId: number | null = null,
  kindNarrowings: ReadonlyMap<string, Narrowing> = NOT_ONE_NARROWED,
  selectedId: number | null = null,
): GroundedPlace[] {
  const drawn = new Map<number, GroundedPlace>();
  // Drawn once the view has read its outline or line, its pin until then
  // (ADR-0241); a place's own row owns its ground over a whole that lists it.
  // The object that loses keeps the place among its own (`alsoOf`), so its selection still marks it.
  const draw = (place: Omit<GroundedPlace, 'ground'>, ground: HeldGround | undefined) => {
    if (!ground?.geometry) return;
    const held = drawn.get(place.placeId);
    const others = (owner: Pick<GroundedPlace, 'experienceId' | 'alsoOf'>) => [owner.experienceId, ...(owner.alsoOf ?? [])];
    if (held && (held.experienceId === held.placeId || place.experienceId !== place.placeId)) {
      if (!others(held).includes(place.experienceId)) held.alsoOf = [...(held.alsoOf ?? []), place.experienceId];
      return;
    }
    const alsoOf = held ? others(held) : [];
    drawn.set(place.placeId, { ...place, ...(alsoOf.length > 0 ? { alsoOf } : {}), ground: { ...ground, geometry: ground.geometry } });
  };
  for (const exp of experiences) {
    if (exp.id !== selectedId && !isPlaceShown(exp, onlyKindId, kindNarrowings)) continue;
    const kindName = placeKindNames(exp);
    // On a map of one kind the place is called what that kind calls it.
    const name = onlyKindId === null ? exp.name : nameInKind(exp);
    draw({ placeId: exp.id, experienceId: exp.id, locationId: null, name, kindName }, grounds[exp.id]);
    if (!exp.has_parts) continue;
    for (const loc of representablePlaces(locationsByExperience[exp.id])) {
      if (loc.id === exp.id) continue;
      draw({ placeId: loc.id, experienceId: exp.id, locationId: loc.id, name: locationLabel(loc), kindName }, grounds[loc.id]);
    }
  }
  return [...drawn.values()];
}
