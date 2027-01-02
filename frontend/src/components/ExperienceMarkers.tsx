/**
 * ExperienceMarkers - a region's places on the shared react-map-gl Map.
 *
 * Uses react-map-gl's declarative <Source> and <Layer> components.
 *
 * 8 GeoJSON sources:
 *   exp-extent    — the outline of the place the reader is hovering or has
 *                   selected, where the catalogue holds one (an archaeology
 *                   site's, from OpenStreetMap); painted under the markers
 *   exp-ground    — an area or a line standing on its own outline or line,
 *                   drawn as it from its zoom (`shape_min_zoom`), its pin in
 *                   exp-turning below that zoom (#2652); the outlines and
 *                   lines are read for the view (`useGroundsInView`, ADR-0241)
 *   exp-markers   — a marker per in-region place, one for a point two listed
 *                   objects show, or one at a place's own coordinate while the
 *                   batch holds none of its points (never for an object made of
 *                   parts); where dots crowd the lesser-known are small until
 *                   the map comes closer
 *                   (`leadingPins`)
 *   exp-turning   — of those, the markers of places standing on an outline or
 *                   a line, which MapLibre lays out again as the zoom moves
 *   exp-chosen    — of both, the markers of the person whose places the map
 *                   shows together (#3462); empty at other times
 *   exp-heat      — the same places and those a cut list has no row for, each
 *                   weighing one; the heat below HEATMAP_MAX_ZOOM (`heatFeatures`)
 *   exp-highlight  — what the selected experience *shows* (`shownPlacesFor()`):
 *                   its in-region places, all of them when none is in region, or
 *                   its own point when none has loaded (red dots)
 *   exp-hover      — hover ring/glow (orange)
 *
 * Interaction model (imperative via useMap(), in `useMarkerInteractions`):
 *   - Hover marker on map  → card + ring + highlight list item
 *   - Hover an outline or a line → the same, with its ground drawn stronger
 *                            in place of the ring, and every place listed
 *                            where outlines overlap
 *   - Hover card in list   → orange ring on map, or the place's ground drawn
 *                            stronger from its zoom
 *   - Click marker         → toggle selected experience in list, and keep the
 *                            view
 *   - Click inside an outline, or on a line → the same as its pin's click, or
 *                            a menu of the places there where outlines overlap
 *   - Click list item      → fly-to marker location(s), or frame the outline
 *   - Show a person's places → fly to them all once; the rest turns pale, and
 *                            answers the pointer as before
 */

import { useCallback, useDeferredValue, useEffect, useMemo, useRef } from 'react';
import { useMap, Source, Layer } from 'react-map-gl/maplibre';
import * as maplibregl from 'maplibre-gl';
import { useTheme } from '@mui/material/styles';
import { buildExperienceMarkers, buildGroundedPlaces, isPinOfAny, representablePlaces, withOutlines } from './experienceMarkers/buildMarkers';
import { buildGroundFeatures, GROUND_ORDER, GROUND_PROMOTE_ID, SOURCE_GROUND } from './experienceMarkers/groundLayers';
import { markHoveredGround } from './experienceMarkers/groundPointer';
import { GroundChooser } from './experienceMarkers/GroundChooser';
import { partOfPin } from './experienceMarkers/partOfPin';
import { dotWords } from './experienceMarkers/dotWords';
import { GroundCredit } from './experienceMarkers/GroundCredit';
import { ownPoint } from '../utils/placePosition';
import {
  SOURCE_MARKERS, SOURCE_HIGHLIGHT, SOURCE_HOVER, SOURCE_EXTENT,
  EMPTY_FC, buildPointHoverData, buildPointsHoverData,
  heatmapLayer, onGround, placesInHeat, SOURCE_HEAT,
  hoverGlowLayer, hoverRingLayer, highlightRingLayer, highlightPointLayer,
  extentCasingLayer, extentFillLayer, extentLineLayer,
} from './experienceMarkers/layers';
import { usePastYear } from './shared/pastYear';
import { heatFeatures } from './experienceMarkers/heatFeatures';
import { HEAT_SLOT } from '../constants/atlasStyle';
import { buildHighlightData, buildMarkerFeatures, groundPinPlace } from './experienceMarkers/scene';
import { bestFirst } from './ExperienceList/wallRows';
import { CHOSEN_DOT, DOT_AND_RING, DotRoom, LAYER_CHOSEN_DOT_ROOM, LAYER_OPEN_DOT_ROOM, LAYER_TURNING_DOT_ROOM } from './experienceMarkers/DotRoom';
import { LAYER_MARKERS, SCENE_SOURCES, sceneChosenLayers, sceneMarkerLayer, sceneReachLayer, sceneTurningLayers } from './experienceMarkers/scene';
import { paler, palerButTheirs } from './experienceMarkers/onePerson';
import type { MarkerData } from './experienceMarkers/buildMarkers';
import { isCrowd, leadingPins } from './experienceMarkers/leadingPins';
import { usePhotos, useTownRule } from './experienceMarkers/laterCode';
import { useGreatTowns } from './regionMap/greatTowns';
import { afterTheFrame, canBeTold, closestOnGround, type OpenedOn, useWayBack, zoomToTellApart } from './experienceMarkers/useTakeToPlace';
import { previewOfMarker, useMarkerInteractions } from './experienceMarkers/useMarkerInteractions';
import { useExtentLayer } from './experienceMarkers/useExtentLayer';
import { usePassesFilter, useShownPlaces } from '../hooks/useShownPlaces';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { useShownPerson } from '../hooks/useShownPerson';
import { tailPins } from '../hooks/useRegionTail';
import { apartOf } from '../hooks/usePlaceCard';
import { usePinVisits } from '../hooks/useVisitedExperiences';
import { subscribeToHoverTarget, useHoverActions, type HoverPreview } from '../hooks/useHoverContext';
import { useRegionLocations } from '../hooks/useRegionLocations';
import { movedPlaceIds, pinsWhereTheyStood, withoutMovedPlaces } from '../utils/pastSites';
import { useGroundsInView } from '../hooks/useGroundsInView';
import { useDrawnZoom } from './experienceMarkers/useDrawnZoom';
import { listedPinsBy, withShapes } from '../api/experiences';
import type { Experience, ExperienceLocation, HeldGround } from '../api/experiences';
import { locationLabel, pinLabel, pointOfRow } from '../utils/locationLabel';
import { frameFocus, frameGeoJson, NORTH_UP, smartFitBounds } from '../utils/mapUtils';
import { placeKindNames } from '../utils/placeKinds';
import { pointPicture } from '../utils/pointPicture';
import { subtitleOf } from './shared/lifeWords';
import { marksOfRow } from './shared/OpeningMarks';

