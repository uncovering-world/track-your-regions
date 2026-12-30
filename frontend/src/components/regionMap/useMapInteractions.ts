/**
 * Hook: click/hover handlers, fly-to effects, navigation callbacks.
 */

import { useRef, useEffect, useCallback, useMemo } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { MapRef, MapLayerMouseEvent } from 'react-map-gl/maplibre';
import { useNavigation } from '../../hooks/useNavigation';
import { useRegionHoverActions } from '../../hooks/useRegionHover';
import { fetchDivision } from '../../api';
import { boxToFrame, NORTH_UP, onAGlobe, openingBox, settleFrame, smartFitBounds } from '../../utils/mapUtils';
import { groundsUnderPointer } from '../experienceMarkers/groundPointer';
import { markerUnderPointer, townUnderPointer } from '../experienceMarkers/markerUnderPointer';
import { WORLD_MARKER_LAYERS } from '../experienceMarkers/worldPointLayers';
import { isAnswerablePin } from '../../api/worldPoints';
import type { Region } from '../../types';
import type { AnchorPoint, FocusBbox } from '../../api/regions';

/** The zoom the whole world is shown at before the map has a size. */
export const WORLD_ZOOM = 1;

/** Where the globe is turned to when it shows the whole world: Europe and Africa, with the Arctic out of the way. */
export const WORLD_MIDDLE = { longitude: 15, latitude: 28 };
/** The globe's width at zoom 0, in CSS pixels, and how much of the map's shorter side it fills. */
const GLOBE_AT_ZOOM_0 = 157;
const GLOBE_FILLS = 0.92;

/** The zoom at which the whole globe stands with a little air round it in what a phone's sheet, `covered` pixels high, leaves of the map. */
export function wholeWorldZoom({ clientWidth, clientHeight }: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>, covered = 0): number {
  return Math.max(0, Math.log2((Math.min(clientWidth, clientHeight - covered) * GLOBE_FILLS) / GLOBE_AT_ZOOM_0));
}

/** That zoom for a map on the screen, whose own padding is the strip the sheet covers. */
const globeZoomIn = (map: Pick<MapRef, 'getContainer' | 'getPadding'>) => wholeWorldZoom(map.getContainer(), map.getPadding().bottom);

/** The flight out to the whole world. */
const wholeWorldView = (map: Pick<MapRef, 'getContainer' | 'getPadding'>) => ({
  ...NORTH_UP,
  center: [WORLD_MIDDLE.longitude, WORLD_MIDDLE.latitude] as [number, number], zoom: globeZoomIn(map), duration: 500,
});

/** The room left round a framed selection: the usual 60 or 100 px, and less on a phone's low map, where it would take most of it. */
export function framePadding(map: Pick<MapRef, 'getContainer'>, room: number): number {
  const { clientWidth, clientHeight } = map.getContainer();
  return Math.min(room, Math.round(Math.min(clientWidth, clientHeight) * 0.09));
}

/**
 * How long the flight to a selection takes: none from the whole world.
 *
 * A flight from the whole world crosses every zoom on the way, and the map
 * fetches the vector tiles of each level the animation happens to render, so
 * how much a page opened on a region fetches would depend on the frames it got
 * (#1842). From there the flight shows nothing but those tiles loading, so the
 * map frames the selection at once. From a region it flies, since the movement
 * says where the next region lies.
 */
export function selectionDuration(map: Pick<MapRef, 'getZoom' | 'getContainer' | 'getPadding'>, flight: number): number {
  // A hundredth of a level absorbs the float the clamp leaves behind.
  return map.getZoom() <= globeZoomIn(map) + 0.01 ? 0 : flight;
}

/**
 * The view the map is built with: the addressed place's own frame (`useOpeningPlace`, which says how
 * close in as `closest`) or the addressed region's where its box is known, the whole world otherwise.
 *
 * It is given to the map's constructor because the basemap asks for its tiles as
 * soon as the style is read. A region framed at `load` was framed after the whole
 * world had been drawn and its tiles fetched for nobody.
 *
 * `covered` is the strip at the foot a phone's sheet lies over. The map takes it as
 * its own padding after the box is fitted, which moves the centre up by half of it,
 * so the fit leaves that half at the top and at the foot.
 */
