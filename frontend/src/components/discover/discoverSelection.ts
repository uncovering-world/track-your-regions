/**
 * What Discover's map draws and frames for the open card, decided apart from
 * the map so a spec can hold it without one (#2652).
 */
import type { Experience, HeldGround, StandingGround } from '../../api/experiences';
import { groundPinPlace, type HighlightPlace } from '../experienceMarkers/scene';

/** The rows the outline layer draws, and the outline or line each stands on. */
export interface GroundedRows {
  rows: Experience[];
  grounds: Readonly<Record<number, HeldGround>>;
}

/**
 * The rows on show and the open card's place with them: a crowded city's tail
 * leaves the open card out of the list and the region's batch, and its own read
 * is what brings its ground, so without it the outline the reader selected is
 * not drawn.
 */
export function groundedRows(
  shown: readonly Experience[],
  grounds: Readonly<Record<number, HeldGround>>,
  selected: Experience | undefined,
  selectedGround: HeldGround | undefined,
): GroundedRows {
  const rows = shown.filter(exp => !exp.is_rejected);
  if (!selected || !selectedGround || selected.is_rejected) return { rows, grounds };
  return {
    rows: rows.some(exp => exp.id === selected.id) ? rows : [...rows, selected],
    grounds: grounds[selected.id] === selectedGround ? grounds : { ...grounds, [selected.id]: selectedGround },
  };
}

/** One place of the open card, as its own read gives it. */
export interface SelectedPlace {
  id?: number;
  lng: number;
  lat: number;
  name?: string;
}

/**
 * The open card's dots: the pin of the ground it stands on, and each of its
 * places where it has several, since a dot of one of several opens that
 * place's own card (#1271) and the pin opens none. A place standing on its
 * ground with one place is marked at its pin alone. The pin's dot goes at the
 * zoom the place is drawn as its ground from, which then marks it (#2763).
 */
export function highlightPlaces(
  ground: (HeldGround & StandingGround) | undefined,
  places: readonly SelectedPlace[] | null,
): HighlightPlace[] {
  const dots = (places ?? []).map((loc, i) => ({
    coordinates: [loc.lng, loc.lat] as [number, number],
    locationId: loc.id ?? null,
    name: loc.name || `Location ${i + 1}`,
  }));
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
