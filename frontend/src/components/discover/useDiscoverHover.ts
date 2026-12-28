/**
 * Discover's hover, which is one mechanism across two surfaces (#562).
 *
 * Split out of `DiscoverExperienceView` under the 800-line rule in
 * `docs/tech/development-guide.md`. It is not a slice of that component's state
 * so much as the join between its two halves: a row hovered rings every point
 * the object is drawn at, and a marker hovered scrolls the row into view and
 * shows its picture. Both directions share one source of truth — the shared
 * hover store's `hoverSource` (#573) — so they cannot live apart without that
 * flag becoming two. This hook writes the store and draws the rings; what a
 * hover changes on screen is read from the store where it is drawn.
 *
 * The rules it carries were each a defect once: a ring covers *every* pin of an
 * object rather than the first (a serial site is its parts); the places inside
 * cluster bubbles are found by asking the source, because a bubble is painted at
 * its members' centroid and there is nothing at the member's own position to
 * ring; and every asynchronous answer is checked against a generation counter,
 * because `getClusterLeaves` resolves after the pointer has moved on.
 */

import { useRef, useEffect, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Experience, HeldGround } from '../../api/experiences';
import { extractImageUrl, toThumbnailUrl } from '../../hooks/useExperienceContext';
import { subscribeToHoverTarget, useHoverActions, type HoverPreview } from '../../hooks/useHoverContext';
import { clusterRadiusFor, LAYER_CLUSTERS } from './discoverMapLayers';
import {
  SCENE_SOURCES, LAYER_MARKERS, EMPTY_FC, featureShowsExperience,
  buildPointHoverData, buildPointsHoverData, buildSizedRing, groundPinPlace,
} from '../experienceMarkers/scene';
import { markHoveredGround, type GroundUnder } from '../experienceMarkers/groundPointer';
import { pointInView } from '../../utils/viewBounds';
import { subtitleOf } from '../shared/lifeWords';
import { marksOfRow } from '../shared/OpeningMarks';
import { nameInKind, placeKindNames } from '../../utils/placeKinds';

/**
 * Rings for the places of an object that the map is currently drawing as pins.
 *
 * One query for the whole layer, not one per place: an object has hundreds of
 * places now — the Rock Art has 734 — and this runs in a `mouseenter` with no
 * hover-intent delay, so probing per place meant up to 1468 `queryRenderedFeatures`
 * calls for one row, each of which walks every loaded tile's feature index.
 *
 * Only pins. A place inside a cluster is not ringed here, because a bubble is
 * painted at its members' centroid and a member can sit 50 px away
 * (`clusterRadius` in `discoverMapLayers.ts`) — there is nothing at the place's
 * own position to ring. The caller rings the bubbles instead, by asking the
 * source which clusters hold this object.
 */
function pinRingsFor(map: maplibregl.Map, expId: number): [number, number][] {
  // Deduplicated by coordinate: a point inside two tiles' buffers is returned
  // once per tile, and a rendered feature's id cannot tell the copies apart —
  // MapLibre reduces the place's key to the object's id (`buildMarkerFeatures`),
  // and `promoteId` is deliberately absent (`discoverMapLayers.ts`). Counting
  // the copies would make an object look fully drawn and skip the cluster pass
  // below.
  const byPosition = new Map<string, [number, number]>();
  for (const f of map.queryRenderedFeatures({ layers: [LAYER_MARKERS] })) {
    if (!featureShowsExperience(f.properties, expId)) continue;
    const coordinates = (f.geometry as GeoJSON.Point).coordinates as [number, number];
    const key = coordinates.map(c => c.toFixed(6)).join(',');
    if (!byPosition.has(key)) byPosition.set(key, coordinates);
  }
  return [...byPosition.values()];
}

/** A ring sized to sit just outside a cluster bubble, by how many points it holds. */
function clusterRing(cluster: maplibregl.MapGeoJSONFeature): GeoJSON.Feature<GeoJSON.Point> {
  const radius = clusterRadiusFor((cluster.properties?.point_count as number) ?? 0);
  return buildSizedRing((cluster.geometry as GeoJSON.Point).coordinates as [number, number], radius);
}

