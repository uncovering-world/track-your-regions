import { useCallback, useEffect, useRef } from 'react';
import type * as maplibregl from 'maplibre-gl';
import { MARKER_FADE_START } from './layers';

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

const viewOf = (map: maplibregl.Map): View => ({ center: map.getCenter(), zoom: map.getZoom() });

/** The same view, but for what a flight rounds. */
const isSameView = (a: View, b: View) => Math.abs(a.zoom - b.zoom) < 0.01
  && metresBetween([a.center.lng, a.center.lat], [b.center.lng, b.center.lat]) < (EQUATOR_M / (TILE_PX * 2 ** a.zoom)) * 2;

/**
 * The way back from a place the list took the reader to. Closing it returns the map to the view it
 * left, as the list returns to its row. A map the reader has moved since stays where they put it, and so
 * does one that is on its way to another region.
 */
export function useWayBack(map: maplibregl.Map | undefined, regionId: number | null, openId: number | null) {
  const trip = useRef<{ regionId: number | null; from: View; to: View | null } | null>(null);

  useEffect(() => {
    if (openId !== null) return;
    const made = trip.current;
    trip.current = null;
    if (!map || !made?.to || made.regionId !== regionId || !isSameView(viewOf(map), made.to)) return;
    map.flyTo({ ...made.from, duration: 800 });
  }, [map, regionId, openId]);

  /** Called before the map leaves for a place: from one place to the next, the first view is the one kept. */
  return useCallback(() => {
    if (!map) return;
    const here = viewOf(map);
    const held = trip.current;
    const goesOn = held !== null && held.regionId === regionId && held.to !== null && isSameView(here, held.to);
    const next: { regionId: number | null; from: View; to: View | null } = { regionId, from: goesOn ? held.from : here, to: null };
    trip.current = next;
    map.once('moveend', () => { next.to = viewOf(map); });
  }, [map, regionId]);
}
