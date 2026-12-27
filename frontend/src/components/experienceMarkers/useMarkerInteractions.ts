/**
 * Everything a pointer on the map does to the markers: the popup, the hover
 * ring, the click that selects; and the hover of a place's outline or line,
 * which answers as its pin does (#2776, `groundPointer.ts`).
 *
 * Split out of `ExperienceMarkers`, which had grown past the size rule in
 * `docs/tech/development-guide.md`. This is the imperative half — MapLibre
 * listeners registered on the map object rather than rendered — and it is the
 * half that reads least like the rest of that file, which is a tree of
 * `<Source>`/`<Layer>`. Discover's map is the prior art: `useDiscoverMap` and
 * `useDiscoverHover` sit beside their component the same way.
 *
 * The hook re-registers only when the map itself changes. Everything else it
 * needs is read through a ref at call time, because these listeners outlive
 * many renders and a listener re-registered per render is a listener the map
 * spends its frame budget swapping.
 */

import { useEffect, useRef } from 'react';
import type { MapRef } from 'react-map-gl/maplibre';
import * as maplibregl from 'maplibre-gl';
import {
  LAYER_HIGHLIGHT_POINT, MARKER_LAYERS,
  EMPTY_FC, buildPointHoverData,
} from './layers';
import { markerUnderPointer, hoverKeyOf, type MarkerUnderPointer } from './markerUnderPointer';
import {
  groundHoverKey, groundsUnderPointer, markHoveredGround, placeIds, wireGroundHover, type GroundUnder,
} from './groundPointer';
import type { MarkerData } from './buildMarkers';
import { dotLabel, dotWords } from './dotWords';
import type { HoverPreview } from '../../hooks/useHoverContext';
import type { Experience, ExperienceLocation } from '../../api/experiences';
import { placeKindNames } from '../../utils/placeKinds';
import { pointPicture } from '../../utils/pointPicture';
import { subtitleOf } from '../shared/lifeWords';
import { marksOfRow } from '../shared/OpeningMarks';

/** The pin's hover card for a marker, described at `at`: its own point, or the pointer on its ground. */
function previewOfMarker(marker: MarkerData, at: [number, number]): HoverPreview {
  return {
    experienceId: marker.experienceId,
    experienceName: marker.experience.name,
    words: marker.words,
    // The line is about the whole, and a part's card is headed by the part.
    ...(marker.words.isPart ? {} : subtitleOf(marker.experience)),
    locationId: marker.locationId,
    locationName: marker.locationName,
    kindName: placeKindNames(marker.experience),
    kindId: marker.experience.kind_id,
    treasureCount: marker.experience.treasure_count,
    findsCount: marker.experience.finds_count,
    marks: marksOfRow(marker.experience),
    castGroup: marker.experience.cast_group,
    ...pointPicture(marker.experience, marker.location),
    longitude: at[0],
    latitude: at[1],
  };
}

/** The same card from the place's own row, where no pin of it is at hand. */
function previewOfPlace(exp: Experience, at: [number, number]): HoverPreview {
  return {
    experienceId: exp.id,
    experienceName: exp.name,
    ...subtitleOf(exp),
    locationId: null,
    locationName: null,
    kindName: placeKindNames(exp),
    kindId: exp.kind_id,
    treasureCount: exp.treasure_count,
    findsCount: exp.finds_count,
    marks: marksOfRow(exp),
    castGroup: exp.cast_group,
    imageUrl: exp.image_url,
    imageCredit: exp.image_credit ?? null,
    longitude: at[0],
    latitude: at[1],
  };
}

/** What the popup at the pointer says over several outlines: the smallest, and how many more. */
function groundPopupName(places: ReadonlyArray<GroundUnder>): string {
  const [first] = places;
  return places.length > 1 ? `${first.name} and ${(places.length - 1).toLocaleString()} more` : first.name;
}

export interface MarkerInteractionsParams {
  mapRef: MapRef | undefined;
  /** The markers as drawn, read at call time — see the note on refs above. */
  markersRef: React.MutableRefObject<MarkerData[]>;
  selectedExperienceId: number | null;
  getExperienceById: (id: number) => Experience | undefined;
  /** One of an object's points as the region's batch holds it, for its own picture (#1270). */
  getLocation: (experienceId: number, locationId: number) => ExperienceLocation | undefined;
  /**
   * Open one part of a serial object on its own card (#1271), answering whether
   * it did: a museum's one point is the museum, and its pin selects the museum.
   */
  openPart: (experienceId: number, locationId: number) => boolean;
  toggleSelectedExperience: (id: number) => void;
  setHoveredFromMarker: (experienceId: number | null, locationId: number | null) => void;
  setHoverPreview: (preview: HoverPreview | null) => void;
  /** Writes the ring straight to the map's source, without a re-render. */
  setHoverData: (data: GeoJSON.FeatureCollection) => void;
}

