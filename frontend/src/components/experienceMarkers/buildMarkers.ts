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
import { experienceColor } from '../../utils/kindColors';
import { locationLabel, pinLabel } from '../../utils/locationLabel';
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
  /** The batch's row a pin draws, for its own picture (#1270); null for a stand-in at the object's coordinate. */
  location?: ExperienceLocation | null;
  /**
   * The colour of each kind this pin shows, in the kinds' display order: the
   * place's kinds among those the surface is showing (#1262), and the kinds of
   * every object the pin is a place of. One colour is a plain pin; two or more
   * different ones draw a disc split into one slice per kind (`scene.ts`,
   * `splitPinIconFor`).
   */
  kindColors?: string[];
  /**
   * The outline or line the place stands on in place of a coordinate (#2652):
   * the pin is drawn below its zoom and the ground from it, once the view has
   * read the outline or line (ADR-0241). The object's own, or the one of its
   * places this pin is (ADR-0242). Absent on a pin drawn at every zoom.
   */
  ground?: HeldGround;
}

/**
 * The kinds of a place a pin shows, in display order: those among the kinds the
 * surface is showing: the one the reader chose, or every one. A row with no `kinds` field, cached from before the field, shows
 * its own; one with an empty list is on no map (#1275) and shows none.
 */
export function shownKinds(
  exp: Experience,
  onlyKindId: number | null,
  kindNarrowings: ReadonlyMap<string, Narrowing>,
): ShownKind[] {
  const kinds = exp.kinds ?? [{
    kind_id: exp.kind_id, kind_name: exp.kind_name || 'Experiences', kind_priority: exp.kind_priority, type: exp.type,
  }];
  // A kind narrowed in the list (#589, #3361) shows only the places it keeps there.
  const keptThere = (kind: { kind_id: number; kind_name: string; type: string | null }) => {
    if (onlyKindId !== null && kind.kind_id !== onlyKindId) return false;
    const by = kindNarrowings.get(kind.kind_name);
    return by === undefined || keeps(by, { ...kind, marked_lives: exp.marked_lives, person_known_worldwide: exp.person_known_worldwide });
  };
  return kinds.filter(keptThere);
}

/** A kind as a pin shows it: which kind, its type there, and where it stands in the kinds' order. */
interface ShownKind {
  kind_id: number;
  kind_priority: number;
  type: string | null;
}

/** The kinds of a pin two objects draw: each once, in the kinds' order. */
function mergedKinds(kinds: readonly ShownKind[]): ShownKind[] {
  const byKind = new Map(kinds.map(kind => [kind.kind_id, kind]));
  return [...byKind.values()].sort((a, b) => a.kind_priority - b.kind_priority || a.kind_id - b.kind_id);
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
function standInMarkers(exp: Experience): Omit<MarkerData, 'kindColors'>[] {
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
): Omit<MarkerData, 'kindColors'>[] {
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
function groundPin(exp: Experience, ground: HeldGround, locations: ExperienceLocation[] | undefined): Omit<MarkerData, 'kindColors'> {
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
    location: own ? { ...own, approximate: null } : null,
    ground,
  };
}

/** A pin as the builder gathers it, before its kinds become colours. */
interface DrawnPin {
  pin: Omit<MarkerData, 'kindColors'>;
  kinds: ShownKind[];
  merged: boolean;
}

/**
 * Adds a pin, or folds it into the pin already drawn for its place. One place
 * two listed objects show — a part that is a place of its own kind too — is one
 * pin with both their kinds, and it opens the place itself (#2122): the object
 * the region's batch lists it under as its own pin (`own_pin`), not the one
 * that lists it for a place below it (#2534). Whether either is made of parts
 * does not tell them apart once a part is a whole itself. Where neither row
 * says it is the owner, the pin opens the object drawn first.
 */
function drawOnce(
  drawn: DrawnPin[], byPlace: Map<number, DrawnPin>, pin: Omit<MarkerData, 'kindColors'>, kinds: ShownKind[],
): DrawnPin {
  const earlier = pin.locationId === null ? undefined : byPlace.get(pin.locationId);
  if (!earlier) {
    const entry = { pin, kinds: [...kinds], merged: false };
    drawn.push(entry);
    if (pin.locationId !== null) byPlace.set(pin.locationId, entry);
    return entry;
  }
  const ownFirst = pin.location?.own_pin === true && earlier.pin.location?.own_pin !== true;
  earlier.pin = ownFirst
    ? { ...pin, experienceIds: [pin.experienceId, ...earlier.pin.experienceIds] }
    : { ...earlier.pin, experienceIds: [...earlier.pin.experienceIds, pin.experienceId] };
  earlier.kinds.push(...kinds);
  earlier.merged = true;
  return earlier;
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
  const drawn: DrawnPin[] = [];
  const byPlace = new Map<number, DrawnPin>();
  for (const exp of experiences) {
    // One pin per place, drawn while any of its kinds is shown, in the colours
    // of the kinds it shows (#1245, #1262).
    const kinds = shownKinds(exp, onlyKindId, kindNarrowings);
    if (kinds.length === 0) continue;

    const locations = locationsByExperience[exp.id];
    // A place standing on its own ground is one pin there; a whole of parts
    // keeps its parts' pins beside its outline (#2122), each of them standing
    // on its own ground where it does (ADR-0242).
    const ground = exp.has_parts ? undefined : grounds[exp.id];
    if (ground) {
      drawOnce(drawn, byPlace, groundPin(exp, ground, locations), kinds);
      continue;
    }
    const pins = locations?.length
      ? placeMarkers(exp, representablePlaces(locations), locations.length, grounds)
      : standInMarkers(exp);
    for (const pin of pins) drawOnce(drawn, byPlace, pin, kinds);
  }

  return drawn.map(({ pin, kinds, merged }) => ({
    ...pin,
    kindColors: (merged ? mergedKinds(kinds) : kinds).map(kind => experienceColor(kind.kind_id, kind.type)),
  }));
}

/** The kind a place takes its colour from: the first shown, or, for the selected place, the first it has. */
function kindDrawnAs(
  exp: Experience, onlyKindId: number | null, kindNarrowings: ReadonlyMap<string, Narrowing>, isSelected: boolean,
): ShownKind | undefined {
  const [shown] = shownKinds(exp, onlyKindId, kindNarrowings);
  return shown ?? (isSelected ? shownKinds(exp, null, NOT_ONE_NARROWED)[0] : undefined);
}

/**
 * The places drawn as their outline or line (#2652), under the same rule as
 * their pins: while one of their kinds is shown, in the colour their pin takes.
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
  wholly: number | null = null,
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
    const first = kindDrawnAs(exp, onlyKindId, kindNarrowings, exp.id === selectedId);
    if (!first) continue;
    const color = experienceColor(first.kind_id, first.type);
    const kindName = placeKindNames(exp);
    // On a map of one kind the place is called what that kind calls it.
    const name = onlyKindId === null ? exp.name : nameInKind(exp);
    draw({ placeId: exp.id, experienceId: exp.id, locationId: null, name, kindName, color }, grounds[exp.id]);
    if (!exp.has_parts) continue;
    // The object `wholly` names, Discover's open card, draws every one of its
    // places, as its dots mark every one; another the places its region shows.
    const places = exp.id === wholly ? locationsByExperience[exp.id] ?? [] : representablePlaces(locationsByExperience[exp.id]);
    for (const loc of places) {
      if (loc.id === exp.id) continue;
      draw({ placeId: loc.id, experienceId: exp.id, locationId: loc.id, name: locationLabel(loc), kindName, color }, grounds[loc.id]);
    }
  }
  return [...drawn.values()];
}