/** What the hover needs from the view that owns the map and the list. */
export interface DiscoverHoverWiring {
  /** The map, once it exists; every path here declines to act without it. */
  mapRef: React.MutableRefObject<maplibregl.Map | null>;
  /** This region's batch, for the picture and name a marker hover shows. */
  experiences: Experience[];
  /**
   * A row of the open list or of its tail, by id (#2224): a card hovered in a
   * crowded city's tail is in no batch, and its ring is drawn all the same.
   */
  findExperience: (id: number) => Experience | undefined;
  /** Where an object is drawn — its places, or a place's own point while none is at hand. */
  drawnCoordsRef: React.MutableRefObject<(expId: number) => [number, number][]>;
  /**
   * The zoom from which the place ringed at a point `at` of `expId` is drawn
   * as its outline or line, where the view has read it: its own, or its part's
   * there (ADR-0242). Its pin is ringed below that zoom only, and its ground
   * marked from it (#2772).
   */
  groundZoomRef: React.MutableRefObject<(expId: number, at: [number, number]) => number | undefined>;
  /**
   * The places a row's hover marks on their ground: the object's own, and each
   * of its places drawn as its own outline, the Berlin estates (ADR-0242).
   */
  groundPlacesRef: React.MutableRefObject<(expId: number) => number[]>;
  /** The current selection, which the marker source deliberately does not hold. */
  selectedExpIdRef: React.MutableRefObject<number | null>;
  /**
   * The selected object's places, for the ring a panel-row hover asks for: the
   * row names a location id, and these are the only coordinates it has here.
   */
  selectedLocsRef: React.MutableRefObject<{ id?: number; lng: number; lat: number }[] | null>;
  /** A part's own ground, where it stands on one: a row of it is ringed at its pin, until its zoom (ADR-0242). */
  partGroundRef?: React.MutableRefObject<(placeId: number | undefined) => HeldGround | undefined>;
  /** The grounds the map holds: a hover still on a row is drawn again when an outline arrives under it. */
  grounds?: unknown;
}

/** What the view hands the map's own listeners. */
export interface DiscoverHover {
  mapHoverCallbackRef: React.MutableRefObject<(id: number | null, at?: [number, number], placesHere?: GroundUnder[]) => void>;
  highlightHoverCallbackRef: React.MutableRefObject<(locationId: number | null) => void>;
  onCardMouseEnter: (expId: number) => void;
  onCardMouseLeave: () => void;
}

/**
 * The preview the overlay card shows for a hovered marker, at the pin's own
 * point: a whole has no coordinate of its own (#2122), and the pin is one of
 * its places.
 */
function previewOf(exp: Experience, at: [number, number]): HoverPreview {
  const rawImg = extractImageUrl(exp.image_url ?? null);
  return {
    experienceId: exp.id,
    experienceName: nameInKind(exp),
    ...subtitleOf(exp),
    locationId: null,
    locationName: null,
    kindName: placeKindNames(exp),
    kindId: exp.kind_id,
    treasureCount: exp.treasure_count,
    findsCount: exp.finds_count,
    marks: marksOfRow(exp),
    imageUrl: rawImg ? toThumbnailUrl(rawImg, 250) : null,
    imageCredit: exp.image_credit ?? null,
    longitude: at[0],
    latitude: at[1],
  };
}