export function useMarkerInteractions({
  mapRef,
  markersRef,
  selectedExperienceId,
  getExperienceById,
  getLocation,
  openPart,
  toggleSelectedExperience,
  setHoveredFromMarker,
  setHoverPreview,
  setHoverData,
}: MarkerInteractionsParams) {
  const getLocationRef = useRef(getLocation);
  getLocationRef.current = getLocation;
  const openPartRef = useRef(openPart);
  openPartRef.current = openPart;
  // Refs for accessing latest values in long-lived map callbacks
  const toggleSelectedRef = useRef(toggleSelectedExperience);
  toggleSelectedRef.current = toggleSelectedExperience;
  const setHoveredRef = useRef(setHoveredFromMarker);
  setHoveredRef.current = setHoveredFromMarker;
  const selectedExpIdRef = useRef(selectedExperienceId);
  selectedExpIdRef.current = selectedExperienceId;
  // A ref for the same reason as the three above, and one worth naming: this one
  // is `useCallback(…, [experiences])`, so it changes whenever the region's
  // experiences do — a curation edit, a section opened. As a dependency it
  // tore the listeners down and rebuilt them, which takes the popup and the
  // preview card off a marker the pointer is resting on while the row stays
  // highlighted, until the next `mousemove` puts them back.
  const getExperienceByIdRef = useRef(getExperienceById);
  getExperienceByIdRef.current = getExperienceById;

  useEffect(() => {
    if (!mapRef) return;
    const map = mapRef.getMap();
    if (!map) return;

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset: 12,
      className: 'exp-marker-popup',
    });

    // Keyed by the place, not the object: an object is many pins now, and
    // deduping on the object alone left the ring and the popup on the first part
    // the pointer touched while it moved across the other thirty-nine.
    let mapCurrentHoveredKey: string | null = null;

    const clearHoverState = () => {
      map.getCanvas().style.cursor = '';
      popup.remove();
      mapCurrentHoveredKey = null;
      setHoverData(EMPTY_FC);
      markHoveredGround(map, []);
      setHoveredRef.current(null, null);
      setHoverPreview(null);
    };

    // Hover and click read the same feature, the topmost under the pointer,
    // through `markerUnderPointer` (#1916): where the selected object's dot
    // lies over another place's pin, a click opens what the hover card names.
    const onMarkerClick = (e: maplibregl.MapMouseEvent) => {
      const under = markerUnderPointer(map, e.point);
      if (!under) return;

      if (under.kind === 'highlight') {
        // A dot of the open object's places, which the markers source does not
        // hold: a part's dot opens that part's card (#1271).
        const selected = selectedExpIdRef.current;
        if (under.locationId != null && selected != null) openPartRef.current(selected, under.locationId);
        return;
      }

      // A part's pin opens the part's card with its object's (#1271); a
      // museum's one pin selects the museum, as before.
      if (under.locationId != null && openPartRef.current(under.experienceId, under.locationId)) return;

      toggleSelectedRef.current(under.experienceId);
    };

    /** The popup, the ring and the store for a pin the pointer has arrived on. */
    const hoverPin = (pin: Extract<MarkerUnderPointer, { kind: 'pin' }>) => {
      const { experienceId, locationId, coordinates } = pin;

      // Straight to the map's source — see `setHoverData` in
      // `ExperienceMarkers`. A marker hover re-renders nothing.
      setHoverData(buildPointHoverData(coordinates));
      // A pin over an outline answers for itself, and the outline is not hovered.
      markHoveredGround(map, []);

      const marker = markersRef.current.find(
        m => m.experienceId === experienceId && (locationId == null || m.locationId === locationId));
      popup
        .setLngLat(coordinates)
        .setDOMContent(dotLabel(marker?.words ?? { title: pin.name, under: null }))
        .addTo(map);

      // Tell the hover store, which is what draws the row and the card.
      setHoveredRef.current(experienceId, locationId);
      if (marker) setHoverPreview(previewOfMarker(marker, [marker.longitude, marker.latitude]));
    };

    /**
     * The card for the places under the pointer: the first one's, listing them
     * all where there are several. A place standing on its ground has one pin,
     * whose card it is: the object's own, or the pin of the one of its places
     * the ground is (ADR-0242), which names that place.
     */
    const groundPreview = (places: GroundUnder[], at: [number, number]): HoverPreview | null => {
      const [first] = places;
      // The object's own ground is its own pin's, never one of its parts' that stands on its own.
      const ofThePlace = (locationId: number | null) => (first.locationId == null
        ? locationId == null || locationId === first.experienceId
        : locationId === first.locationId);
      // The pin of the place hovered, never another one's sharing its point: its card names that other one.
      const marker = markersRef.current.find(m => m.ground && m.experienceId === first.experienceId && ofThePlace(m.locationId));
      const exp = getExperienceByIdRef.current(first.experienceId);
      let preview: HoverPreview | null = null;
      if (marker) preview = previewOfMarker(marker, at);
      else if (exp) preview = previewOfPlace(exp, at);
      return preview && places.length > 1 ? { ...preview, placesHere: places } : preview;
    };

    /**
     * The pointer on the outlines or the line of these places, smallest first
     * (#2776): the card the pin's hover shows, described at the pointer, with
     * every place listed where outlines overlap; the popup follows the pointer.
     * No ring: from its zoom the place has no pin, and its ground is drawn
     * stronger instead (#2772).
     */
    const hoverGround = (places: GroundUnder[], at: [number, number]) => {
      popup.setLngLat(at);
      const key = groundHoverKey(places);
      if (key === mapCurrentHoveredKey) return;
      mapCurrentHoveredKey = key;
      setHoverData(EMPTY_FC);
      markHoveredGround(map, placeIds(places));
      const preview = groundPreview(places, at);
      const words = places.length === 1 ? preview?.words : undefined;
      popup.setDOMContent(dotLabel(words ?? { title: groundPopupName(places), under: null })).addTo(map);

      const [first] = places;
      setHoveredRef.current(first.experienceId, first.locationId ?? null);
      setHoverPreview(preview);
    };

    /** The pointer has left the grounds: what they set comes down, and a pin's hover is left to the pin. */
    const leaveGround = () => {
      if (mapCurrentHoveredKey?.startsWith('ground:')) clearHoverState();
    };

    /** The same for a dot of the selected object's places (the red dots). */
    const hoverHighlight = (dot: Extract<MarkerUnderPointer, { kind: 'highlight' }>) => {
      const { locationId, coordinates } = dot;
      // The highlight layer draws the selected experience; a dot named for
      // nothing of its own is the object's one point (#1917), so the popup
      // reads the object and the card names no part.
      const selExpId = selectedExpIdRef.current;
      const exp = selExpId == null ? undefined : getExperienceByIdRef.current(selExpId);

      setHoverData(buildPointHoverData(coordinates));
      // A dot over an outline answers for itself, as a pin does.
      markHoveredGround(map, []);

      // The point as the region's batch holds it, whether or not a pin draws it: the highlight shows
      // the selected object's places, out-of-region ones included.
      const point = selExpId == null || locationId == null ? null : getLocationRef.current(selExpId, locationId);
      // Where a pin draws the point too, the dot is called what the pin is: a place listed by itself says its whole.
      const pin = markersRef.current.find(m => m.experienceId === selExpId && m.locationId === locationId);
      const words = pin?.words ?? (exp && (point && dot.name
        ? dotWords(exp, point, 2)
        : { title: exp.name, under: dot.name && dot.name !== exp.name ? dot.name : null, isPart: false }));

      popup
        .setLngLat(coordinates)
        .setDOMContent(dotLabel(words ?? { title: dot.name, under: null }))
        .addTo(map);

      if (selExpId == null) return;
      setHoveredRef.current(selExpId, locationId);
      if (!exp) return;
      setHoverPreview({
        experienceId: exp.id,
        experienceName: exp.name,
        words,
        ...(words?.isPart ? {} : subtitleOf(exp)),
        locationId,
        locationName: dot.name || null,
        kindName: placeKindNames(exp),
        kindId: exp.kind_id,
        treasureCount: exp.treasure_count,
        findsCount: exp.finds_count,
        marks: marksOfRow(exp),
        castGroup: exp.cast_group,
        ...pointPicture(exp, point),
        longitude: coordinates[0],
        latitude: coordinates[1],
      });
    };

    // One move handler for the pins and the dots alike: registered per layer,
    // so a move over either calls it, and it answers for whatever is topmost —
    // which is what keeps the order the layers were registered in out of what
    // the card names where a dot and a pin overlap.
    const onPointerMove = (e: maplibregl.MapMouseEvent) => {
      const under = markerUnderPointer(map, e.point);
      if (!under) return;
      map.getCanvas().style.cursor = 'pointer';
      const hoveredKey = hoverKeyOf(under);
      if (hoveredKey === mapCurrentHoveredKey) return;
      mapCurrentHoveredKey = hoveredKey;
      if (under.kind === 'pin') hoverPin(under);
      else hoverHighlight(under);
    };

    /**
     * What is under a point, in the same key space as `mapCurrentHoveredKey`.
     * Topmost feature wins, which is the one the reader sees.
     */
    const hoverKeyAt = (point: maplibregl.Point): string | null =>
      hoverKeyOf(markerUnderPointer(map, point)) ?? groundHoverKey(groundsUnderPointer(map, point));

    // One leave handler for every layer here, because they all overlap and a
    // leave from any of them can be a move onto another. A pin and its split
    // disc are two layers over one place, and the highlight dots of the selected
    // object sit among the pins of the others, a dozen pixels away. Clearing on
    // such a leave takes the popup and the ring off something the pointer is
    // still on, or off the thing it has just arrived at: within one DOM
    // `mousemove` the marker handlers run before the highlight ones, so crossing
    // from a dot onto a pin would set the hover and then clear it. So a leave
    // whose point already answers with what is hovered is a move inside the
    // hover, not a departure; anything else clears.
    //
    // Only for a leave delivered by a *move*, though. MapLibre's delegated
    // `mouseleave` has two paths (`_createDelegatedListener`, read in
    // maplibre-gl 4.7.1 and again in 6.8.0, where the multi-layer form keeps
    // both delegates and hands each the `originalEvent` it was fired from):
    // a `mousemove` that no longer hits the layer, and a `mouseout` when the
    // pointer leaves the canvas — and the second carries the point it left
    // *from*, which is still over the pin when the thing it left onto is an
    // overlay drawn above the map (the region box, the zoom
    // buttons). Trusting the point there would keep the ring and the popup lit
    // for good: `mousein` is already false, so no further leave arrives until a
    // feature is entered again.
    const onHoverLayerLeave = (e: maplibregl.MapLayerMouseEvent) => {
      const fromAMove = e.originalEvent?.type === 'mousemove';
      if (fromAMove && hoverKeyAt(e.point) === mapCurrentHoveredKey) return;
      clearHoverState();
    };

    // Wait for layers to exist before attaching handlers
    const attachHandlers = () => {
      if (MARKER_LAYERS.some(id => !map.getLayer(id))) return false;
      // Once on the map, not once per layer: a delegated listener is created per
      // registration, so a click landing on two of these — a pin and the split
      // disc over it — ran this body twice and undid itself: a selection
      // toggled on and off again. The handler queries `MARKER_LAYERS` itself and returns when none
      // answers, which is what makes one registration enough. `mousemove` stays
      // per layer because painting a ring twice is painting it once; `mouseleave`
      // stays per layer only because of the same-target check in
      // `onHoverLayerLeave` — over overlapping layers it fires a leave the
      // pointer never made, and clearing once there is already too many. See
      // `docs/tech/maplibre-patterns.md` § One listener per registration.
      map.on('click', onMarkerClick);
      for (const id of [...MARKER_LAYERS, LAYER_HIGHLIGHT_POINT]) {
        map.on('mousemove', id, onPointerMove);
        map.on('mouseleave', id, onHoverLayerLeave);
      }
      // After the pins, so a move from a pin onto an outline is the pin's leave
      // first; either order holds, since the leave asks the ground as well.
      stopGroundHover = wireGroundHover(map, { over: hoverGround, off: leaveGround });
      return true;
    };
    let stopGroundHover: (() => void) | null = null;

    // Layers might not exist yet (declarative rendering is async), so retry
    let retryInterval: ReturnType<typeof setInterval> | null = null;
    if (!attachHandlers()) {
      retryInterval = setInterval(() => {
        if (attachHandlers()) {
          clearInterval(retryInterval!);
          retryInterval = null;
        }
      }, 200);
    }

    return () => {
      if (retryInterval) clearInterval(retryInterval);
      stopGroundHover?.();
      popup.remove();
      setHoverPreview(null);
      map.off('click', onMarkerClick);
      for (const id of [...MARKER_LAYERS, LAYER_HIGHLIGHT_POINT]) {
        map.off('mousemove', id, onPointerMove);
        map.off('mouseleave', id, onHoverLayerLeave);
      }
    };
  }, [mapRef, markersRef, setHoverPreview, setHoverData]);
}
