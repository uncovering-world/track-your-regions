import { useCallback, useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { MARKER_FADE_START } from './layers';
import { NORTH_UP } from '../../utils/mapUtils';

/** How far, on screen, a place opened from the list stands from its nearest neighbour. */
const ROOM_PX = 40;
/** The streets round one building; two museums in one palace are never told apart by zoom. */
const CLOSEST = 15;
/** A place alone in a country is still shown with the land round it. */
const FARTHEST = 8;
const EQUATOR_M = 40_075_017;
const TILE_PX = 512;

type Point = readonly [lng: number, lat: number];

function metresBetween([lngA, latA]: Point, [lngB, latB]: Point): number {
  const perDegree = EQUATOR_M / 360;
  const east = ((lngB - lngA + 540) % 360) - 180;
  return Math.hypot(east * Math.cos((latA * Math.PI) / 180), latB - latA) * perDegree;
}

/** The zoom at which a place stands clear of its nearest neighbour; no zoom at all for one with none. */
function apartFrom(place: Point, others: readonly Point[]): number {
  const nearest = others.reduce((least, other) => Math.min(least, metresBetween(place, other)), Infinity);
  return Math.log2((ROOM_PX * EQUATOR_M * Math.cos((place[1] * Math.PI) / 180)) / (TILE_PX * Math.max(nearest, 1)));
}

/** Whether the reader can tell the place's dot already: it is drawn, in view and clear of the rest. */
export function canBeTold(map: maplibregl.Map, place: Point, others: readonly Point[]): boolean {
  const zoom = map.getZoom();
  if (zoom < MARKER_FADE_START || Math.min(apartFrom(place, others), CLOSEST) > zoom) return false;
  const { x, y } = map.project([place[0], place[1]]);
  const { clientWidth, clientHeight } = map.getContainer();
  const covered = map.getPadding().bottom ?? 0;
  return x > ROOM_PX && x < clientWidth - ROOM_PX && y > ROOM_PX && y < clientHeight - covered - ROOM_PX;
}

/**
 * The zoom a place is shown at when the list takes the reader to it: close enough for it to stand
 * clear of the other pins, so the Kunsthistorisches Museum is not one of thirty dots on central
 * Vienna, and never farther than the reader already is.
 */
export function zoomToTellApart(place: Point, others: readonly Point[], now: number): number {
  return Math.max(now, FARTHEST, Math.min(apartFrom(place, others), CLOSEST));
}

/**
 * The closest a place standing on its outline or line is framed at. At least a zoom past the one it is drawn from,
 * so that a reader taken to a small square meets its shape, not a speck as long as the dot was (ADR-0330).
 */
export const closestOnGround = ({ shape_min_zoom: drawnFrom }: { shape_min_zoom: number }): number => Math.max(drawnFrom + 1, 12);

/**
 * Goes once the region is framed: its own flight starts from an effect of the same commit, so the
 * map is asked a tick later whether it is on its way. Answers with the way to call it off.
 */
export function afterTheFrame(map: maplibregl.Map, go: () => void): () => void {
  const timer = setTimeout(() => {
    if (map.isMoving()) map.once('moveend', go);
    else go();
  }, 0);
  return () => {
    clearTimeout(timer);
    map.off('moveend', go);
  };
}

interface View { center: maplibregl.LngLat; zoom: number }

/** The place a map was built on (`useOpeningPlace`), the part a link named, whether that part is what was framed, and the frame of its region, which it has not shown yet. */
export interface OpenedOn { placeId: number; partId: number | null; isPart: boolean; region: View }

const viewOf = (map: maplibregl.Map): View => ({ center: map.getCenter(), zoom: map.getZoom() });

/** The same view, but for what a flight rounds. */
const isSameView = (a: View, b: View) => Math.abs(a.zoom - b.zoom) < 0.01
  && metresBetween([a.center.lng, a.center.lat], [b.center.lng, b.center.lat]) < (EQUATOR_M / (TILE_PX * 2 ** a.zoom)) * 2;

/** A flight to a place: `to` is where it ended, null while it is under way. */
interface Trip { regionId: number | null; from: View; to: View | null; isReturning: boolean }

/** Whether the map is still on its way there, or where that flight ended. */
const isHeld = (made: Trip, regionId: number | null, here: View) => made.regionId === regionId
  && (made.to === null || isSameView(here, made.to));

/** What is open: a place, with the one part of it whose card is up. `isLeaving` once the address names another region. */
interface Open { regionId: number | null; placeId: number | null; partId: number | null; isLeaving: boolean }

/**
 * The way back from a place the map was taken to, and from a part of one. Closing either returns the
 * map to the view it left, as the list returns to its row, whether the flight there has ended or not. A
 * map the reader has moved since stays where they put it, and so does one on its way to another region.
 */
export function useWayBack(map: maplibregl.Map | undefined, { regionId, placeId, partId, isLeaving }: Open, openedOn: OpenedOn | null = null) {
  /** A part is left for its place's view, and the place for the one before: two flights are held. */
  const trips = useRef<{ place: Trip | null; part: Trip | null }>({ place: null, part: null });
  const wasOpen = useRef(placeId);

  // A map built on its place has its region to go back to, as though it had come from there.
  useEffect(() => {
    if (!map || !openedOn) return;
    const made = { regionId, from: openedOn.region, to: viewOf(map), isReturning: false };
    trips.current = openedOn.isPart ? { place: null, part: made } : { place: made, part: null };
    // `regionId` is the region the map was built in; the next one is another trip's.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, as the map says what it was built on
  }, [map, openedOn]);

  // A move that carries an event is the reader's own: a drag, the wheel, a key, a button of the map.
  useEffect(() => {
    if (!map) return;
    const takeHold = (e: { originalEvent?: unknown }) => { if (e.originalEvent) trips.current = { place: null, part: null }; };
    map.on('movestart', takeHold);
    return () => { map.off('movestart', takeHold); };
  }, [map]);

  /** Holds `next` until its flight ends. The flight before it is stopped first, or its end would read as this one's. */
  const setOut = useCallback((on: maplibregl.Map, slot: 'place' | 'part', next: Trip) => {
    on.stop();
    trips.current = { place: slot === 'place' ? next : trips.current.place, part: slot === 'part' ? next : null };
    on.once('moveend', () => {
      next.to = viewOf(on);
      if (next.isReturning && trips.current.place === next) trips.current.place = null;
    });
  }, []);

  useEffect(() => {
    const isSamePlace = wasOpen.current === placeId;
    wasOpen.current = placeId;
    const { place, part } = trips.current;
    if (isLeaving) {
      trips.current = { place: null, part: null };
      return;
    }
    if (placeId !== null && partId !== null) return;
    /** Back to the view `made` left, unless the map is no longer where it ended. */
    const goBack = (made: Trip, next: Trip) => {
      if (!map || !isHeld(made, regionId, viewOf(map))) return;
      setOut(map, 'place', next);
      map.flyTo({ ...NORTH_UP, ...made.from, duration: 800 });
    };
    if (placeId !== null && isSamePlace) {
      if (!part) return;
      trips.current = { place, part: null };
      // Back at the place's own view, the place has its own way back from there.
      goBack(part, place ? { ...place, to: null } : { ...part, to: null, isReturning: true });
      return;
    }
    // Both are left at once: the one flight that ends here leads from the first view.
    if (part) {
      part.from = place?.from ?? part.from;
      trips.current = { place: part, part: null };
    }
    const made = trips.current.place;
    if (placeId !== null || made?.isReturning) return;
    trips.current = { place: null, part: null };
    if (made) goBack(made, { ...made, to: null, isReturning: true });
  }, [map, regionId, placeId, partId, isLeaving, setOut]);

  /** Called before the map leaves for a place or a part: from one to the next, the first view is the one kept. */
  return useCallback((isPart = false) => {
    if (!map) return;
    const here = viewOf(map);
    const { place, part } = trips.current;
    const goesOn = (held: Trip | null): held is Trip => held !== null && isHeld(held, regionId, here);
    const made = (from: View): Trip => ({ regionId, from, to: null, isReturning: false });
    if (isPart && goesOn(part)) {
      setOut(map, 'part', made(part.from));
    } else if (isPart && goesOn(place) && place.to !== null) {
      setOut(map, 'part', made(here));
    } else {
      // A place the map never came to has no view of its own to go back to.
      const held = part ?? place;
      const from = goesOn(held) ? (place?.from ?? held.from) : here;
      trips.current = { place: null, part: null };
      setOut(map, isPart ? 'part' : 'place', made(from));
    }
  }, [map, regionId, setOut]);
}
