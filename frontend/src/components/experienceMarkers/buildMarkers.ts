/**
 * Builds the marker set the map renders — one point per place a reader may go
 * to, in-region when the object has any there. Below the heatmap threshold the
 * same set is what the density is computed from, so the heat now says where the
 * *places* are rather than where their objects were pinned.
 *
 * A module of its own so it can be exercised without a map. The marker set is a
 * pure function of the experiences, their locations and which kind groups are
 * expanded, and it is what the list-to-map hover resolves an experience against
 * — a marker that is not built is a row whose hover does nothing.
 */

import { standsOnGround } from '../../api/experiences';
import type { Experience, ExperienceLocation, HeldGround, StandingGround } from '../../api/experiences';
import type { GroundedPlace } from './groundLayers';
import { experienceColor } from '../../utils/kindColors';
import { pinLabel } from '../../utils/locationLabel';
import { ownPoint } from '../../utils/placePosition';
import { placeKindNames } from '../../utils/placeKinds';

const NO_KIND_TYPES: ReadonlyMap<string, string> = new Map();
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
  /** The place the pin opens: the point's own place where it is listed, else the object that lists it. */
  experienceId: number;
  /**
   * Every listed object the pin is a place of, the one it opens first. One
   * point is one pin (#2122): Seville Cathedral is a place of worship of its own
   * and a part of its World Heritage site, and both rows hover and select it.
   */
  experienceIds: readonly number[];
  locationId: number | null;
  experience: Experience;
  longitude: number;
  latitude: number;
  locationName: string | null;
  /** The point a pin draws as itself, for its own picture (#1270); null for a pin at a place's own coordinate. */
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
   * read the outline or line (ADR-0241). Absent on a pin drawn at every zoom.
   */
  ground?: HeldGround;
}

/**
 * The kinds of a place a pin shows, in display order: those among the kinds the
 * surface is showing — one kind where it shows one (Discover's `?kind=`), and
 * otherwise every kind but those whose groups the reader folded in Map mode's
 * list (#2777). A row with no `kinds` field, cached from before the field, shows
 * its own; one with an empty list is on no map (#1275) and shows none.
 */
