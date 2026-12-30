/**
 * A place's outline or line answers the pointer as its pin does (#2652,
 * #2776): a hover shows the pin's hover card and
 * marks the ground, and a click selects the place (`GroundChooser`).
 *
 * **A pin drawn over the ground answers for itself.** The Shah Mosque stands
 * on the edge of Naqsh-e Jahan Square, and the pointer on its pin is on the
 * mosque, not the square: every gesture asks what pin or dot is under the
 * pointer first (`markerUnderPointer`), and only where none is does the ground
 * answer.
 *
 * **Where grounds overlap, every one under the pointer answers**, smallest
 * first. Red Square lies inside the Kremlin and Red Square's World Heritage
 * outline, and a reader over the square must reach either: the hover card
 * lists both, and a click asks which. One feature per place, however many
 * tiles cut its outline or layers draw its line.
 *
 * **A ground answers a little beyond its edge**, as a dot does beyond its own
 * (`sceneReachLayer`): a place is drawn as its outline from 14 pixels on, and a
 * street's band is thinner still, too small to hit with a finger (ADR-0330).
 * Asked only where nothing is right under the pointer, so it takes nothing from
 * a pin, a town's circle or a ground the pointer is on.
 *
 * One listener on the map rather than one per layer, so a move over the
 * outline's wash and its edge at once runs once; layers the style does not
 * hold yet are left out of the query, as the pins' own gestures leave them.
 */

import type * as maplibregl from 'maplibre-gl';
import { GROUND_LAYERS, SOURCE_GROUND } from './groundLayers';
import { POINTER_LAYERS, type QueryableMap, townUnderPointer } from './markerUnderPointer';
import type { PlaceHere } from '../../hooks/useHoverContext';
import { isFingerTouch } from '../../utils/finger';

/**
 * A place whose ground is under the pointer, as its feature names it: what a
 * hover card lists, and the place it is (`placeId`), which a hover marks.
 */
export type GroundUnder = PlaceHere & { placeId: number };

/** How far beyond its edge a ground answers: with it the smallest one drawn, 14 pixels long, is a target of 24, as a dot is. */
const REACH = 5;

const reachRound = ({ x, y }: maplibregl.Point): [[number, number], [number, number]] => [[x - REACH, y - REACH], [x + REACH, y + REACH]];

/** The layers among `ids` the style holds. */
function present(map: QueryableMap, ids: readonly string[]): string[] {
  return ids.filter(id => map.getLayer(id));
}

/** Whether a pin, a dot or a town's circle, drawn over the grounds, is under `point`. */
function pinOver(map: QueryableMap, point: maplibregl.Point): boolean {
  const pins = present(map, POINTER_LAYERS);
  return (pins.length > 0 && map.queryRenderedFeatures(point, { layers: pins }).length > 0) || townUnderPointer(map, point) !== null;
}

/**
 * The places whose ground is under `point`, or within reach of it where none is,
 * smallest first, each once; none where a pin is over it.
 */
export function groundsUnderPointer(map: QueryableMap, point: maplibregl.Point): GroundUnder[] {
  if (pinOver(map, point)) return [];
  const grounds = present(map, GROUND_LAYERS);
  if (grounds.length === 0) return [];
  const under = map.queryRenderedFeatures(point, { layers: grounds });
  const byPlace = new Map<number, GroundUnder & { size: number }>();
  for (const feature of under.length > 0 ? under : map.queryRenderedFeatures(reachRound(point), { layers: grounds })) {
    const props = feature.properties ?? {};
    const { placeId, experienceId, locationId } = props;
    if (typeof placeId !== 'number' || typeof experienceId !== 'number' || byPlace.has(placeId)) continue;
    byPlace.set(placeId, {
      placeId,
      experienceId,
      locationId: typeof locationId === 'number' ? locationId : null,
      name: String(props.name ?? ''),
      kindName: props.kindName ? String(props.kindName) : null,
      color: String(props.color ?? ''),
      size: Number(props.size ?? 0),
    });
  }
  // A stable sort: places of one size keep the order they are drawn in, top first.
  return [...byPlace.values()].sort((a, b) => a.size - b.size)
    .map(({ size: _size, ...place }) => place);
}

/** The places' ids, in their order. */
export function placeIds(places: ReadonlyArray<GroundUnder>): number[] {
  return places.map(place => place.placeId);
}

/** The key a hover over these places dedupes by, in the pins' key space: a ground's never reads as a pin's. */
export function groundHoverKey(places: ReadonlyArray<GroundUnder>): string | null {
  return places.length === 0 ? null : `ground:${placeIds(places).join(',')}`;
}

/** What a map does when the pointer is on ground and when it leaves. */
export interface GroundHover {
  /** The pointer is over these places' ground, smallest first, at `at`; called on every move there. */
  over(places: GroundUnder[], at: [number, number]): void;
  /** The pointer has left every ground, onto a pin, onto bare map or off the map. */
  off(): void;
}

/** Wire the hover and the pointer cursor on `map`; answers the way to stop. */
export function wireGroundHover(map: maplibregl.Map, hover: GroundHover): () => void {
  // Whether the cursor and the hover are this one's to take back: the pins'
  // own gestures set and clear theirs.
  let on = false;
  const onMove = (e: maplibregl.MapMouseEvent) => {
    // A tap is over nothing: what the mouse left hovered goes.
    const places = isFingerTouch() ? [] : groundsUnderPointer(map, e.point);
    if (places.length > 0) {
      map.getCanvas().style.cursor = 'pointer';
      on = true;
      hover.over(places, [e.lngLat.lng, e.lngLat.lat]);
      return;
    }
    if (!on) return;
    on = false;
    if (!pinOver(map, e.point)) map.getCanvas().style.cursor = '';
    hover.off();
  };
  // Off the canvas no move arrives to say the pointer left, so the card would
  // stay up over whatever the pointer went to.
  const onOut = () => {
    if (!on) return;
    on = false;
    map.getCanvas().style.cursor = '';
    hover.off();
  };
  map.on('mousemove', onMove);
  map.on('mouseout', onOut);
  return () => {
    map.off('mousemove', onMove);
    map.off('mouseout', onOut);
  };
}

/** What `markHoveredGround` asks of a map. */
type StatefulMap = Pick<maplibregl.Map, 'getSource' | 'setFeatureState'>;

/** The places each map has marked, so the next mark takes them back. */
const markedOn = new WeakMap<object, readonly number[]>();

/**
 * Mark these places' grounds as hovered, and no others (#2772): from its zoom
 * the place is its ground, so a hover from the map or from its row in the list
 * draws its outline or line stronger, as a selection does. Feature state, so a
 * hover writes flags and rebuilds no source; an id the source does not hold
 * yet keeps its flag for when its outline arrives with the view's read. The
 * ids are the places' own (`GROUND_PROMOTE_ID`): an object's, or one of its
 * places' (ADR-0242).
 */
export function markHoveredGround(map: StatefulMap, placeIdsHovered: readonly number[]): void {
  if (!map.getSource(SOURCE_GROUND)) {
    // The source is mounted again with no state, so nothing is left to take back.
    markedOn.delete(map);
    return;
  }
  for (const id of markedOn.get(map) ?? []) {
    if (!placeIdsHovered.includes(id)) map.setFeatureState({ source: SOURCE_GROUND, id }, { hovered: false });
  }
  for (const id of placeIdsHovered) map.setFeatureState({ source: SOURCE_GROUND, id }, { hovered: true });
  markedOn.set(map, placeIdsHovered);
}