/** A ring round each pin. One that stands for its ground is ringed only while it is drawn (#2772). */
const ringsOf = (pins: readonly Pick<MarkerData, 'longitude' | 'latitude' | 'ground'>[]) => buildPointsHoverData(pins.map(pin => ({
  coordinates: [pin.longitude, pin.latitude] as [number, number],
  untilZoom: pin.ground?.geometry ? pin.ground.shape_min_zoom : undefined,
})));

function tryHoverSpecificLocation(
  expId: number,
  locId: number,
  locationsByExp: Record<number, ExperienceLocation[] | undefined>,
  getExperienceById: (id: number) => Experience | undefined,
  setHoverPreview: (preview: HoverPreview | null) => void,
  setHoverData: (data: GeoJSON.FeatureCollection) => void,
  grounds: Readonly<Record<number, HeldGround>>,
): boolean {
  const places = locationsByExp[expId] ?? [];
  const loc = places.find(l => l.id === locId);
  if (!loc) return false;
  // A part standing on its own ground is ringed at its pin, and only while its pin is drawn (ADR-0242).
  const ground = loc.id === expId ? undefined : grounds[loc.id];
  const exp = getExperienceById(expId);
  if (exp) {
    // Called what its dot is called (#3684).
    const words = dotWords(exp, loc, places.length);
    setHoverPreview({
      experienceId: exp.id,
      experienceName: exp.name,
      words,
      ...(words.isPart ? {} : subtitleOf(exp)),
      locationId: loc.id,
      locationName: pinLabel(loc, places.length),
      kindName: placeKindNames(exp),
      kindId: exp.kind_id,
      treasureCount: exp.treasure_count,
      findsCount: exp.finds_count,
      marks: marksOfRow(exp),
      castGroup: exp.cast_group,
      ...apartOf(exp),
      ...pointPicture(exp, loc),
      longitude: loc.longitude,
      latitude: loc.latitude,
    });
  }
  setHoverData(ground ? buildPointsHoverData([groundPinPlace(ground)]) : buildPointHoverData([loc.longitude, loc.latitude]));
  return true;
}

/** Two homes on one street are shown with the streets around them, and no closer. */
const CLOSEST_ON_A_PERSON = 15;

interface ExperienceMarkersProps {
  regionId: number | null;
  /** The map has drawn itself once, which is when it frames the region it opens on. */
  isMapLoaded?: boolean;
  /** The place the map was built on, until it is closed: the map need not be taken to it. */
  openedOn?: OpenedOn | null;
}

