/**
 * Builds Discover's map and wires its interactions, once, on mount (#562).
 *
 * Split out of `DiscoverExperienceView` under the 800-line rule in
 * `docs/tech/development-guide.md`, and split *here* rather than anywhere else
 * because this block is the one self-contained unit in that file: it owns the
 * MapLibre instance and every listener on it, and touches React only through the
 * refs and callbacks handed to it below.
 *
 * The behaviours it carries are rules, not details, and each was a defect once
 * (#558): the hover dedupes by `${experienceId}:${locationId}` so
 * crossing an object's places moves the ring; a cluster click marks the move as
 * the reader's *before* `easeTo`, or the places-refit throws them back out; and a
 * click that came from the map records itself, so the delayed fly-to leaves the
 * reader where they clicked. `onMarkerClick` is registered once on the map, not
 * per layer — see `docs/tech/maplibre-patterns.md` § One listener per
 * registration.
 */

import { useEffect } from 'react';
import * as maplibregl from 'maplibre-gl';
import { isWebGLAvailable } from '../../utils/webgl';
import { MAP_STYLE, OSM_ATTRIBUTION_CONTROL } from '../../constants/mapStyles';
import { addDiscoverMapLayers, LAYER_CLUSTERS, OVER_THE_GROUNDS } from './discoverMapLayers';
import {
  SCENE_SOURCES, LAYER_MARKERS, LAYER_HIGHLIGHT_POINT, MARKER_LAYERS, addSplitPinImages,
  EMPTY_FC, buildPointHoverData,
} from '../experienceMarkers/scene';
import {
  groundHoverKey, markHoveredGround, placeIds, wireGroundHover, type GroundUnder,
} from '../experienceMarkers/groundPointer';

export interface DiscoverMapWiring {
  /** Where the map is mounted; nothing is built until it exists. */
  mapContainerRef: React.RefObject<HTMLDivElement | null>;
  /** Filled with the instance, and cleared when it is removed. */
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  /**
   * Told the instance once it exists, and null once it is removed: what a
   * component that needs the map as a prop renders from, since filling the ref
   * renders nothing (the ground's credit, #2652).
   */
  onMap?: (map: maplibregl.Map | null) => void;
  /** The object whose selection came from the map, so the fly-to can stand down. */
  selectedFromMapIdRef: React.MutableRefObject<number | null>;
  /** Set when the reader moved the camera themself, including a cluster click. */
  movedByReaderRef: React.MutableRefObject<boolean>;
  /**
   * Hover from the map, reported to the list with the pin's point, or with the
   * pointer and every place under it where it is on their outlines (#2776).
   */
  mapHoverCallbackRef: React.MutableRefObject<(id: number | null, at?: [number, number], placesHere?: GroundUnder[]) => void>;
  /** Hover on a highlight dot, reported with the location it belongs to. */
  highlightHoverCallbackRef: React.MutableRefObject<(locationId: number | null) => void>;
  onSelectExperience: (id: number) => void;
  /**
   * A click on one of the open object's places, which opens that place's own
   * card (#1271); null where the open object is one place, the place itself.
   */
  openPointRef: React.MutableRefObject<((locationId: number) => void) | null>;
}