export function openingView(area: HTMLElement | null, box: FocusBbox | null | undefined, covered = 0, closest?: number) {
  const padding = { top: 0, right: 0, left: 0, bottom: covered };
  if (!area || !box) return { ...WORLD_MIDDLE, zoom: area ? wholeWorldZoom(area, covered) : WORLD_ZOOM, padding };
  const { bounds, maxZoom } = boxToFrame(onAGlobe(box));
  const room = framePadding({ getContainer: () => area }, 60);
  const high = room + covered / 2;
  return { bounds, fitBoundsOptions: { padding: { top: high, bottom: high, left: room, right: room }, maxZoom: closest ?? maxZoom }, padding };
}

/**
 * The view the map is built with where `OpeningFrame` stands it on the box before anything is drawn: the box's middle,
 * unframed, since the constructor would reckon a flat map's frame for nobody.
 */
export function unframedView(box: FocusBbox, covered = 0) {
  const [[west, south], [east, north]] = boxToFrame(onAGlobe(box)).bounds;
  return { longitude: (west + east) / 2, latitude: (south + north) / 2, zoom: WORLD_ZOOM, padding: { top: 0, right: 0, left: 0, bottom: covered } };
}

/** On the events of a step `regionView` takes: the map has not moved for whoever looks at it. */
export const RECKONED = { isReckoned: true } as const;

/**
 * The view a region is framed in, for a map built on a place of it, which goes there once the place is
 * closed. A region with no box, which only lists places, is seen on the whole world.
 *
 * On the globe a fit is reckoned from where the map stands: from a street of Madrid, Europe came out too
 * near and too low, its south cut off. So the map steps to where a map opened on the region is built
 * (`unframedView`), fits it once from there, as `OpeningFrame` does, and steps back, all before a frame is
 * drawn. The steps are told from the reader's moves by `RECKONED`, which their events carry.
 */
export function regionView(map: maplibregl.Map, box: FocusBbox | null | undefined): { center: maplibregl.LngLat; zoom: number } {
  const world = { center: new maplibregl.LngLat(WORLD_MIDDLE.longitude, WORLD_MIDDLE.latitude), zoom: wholeWorldZoom(map.getContainer(), map.getPadding().bottom) };
  if (!box) return world;
  const { bounds, maxZoom } = boxToFrame(onAGlobe(box));
  const here = { center: map.getCenter(), zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch() };
  const { longitude, latitude, zoom } = unframedView(box);
  map.jumpTo({ ...NORTH_UP, center: [longitude, latitude], zoom }, RECKONED);
  const view = map.cameraForBounds(bounds, { padding: framePadding(map, 60), maxZoom });
  map.jumpTo(here, RECKONED);
  return view?.center && view.zoom !== undefined ? { center: maplibregl.LngLat.convert(view.center), zoom: view.zoom } : world;
}

interface ClickMeta {
  name?: string;
  hasChildren?: boolean;
  hasSubregions?: boolean;
  color?: string;
  parentRegionId?: number | null;
  focusBbox?: FocusBbox | null;
  landBbox?: FocusBbox;
  anchorPoint?: AnchorPoint | null;
}

function flyToClickedFeature(
  map: MapRef | null,
  id: number,
  meta: ClickMeta | undefined,
  lastMapClickIdRef: React.MutableRefObject<number | null>,
): void {
  const box = openingBox(meta);
  if (!map || !meta || !box) return;
  // No tile function carries a focus box, so when the metadata has none the
  // accurate box is always one read away: the ancestors call the selection
  // makes anyway enriches selectedRegion, and the fly-to effect below flies
  // from it. Flying from tile geometry first would be a second, worse
  // animation -- a feature is clipped to the tile it was drawn in, so its box
  // is the box of whatever part of the region that tile happened to hold.
  // Every region a tile drew has geometry, and the trigger that computes
  // geometry computes `focus_bbox` with it (measured on the dev database: of
  // 3 594 leaf regions with geometry, 0 lack focus data), so the enrichment
  // has an answer. A click on a context layer has always taken this path and
  // needs no term of its own: those layers exist only in a custom world view
  // -- `useTileUrls` returns none otherwise, and `RegionMapVT` renders and
  // registers them under the same condition.
  //
  // A GADM division is no exception and is never framed from the clipped tile
  // feature: it has focus data stored (#674), the division lists carry it, and
  // `useRegionMetadata` puts it in `meta` -- so a division takes this branch
  // exactly as a region does.
  lastMapClickIdRef.current = id;
  smartFitBounds(map, box, {
    padding: framePadding(map, 60),
    duration: 400,
    anchorPoint: meta.anchorPoint,
    onAGlobe: true,
  });
}