export function ExperienceMarkers({ regionId, isMapLoaded = true, openedOn = null }: ExperienceMarkersProps) {
  const { current: mapRef } = useMap();
  const { mode } = useTheme().palette;
  const { isPinTicked } = usePinVisits();

  const {
    experiences,
    experiencesLoading,
    selectedExperienceId,
    setSelectedExperienceId,
    toggleSelectedExperience,
    openPoint,
    flyToExperienceId,
    flyToPointId,
    fliesOnArrival,
    isLeavingRegion,
    selectedPointId,
    isCardSettled,
    clearFlyTo,
    getExperienceById,
    listsWorks,
    regionCut,
    placeFilter,
    kindNarrowings,
    noLonger,
    tail,
    tailPoints,
    tailGrounds,
  } = useExperienceContext();
  const { shown: person } = useShownPerson();
  const chosen = person?.placeIds;
  /** A layer as it is drawn now: its own way, or paler while one person's places are shown. */
  const around = <T extends Parameters<typeof paler>[0]>(layer: T): T => (person === null ? layer : paler(layer));
  // Only the setters and the store. This component draws the markers, so a
  // re-render here reconciles every `<Source>` and `<Layer>` react-map-gl holds;
  // it reacts to a hover in an effect instead, and never renders for one.
  const { store: hoverStore, setHoveredFromMarker, setHoverPreview } = useHoverActions();

  // Batch-fetch all locations for all experiences in the region (single request),
  // with the points of the tail's cards the reader opened, which the batch leaves
  // out: the list reads the same answer (`useTailLocations`), and a tail's place
  // made of parts is drawn by them, having no point of its own (#2122).
  const { locationsByExperience: todaysPoints, groundsByExperience: todaysGrounds, locationsSettled } = useRegionLocations(regionId);
  // As of a past year, a place that moved since is drawn at its row's point, where it stood then (#2893).
  const rowsRead = useMemo(() => [...experiences, ...noLonger.shown], [experiences, noLonger.shown]);
  // An object's own pin names and pictures nothing its row does (#657): each
  // object's pins are joined to its row, which the hover card reads them off.
  const regionPoints = useMemo(
    () => pinsWhereTheyStood(listedPinsBy(todaysPoints, getExperienceById), rowsRead),
    [todaysPoints, getExperienceById, rowsRead],
  );
  const regionGrounds = useMemo(() => withoutMovedPlaces(todaysGrounds, rowsRead), [todaysGrounds, rowsRead]);
  const movedIds = useMemo(() => movedPlaceIds(rowsRead), [rowsRead]);
  const locationsByExperience = useMemo(
    () => ({ ...tailPoints, ...regionPoints }),
    [tailPoints, regionPoints],
  );
  // And their grounds the same way: a tail card's square is drawn as its outline
  // once opened, as a listed one is (#2652). A listed place's outline or line
  // is read for the view (ADR-0241); a tail card's own read carries its own.
  useDrawnZoom(mapRef?.getMap());
  const shapesInView = useGroundsInView(mapRef?.getMap(), regionId);
  const heldGrounds = useMemo(() => ({ ...tailGrounds, ...regionGrounds }), [tailGrounds, regionGrounds]);
  const groundsByExperience = useMemo(
    () => ({ ...tailGrounds, ...withShapes(regionGrounds, shapesInView) }),
    [tailGrounds, regionGrounds, shapesInView],
  );
  // A place drawn at a past site is drawn by its pin alone: the outline its detail holds is today's (#2893).
  const drawnAsItself = useCallback(
    (experienceId: number) => experienceId in groundsByExperience || movedIds.has(experienceId),
    [groundsByExperience, movedIds],
  );

  /**
   * The hover ring, written straight to the map rather than held as state.
   *
   * It was `useState`, which made every hover a re-render of this component —
   * and this component is the map's sources and layers, so react-map-gl
   * reconciled all of them on every mouse move across the list. Profiled on
   * 2026-08-19 over Europe's 661 experiences, hovering an object's row cost 320 fibers against
   * a place's 109, and the difference was this: a place rings one point while
   * an object rings all of its places (93 for the Historic Centre of Saint
   * Petersburg), and the object's path also came back through React.
   *
   * The ref is what the `<Source>` renders from, so a re-render for some other
   * reason recreates the source with the ring that is currently drawn rather
   * than with an empty collection.
   */
  const hoverDataRef = useRef<GeoJSON.FeatureCollection>(EMPTY_FC);
  const mapRefLatest = useRef(mapRef);
  mapRefLatest.current = mapRef;
  const setHoverData = useCallback((data: GeoJSON.FeatureCollection) => {
    hoverDataRef.current = data;
    const source = mapRefLatest.current?.getMap().getSource(SOURCE_HOVER) as
      maplibregl.GeoJSONSource | undefined;
    // Absent while the map is still loading, or between regions: this component
    // unmounts its sources while a region loads. The ref keeps the value, and
    // the source is created with it.
    source?.setData(data);
  }, []);

  // ── One marker per place a reader may go to (ADR-0028 decision 1, #558) ──
  // A selected object leaves this set and is drawn by the highlight layer below,
  // which follows the same rule.
  //
  // An open tail's places are drawn too, while the tail is open and its group
  // is; the region batch leaves them out (ADR-0172, #2201). One whose card was
  // opened is drawn by that card's points in the region (`tailPoints`), a place
  // made of parts by them alone; any other is one pin at the point its row
  // carries.
  //
  // And an open section's places (ADR-0217 decision 7), from the region batch,
  // which holds them: opening "No longer there" is what shows them on the map.
  const shownPlaces = useShownPlaces(experiences);
  const passes = usePassesFilter();
  const drawnPlaces = useMemo(() => {
    const listed = [...shownPlaces, ...tailPins(experiences, tail.places)];
    // The folded places pass the reader's choice as the listed ones did (`useShownPlaces`).
    return [...listed, ...tailPins(listed, new Map([[0, [...noLonger.shown]]]))].filter(passes);
  }, [experiences, shownPlaces, tail.places, noLonger.shown, passes]);
  const { kindId } = placeFilter;
  // Famous people kept to those known worldwide, as the list opens, is no narrowing here: of the 4,887
  // places Europe's list had no row for, 702 were people's (2026-12-26), too few to move a step of the heat.
  // The points are today's, so of a past year they say nothing of a place without a row.
  const year = usePastYear();
  const narrowed = listsWorks || placeFilter.kindId !== null || [...kindNarrowings.values()].some(({ type }) => type !== null)
    || placeFilter.notSeen || placeFilter.onlyNew || placeFilter.name.trim() !== '';

  // Thousands of dots take longer to work out than a press may wait: the list answers first, and they follow.
  const restCounts = regionCut && year === null && !narrowed;
  const drawn = useDeferredValue(useMemo(
    () => ({ drawnPlaces, shownPlaces, kindId, kindNarrowings, locationsByExperience, heldGrounds, regionPoints, getExperienceById, restCounts }),
    [drawnPlaces, shownPlaces, kindId, kindNarrowings, locationsByExperience, heldGrounds, regionPoints, getExperienceById, restCounts],
  ));
  // A view that brings outlines moves no pin, so what is counted over all the pins is not counted again for it.
  const pins = useMemo(
    () => buildExperienceMarkers(drawn.drawnPlaces, drawn.locationsByExperience, drawn.kindId, drawn.kindNarrowings, drawn.heldGrounds),
    [drawn],
  );
  const markers = useMemo(() => withOutlines(pins, drawn.heldGrounds, groundsByExperience), [pins, drawn, groundsByExperience]);
  const heatGeoJson = useMemo(
    () => heatFeatures({
      markers: pins, points: drawn.regionPoints, hasRow: id => drawn.getExperienceById(id) !== undefined, restCounts: drawn.restCounts,
    }),
    [pins, drawn],
  );

  const heatPlaces = useMemo(() => placesInHeat(heatGeoJson), [heatGeoJson]);

  // An area or a line standing on its own outline or line, drawn as it from
  // its zoom, under the rule its pin is drawn by (#2652). The selected place
  // stays drawn, stronger: its outline is what the reader selected (#2763).
  const groundGeoJson = useMemo(
    () => buildGroundFeatures(
      buildGroundedPlaces(
        drawnPlaces, groundsByExperience, locationsByExperience, placeFilter.kindId, kindNarrowings, selectedExperienceId,
      ),
      selectedExperienceId, { mode, isBeen: isPinTicked, chosen },
    ),
    [drawnPlaces, groundsByExperience, locationsByExperience, placeFilter.kindId, kindNarrowings, selectedExperienceId, mode, isPinTicked, chosen],
  );

  // The outline of whichever place the reader is looking at, written straight
  // to its source: this component is the map's sources and layers, so a hover
  // that re-rendered it would rebuild all of them on every mouse move. The
  // loaded row goes with it, because the kind decides whether a hover is worth
  // a request at all — see the hook's own note.
  const { extentDataRef } = useExtentLayer({
    mapRef,
    hoverStore,
    selectedExperienceId,
    placeOf: getExperienceById,
    drawnAsItself,
  });

  // A crowd's towns stand for their places over a country (ADR-0353). A short list shows every place by itself.
  const townRule = useTownRule(isCrowd(pins), selectedExperienceId != null);
  const towns = useDeferredValue(useGreatTowns(townRule !== null, Infinity));
  const circled = useMemo(() => towns && townRule?.townMarks(pins, towns, isPinTicked), [townRule, pins, towns, isPinTicked]);

  // Ranked as the list is, so the two open on the same places.
  const ranked = useMemo(() => bestFirst(drawn.shownPlaces, drawn.kindId), [drawn]);
  const leading = useMemo(() => leadingPins(pins, ranked, circled?.inside), [pins, ranked, circled]);

  // Keep a ref so map callbacks can access the latest markers
  const markersRef = useRef(markers);
  markersRef.current = markers;

  // ── Declarative GeoJSON data for sources ──

  // Main markers source data (excludes selected experience — shown via highlight
  // instead — and a point it shows that another object lists too)
  // Whether a place turns into a ground is known before its outline is read, so no pin changes source as one arrives.
  const [markersGeoJson, turningGeoJson] = useMemo<GeoJSON.FeatureCollection[]>(() => {
    const plain = markers.filter(m => !(selectedExperienceId != null && m.experienceIds.includes(selectedExperienceId)) && !(chosen && isPinOfAny(m, chosen)));
    return [plain.filter(m => !m.ground), plain.filter(m => m.ground)]
      .map(some => buildMarkerFeatures(some, isPinTicked, leading, isCrowd(pins), circled?.inside));
  }, [markers, selectedExperienceId, chosen, isPinTicked, leading, pins, circled]);
  // Each a full dot at every zoom, whatever stands for the others there.
  const chosenGeoJson = useMemo<GeoJSON.FeatureCollection>(() => (chosen === undefined ? EMPTY_FC : buildMarkerFeatures(
    markers.filter(m => isPinOfAny(m, chosen) && !(selectedExperienceId != null && m.experienceIds.includes(selectedExperienceId))), isPinTicked,
  )), [markers, selectedExperienceId, chosen, isPinTicked]);

  /**
   * The places an object shows on the map, or `null` for "draw its own point":
   * an object whose places the region batch does not hold — the common one in a
   * continent fetched without descendants — has nothing else to draw.
   *
   * The in-region preference is the marker builder's, for the same reason: an
   * experience assigned by hand has no in-region place, and filtering to none
   * would leave the row with a marker until it was clicked and nothing after.
   */
  const shownPlacesFor = useCallback((experienceId: number): ExperienceLocation[] | null => {
    const representable = representablePlaces(locationsByExperience[experienceId]);
    return representable.length === 0 ? null : representable;
  }, [locationsByExperience]);

  // Highlight source data (the places of the selected experience)
  const highlightGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (selectedExperienceId == null) return EMPTY_FC;

    // A place standing on its own outline or line is marked at its pin, where
    // its own pin stood before the selection took it off the markers, until
    // the zoom its pin gives way to its ground at, which then marks it (#2763).
    const ground = groundsByExperience[selectedExperienceId];
    if (ground && !getExperienceById(selectedExperienceId)?.has_parts) {
      return buildHighlightData([groundPinPlace(ground)]);
    }

    const shown = shownPlacesFor(selectedExperienceId);
    if (!shown) {
      const exp = getExperienceById(selectedExperienceId);
      // A whole has no point of its own to draw (#2122).
      const own = exp ? ownPoint(exp) : null;
      if (!own) return EMPTY_FC;
      // The place's own point stands for no one place and carries no name of
      // its own; the card reads the place (#1917).
      return buildHighlightData([{ coordinates: own, locationId: null, name: null }]);
    }

    // Named as the pin is: the one point of a museum is the museum and carries
    // no name of its own, so its hover card names no part (#1268, #1917); the
    // card falls back to the object's name in `useMarkerInteractions`. A place
    // of the object standing on its own outline is marked at its pin until
    // that outline's zoom, as its own pin is (ADR-0242).
    const objectPoints = locationsByExperience[selectedExperienceId]?.length ?? shown.length;
    return buildHighlightData(shown.map(loc => {
      const place = { coordinates: [loc.longitude, loc.latitude] as [number, number], locationId: loc.id, name: pinLabel(loc, objectPoints) };
      const placeGround = loc.id === selectedExperienceId ? undefined : groundsByExperience[loc.id];
      return placeGround ? { ...groundPinPlace(placeGround), locationId: loc.id, name: place.name } : place;
    }));
  }, [selectedExperienceId, shownPlacesFor, getExperienceById, locationsByExperience, groundsByExperience]);

  // ── Imperative event handlers (registered on the map, not rendered) ──
  const locationsByExpRef = useRef(locationsByExperience);
  locationsByExpRef.current = locationsByExperience;
  const groundsRef = useRef(groundsByExperience);
  groundsRef.current = groundsByExperience;
  const getLocation = useCallback(
    (experienceId: number, locationId: number) => locationsByExpRef.current[experienceId]?.find(loc => loc.id === locationId),
    [],
  );
  // A part is one of several places of its object (`partOfPin`); a museum's
  // one pin selects the museum as it always has, and a cast's pin the work.
  const openPart = useCallback((experienceId: number, locationId: number) => {
    const places = locationsByExpRef.current[experienceId] ?? [];
    const place = partOfPin(places, locationId, getExperienceById(experienceId)?.cast_group === true);
    if (!place) return false;
    openPoint(experienceId, locationId, locationLabel(pointOfRow({
      name: place.name, externalRef: place.external_ref, latitude: place.latitude, longitude: place.longitude,
    })));
    return true;
  }, [openPoint, getExperienceById]);

  // A place's ground opens what its pin opens (#2776): one of an object's
  // places, a Berlin estate, its own card with its object's (#1271, ADR-0242).
  const openGround = useCallback((experienceId: number, locationId: number | null) => {
    if (locationId == null || !openPart(experienceId, locationId)) toggleSelectedExperience(experienceId);
  }, [openPart, toggleSelectedExperience]);
  const photos = usePhotos();
  const chooseGround = useCallback((experienceId: number, locationId: number | null) => {
    if (locationId == null || !openPart(experienceId, locationId)) setSelectedExperienceId(experienceId);
  }, [openPart, setSelectedExperienceId]);

  useMarkerInteractions({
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
  });

  // ── List hover → hover ring on map ──

  // Takes no map. Every branch below resolves against `markersRef` and the hover
  // state now that the cluster scan is gone — and the guard that fetched the map
  // had quietly acquired teeth: bailing out when the map was not ready skipped
  // the `expId == null` clear too, leaving the previous row's ring lit with
  // nothing left to take it down.
  const updateHoverFromList = useCallback((expId: number | null, locId: number | null) => {
    // A row's place is marked on its outline or line from its zoom, where it
    // has no pin to ring (#2772): the object's own, or the one of its places
    // the row names, drawn as its own ground (ADR-0242).
    // A whole's row marks each of its parts drawn as its own ground.
    const map = mapRefLatest.current?.getMap();
    const placeId = locId ?? expId;
    const drawn = (id: number) => groundsRef.current[id]?.geometry != null;
    // Read off the whole's places, not its pins: a part also shown by its own
    // row shares one pin, which that row owns.
    const partsDrawn = locId == null && expId != null
      ? (locationsByExpRef.current[expId] ?? []).map(loc => loc.id).filter(id => id !== expId && drawn(id))
      : [];
    const marked = placeId != null && drawn(placeId) ? [placeId, ...partsDrawn] : partsDrawn;
    if (map) markHoveredGround(map, marked);
    if (expId == null) {
      setHoverData(EMPTY_FC);
      setHoverPreview(null);
      return;
    }

    // Specific location (from an expanded experience): the point lives on the
    // highlight layer rather than in the markers source, so the ring goes on
    // that location rather than on the experience's primary marker.
    if (locId != null && shownPlacesFor(expId) !== null
      && tryHoverSpecificLocation(expId, locId, locationsByExpRef.current, getExperienceById, setHoverPreview, setHoverData,
        groundsRef.current)) {
      return;
    }

    // Experience-level hover — every place of the object, because that is what
    // the row stands for. Ringing one of them was the old shape, when one of them
    // was all the map drew.
    // A point the object shares with another one's row is its place too.
    const objectMarkers = markersRef.current.filter(m => m.experienceIds.includes(expId));
    const marker = objectMarkers[0];
    if (!marker) {
      // Nothing to show. Returning bare would leave the previous row's ring and
      // card up, where they read as this row's — worse than showing none. Both
      // go, not just the ring: the card carries the name, image and kind.
      setHoverData(EMPTY_FC);
      setHoverPreview(null);
      return;
    }
    // The row's own object names the card, whichever object the pin opens.
    const exp = getExperienceById(expId) ?? marker.experience;
    setHoverPreview({
      experienceId: exp.id,
      experienceName: exp.name,
      ...subtitleOf(exp),
      locationId: marker.locationId,
      locationName: marker.locationName,
      kindName: placeKindNames(exp),
      kindId: exp.kind_id,
      treasureCount: exp.treasure_count,
      findsCount: exp.finds_count,
      marks: marksOfRow(exp),
      castGroup: exp.cast_group,
      ...apartOf(exp),
      imageUrl: exp.image_url ?? null,
      imageCredit: exp.image_credit ?? null,
      longitude: marker.longitude,
      latitude: marker.latitude,
    });
    // Straight onto the object's own points: with the source unclustered there is
    // no aggregate standing in for them and nothing to resolve asynchronously.
    setHoverData(ringsOf(objectMarkers));
  }, [getExperienceById, setHoverPreview, shownPlacesFor, setHoverData]);

  // The places that show the work pointed at: ringed together, with no card, since no one of them is meant.
  const markTogether = useCallback((ids: readonly number[]) => {
    const map = mapRefLatest.current?.getMap();
    if (map) markHoveredGround(map, ids.filter(id => groundsRef.current[id]?.geometry != null));
    setHoverPreview(null);
    setHoverData(ringsOf(markersRef.current.filter(pin => ids.some(id => pin.experienceIds.includes(id)))));
  }, [setHoverPreview, setHoverData]);

  // Drive list → map hover, straight from the store. Subscribed rather than
  // depended on: the values change on every mouse move across the list, and
  // reading them in the render rebuilds this whole component — and with it the
  // map's sources — per move.
  //
  // To the *target* only. `updateHoverFromList` writes the preview card, and a
  // subscriber that heard that write would answer it by writing again — see
  // `subscribeToHoverTarget`. Subscribed again when the grounds or the dots change,
  // which draws a row still hovered once more over an outline or a dot that just arrived: the dots
  // follow the list, and the pointer may be on a new row before its dot is there.
  useEffect(() => subscribeToHoverTarget(hoverStore, (
    { hoveredExperienceId, hoveredLocationId, hoverSource, hoveredTogether },
  ) => {
    if (hoveredTogether.length > 0) {
      markTogether(hoveredTogether);
    } else if (hoverSource === 'list') {
      updateHoverFromList(hoveredExperienceId, hoveredLocationId);
    }
    if (hoverSource === null && hoveredExperienceId === null) {
      updateHoverFromList(null, null);
    }
  }), [hoverStore, updateHoverFromList, markTogether, groundsByExperience, markers]);

  // No auto-fit on a marker click. Framing every place of the object clicked is
  // the whole content of that click only while an object is one dot: "show me
  // this". A pin is one named place, and framing all of them takes the place
  // the reader clicked off the screen — at zoom 12 over Aragón, clicking one of
  // the Rock Art's 734 shelters would throw the view out across three provinces
  // with that shelter's own pin gone from its source, so nothing to click
  // back to. A click on the map means "this one, here"; a click in the list
  // means "take me to it", and the fly-to below answers that one.

  // ── Fly to a place opened from the list or by the address ──
  const leaveFor = useWayBack(mapRef?.getMap(), {
    regionId, placeId: selectedExperienceId, partId: selectedPointId, isLeaving: isLeavingRegion,
  }, openedOn);
  useEffect(() => {
    // A place the page opened with waits for the map, which frames the region first, and for the region's
    // points: a street is framed by its line, which comes with them.
    if (flyToExperienceId === null || !mapRef || (fliesOnArrival && !(locationsSettled && isCardSettled && isMapLoaded))) return;
    const map = mapRef.getMap();
    if (fliesOnArrival && openedOn?.placeId === flyToExperienceId && openedOn.partId === flyToPointId) {
      clearFlyTo();
      return;
    }
    const goThere = () => {

      // The same rule the highlight layer uses, so what a list click frames is
      // what the map is drawing. A map click frames nothing; see the comment
      // above this effect.
      const places = shownPlacesFor(flyToExperienceId) ?? [];
      const part = flyToPointId === null ? undefined : places.find(loc => loc.id === flyToPointId);
      const flyLocs = part ? [part] : places;
      // An area or a line is framed whole, through its anchor where its frame
      // crosses the antimeridian (#672, #2652), close enough to be drawn as itself.
      const ground = groundsByExperience[part?.id ?? flyToExperienceId];

      const closeUp = (point: [number, number]) => {
        const others = markersRef.current.filter(pin => (part ? pin.locationId !== part.id : !pin.experienceIds.includes(flyToExperienceId)))
          .map(pin => [pin.longitude, pin.latitude] as const);
        // On its way back from another place the map shows this one only for a moment.
        if (!fliesOnArrival && !map.isMoving() && canBeTold(map, point, others)) return;
        leaveFor(part !== undefined);
        map.flyTo({ ...NORTH_UP, center: point, zoom: zoomToTellApart(point, others, map.getZoom()), duration: 800 });
      };

      if (ground) {
        leaveFor(part !== undefined);
        smartFitBounds(map, ground.extent, {
          anchorPoint: ground.pin, padding: 80, duration: 800, minZoom: 0, maxZoom: closestOnGround(ground),
        });
      } else if (flyLocs.length > 1) {
        leaveFor(part !== undefined);
        // Framed like any shape, so places either side of the dateline are a
        // window across it rather than the whole world (#672).
        frameGeoJson(map, {
          type: 'FeatureCollection',
          features: flyLocs.map(loc => ({
            type: 'Feature' as const,
            properties: {},
            geometry: { type: 'Point' as const, coordinates: [loc.longitude, loc.latitude] },
          })),
        }, { padding: 80, duration: 800, maxZoom: 12 });
      } else if (flyLocs.length === 1) {
        closeUp([flyLocs[0].longitude, flyLocs[0].latitude]);
      } else {
        // Its places not loaded yet: a place flies to its own coordinate, and a
        // whole, which has none, is framed by the frame of its places the
        // server measured (#2122). A whole showing no place frames nothing.
        const exp = getExperienceById(flyToExperienceId);
        const own = exp ? ownPoint(exp) : null;
        if (own) {
          closeUp(own);
        } else if (exp?.focus) {
          leaveFor(part !== undefined);
          frameFocus(map, exp.focus, { padding: 80, duration: 800, maxZoom: 12 });
        }
      }
      clearFlyTo();
    };
    if (!fliesOnArrival) {
      goThere();
      return;
    }
    return afterTheFrame(map, goThere);
  }, [flyToExperienceId, flyToPointId, fliesOnArrival, locationsSettled, isCardSettled, isMapLoaded, mapRef, shownPlacesFor, getExperienceById, clearFlyTo, groundsByExperience, leaveFor, openedOn]);

  // ── Fly to a person's places when the list asks for them (#3462) ──
  // All of them, however far one stands from the rest, and once a press: the camera is the reader's
  // again after it, and the end of the showing moves nothing. On a phone the press lowers the sheet too,
  // which shifts the map, so the flight waits for that.
  const flownFor = useRef<object | null>(null);
  useEffect(() => {
    if (person === null || !person.isWhole || !locationsSettled || !isMapLoaded || !mapRef || flownFor.current === person.press) return;
    const map = mapRef.getMap();
    return afterTheFrame(map, () => {
      flownFor.current = person.press;
      const points = [...person.placeIds].flatMap((id): [number, number][] => {
        const places = shownPlacesFor(id);
        if (places) return places.map(({ longitude, latitude }) => [longitude, latitude]);
        const place = getExperienceById(id);
        const own = place ? ownPoint(place) : null;
        return own ? [own] : [];
      });
      frameGeoJson(map, buildPointsHoverData(points), { padding: 80, duration: 800, maxZoom: CLOSEST_ON_A_PERSON });
    });
  }, [person, locationsSettled, isMapLoaded, mapRef, shownPlacesFor, getExperienceById]);

  // Don't render any DOM if no region or still loading
  if (!regionId || experiencesLoading) {
    return null;
  }

  return (
    <>
      {/* The selected or hovered place's extent, under everything: MapLibre
          paints in the order layers are added, and an outline over a pin would
          hide the thing the reader clicked. */}
      <Source id={SOURCE_EXTENT} type="geojson" data={extentDataRef.current}>
        <Layer {...extentFillLayer} />
        <Layer {...extentCasingLayer} />
        <Layer {...extentLineLayer} />
      </Source>

      {/* An area or a line as itself from its zoom, under the pins: a place on
          the edge of a square keeps its pin over the outline (#2652). */}
      <Source id={SOURCE_GROUND} type="geojson" data={groundGeoJson} promoteId={GROUND_PROMOTE_ID}>
        {GROUND_ORDER.map(layer => <Layer key={layer.id} {...(person === null ? layer : palerButTheirs(layer))} />)}
      </Source>
      <GroundCredit map={mapRef?.getMap()} />
      {/* A click inside an outline, or on a line, is its pin's click (#2652),
          and where outlines overlap it asks which (#2776); a pin drawn over
          the outline answers for itself. */}
      <GroundChooser map={mapRef?.getMap()} open={openGround} choose={chooseGround} />

      {/* The heat from afar, under the pins. Points of its own: it counts a
          place once and also those the list has no row for. */}
      <Source id={SOURCE_HEAT} type="geojson" data={heatGeoJson}>
        <Layer {...around(onGround(townRule && circled?.marks.length ? townRule.heatBeforeTowns : heatmapLayer, mode, heatPlaces))} beforeId={HEAT_SLOT} />
      </Source>

      <Source
        id={SOURCE_MARKERS}
        type="geojson"
        data={markersGeoJson}
      >
        <Layer {...around(sceneMarkerLayer)} />
        <Layer {...sceneReachLayer} />
        <DotRoom />
      </Source>
      <Source id={SCENE_SOURCES.turning} type="geojson" data={turningGeoJson}>
        <Layer {...around(sceneTurningLayers.small)} beforeId={LAYER_MARKERS} />
        <Layer {...around(sceneTurningLayers.full)} />
        <Layer {...sceneTurningLayers.reach} />
        <DotRoom id={LAYER_TURNING_DOT_ROOM} turns />
      </Source>

      {/* Before the circles, which are added under it whenever their code comes. */}
      <Source id={SCENE_SOURCES.chosen} type="geojson" data={chosenGeoJson}>
        <Layer {...sceneChosenLayers.pins} />
        <Layer {...sceneChosenLayers.reach} />
        <DotRoom id={LAYER_CHOSEN_DOT_ROOM} size={CHOSEN_DOT} turns />
      </Source>

      {photos && mapRef && <photos.PhotosOnMap map={mapRef.getMap()} pins={pins} bestFirst={ranked} openId={selectedExperienceId} chosen={chosen} open={openGround} grounds={groundsByExperience} setHoverData={setHoverData} mark={markHoveredGround} previewOf={previewOfMarker} />}

      {townRule && circled && <townRule.TownCircles marks={circled.marks} isPale={person !== null} />}

      {/* Highlight source — selected experience locations (red dots/rings) */}
      <Source id={SOURCE_HIGHLIGHT} type="geojson" data={highlightGeoJson}>
        <Layer {...highlightRingLayer} />
        <Layer {...highlightPointLayer} />
        <DotRoom id={LAYER_OPEN_DOT_ROOM} size={DOT_AND_RING} turns />
      </Source>

      {/* Hover source — orange ring/glow on the hovered marker */}
      <Source id={SOURCE_HOVER} type="geojson" data={hoverDataRef.current}>
        <Layer {...hoverGlowLayer} />
        <Layer {...hoverRingLayer} />
      </Source>

    </>
  );
}