export function useDiscoverHover({
  mapRef,
  experiences,
  findExperience,
  drawnCoordsRef,
  groundZoomRef,
  groundPlacesRef,
  selectedExpIdRef,
  selectedLocsRef,
  partGroundRef,
  grounds,
}: DiscoverHoverWiring): DiscoverHover {
  // Hover lives in the shared store, not in state here: as `useState` in this
  // hook, every pointer move over a marker or a card re-rendered the view that
  // owns the map and every card in the list — the cost the store exists to
  // remove (#573). This hook only *writes* it; what a hover changes is read
  // where it is drawn (`DiscoverExperienceRow`, `DiscoverHoverCard`) and
  // reacted to in subscriptions where it moves something (the list's scroll
  // anchor, the panel's location list, the ring below).
  const { store, setHoveredFromMarker, setHoveredFromList, setHoverPreview } = useHoverActions();
  /** Which card-hover fan-out is current, so a late cluster answer stands down. */
  const hoverGenerationRef = useRef(0);
  const experiencesRef = useRef(experiences);
  experiencesRef.current = experiences;
  const findRef = useRef(findExperience);
  findRef.current = findExperience;

  // Map hover → the store. A ref because the map's listeners are registered
  // once, on mount, by `useDiscoverMap` — they must see this render's callback.
  const mapHoverCallbackRef = useRef<(id: number | null, at?: [number, number], placesHere?: GroundUnder[]) => void>(() => {});
  mapHoverCallbackRef.current = (id: number | null, at?: [number, number], placesHere?: GroundUnder[]) => {
    // One of the object's places drawn as its own ground names that place (ADR-0242).
    const first = placesHere?.[0];
    const part = first && first.experienceId === id && first.locationId != null && first.locationId !== id ? first : undefined;
    setHoveredFromMarker(id, part?.locationId ?? null);
    if (id != null && at) {
      // The open card's outline is drawn even where a crowded city's tail
      // leaves it out of the batch, and it answers a hover all the same.
      const exp = experiencesRef.current.find(e => e.id === id) ?? findRef.current(id);
      // Where outlines overlap, the card lists every place under the pointer (#2776).
      const listed = placesHere && placesHere.length > 1 ? { placesHere } : {};
      const named = part ? { locationId: part.locationId ?? null, locationName: part.name } : {};
      if (exp) setHoverPreview({ ...previewOf(exp, at), ...named, ...listed });
    }
    // Leaving needs no explicit preview clear: the store drops the preview with
    // the hover, exactly as the map-mode marker path relies on.
  };

  // Hover on a highlight dot → the store, with the place named so the panel's
  // location list can highlight and scroll to its row. The dots belong to the
  // selected object, which is the experience the hover therefore names.
  const highlightHoverCallbackRef = useRef<(locationId: number | null) => void>(() => {});
  highlightHoverCallbackRef.current = (locationId: number | null) => {
    if (locationId == null) {
      // Only clear a hover this dot still owns. The dots overlap other
      // objects' pins in pixels, and the pin's `mousemove` is registered ahead
      // of the dot's `mouseleave` (`useDiscoverMap`) — so by the time the
      // leave runs, the same mouse move may already have named the pin's
      // object, with no place. Clearing then would wipe that hover in the
      // gesture that set it, and the marker handler's dedupe key would keep it
      // from being re-set while the pointer stays on the pin. A dot's own
      // hover always names a place, which is what the guard reads.
      const { hoverSource, hoveredLocationId } = store.getState();
      if (hoverSource !== 'marker' || hoveredLocationId == null) return;
      setHoveredFromMarker(null, null);
      return;
    }
    setHoveredFromMarker(selectedExpIdRef.current, locationId);
  };

  // ── Panel location-row hover → one ring on that place ──
  //
  // The panel names a place by hovering its row (`setHoveredFromList` with a
  // location id); the coordinates live here, in the selected object's fetch, so
  // the ring is drawn from a subscription rather than by the panel. Only the
  // location case: a plain card hover draws its own rings in the handler below,
  // in the same gesture, and the map's own hovers keep their imperative writes.
  useEffect(() => subscribeToHoverTarget(store, ({ hoveredExperienceId, hoveredLocationId, hoverSource }) => {
    const map = mapRef.current;
    if (!map) return;
    const hoverSource_ = map.getSource(SCENE_SOURCES.hover) as maplibregl.GeoJSONSource | undefined;
    if (!hoverSource_) return;

    if (hoverSource === 'list' && hoveredLocationId != null) {
      const loc = selectedLocsRef.current?.find(l => l.id === hoveredLocationId);
      const ground = loc ? partGroundRef?.current(loc.id) : undefined;
      if (ground) hoverSource_.setData(buildPointsHoverData([groundPinPlace(ground)]));
      else if (loc) hoverSource_.setData(buildPointHoverData([loc.lng, loc.lat]));
      // From its zoom the part is drawn as its outline, which the ring hands over to.
      markHoveredGround(map, loc?.id != null && ground?.geometry ? [loc.id] : []);
    } else if (hoveredExperienceId == null) {
      // Nothing hovered anywhere: the ring comes down, and the mark on a
      // ground. Idempotent beside the imperative clears in the leave handlers,
      // and what takes the ring down after the pointer leaves the panel's rows.
      hoverSource_.setData(EMPTY_FC);
      markHoveredGround(map, []);
    }
    // `mapRef`/`selectedLocsRef` are refs — stable identities, listed only for
    // the exhaustive-deps rule. `grounds` subscribes again when an outline
    // arrives, which draws the hovered row once more over it.
  }), [store, mapRef, selectedLocsRef, partGroundRef, grounds]);

  // ── List hover → update map hover ring (cluster-aware) ──
  const handleCardMouseEnter = useCallback((expId: number) => {
    // A marker hover owns the gesture: it is what scrolled the list here.
    if (store.getState().hoverSource === 'marker') return;
    setHoveredFromList(expId);
    // Every hover, and every redraw of one, stands down the cluster reads an
    // earlier one started, whichever way this one then returns.
    const generation = ++hoverGenerationRef.current;

    const map = mapRef.current;
    if (!map) return;
    const hoverSource = map.getSource(SCENE_SOURCES.hover) as maplibregl.GeoJSONSource | undefined;
    if (!hoverSource) return;

    const exp = findRef.current(expId);
    if (!exp) return;

    // From its zoom the place is its outline or line, marked there rather than
    // ringed at its pin, as a selected one is (#2772). Each ring below at that
    // pin carries the zoom, so the ring stops where the pin does.
    markHoveredGround(map, groundPlacesRef.current(expId));
    const ringAt = (coordinates: [number, number]) => {
      const untilZoom = groundZoomRef.current(expId, coordinates);
      return untilZoom != null ? { coordinates, untilZoom } : coordinates;
    };

    // Every point the object is drawn at, because that is what the card stands
    // for now — a serial site is its parts, and ringing one of thirteen left the
    // other twelve unmarked. A place whose points this region's batch does not
    // hold is one point, its own, and an object made of parts is then nothing
    // to ring (#2122).
    const drawn = drawnCoordsRef.current(expId);
    if (drawn.length === 0) {
      hoverSource.setData(EMPTY_FC);
      return;
    }
    const coords: [number, number] = drawn[0];

    // A selected object has no feature in the marker source at all — it is
    // excluded there and drawn by the highlight layer — so neither the
    // unclustered test below nor the cluster search can find it, and both would
    // fall back to a single point. Its dots are always drawn, so ring them.
    // Through a ref, because this callback is created once and the map handlers
    // registered with it must see the current selection rather than the first.
    if (expId === selectedExpIdRef.current) {
      hoverSource.setData(buildPointsHoverData(drawn.map(ringAt)));
      return;
    }

    // Every pin of this object that is drawn, in one query over the layer.
    const pinRings = pinRingsFor(map, expId).map(ringAt);
    if (pinRings.length > 0) {
      hoverSource.setData(buildPointsHoverData(pinRings));
    }

    // Its remaining places are inside clusters, and a bubble sits at its members'
    // centroid rather than at any of them — so which bubbles hold this object is a
    // question only the source can answer. Every one of them is ringed, not the
    // first: at continental zoom the Rock Art is several clusters across three
    // provinces, and ringing one left the rest of the row unmarked.
    //
    // Compared against the places *in view*, because that is the population the
    // pins were counted from: measured against every place the object has, a row
    // with anything off screen would take this path on every hover — and this one
    // has no hover-intent delay, while `getClusterLeaves` materialises a feature
    // per member of every visible cluster.
    // `pointInView` rather than `LngLatBounds.contains`: that method takes its
    // wrapping branch only on `sw.lng > ne.lng`, a form `getBounds()` never
    // produces — it assigns `Math.min`/`Math.max` on longitude and lets the
    // values leave [-180, 180] instead. Over the dateline it therefore answers
    // false for every real longitude, and this count would say nothing of the
    // object is on screen (#553).
    const b = map.getBounds();
    const inView = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
    const onScreen = drawn.filter(([lng, lat]) => pointInView(lng, lat, inView));
    if (pinRings.length >= onScreen.length) return;

    const source = map.getSource(SCENE_SOURCES.markers) as maplibregl.GeoJSONSource | undefined;
    if (!source) return;
    const clusterFeatures = map.queryRenderedFeatures({ layers: [LAYER_CLUSTERS] });
    if (clusterFeatures.length === 0) {
      if (pinRings.length === 0) {
        // Nothing of this object is on screen at all: ring where it says it is.
        hoverSource.setData(buildPointsHoverData([ringAt(coords)]));
      }
      return;
    }

    const clusterRings: GeoJSON.Feature<GeoJSON.Point>[] = [];
    let remaining = clusterFeatures.length;
    // `getClusterLeaves` answers after the pointer may have moved on, and this
    // path is taken on most hovers now — any object with places off screen has
    // fewer rendered pins than places. Without an ownership check the last promise
    // of a row paints its rings with nothing hovered, or over the row the reader
    // moved to. Map mode could delete its ownership machinery when clustering
    // left; this surface still clusters, so it needs one. (A generation rather
    // than a token because the timing-attack lint rule reads any `token`
    // comparison as a comparison of secrets.)
    for (const cluster of clusterFeatures) {
      const clusterId = cluster.properties.cluster_id as number;
      const pointCount = cluster.properties.point_count as number;
      source.getClusterLeaves(clusterId, pointCount, 0)
        .then(leaves => {
          if (generation !== hoverGenerationRef.current) return;
          if (leaves.some(leaf => featureShowsExperience(leaf.properties, expId))) {
            clusterRings.push(clusterRing(cluster));
          }
        })
        // supercluster throws "No cluster with the specified id" once the index
        // is rebuilt, and `source.setData` rebuilds it — which this view now does
        // on four things, including the batch arriving. Such a bubble
        // simply contributes no ring; the alternative is an unhandled rejection.
        .catch(() => {})
        // Counted here rather than in `then`, or a rejection would leave
        // `remaining` above zero for good and the paint below would never run —
        // for an object with no pins drawn, that is a hover that shows nothing at
        // all, after the previous row's ring has already been cleared.
        .finally(() => {
          if (generation !== hoverGenerationRef.current) return;
          remaining--;
          if (remaining > 0) return;
          if (pinRings.length + clusterRings.length > 0) {
            hoverSource.setData(buildPointsHoverData(pinRings, clusterRings));
          } else {
            // In no cluster and drawn nowhere — ring the coordinate it claims.
            hoverSource.setData(buildPointsHoverData([ringAt(coords)]));
          }
        });
    }
  }, [mapRef, drawnCoordsRef, groundZoomRef, groundPlacesRef, selectedExpIdRef, store, setHoveredFromList]);

  // A card still hovered when an outline arrives is marked on it, and its ring
  // stops where its pin now hands over.
  useEffect(() => {
    const { hoverSource, hoveredExperienceId, hoveredLocationId } = store.getState();
    if (hoverSource === 'list' && hoveredExperienceId != null && hoveredLocationId == null) {
      handleCardMouseEnter(hoveredExperienceId);
    }
  }, [grounds, store, handleCardMouseEnter]);

  const handleCardMouseLeave = useCallback(() => {
    if (store.getState().hoverSource !== 'list') return;
    hoverGenerationRef.current++;
    setHoveredFromList(null);

    const map = mapRef.current;
    if (!map) return;
    const hoverSource = map.getSource(SCENE_SOURCES.hover) as maplibregl.GeoJSONSource | undefined;
    hoverSource?.setData(EMPTY_FC);
    markHoveredGround(map, []);
  }, [mapRef, store, setHoveredFromList]);

  return {
    mapHoverCallbackRef,
    highlightHoverCallbackRef,
    onCardMouseEnter: handleCardMouseEnter,
    onCardMouseLeave: handleCardMouseLeave,
  };
}