function resolveClickedRegionParent(
  fromContextLayer: boolean,
  featureProps: Record<string, unknown> | null | undefined,
  viewingRegionId: 'all-leaf' | number,
  meta: ClickMeta | undefined,
): number | null {
  if (fromContextLayer) {
    return (featureProps?.parent_region_id as number | null | undefined) ?? null;
  }
  if (viewingRegionId === 'all-leaf') {
    return (featureProps?.parent_region_id as number | null | undefined)
      ?? meta?.parentRegionId
      ?? null;
  }
  return viewingRegionId;
}

function resolveClickedDivisionParent(
  selectedDivision: { id: number; hasChildren?: boolean; parentId?: number | null } | null,
): number | null {
  if (!selectedDivision) return null;
  if (selectedDivision.hasChildren) return selectedDivision.id;
  return selectedDivision.parentId ?? null;
}

interface UseMapInteractionsOptions {
  mapRef: React.RefObject<MapRef | null>;
  mapLoaded: boolean;
  metadataById: Record<number, {
    name: string;
    hasChildren?: boolean;
    hasSubregions?: boolean;
    color?: string;
    parentRegionId?: number | null;
    focusBbox?: FocusBbox | null;
    landBbox?: FocusBbox;
    anchorPoint?: AnchorPoint | null;
  }>;
  viewingRegionId: 'all-leaf' | number;
  contextLayerCount: number;
  /** The places have the map to themselves, so no region answers the pointer. */
  areRegionsHidden: boolean;
  /** The region's places are drawn over it, so it is not pointed at itself: a dot just missed opens nothing. */
  arePlacesDrawn: boolean;
  /** The map was built on the place that is open, so the region is not framed as it loads. */
  isOnPlace: boolean;
  /** The map was built on a place, open or not by now: the world, too, is gone to if it is what the reader left for. */
  isBuiltOnPlace: boolean;
}

/**
 * Whether the pointer is over a pin of the world layer rather than over the
 * region under it.
 *
 * The same preference the context layers get, for the same reason and applied
 * in both handlers (`docs/tech/development-guide.md` § MapLibre Gotchas): a pin
 * answers for its own click — it opens the object — and for its own hover, with
 * a preview card, so a region selection or the region tooltip on
 * top of that would be the map answering one gesture twice.
 *
 * Asked of the map rather than read off `event.features`, and the reason is the
 * pin layers: they exist only at the tiers that draw pins, so listing them in
 * `interactiveLayerIds` would name layers the style does not always hold and
 * make every query fire an error.
 */
function onAWorldPoint(map: MapRef | null, at: MapLayerMouseEvent['point']): boolean {
  if (!map) return false;
  const drawn = WORLD_MARKER_LAYERS.filter(id => map.getMap().getLayer(id));
  // Through `isAnswerablePin`, not spelled here: the other side of this
  // agreement is `useWorldPointInteractions`, which decides whether it can
  // build a card from the same feature, and the two files never import each
  // other. Spelled twice, they drifted — see that predicate's docblock.
  return drawn.length > 0 && map.queryRenderedFeatures(at, { layers: drawn })
    .some(feature => isAnswerablePin(feature.properties));
}