export function useDiscoverMap({
  mapContainerRef,
  mapRef,
  selectedFromMapIdRef,
  movedByReaderRef,
  mapHoverCallbackRef,
  highlightHoverCallbackRef,
  onSelectExperience,
  openPointRef,
  onMap,
}: DiscoverMapWiring): void {
  useEffect(() => {
    if (!mapContainerRef.current) return;
    // `new maplibregl.Map` throws without a WebGL context, and this effect is
    // the one place in Discover where that throw is not caught by anything —
    // it unwinds through React and takes the whole page with it, list and all.
    // Every later effect here already guards on a null `mapRef`, so declining
    // to build the map leaves the rest of the view working.
    if (!isWebGLAvailable()) return;

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: MAP_STYLE,
      center: [15, 30],
      zoom: 2,
      // The tiles' credit, shown in full rather than behind a button (#2350).
      attributionControl: { ...OSM_ATTRIBUTION_CONTROL, compact: false },
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    // Hover preview handled by React overlay (hoverPreview state)

    // Track which feature is hovered on the map (local to this closure)
    // Keyed by place rather than object — see the hover handler below.
    let mapCurrentHoveredKey: string | null = null;

    map.on('load', () => {
      // ── Sources ──
      addDiscoverMapLayers(map);
      // The split disc of a place that shows several kinds, drawn on first use (#1262).
      addSplitPinImages(map);

      // ── Cluster click → zoom ──
      map.on('click', LAYER_CLUSTERS, async (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: [LAYER_CLUSTERS] });
        if (!features.length) return;
        const clusterId = features[0].properties.cluster_id;
        const source = map.getSource(SCENE_SOURCES.markers) as maplibregl.GeoJSONSource;
        const zoom = await source.getClusterExpansionZoom(clusterId);
        // The reader asked for this view, even though the camera move is ours:
        // `easeTo` fires a `movestart` with no `originalEvent`, so the listener
        // below cannot tell it from a fit. Without this, zooming into a cluster
        // while the location batch is still in flight is answered by the
        // places-refit throwing the map back out to the whole region.
        movedByReaderRef.current = true;
        map.easeTo({
          center: (features[0].geometry as GeoJSON.Point).coordinates as [number, number],
          zoom,
        });
      });

      // ── Marker click → select experience ──
      const interactiveMarkerLayers = [...MARKER_LAYERS];
      const onMarkerClick = (e: maplibregl.MapLayerMouseEvent) => {
        // The gate the delegated listeners had: naming a layer the style does not
        // hold makes `queryRenderedFeatures` fire an ErrorEvent and log.
        if (!map.getLayer(LAYER_MARKERS)) return;
        const features = map.queryRenderedFeatures(e.point, { layers: interactiveMarkerLayers });
        if (features.length === 0) {
          // A dot of the open object's places opens that place's own card (#1271).
          if (!map.getLayer(LAYER_HIGHLIGHT_POINT)) return;
          const dot = map.queryRenderedFeatures(e.point, { layers: [LAYER_HIGHLIGHT_POINT] })[0];
          const locationId = dot?.properties?.locationId as number | null | undefined;
          if (locationId != null) openPointRef.current?.(locationId);
          return;
        }
        const id = features[0].properties?.experienceId as number | undefined;
        if (id == null) return;

        selectedFromMapIdRef.current = id;
        onSelectExperience(id);
      };
      // Once, not once per layer: maplibre creates a delegated listener per
      // registration, so a click on a pin and the split disc over it ran this
      // twice and undid itself. The handler queries `MARKER_LAYERS` itself.
      // See `docs/tech/maplibre-patterns.md` § One listener per registration.
      map.on('click', onMarkerClick);

      // Two trackers, one ring: each hover dedupes on its own, so a handler that
      // ends one of them must hand the ring to the other rather than keep it.
      let mapCurrentHighlightLocId: number | null = null;

      // ── Ground hover: an outline or a line answers as its pin (#2776) ──
      // In `mapCurrentHoveredKey`'s key space, and registered ahead of the
      // pins' leaves: a move from a pin onto an outline is the ground's first,
      // and the leaves below stand aside for a hover the ground has taken. A
      // click is `GroundChooser`'s, rendered beside the map.
      wireGroundHover(map, {
        over: (places, at) => {
          const key = groundHoverKey(places);
          if (key === mapCurrentHoveredKey) return;
          mapCurrentHoveredKey = key;
          // No ring: from its zoom the place has no pin, and its ground is
          // drawn stronger instead (#2772).
          setHoverRing(null);
          markHoveredGround(map, placeIds(places));
          mapHoverCallbackRef.current?.(places[0].experienceId, at, places);
        },
        off: () => {
          if (!mapCurrentHoveredKey?.startsWith('ground:')) return;
          mapCurrentHoveredKey = null;
          markHoveredGround(map, []);
          mapHoverCallbackRef.current?.(null);
        },
      }, OVER_THE_GROUNDS);
      /** Whether the hover is the ground's, taken in this very move. */
      const onTheGround = () => mapCurrentHoveredKey?.startsWith('ground:') === true;

      /**
       * The one writer of the hover ring's source *here*; `null` takes it off.
       *
       * `useDiscoverHover` writes the same source on three other paths, and one
       * of them rings every point an object is drawn at — a shape this cannot
       * express, deliberately, because nothing on this side rings more than one.
       */
      const setHoverRing = (coords: [number, number] | null) => {
        const hoverSource = map.getSource(SCENE_SOURCES.hover) as maplibregl.GeoJSONSource;
        if (!hoverSource) return;
        hoverSource.setData(coords ? buildPointHoverData(coords) : EMPTY_FC);
      };

      /** Where a queried feature is. */
      const pointOf = (feature: maplibregl.MapGeoJSONFeature): [number, number] =>
        (feature.geometry as GeoJSON.Point).coordinates as [number, number];

      /** The one key space `mapCurrentHoveredKey` is written and read in. */
      const keyOf = (feature: maplibregl.MapGeoJSONFeature): string =>
        `${feature.properties?.experienceId}:${feature.properties?.locationId ?? ''}`;

      // ── Marker hover (mousemove for precise tracking with nearby points) ──
      const onMarkerMouseMove = (e: maplibregl.MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const features = map.queryRenderedFeatures(e.point, { layers: interactiveMarkerLayers });
        if (features.length > 0) {
          const feature = features[0];
          const id = feature.properties?.experienceId as number;
          const coords = pointOf(feature);

          // Keyed by the place: an object is many pins now, and keying on the
          // object left the ring and the list scroll on the first part the
          // pointer touched while it crossed the rest. Through `keyOf`, which is
          // what the leave compares against — a key space stated twice is a key
          // space that can drift, silently, into a leave that never returns.
          const hoverKey = keyOf(feature);
          if (hoverKey !== mapCurrentHoveredKey) {
            mapCurrentHoveredKey = hoverKey;

            // Update hover ring on map
            setHoverRing(coords);

            // Notify React (triggers list auto-scroll + card highlight + hover card)
            mapHoverCallbackRef.current?.(id, coords);
          }
        }
      };
      for (const id of MARKER_LAYERS) map.on('mousemove', id, onMarkerMouseMove);

      // A move the reader made themself carries an `originalEvent`; the ones this
      // component makes (`fitBounds`, `flyTo`) do not.
      map.on('movestart', (e: maplibregl.MapLibreEvent & { originalEvent?: unknown }) => {
        if (e.originalEvent) movedByReaderRef.current = true;
      });

      /** The pin under a point, if one is there. */
      const markerAt = (point: maplibregl.Point): maplibregl.MapGeoJSONFeature | null => {
        if (!map.getLayer(LAYER_MARKERS)) return null;
        const under = map.queryRenderedFeatures(point, { layers: interactiveMarkerLayers });
        return under[0] ?? null;
      };

      /**
       * Whether a cluster is under a point. Clusters set the pointer cursor from
       * a one-shot `mouseenter`, so a leave on any layer over one must not reset
       * what nothing will set again until the pointer leaves the cluster too.
       */
      const onACluster = (point: maplibregl.Point): boolean =>
        !!map.getLayer(LAYER_CLUSTERS)
        && map.queryRenderedFeatures(point, { layers: [LAYER_CLUSTERS] }).length > 0;

      /** The place of the selected object under a point, if one is there. */
      const highlightDotAt = (point: maplibregl.Point): maplibregl.MapGeoJSONFeature | null => {
        if (!map.getLayer(LAYER_HIGHLIGHT_POINT)) return null;
        return map.queryRenderedFeatures(point, { layers: [LAYER_HIGHLIGHT_POINT] })[0] ?? null;
      };

      // A pin and its split disc are two layers over one place: moving from one
      // onto the other makes MapLibre report a leave for the layer walked off,
      // and clearing there takes the ring, the list highlight and the hover card
      // off a pin the pointer is still on. Only a leave delivered by a move
      // may be trusted with its point: the other path is `mouseout`, which
      // carries the point the pointer left *from*. Map Mode's
      // `useMarkerInteractions` and `docs/tech/maplibre-patterns.md` § The rule
      // carry the same check and the reasoning behind it.
      const onMarkerMouseLeave = (e: maplibregl.MapLayerMouseEvent) => {
        const fromAMove = e.originalEvent?.type === 'mousemove';
        // Off the pin onto an outline: the ground's hover, which ran first, holds.
        if (fromAMove && onTheGround()) return;
        const pin = fromAMove ? markerAt(e.point) : null;
        if (pin && keyOf(pin) === mapCurrentHoveredKey) return;
        mapCurrentHoveredKey = null;

        // The object's hover has ended, but the ring may not be this handler's
        // to take: the dots of the selected object share the source and overlap
        // these pins in pixels. Handed over rather than kept — the dot's own
        // `mousemove` dedupes on a dot that has not changed, so leaving the ring
        // as it is would leave it on the pin the pointer has just left.
        const dot = fromAMove ? highlightDotAt(e.point) : null;
        // Only a dot that names a place can hold the hand-over: a place's own
        // point is the one highlight feature with `locationId: null`, and the
        // `mousemove` that would re-announce below is gated on the id — a ring
        // handed to it would be wiped by the store clear and never redrawn,
        // flashing once per crossing. For it the ring simply comes down, as it
        // does over empty map.
        const dotLocId = dot?.properties?.locationId as number | null | undefined;
        if (dot && dotLocId != null) {
          setHoverRing(pointOf(dot));
          // And *release* the dot's dedupe key — never write the dot's id into
          // it: `mapCurrentHighlightLocId` is what the dot's own `mousemove`
          // dedupes on, and that delegate is registered after this leave, so it
          // runs next in this same move. With the key released it re-announces
          // the place, which is what restores the store the clear below empties
          // — and with it the ring (the store's clear branch wipes the one set
          // above) and the panel row's highlight (#573). The key could stay
          // untouched only while ring and panel state lived apart from the
          // marker hover and survived that clear on their own; writing the
          // dot's id instead would leave the hand-over half done, with the
          // re-announcing move finding nothing to do.
          mapCurrentHighlightLocId = null;
        } else {
          if (!fromAMove || !onACluster(e.point)) map.getCanvas().style.cursor = '';
          setHoverRing(null);
        }

        mapHoverCallbackRef.current?.(null);
      };
      for (const id of MARKER_LAYERS) map.on('mouseleave', id, onMarkerMouseLeave);

      map.on('mouseenter', LAYER_CLUSTERS, () => { map.getCanvas().style.cursor = 'pointer'; });
      // The cursor is shared with the pins and the dots a bubble covers — a dot
      // is drawn above it and stays hoverable — and neither gets it back from
      // this move: the dots' `mousemove` sets it inside a dedupe, so on a dot
      // the arrow stays until the pointer enters something else, and the pins'
      // sets it unconditionally but is registered ahead of this leave, so the
      // reset lands after it and holds for a frame. Ask, like the two leaves
      // above do about clusters.
      map.on('mouseleave', LAYER_CLUSTERS, (e: maplibregl.MapLayerMouseEvent) => {
        const fromAMove = e.originalEvent?.type === 'mousemove';
        if (fromAMove && (markerAt(e.point) || highlightDotAt(e.point) || onTheGround())) return;
        map.getCanvas().style.cursor = '';
      });

      // ── Highlight-point hover → location list scroll ──

      map.on('mousemove', LAYER_HIGHLIGHT_POINT, (e) => {
        const features = map.queryRenderedFeatures(e.point, { layers: [LAYER_HIGHLIGHT_POINT] });
        if (features.length > 0) {
          const locId = features[0].properties?.locationId as number | undefined;
          if (locId != null && locId !== mapCurrentHighlightLocId) {
            mapCurrentHighlightLocId = locId;
            map.getCanvas().style.cursor = 'pointer';

            // Show hover ring at this location
            setHoverRing(pointOf(features[0]));

            highlightHoverCallbackRef.current?.(locId);
          }
        }
      });

      map.on('mouseleave', LAYER_HIGHLIGHT_POINT, (e) => {
        mapCurrentHighlightLocId = null;
        if (e.originalEvent?.type === 'mousemove' && onTheGround()) return;

        // The mirror of the case above. These dots overlap the pins of every
        // other object in pixels and never in meaning, and the marker handlers
        // are registered ahead of this one — so crossing from a dot onto a pin
        // drew the ring on the pin and erased it here a step later, with the
        // marker handler deduping on an unchanged key and never redrawing it.
        // The ring goes to the pin the pointer is on, not away.
        const fromAMove = e.originalEvent?.type === 'mousemove';
        const pin = fromAMove ? markerAt(e.point) : null;
        if (pin) {
          setHoverRing(pointOf(pin));
          // …and say so, because the marker `mousemove` will not: it is
          // registered ahead of this leave, and when the pointer was on this
          // pin *before* it touched the dot, it deduped on a key it still
          // holds — nothing re-announced the pin in this move. Reporting the
          // dot's end instead would clear the store (the standing hover
          // genuinely is the dot's, so the callback's own guard cannot help),
          // taking the ring above, the card highlight and the preview card
          // with it, and the marker dedupe would keep every later move over
          // the pin from putting them back (#573). For a pin entered in this
          // same move the announcement is a duplicate the store's equality
          // check absorbs. The hover is the pin's now, so there is nothing of
          // the dot's left to clear — hence no `highlightHoverCallbackRef`.
          mapCurrentHoveredKey = keyOf(pin);
          mapHoverCallbackRef.current?.(pin.properties?.experienceId as number, pointOf(pin));
          return;
        }
        if (!fromAMove || !onACluster(e.point)) map.getCanvas().style.cursor = '';
        setHoverRing(null);

        highlightHoverCallbackRef.current?.(null);
      });
    });

    mapRef.current = map;
    onMap?.(map);

    return () => {
      map.remove();
      mapRef.current = null;
      onMap?.(null);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- map init is mount-only; recreating on dep change would destroy/recreate the MapLibre instance every render
  }, []);
}