function shownKinds(
  exp: Experience,
  foldedKindNames: ReadonlySet<string>,
  onlyKindId: number | null,
  kindTypes: ReadonlyMap<string, string>,
): ShownKind[] {
  const kinds = exp.kinds ?? [{
    kind_id: exp.kind_id, kind_name: exp.kind_name || 'Experiences', kind_priority: exp.kind_priority, type: exp.type,
  }];
  if (onlyKindId !== null) return kinds.filter(kind => kind.kind_id === onlyKindId);
  // A kind narrowed to one type in the list (#589) shows the place only as that type.
  const ofItsType = (kind: { kind_name: string; type: string | null }) =>
    !kindTypes.has(kind.kind_name) || kindTypes.get(kind.kind_name) === kind.type;
  return kinds.filter(kind => !foldedKindNames.has(kind.kind_name) && ofItsType(kind));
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
 */
function placeMarkers(exp: Experience, places: ExperienceLocation[], objectPoints: number): Omit<MarkerData, 'kindColors'>[] {
  return places.map(loc => ({
    id: `${exp.id}-${loc.id}`,
    experienceId: exp.id,
    experienceIds: [exp.id],
    locationId: loc.id,
    experience: exp,
    longitude: loc.longitude,
    latitude: loc.latitude,
    // The one rule a pin and a highlight dot share (#1268).
    locationName: pinLabel(loc, objectPoints),
    location: loc,
  }));
}

/**
 * The one pin of a place standing on its own outline or line (ADR-0218 decision
 * 5): at its pin, which the database put on the outline's surface or on the
 * line nearest its middle, never at a point a source gave and the place gave up
 * for its ground. It is the pin of the place's own point, so a row listing that
 * point for a place below it (`own_point`) folds into it, and it is never
 * "about here": it stands on the place's own ground.
 */
function groundPin(exp: Experience, ground: HeldGround & StandingGround, locations: ExperienceLocation[] | undefined): Omit<MarkerData, 'kindColors'> {
  const own = locations?.find(loc => loc.own_point) ?? (locations?.length === 1 ? locations[0] : undefined);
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
 * Adds a pin, or folds it into the pin already drawn at its point. One point two
 * listed objects show — a part that is a place of its own kind too — is one pin
 * with both their kinds, and it opens the point's own place (#2122): the object
 * the region's batch lists it under as its own point (`own_point`), not the
 * one that lists it for a place below it (#2534). Whether either is made of
 * parts does not tell them apart once a part is a whole itself. Where neither
 * row says it is the owner, the pin opens the object drawn first.
 */
function drawOnce(
  drawn: DrawnPin[], byPoint: Map<number, DrawnPin>, pin: Omit<MarkerData, 'kindColors'>, kinds: ShownKind[],
): DrawnPin {
  const earlier = pin.locationId === null ? undefined : byPoint.get(pin.locationId);
  if (!earlier) {
    const entry = { pin, kinds: [...kinds], merged: false };
    drawn.push(entry);
    if (pin.locationId !== null) byPoint.set(pin.locationId, entry);
    return entry;
  }
  const ownFirst = pin.location?.own_point === true && earlier.pin.location?.own_point !== true;
  earlier.pin = ownFirst
    ? { ...pin, experienceIds: [pin.experienceId, ...earlier.pin.experienceIds] }
    : { ...earlier.pin, experienceIds: [...earlier.pin.experienceIds, pin.experienceId] };
  earlier.kinds.push(...kinds);
  earlier.merged = true;
  return earlier;
}

/**
 * Every further point of a place standing on its own ground is its pin's too:
 * each would be drawn at that one pin. So a pin another object drew at one of
 * them, a whole listing the place's second point, folds into the place's pin,
 * whichever was drawn first, and opens the place, whose point it is.
 */
function foldOwnPoints(
  byPoint: Map<number, DrawnPin>, folded: Set<DrawnPin>, entry: DrawnPin, locations: ExperienceLocation[] | undefined,
): void {
  for (const loc of locations ?? []) {
    if (!loc.own_point || loc.id === entry.pin.locationId) continue;
    const other = byPoint.get(loc.id);
    if (other && other !== entry) {
      const ids = other.pin.experienceIds.filter(id => !entry.pin.experienceIds.includes(id));
      entry.pin = { ...entry.pin, experienceIds: [...entry.pin.experienceIds, ...ids] };
      entry.kinds.push(...other.kinds);
      entry.merged = true;
      folded.add(other);
      for (const [point, drawnAt] of byPoint) if (drawnAt === other) byPoint.set(point, entry);
    }
    byPoint.set(loc.id, entry);
  }
}

export function buildExperienceMarkers(
  experiences: Experience[],
  locationsByExperience: Record<number, ExperienceLocation[]>,
  foldedKindNames: ReadonlySet<string>,
  onlyKindId: number | null = null,
  kindTypes: ReadonlyMap<string, string> = NO_KIND_TYPES,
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
  const byPoint = new Map<number, DrawnPin>();
  const folded = new Set<DrawnPin>();
  for (const exp of experiences) {
    // One pin per place, drawn while any of its kinds is shown, in the colours
    // of the kinds it shows (#1245, #1262).
    const kinds = shownKinds(exp, foldedKindNames, onlyKindId, kindTypes);
    if (kinds.length === 0) continue;

    const locations = locationsByExperience[exp.id];
    // A place standing on its own ground is one pin there; a whole of parts
    // keeps its parts' pins beside its outline (#2122), and a serial object's
    // drawn outline holds no pin (ADR-0239).
    const ground = exp.has_parts ? undefined : grounds[exp.id];
    if (standsOnGround(ground)) {
      foldOwnPoints(byPoint, folded, drawOnce(drawn, byPoint, groundPin(exp, ground, locations), kinds), locations);
      continue;
    }
    const pins = locations?.length ? placeMarkers(exp, representablePlaces(locations), locations.length) : standInMarkers(exp);
    for (const pin of pins) drawOnce(drawn, byPoint, pin, kinds);
  }

  return drawn.filter(entry => !folded.has(entry)).map(({ pin, kinds, merged }) => ({
    ...pin,
    kindColors: (merged ? mergedKinds(kinds) : kinds).map(kind => experienceColor(kind.kind_id, kind.type)),
  }));
}

/**
 * The places drawn as their outline or line (#2652), under the same rule as
 * their pins: while one of their kinds is shown, in the colour their pin takes.
 * A whole of parts is drawn as its outline too, its parts' pins over it.
 */
export function buildGroundedPlaces(
  experiences: Experience[],
  grounds: Readonly<Record<number, HeldGround>>,
  foldedKindNames: ReadonlySet<string>,
  onlyKindId: number | null = null,
  kindTypes: ReadonlyMap<string, string> = NO_KIND_TYPES,
): GroundedPlace[] {
  const drawn = new Map<number, GroundedPlace>();
  for (const exp of experiences) {
    const ground = grounds[exp.id];
    // Drawn once the view has read its outline or line, its pin until then (ADR-0241).
    if (!ground?.geometry || drawn.has(exp.id)) continue;
    const [first] = shownKinds(exp, foldedKindNames, onlyKindId, kindTypes);
    if (!first) continue;
    drawn.set(exp.id, {
      experienceId: exp.id,
      name: exp.name,
      kindName: placeKindNames(exp),
      color: experienceColor(first.kind_id, first.type),
      ground: { ...ground, geometry: ground.geometry },
    });
  }
  return [...drawn.values()];
}