/** The same of the places of an open region: a dot, or a place's own outline, answers before the region next door. */
function onAPlace(map: MapRef | null, at: MapLayerMouseEvent['point']): boolean {
  if (!map) return false;
  return onAWorldPoint(map, at) || townUnderPointer(map.getMap(), at) !== null || markerUnderPointer(map.getMap(), at) !== null || groundsUnderPointer(map.getMap(), at).length > 0;
}

/** The region a pointer is on: the open level's own (region-fill, region-hull) before one of a level above, whose ground covers it. */
function regionUnder(features: MapLayerMouseEvent['features'], isCustomWorldView: boolean) {
  const feature = features?.find(f => !f.layer?.id?.startsWith('context-')) ?? features?.[0];
  const id = (isCustomWorldView ? feature?.properties?.region_id : feature?.properties?.division_id) as number | undefined;
  return feature && id ? { feature, id } : null;
}

export function useMapInteractions({
  mapRef,
  mapLoaded,
  metadataById,
  viewingRegionId,
  contextLayerCount,
  areRegionsHidden,
  arePlacesDrawn,
  isOnPlace,
  isBuiltOnPlace,
}: UseMapInteractionsOptions) {
  const {
    selectedDivision,
    selectedWorldView,
    setSelectedDivision,
    isCustomWorldView,
    selectedRegion,
    setSelectedRegion,
    regionBreadcrumbs,
  } = useNavigation();
  // The setter only. What is hovered is rendered by `HoveredRegionTooltip` and
  // painted by `useMapFeatureState`'s subscription — reading it here would put
  // this hook's owner, the map, back on the every-mouse-move render path.
  const { setHoveredRegionId } = useRegionHoverActions();

  // Track if the last selection was from a map click (to avoid double fly-to)
  const lastMapClickIdRef = useRef<number | null>(null);

  // The map opens on the addressed region (`OpeningFrame`), so the framing at its load only settles
  // that view and is never a flight. Cleared below the framing effects, which run in order.
  const openingRef = useRef(true);
  // Read as the map loads, never a reason to frame: closing the place is `useWayBack`'s.
  const isOnPlaceRef = useRef(isOnPlace);
  isOnPlaceRef.current = isOnPlace;

  // Clear the hover where the places take the map
  useEffect(() => {
    if (areRegionsHidden) {
      setHoveredRegionId(null);
    }
  }, [areRegionsHidden, setHoveredRegionId]);

  // Fly to selected region when selection changes (for list clicks)
  useEffect(() => {
    if (!selectedRegion || !mapRef.current || !mapLoaded || !isCustomWorldView) return;

    if (lastMapClickIdRef.current === selectedRegion.id) {
      lastMapClickIdRef.current = null;
      return;
    }

    if (openingRef.current && isOnPlaceRef.current) return;
    const box = openingBox(selectedRegion);
    if (openingRef.current && isBuiltOnPlace && !box) {
      mapRef.current.flyTo(wholeWorldView(mapRef.current));
    } else if (box && openingRef.current) {
      settleFrame(mapRef.current, onAGlobe(box), framePadding(mapRef.current, 60));
    } else if (box) {
      console.log('[RegionMapVT] Flying to region using pre-computed focusBbox:', selectedRegion.name);
      smartFitBounds(mapRef.current, box, {
        padding: framePadding(mapRef.current, 60),
        duration: selectionDuration(mapRef.current, 400),
        anchorPoint: selectedRegion.anchorPoint,
        onAGlobe: true,
      });
    }

    // No box yet: the selection was built from a tile feature, and no tile
    // function carries one. The ancestors read that every selection makes fills
    // it in and this effect runs again — see `useNavigation`. There is nothing
    // useful to do in the meantime; what stood here was a `querySourceFeatures`
    // filtered on `['get', 'id']`, which never matched anything: `ST_AsMVT` uses
    // the id column as the feature id and leaves it out of the properties, so a
    // region tile offers `region_id`, `name`, `color`, `parent_region_id` and no
    // `id` at all (read off a live tile, 2026-08-25).
  }, [selectedRegion, isCustomWorldView, mapLoaded, mapRef, isBuiltOnPlace]);

  // Fly to selected division when selection changes (for GADM list clicks)
  useEffect(() => {
    if (!selectedDivision || !mapRef.current || !mapLoaded || isCustomWorldView) return;

    if (lastMapClickIdRef.current === selectedDivision.id) {
      lastMapClickIdRef.current = null;
      return;
    }

    // A division's focus box is stored beside its geometry, and every read
    // that can become a selection carries it -- the lists, the breadcrumbs, the
    // search results (#674). What stood here downloaded the full geometry --
    // 775 000 vertices for the Far Eastern Federal District -- to measure a box
    // the database had already measured. A selection handed over without the
    // box (a producer written before the field existed) is answered with the
    // by-id read, which carries it: still a read, never a measurement.
    const { id, name, focusBbox, anchorPoint } = selectedDivision;
    const map = mapRef.current;
    const fly = (bbox: FocusBbox, anchor: AnchorPoint | null | undefined) => {
      console.log('[RegionMapVT] Flying to division from list selection:', id, name);
      smartFitBounds(map, bbox, {
        padding: framePadding(map, 100), duration: selectionDuration(map, 500), anchorPoint: anchor, onAGlobe: true,
      });
    };
    if (focusBbox) {
      fly(focusBbox, anchorPoint);
      return;
    }
    let stale = false;
    fetchDivision(id)
      .then(division => {
        if (!stale && division.focusBbox) fly(division.focusBbox, division.anchorPoint);
      })
      .catch(e => console.error('[RegionMapVT] Failed to read the division to frame it:', e));
    return () => { stale = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only trigger on division ID change; the box is a property of that id
  }, [selectedDivision?.id, isCustomWorldView, mapLoaded]);

  useEffect(() => { if (mapLoaded) openingRef.current = false; }, [mapLoaded]);

  // Reset to world view when navigating back to root
  const prevRegionIdRef = useRef<number | null | undefined>(undefined);

  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;

    const currentRegionId = selectedRegion?.id ?? null;

    const hasLeftARegion = prevRegionIdRef.current !== undefined || isBuiltOnPlace;
    if (isCustomWorldView && hasLeftARegion && currentRegionId === null) {
      mapRef.current.flyTo(wholeWorldView(mapRef.current));
    }

    prevRegionIdRef.current = currentRegionId;
  }, [selectedRegion?.id, isCustomWorldView, mapLoaded, mapRef, isBuiltOnPlace]);

  // Event handlers
  const handleMapClick = useCallback((event: MapLayerMouseEvent) => {
    if (areRegionsHidden) return;

    const under = regionUnder(event.features, isCustomWorldView);
    if (!under || (arePlacesDrawn && under.id === selectedRegion?.id)) return;
    if (onAPlace(mapRef.current, event.point)) return;
    const { feature: clickedFeature, id } = under;

    const meta = metadataById[id];
    const fromContextLayer = !!clickedFeature.layer?.id?.startsWith('context-');

    console.log('[RegionMapVT] Click:', {
      id,
      meta,
      featureProperties: clickedFeature.properties,
      viewingRegionId,
      fromContextLayer,
    });

    flyToClickedFeature(mapRef.current, id, meta, lastMapClickIdRef);

    if (isCustomWorldView && selectedWorldView) {
      const parentRegionId = resolveClickedRegionParent(
        fromContextLayer,
        clickedFeature.properties as Record<string, unknown> | null | undefined,
        viewingRegionId,
        meta,
      );
      const newRegion: Region = {
        id,
        worldViewId: selectedWorldView.id,
        name: meta?.name ?? clickedFeature.properties?.name ?? '',
        description: null,
        parentRegionId,
        color: meta?.color ?? clickedFeature.properties?.color ?? null,
        hasSubregions: meta?.hasSubregions ?? clickedFeature.properties?.has_subregions ?? false,
        focusBbox: meta?.focusBbox,
        landBbox: meta?.landBbox,
        anchorPoint: meta?.anchorPoint,
      };
      console.log('[RegionMapVT] Setting selectedRegion:', newRegion);
      setSelectedRegion(newRegion);
    } else {
      setSelectedDivision({
        id,
        name: meta?.name ?? clickedFeature.properties?.name ?? '',
        parentId: resolveClickedDivisionParent(selectedDivision),
        hasChildren: meta?.hasChildren ?? clickedFeature.properties?.has_children ?? false,
        focusBbox: meta?.focusBbox,
        anchorPoint: meta?.anchorPoint,
      });
    }
  }, [selectedDivision, setSelectedDivision, isCustomWorldView, setSelectedRegion, selectedWorldView, metadataById, viewingRegionId, areRegionsHidden, arePlacesDrawn, selectedRegion?.id, mapRef]);

  const handleMouseMove = useCallback((event: MapLayerMouseEvent) => {
    const point = (cursor: string) => { if (mapRef.current) mapRef.current.getCanvas().style.cursor = cursor; };
    if (areRegionsHidden) return point('');

    if (onAPlace(mapRef.current, event.point)) {
      // The pin's own handler sets the cursor and draws the ring; what has to
      // go is the region tooltip, which would otherwise name the continent the
      // reader is pointing at a museum in.
      setHoveredRegionId(null);
      return;
    }
    const id = regionUnder(event.features, isCustomWorldView)?.id;
    const answers = id !== undefined && !(arePlacesDrawn && id === selectedRegion?.id);
    setHoveredRegionId(answers ? id : null);
    point(answers ? 'pointer' : '');
  }, [setHoveredRegionId, isCustomWorldView, areRegionsHidden, arePlacesDrawn, selectedRegion?.id, mapRef]);

  const handleMouseLeave = useCallback(() => {
    setHoveredRegionId(null);
    if (mapRef.current) {
      mapRef.current.getCanvas().style.cursor = '';
    }
  }, [setHoveredRegionId, mapRef]);

  // Clear hover when cursor leaves the map container entirely.
  // react-map-gl's onMouseLeave only fires when leaving interactive layers,
  // not when the cursor exits the map canvas — so hover can get stuck.
  // On `mouseout`, not `mouseleave`: React marks the row the pointer went to
  // between the two, and the later one would take that mark away.
  useEffect(() => {
    if (!mapLoaded || !mapRef.current) return;
    const container = mapRef.current.getMap().getContainer();
    const onOut = ({ relatedTarget }: MouseEvent) => {
      if (!(relatedTarget instanceof Node && container.contains(relatedTarget))) setHoveredRegionId(null);
    };
    container.addEventListener('mouseout', onOut);
    return () => container.removeEventListener('mouseout', onOut);
  }, [mapLoaded, setHoveredRegionId, mapRef]);

  // Navigate to parent
  const handleGoToParent = useCallback(async () => {
    if (isCustomWorldView) {
      if (!selectedRegion || regionBreadcrumbs.length === 0) {
        return;
      }

      if (regionBreadcrumbs.length === 1) {
        setSelectedRegion(null);
      } else {
        const parentRegion = regionBreadcrumbs[regionBreadcrumbs.length - 2];
        setSelectedRegion(parentRegion);
      }
      return;
    }

    if (!selectedDivision?.parentId) {
      setSelectedDivision(null);
      return;
    }

    try {
      const parent = await fetchDivision(selectedDivision.parentId);
      setSelectedDivision(parent);
    } catch (e) {
      console.error('Failed to fetch parent division', e);
      setSelectedDivision(null);
    }
  }, [selectedDivision, setSelectedDivision, isCustomWorldView, selectedRegion, setSelectedRegion, regionBreadcrumbs]);

  // Interactive layer IDs
  const interactiveLayerIds = useMemo(() => {
    const layers = ['region-fill', 'region-hull'];
    if (isCustomWorldView) {
      layers.push('island-fill');
      for (let i = 0; i < contextLayerCount; i++) {
        layers.push(`context-${i}-fill`);
      }
    }
    return layers;
  }, [isCustomWorldView, contextLayerCount]);

  return {
    handleMapClick,
    handleMouseMove,
    handleMouseLeave,
    handleGoToParent,
    interactiveLayerIds,
    selectedRegion,
    selectedDivision,
    isCustomWorldView,
  };
}
