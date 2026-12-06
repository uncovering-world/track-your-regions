/**
 * What Discover's map draws and frames for the open card, decided apart from
 * the map so a spec can hold it without one (#2652).
 */
import type { Experience, ExperienceLocation, HeldGround } from '../../api/experiences';
import { groundPinPlace, type HighlightPlace } from '../experienceMarkers/scene';

/** The rows the outline layer draws, and the outline or line each stands on. */
export interface GroundedRows {
  rows: Experience[];
  grounds: Readonly<Record<number, HeldGround>>;
}

/**
 * The rows on show and the open card's place with them: a crowded city's tail
 * leaves the open card out of the list and the region's batch, and its own read
 * is what brings its ground, or its parts' (ADR-0242), so without it the
 * outline the reader selected is not drawn.
 */
export function groundedRows(
  shown: readonly Experience[],
  grounds: Readonly<Record<number, HeldGround>>,
  selected: Experience | undefined,
  selectedGround: HeldGround | undefined,
  selectedPartsGrounded = false,
): GroundedRows {
  const rows = shown.filter(exp => !exp.is_rejected);
  if (!selected || selected.is_rejected || (!selectedGround && !selectedPartsGrounded)) return { rows, grounds };
  return {
    rows: rows.some(exp => exp.id === selected.id) ? rows : [...rows, selected],
    grounds: !selectedGround || grounds[selected.id] === selectedGround ? grounds : { ...grounds, [selected.id]: selectedGround },
  };
}

/**
 * The places each row's grounds are read over: the region's batch, and for the
 * open card its own read's places, every one of them, where a crowded city's
 * tail leaves the card out of the batch (ADR-0242). Where the batch holds any
 * of the card's places it stands: its places say which are in the region,
 * which the card's read does not.
 */
export function groundLocations(
  batch: Readonly<Record<number, ExperienceLocation[]>>,
  selectedId: number | null,
  selectedPlaces: readonly SelectedPlace[] | null,
): Record<number, ExperienceLocation[]> {
  if (selectedId == null || !selectedPlaces || selectedPlaces.length === 0) return batch;
  const held = new Set((batch[selectedId] ?? []).map(loc => loc.id));
  if (selectedPlaces.some(place => place.id != null && held.has(place.id))) return batch;
  const own = selectedPlaces.flatMap(place => (place.id == null ? [] : [{
    id: place.id, name: place.name ?? null, external_ref: place.externalRef ?? null,
    longitude: place.lng, latitude: place.lat, in_region: true,
  } as ExperienceLocation]));
  return own.length === 0 ? batch : { ...batch, [selectedId]: own };
}

/**
 * The part a click on a ground opens (ADR-0242): one of the object's places
 * the ground's feature names, read from the places the grounds were drawn
 * over (`groundLocations`), so a part of a site the tail left out of the
 * batch opens as the part. None for the object's own ground.
 */
export function clickedPart(
  places: Readonly<Record<number, ExperienceLocation[]>>,
  experienceId: number,
  locationId: number | null,
): ExperienceLocation | undefined {
  if (locationId == null || locationId === experienceId) return undefined;
  return places[experienceId]?.find(loc => loc.id === locationId);
}

/** One place of the open card, as its own read gives it. */
export interface SelectedPlace {
  id?: number;
  lng: number;
  lat: number;
  name?: string;
  /** Its reference in its whole (`1239-005`), which names it where it has no name. */
  externalRef?: string | null;
}

/**
 * The open card's dots: the pin of the ground it stands on, and each of its
 * places where it has several, since a dot of one of several opens that
 * place's own card (#1271) and the pin opens none. A place standing on its
 * ground with one place is marked at its pin alone. The pin's dot goes at the
 * zoom the place is drawn as its ground from, which then marks it (#2763). A
 * part of a whole standing on its own ground (`placeGround`, ADR-0242) is
 * marked the same way, at its pin until its own zoom: a Berlin estate's dot
 * goes where its outline is drawn.
 */
export function highlightPlaces(
  ground: HeldGround | undefined,
  places: readonly SelectedPlace[] | null,
  placeGround: (placeId: number) => HeldGround | undefined = () => undefined,
): HighlightPlace[] {
  const dots = (places ?? []).map((loc, i) => {
    const dot: HighlightPlace = {
      coordinates: [loc.lng, loc.lat],
      locationId: loc.id ?? null,
      name: loc.name || `Location ${i + 1}`,
    };
    const own = loc.id == null ? undefined : placeGround(loc.id);
    return own ? { ...groundPinPlace(own), locationId: dot.locationId, name: dot.name } : dot;
  });
  if (!ground) return dots;
  const pin = groundPinPlace(ground);
  return dots.length > 1 ? [pin, ...dots] : [pin];
}

/** The selection the map last framed, and whether that frame was its outline's. */
export interface FlownFor {
  id: number;
  onGround: boolean;
}

/**
 * Whether the fly-to frames the open card now.
 *
 * Not before its own read has settled, which would frame the one-point
 * fallback and then the real places. Never for a selection made on the map:
 * the reader is looking at the place they clicked. Once per selection, and once
 * more when its ground arrives after a frame of its points, so a failed read and
 * a later batch still show the reader the outline they selected. And not with
 * nothing to frame, which would latch and refuse the frame when it comes.
 */
export function shouldFrameSelection(at: {
  selectedId: number | null;
  resolved: boolean;
  fromMapId: number | null;
  flown: FlownFor | null;
  hasGround: boolean;
  hasPlaces: boolean;
  hasFocus: boolean;
}): boolean {
  if (at.selectedId == null || !at.resolved || at.fromMapId === at.selectedId) return false;
  if (at.flown?.id === at.selectedId && (at.flown.onGround || !at.hasGround)) return false;
  return at.hasGround || at.hasPlaces || at.hasFocus;
}
