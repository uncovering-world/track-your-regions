/**
 * DiscoverExperienceView — Persistent map panel + experience list below.
 *
 * The map is always visible. Before a source is selected, it shows a welcome state.
 * When a source is selected, it shows markers for those experiences.
 * When a specific experience is selected, the map zooms to its locations.
 *
 * What is left here after the split (#562) is what only this component can hold:
 * what the map is *showing* — the marker data it feeds the source, and every
 * camera move, which is the one thing a reader can undo by moving the map
 * themselves and so needs the guards that live beside it. The parts that answer
 * to something other than the selection live one file each: `useDiscoverMap` owns
 * the instance and its listeners, `useDiscoverHover` the hover in both directions,
 * `discoverMapLayers` the sources and paint, `DiscoverExperienceList` the rows.
 */

import { useRef, useEffect, useMemo, useState, useCallback } from 'react';
import { Box, Typography, CircularProgress } from '@mui/material';
import ExploreIcon from '@mui/icons-material/Explore';
import * as maplibregl from 'maplibre-gl';
import { listedPinsBy, withShapes } from '../../api/experiences';
import { movedPlaceIds, pinsWhereTheyStood, withoutMovedPlaces } from '../../utils/pastSites';
import type { DrawnGround, Experience, HeldGround } from '../../api/experiences';
import type { ActiveView } from '../../hooks/useDiscoverExperiences';
import { useGroundsInView } from '../../hooks/useGroundsInView';
import { useRegionLocations } from '../../hooks/useRegionLocations';
import { buildExperienceMarkers, buildGroundedPlaces, representablePlaces } from '../experienceMarkers/buildMarkers';
import { buildGroundFeatures, SOURCE_GROUND } from '../experienceMarkers/groundLayers';
import { GroundCredit } from '../experienceMarkers/GroundCredit';
import { GroundChooser } from '../experienceMarkers/GroundChooser';
import { locationLabel } from '../../utils/locationLabel';
import { mapOverlaySurface } from '../../theme/mapOverlay';
import { OVER_THE_GROUNDS } from './discoverMapLayers';
import { ownPoint } from '../../utils/placePosition';
import { nameHolds } from '../../utils/placeKinds';
import { DiscoverExperienceList } from './DiscoverExperienceList';
import { DiscoverHoverCard } from './DiscoverHoverCard';
import { useAuth } from '../../hooks/useAuth';
import { usePinVisits, useVisitedExperiences, useVisitWritePending } from '../../hooks/useVisitedExperiences';
import { LazyAddExperienceDialog, LazyCurationDialog } from '../shared/lazyCurationDialogs';
import { MapUnavailable } from '../shared/MapUnavailable';
import { isWebGLAvailable } from '../../utils/webgl';
import { SCENE_SOURCES, buildHighlightData, buildMarkerFeatures } from '../experienceMarkers/scene';
import { useDiscoverMap } from './useDiscoverMap';
import { useDiscoverHover } from './useDiscoverHover';
import { clickedPart, groundLocations, groundedRows, highlightPlaces, shouldFrameSelection, type FlownFor, type SelectedPlace } from './discoverSelection';
import { frameFocus, frameGeoJson, smartFitBounds } from '../../utils/mapUtils';
import { AS_OPENED, narrowed, narrowingOffer, type Narrowing } from '../../utils/typeChoices';
import type { RegionTail } from '../../hooks/useRegionTail';
import type { RegionNoLonger } from '../../hooks/useNoLonger';
import { tailLabel } from '../shared/tailNotice';
import type { TailSection } from '../ExperienceList/tailRows';
import { noLongerSections } from '../ExperienceList/noLongerRows';
import { usePastYear } from '../shared/pastYear';

/**
 * A set of places as one shape to frame. `LngLatBounds.extend` was the
 * measurement here before, and it is a min/max over raw longitudes: places
 * either side of the dateline came out as the whole world (#672).
 */
function pointsOf(places: ReadonlyArray<{ lng: number; lat: number }>): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: places.map(p => ({
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    })),
  };
}


interface DiscoverExperienceViewProps {
  activeView: ActiveView | null;
  experiences: Experience[];
  /** How many places the list has: more than `experiences` where the read was cut (`CutListLine`). */
  listTotal: number;
  /** The places of the open kind a crowded city leaves out of the list (ADR-0172, #2224). */
  tail: RegionTail;
  /** A row of the list or of its tail, by id (`useDiscoverExperiences`): the one lookup for both. */
  findExperience: (id: number) => Experience | undefined;
  /** The place's own row for a row shown in one kind — what the curation dialog answers about (#1289). */
  placeRowOf: (row: Experience) => Experience;
  /** Whether the caller may curate the region itself (#613); each row says whether its place is curated. */
  curatesRegion: boolean;
  isLoading: boolean;
  /** The tree beside the map never loaded, so nothing in it can be picked. */
  treeFailed: boolean;
  /** The open kind's rows: a change here is a new set to frame, opening the section is not. */
  experienceSet: Experience[] | undefined;
  /** The open kind's section (ADR-0217 decision 7, `useNoLonger`): its places are drawn while it is open. */
  noLonger: RegionNoLonger;
  onBack: () => void;
  onSelectExperience: (id: number) => void;
  /** Open one of the open object's places on its own card, from its dot (#1271); absent for a one-place object. */
  onOpenPoint?: (locationId: number) => void;
  /** A part chosen on the map by its own ground: its object's card with the part open. */
  onOpenPart?: (experienceId: number, locationId: number, name: string) => void;
  selectedExperienceId: number | null;
  /** Locations of the selected experience, for map fly-to */
  selectedExperienceLocations: SelectedPlace[] | null;
  /** The outline or line the selected place stands on, from its own read: a tail place's, which the batch leaves out (#2652). */
  selectedExperienceGround?: DrawnGround;
  /** Its parts' grounds from the same read, keyed by place: a crowded-out serial site's (ADR-0242). */
  selectedPartGrounds?: Record<string, DrawnGround>;
  /** That fetch has answered, so the set above is real rather than the fallback. */
  selectedLocationsResolved: boolean;
}

export function DiscoverExperienceView({
  activeView,
  experiences,
  listTotal,
  tail,
  findExperience,
  placeRowOf,
  curatesRegion,
  isLoading,
  treeFailed,
  experienceSet,
  noLonger,
  onBack,
  onSelectExperience,
  onOpenPoint,
  onOpenPart,
  selectedExperienceId,
  selectedExperienceLocations: selectedLocationsRead,
  selectedExperienceGround: selectedGroundRead,
  selectedPartGrounds,
  selectedLocationsResolved,
}: DiscoverExperienceViewProps) {
  // As of a past year, a selected place that moved since is where it stood then (#2893): the open card's own
  // read gives where it stands today, so its row's site stands in for its places, and it has no ground there.
  const stoodAt = selectedExperienceId == null ? undefined : findExperience(selectedExperienceId)?.stood_at;
  const stoodLng = stoodAt?.longitude;
  const stoodLat = stoodAt?.latitude;
  const selectedExperienceLocations = useMemo<SelectedPlace[] | null>(
    () => (stoodLng !== undefined && stoodLat !== undefined ? [{ lng: stoodLng, lat: stoodLat }] : selectedLocationsRead),
    [stoodLng, stoodLat, selectedLocationsRead],
  );
  const selectedExperienceGround = stoodAt ? undefined : selectedGroundRead;
  // A batch of its own, and deliberately: `includeChildren` is part of the query
  // key, and Map mode passes `false`, so this is a second, larger answer rather
  // than the one already in cache. It has to be — Discover reads a region *and
  // its descendants* (`useDiscoverExperiences`), and a batch fetched without them
  // leaves every object assigned to a descendant region, which is what a curator's
  // hand assignment writes, with no places at all: drawn as the single stand-in
  // pin this whole change exists to remove.
  const { locationsByExperience: todaysPoints, groundsByExperience: todaysGrounds, locationsResolved } =
    // A section's points come with the batch whether or not it is open: the
    // markers are built for the rows on show, so they draw nothing until the
    // section opens, and opening it asks for nothing new.
    useRegionLocations(activeView?.regionId ?? null, true);
  // As of a past year, a place that moved since is drawn at its row's point, where it stood then (#2893).
  const rowsRead = useMemo(() => [...experiences, ...noLonger.shown], [experiences, noLonger.shown]);
  // An object's own pin names and pictures nothing its row does (#657): each
  // object's pins are joined to its row, which the hover card reads them off.
  const locationsByExperience = useMemo(() => {
    const rowOf = new Map(rowsRead.map(row => [row.id, row]));
    return pinsWhereTheyStood(listedPinsBy(todaysPoints, id => rowOf.get(id)), rowsRead);
  }, [todaysPoints, rowsRead]);
  const regionGrounds = useMemo(() => withoutMovedPlaces(todaysGrounds, rowsRead), [todaysGrounds, rowsRead]);
  const movedIds = useMemo(() => movedPlaceIds(rowsRead), [rowsRead]);
  // The map instance as state too, for the ground's credit, which is a control
  // of the map and has to render once the map exists, and for the outlines and
  // lines in its view: read over the same places as the batch, descendants
  // included, so the two maps draw the same grounds at the same zooms (ADR-0241).
  const [discoverMap, setDiscoverMap] = useState<maplibregl.Map | null>(null);
  const shapesInView = useGroundsInView(discoverMap, activeView?.regionId ?? null, true);
  const groundsByExperience = useMemo(() => {
    const held = withShapes(regionGrounds, shapesInView);
    if (!selectedPartGrounds) return held;
    // The open card's own read draws a part the view has not read, or the batch left out; never a part drawn at a
    // past site, since that read is today's ground (#2893).
    const merged: Record<number, HeldGround> = { ...held };
    for (const [placeId, part] of Object.entries(selectedPartGrounds)) {
      if (!merged[Number(placeId)]?.geometry && !movedIds.has(Number(placeId))) merged[Number(placeId)] = part;
    }
    return merged;
  }, [regionGrounds, shapesInView, selectedPartGrounds, movedIds]);
  // The places the grounds are read over: the open card's own read's for it (ADR-0242).
  const groundPlaces = useMemo(
    () => groundLocations(locationsByExperience, selectedExperienceId, selectedExperienceLocations),
    [locationsByExperience, selectedExperienceId, selectedExperienceLocations],
  );
  /** Set when the reader themself moved the map — see the fit below. */
  const movedByReaderRef = useRef(false);
  /**
   * The object whose selection came from a click on the map rather than the list.
   *
   * An id rather than a flag, because this effect runs twice for one map click —
   * the fallback point first, the real places when the per-id fetch resolves — and
   * a boolean is consumed by whichever timer fires first. Slower than 350 ms and
   * the first timer ate the flag while the second framed all forty places; faster,
   * and a stale `true` swallowed the next list click, which is the one that must
   * re-frame.
   */
  const selectedFromMapIdRef = useRef<number | null>(null);
  /** The object this map last flew to, so a redraw of the same one does not. */
  const flownForRef = useRef<FlownFor | null>(null);
  /** The selection those two marks were made for — see the effect that clears them. */
  const flySelectionRef = useRef<number | null>(null);

  /**
   * The outline or line a place stands on (#2652), which it is marked, ringed
   * and framed at; a whole of parts is marked at its parts, each on its own
   * ground where it stands on one (ADR-0242). The region's batch carries it,
   * and the open card's own read does for a place the batch leaves out, a
   * crowded city's tail.
   */
  const groundOf = (expId: number): HeldGround | undefined => {
    if (findExperience(expId)?.has_parts) return undefined;
    // The open card's own read carries its outline or line, which the view
    // may not have read yet (ADR-0241).
    const listed: HeldGround | undefined = groundsByExperience[expId];
    return expId === selectedExperienceId && !listed?.geometry
      ? selectedExperienceGround ?? listed
      : listed;
  };
  const selectedGround = selectedExperienceId == null ? undefined : groundOf(selectedExperienceId);
  const selectedGroundRef = useRef(selectedGround);
  selectedGroundRef.current = selectedGround;

  /**
   * A part's own ground (ADR-0242): its pin marks the part as its marker stands,
   * and its zoom once the outline is read (`groundPinPlace`).
   */
  const partGround = (placeId: number | undefined): HeldGround | undefined =>
    placeId == null ? undefined : groundsByExperience[placeId];
  const partGroundRef = useRef(partGround);
  partGroundRef.current = partGround;
  /**
   * Where an object is drawn, for the hover ring: the pin of the ground it
   * stands on, its places, or the place's own point when the batch holds none
   * of them — and nothing for a whole then,
   * which has no point of its own (#2122).
   */
  const drawnCoordsRef = useRef((_expId: number): [number, number][] => []);
  drawnCoordsRef.current = (expId: number): [number, number][] => {
    // Marked at its pin, not at the point it gave up for it.
    const ground = groundOf(expId);
    if (ground) return [ground.pin];
    // A selected object is not drawn from the region batch here — it leaves the
    // marker source and the highlight layer draws it from the per-experience
    // fetch, every place it has. Ringing the batch's set for it would mark one of
    // forty dots, which is the thing this ring exists to stop.
    if (expId === selectedExpIdRef.current && selectedExperienceLocations
        && selectedExperienceLocations.length > 0) {
      return selectedExperienceLocations.map(loc => partGround(loc.id)?.pin ?? [loc.lng, loc.lat] as [number, number]);
    }
    const representable = representablePlaces(locationsByExperience[expId]);
    if (representable.length > 0) {
      return representable.map(loc => partGround(loc.id)?.pin ?? [loc.longitude, loc.latitude] as [number, number]);
    }
    // The list's row, or the tail's for a card a crowded city leaves out (#2224).
    const exp = findExperience(expId);
    const own = exp ? ownPoint(exp) : null;
    return own ? [own] : [];
  };

  /**
   * The zoom from which the place ringed at `at` is drawn as its outline or
   * line, once the view has read it (#2772): the place's own, or for a whole
   * the part whose pin `at` is (ADR-0242).
   */
  const groundZoomRef = useRef((_expId: number, _at: [number, number]): number | undefined => undefined);
  groundZoomRef.current = (expId: number, at: [number, number]): number | undefined => {
    const ground = groundOf(expId);
    if (ground) return ground.geometry ? ground.shape_min_zoom : undefined;
    const part = (groundPlaces[expId] ?? []).map(loc => partGround(loc.id))
      .find(own => own != null && own.pin[0] === at[0] && own.pin[1] === at[1]);
    return part?.geometry ? part.shape_min_zoom : undefined;
  };

  const groundPlacesRef = useRef((expId: number): number[] => [expId]);
  groundPlacesRef.current = (expId: number): number[] => {
    if (!findExperience(expId)?.has_parts) return [expId];
    const places = (groundPlaces[expId] ?? []).map(loc => loc.id)
      .filter(id => id !== expId && groundsByExperience[id]?.geometry != null);
    return [expId, ...places];
  };

  /** The set this map last framed, so a redraw — or a reveal of lost places — does not re-frame. */
  const fittedForRef = useRef<Experience[] | null | undefined>(null);
  /** What was selected on the previous run, to tell a deselection from a redraw. */
  const lastSelectedRef = useRef<number | null>(null);
  /** Whether the frame this map is holding was drawn with the places in hand. */
  const fittedWithPlacesRef = useRef(false);
  /** The current selection, for the card-hover callback that is created once. */
  const selectedExpIdRef = useRef<number | null>(selectedExperienceId);
  selectedExpIdRef.current = selectedExperienceId;

  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const { isAuthenticated, isCurator } = useAuth();
  const { visitedIds, progressOf, markVisited, unmarkVisited } = useVisitedExperiences();
  const { isPinTicked } = usePinVisits();
  const visitWritePending = useVisitWritePending();
  const [search, setSearch] = useState('');

  // Curator state
  const [curationTarget, setCurationTarget] = useState<Experience | null>(null);
  // The place's own row, not the row as this kind shows it (#1289).
  const curate = useCallback((row: Experience) => setCurationTarget(placeRowOf(row)), [placeRowOf]);
  const [addDialogOpen, setAddDialogOpen] = useState(false);

  // The region's own actions, by the server's answer for the region (#613).
  const hasCuratorScope = !!isCurator && curatesRegion;

  // Count rejected for header info
  const rejectedCount = useMemo(
    () => experiences.filter((exp) => exp.is_rejected).length,
    [experiences],
  );

  // The selected object's places, for the fit effect's long-lived callbacks
  // and for the ring a panel-row hover asks the hover hook to draw.
  const selectedLocsRef = useRef(selectedExperienceLocations);
  selectedLocsRef.current = selectedExperienceLocations;

  // Hover is one mechanism across the map and the list, so it lives in one place
  // rather than as two halves of this component — see the hook. It writes the
  // shared hover store; nothing here reads it, which is what keeps a pointer
  // move over a marker from re-rendering the component that owns the map.
  const {
    mapHoverCallbackRef, highlightHoverCallbackRef, onCardMouseEnter, onCardMouseLeave,
  } = useDiscoverHover({
    mapRef, experiences, findExperience, drawnCoordsRef, groundZoomRef, groundPlacesRef, selectedExpIdRef, selectedLocsRef,
    partGroundRef, grounds: groundsByExperience,
  });

  // Not `utils/kindColors.shortKindName`: this heading has room for
  // "Public art" and "Monuments & memorials" where a chip does not, and the
  // shared one shortens them to "Art" and "Monuments". The museum row reads "Art Museums" on its own since #818, so it needs
  // no shortening here or there.
  const shortKindName = activeView
    ? activeView.kindName
        .replace('UNESCO World Heritage Sites', 'UNESCO')
        .replace('Places of worship', 'Worship')
    : '';

  // What the list is narrowed to, a type or people known worldwide (#589, #3361): like the kind, it chooses what the
  // list is about, so the map's pins follow it; the name filter below only
  // narrows the rows. A choice the rows no longer offer — the lost places it
  // lived on hidden again — narrows nothing, since no chip would be left to
  // take it back.
  const [chosen, setChosen] = useState<Narrowing>(AS_OPENED);
  const offer = useMemo(() => narrowingOffer(experiences, chosen), [experiences, chosen]);
  const { active: { type: activeType } } = offer;
  const typedExperiences = useMemo(() => narrowed(experiences, offer.active), [experiences, offer.active]);
  // The outlines and lines the map draws: the rows on show, and the open card's
  // place when the list leaves it out.
  const drawnGrounds = useMemo(() => groundedRows(
    [...typedExperiences, ...noLonger.shown], groundsByExperience,
    selectedExperienceId == null ? undefined : findExperience(selectedExperienceId), selectedGround,
    selectedPartGrounds != null && Object.keys(selectedPartGrounds).length > 0,
  ), [typedExperiences, noLonger.shown, groundsByExperience, selectedExperienceId, findExperience, selectedGround, selectedPartGrounds]);

  // Client-side search filtering, by the name each row shows.
  const filteredExperiences = useMemo(
    () => (search ? typedExperiences.filter(exp => nameHolds(exp, search)) : typedExperiences),
    [typedExperiences, search],
  );

  // The folded row after the list (#2224): what the open kind's list leaves out,
  // counted over the type it is narrowed to and Map mode's words for it
  // (`tailLabel`). Its places, opened, follow the same type and name filter as
  // the rows above, best known first as the tail read answers them.
  const tailSection = useMemo<TailSection | null>(() => {
    if (!activeView) return null;
    const { kindId } = activeView;
    const counts = tail.counts.filter(entry => entry.kindId === kindId && (activeType === null || entry.type === activeType));
    const label = tailLabel(kindId, activeView.kindName, counts);
    if (label === null) return null;
    const places = tail.places.get(kindId)?.filter(exp => (activeType === null || exp.type === activeType)
      && nameHolds(exp, search));
    return { kindId, label, open: tail.open.has(kindId), places: tail.open.has(kindId) ? places : [], failed: tail.failed.has(kindId) };
  }, [activeView, tail.counts, tail.places, tail.open, tail.failed, activeType, search]);

  // The kind's sections, the last rows of its list (ADR-0217 decision 7): the
  // rows arrive narrowed to the open kind. As of a past year, what was not
  // yet listed follows what was no longer (#2653).
  const listYear = usePastYear();
  const kindSections = useMemo(
    () => [...noLongerSections(noLonger.rows, noLonger.open, listYear).values()][0] ?? [],
    [noLonger.rows, noLonger.open, listYear],
  );

  // New-badge impressions moved into `DiscoverExperienceList` with the window:
  // what a reader was shown is now what the window has held, and only the list
  // knows its window.

  // Reset search and type when active view changes
  useEffect(() => {
    setSearch('');
    setChosen(AS_OPENED);
  }, [activeView?.regionId, activeView?.kindId]);

  // A selection made on the map, which the delayed fly-to stands down for.
  // A part's own ground opens that part on its object's card (ADR-0242).
  const selectFromMap = useCallback((id: number, locationId: number | null = null) => {
    selectedFromMapIdRef.current = id;
    const part = clickedPart(groundPlaces, id, locationId);
    if (part && onOpenPart) onOpenPart(id, part.id, locationLabel(part));
    else onSelectExperience(id);
  }, [onSelectExperience, onOpenPart, groundPlaces]);

  const openPointRef = useRef<((locationId: number) => void) | null>(null);
  openPointRef.current = onOpenPoint ?? null;

  // ── Map init (once) ──
  useDiscoverMap({
    mapContainerRef,
    mapRef,
    onMap: setDiscoverMap,
    selectedFromMapIdRef,
    movedByReaderRef,
    mapHoverCallbackRef,
    highlightHoverCallbackRef,
    onSelectExperience,
    openPointRef,
  });


  // ── ResizeObserver: call map.resize() when container changes ──
  useEffect(() => {
    const container = mapContainerRef.current;
    const map = mapRef.current;
    if (!container || !map) return;

    let debounceTimer: ReturnType<typeof setTimeout>;
    const observer = new ResizeObserver(() => {
      map.resize();
      // After resize settles, re-center on selected experience locations
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const ground = selectedGroundRef.current;
        const locs = selectedLocsRef.current;
        if (ground) {
          smartFitBounds(map, ground.extent, {
            anchorPoint: ground.pin, padding: 60, duration: 400, minZoom: 0,
            maxZoom: Math.max(ground.shape_min_zoom, 12),
          });
        } else if (locs && locs.length > 0) {
          if (locs.length === 1) {
            map.easeTo({ center: [locs[0].lng, locs[0].lat], duration: 400 });
          } else {
            frameGeoJson(map, pointsOf(locs), { padding: 60, maxZoom: 12, duration: 400 });
          }
        }
      }, 250);
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      clearTimeout(debounceTimer);
    };
  }, []);

  // ── Update experience markers when experiences or selection changes ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const updateData = () => {
      const source = map.getSource(SCENE_SOURCES.markers) as maplibregl.GeoJSONSource | undefined;
      if (!source) return;

      // Hide selected experience's main marker — its locations are shown as highlight dots
      // Also exclude rejected experiences from map markers
      // And the open section's places: opening it is what shows them on the map.
      const visibleExperiences = [...typedExperiences, ...noLonger.shown].filter(exp =>
        !exp.is_rejected && (selectedExperienceId == null || exp.id !== selectedExperienceId)
      );

      // One point per place a reader may go to, through the same builder Map mode
      // uses so the two surfaces cannot disagree about what an object is
      // (ADR-0028 decision 1, #558). Clusters of places are the honest thing to
      // cluster: a cluster of property locators counted sites nobody could visit.
      const markers = buildExperienceMarkers(
        visibleExperiences, locationsByExperience,
        // A kind's view draws every pin in that kind's colour (#1262).
        activeView?.kindId ?? null, undefined, drawnGrounds.grounds);
      // An area or a line as itself from its zoom (#2652), the selected one too,
      // stronger: its outline is what the reader selected (#2763). In the light
      // theme's colours in both, since this map's ground is light in both.
      const ground = map.getSource(SOURCE_GROUND) as maplibregl.GeoJSONSource | undefined;
      ground?.setData(buildGroundFeatures(buildGroundedPlaces(
        drawnGrounds.rows, drawnGrounds.grounds, groundPlaces, activeView?.kindId ?? null,
        undefined, selectedExperienceId,
      ), selectedExperienceId, { isBeen: isPinTicked }));

      // The features Map mode builds from the same markers: the handlers
      // resolve an object through `properties.experienceId`, and the layer
      // expressions read `color` and `point_count`.
      const markerData = buildMarkerFeatures(markers, isPinTicked);
      source.setData(markerData);

      // Fit to a *new* set, not to every rebuild of one: the batch arriving
      // rebuilds these markers, and a fit on every rebuild is two 800 ms
      // animations where one belongs.
      //
      // The batch is not waited on, because `locationsResolved` is `data != null`
      // — false while it is pending and false *forever* if it fails, which would
      // leave a region's pins as specks at the initial world view with no way
      // back. So the set is framed as soon as it is drawn, and framed once more
      // when the places arrive: two animations on first load of a view rather
      // than a map that may never frame at all.
      //
      // Closing a detail panel re-frames the set as well: that is a reader saying
      // "show me the set again".
      const isNewSet = fittedForRef.current !== experienceSet;
      // The second fit waits on a separate, slower query, and the map is fully
      // interactive meanwhile — so it loses to a reader who has already moved it.
      // A new set still frames: that is a new region, and nothing on screen is
      // theirs to keep.
      const firstWithPlaces = !isNewSet && locationsResolved
        && !fittedWithPlacesRef.current && !movedByReaderRef.current;
      const justDeselected = lastSelectedRef.current != null && selectedExperienceId == null;
      lastSelectedRef.current = selectedExperienceId;
      if (markerData.features.length > 0 && !selectedExperienceId
          && (isNewSet || firstWithPlaces || justDeselected)) {
        fittedForRef.current = experienceSet;
        fittedWithPlacesRef.current = locationsResolved;
        movedByReaderRef.current = false;
        frameGeoJson(map, markerData, { padding: 40, maxZoom: 10, duration: 800 });
      }
    };

    if (map.getSource(SCENE_SOURCES.markers)) {
      updateData();
      return;
    }
    // Removed on cleanup, which matters because this effect re-runs on every
    // arrival before the map has loaded — the experiences query, the location
    // batch, a selection made early. Each would otherwise leave another closure
    // attached, and on `load` they would all run in turn, each with its
    // own snapshot and each evaluating the fit.
    map.on('load', updateData);
    return () => { map.off('load', updateData); };
  }, [typedExperiences, noLonger.shown, experienceSet, selectedExperienceId, locationsByExperience, locationsResolved, activeView?.kindId, drawnGrounds, groundPlaces, isPinTicked]);

  // The frame of the selected whole's places, for a selection whose places
  // did not arrive (#2122): the list's row or the tail's carries it.
  const selectedFocus = selectedExperienceId == null ? undefined : findExperience(selectedExperienceId)?.focus;

  // ── Update highlight markers + delayed flyTo ──
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

      // Both marks belong to one selection, and a reader moves between selections
    // without passing through none: the cards stay clickable while a panel is
    // open. Cleared on every change of selection, not only on closing — otherwise
    // pin B → card A → card B is swallowed by a stale map mark, and card A → pin B
    // → card A by a stale flown mark.
    if (flySelectionRef.current !== selectedExperienceId) {
      flySelectionRef.current = selectedExperienceId;
      flownForRef.current = null;
      if (selectedFromMapIdRef.current !== selectedExperienceId) {
        selectedFromMapIdRef.current = null;
      }
    }

    const updateHighlight = () => {
      const source = map.getSource(SCENE_SOURCES.highlight) as maplibregl.GeoJSONSource | undefined;
      if (!source) return;

      // A place without an id carries null: the dot is
      // drawn, and its hover names no place, since the panel has no row to
      // light for one. Its index in the list stood in once, and the panel reads
      // that number as a location id — another place's, or nobody's.
      source.setData(buildHighlightData(highlightPlaces(selectedGround, selectedExperienceLocations, partGroundRef.current)));
    };

    if (map.getSource(SCENE_SOURCES.highlight)) {
      updateHighlight();
    } else {
      map.on('load', updateHighlight);
    }
    // The cleanup below removes this too — same reason as the marker effect.

    // Delayed flyTo — waits for panel CSS transition to complete before centering.
    //
    // Skipped when the selection came from a click on the map: the reader is
    // already looking at one of this object's places, and framing all of them
    // takes the one they clicked off the screen — with its own pin gone from the
    // marker source in the same commit, there is nothing to click back to.
    //
    // And skipped when the selection has not changed, so a redraw of the same
    // selection moves nothing.
    const flyTimer = setTimeout(() => {
      // When to frame, and when a redraw or a map click must not, is
      // `shouldFrameSelection`'s. "Settled" rather than "has data", so a failed
      // fetch still frames the fallback instead of leaving the map still.
      const places = selectedExperienceLocations?.length ? selectedExperienceLocations : null;
      if (selectedExperienceId == null || !shouldFrameSelection({
        selectedId: selectedExperienceId, resolved: selectedLocationsResolved,
        fromMapId: selectedFromMapIdRef.current, flown: flownForRef.current,
        hasGround: !!selectedGround, hasPlaces: !!places, hasFocus: !!selectedFocus,
      })) return;
      flownForRef.current = { id: selectedExperienceId, onGround: !!selectedGround };
      if (selectedGround) {
        // Framed whole, through its anchor across the antimeridian, close
        // enough to be drawn as itself.
        smartFitBounds(map, selectedGround.extent, {
          anchorPoint: selectedGround.pin, padding: 60, duration: 800, minZoom: 0,
          maxZoom: Math.max(selectedGround.shape_min_zoom, 12),
        });
      } else if (places) {
        if (places.length === 1) {
          map.flyTo({
            center: [places[0].lng, places[0].lat],
            zoom: Math.max(map.getZoom(), 8),
            duration: 800,
          });
        } else {
          frameGeoJson(map, pointsOf(places), { padding: 60, maxZoom: 12, duration: 800 });
        }
      } else {
        // A whole whose places did not arrive: the frame the server measured
        // over them, since it has no point of its own to fall back to (#2122).
        frameFocus(map, selectedFocus, { padding: 60, maxZoom: 12, duration: 800 });
      }
    }, 350);

    return () => {
      clearTimeout(flyTimer);
      map.off('load', updateHighlight);
    };
  }, [selectedExperienceLocations, selectedExperienceId, selectedLocationsResolved, selectedFocus, selectedGround, groundsByExperience]);


  const handleVisitedToggle = useCallback(
    (experienceId: number, isVisited: boolean, e: React.MouseEvent) => {
      e.stopPropagation();
      // The checkbox of a place of no parts, as Map mode's (#2120); a whole's
      // card shows its state and has no checkbox.
      if (isVisited) {
        unmarkVisited(experienceId);
      } else {
        markVisited(experienceId);
      }
    },
    [markVisited, unmarkVisited],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Map — always visible, takes remaining height */}
      <Box sx={{ flex: activeView ? '0 0 45%' : 1, minHeight: 200, position: 'relative' }}>
        {isWebGLAvailable() ? (
          <>
            <div ref={mapContainerRef} style={{ width: '100%', height: '100%' }} />
            {/* The map is built after the first render, so the credit draws
                from the instance `useDiscoverMap` reports through `onMap`. */}
            <GroundCredit map={discoverMap} />
            {/* A click on an outline or a line selects its place as its pin's
                does (#2652), and asks which where outlines overlap (#2776). */}
            <GroundChooser map={discoverMap} open={selectFromMap} above={OVER_THE_GROUNDS} />
          </>
        ) : (
          <MapUnavailable detail="The experiences below are the same ones the map would pin, and stay fully browsable." />
        )}
        {/* Loading overlay */}
        {isLoading && activeView && (
          <Box sx={{ position: 'absolute', top: 8, left: 8, bgcolor: 'background.paper', borderRadius: 1, px: 1.5, py: 0.5, boxShadow: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
            <CircularProgress size={14} />
            <Typography variant="caption">Loading...</Typography>
          </Box>
        )}
        {/* Default state overlay when no source is selected. Gated on the map
            existing: it covers the pane edge to edge and is the state Discover
            opens in, so without it gated the first thing a WebGL-less visitor
            reads is "…to see experiences on the map" sitting on top of the
            explanation of why there is no map. */}
        {!activeView && !treeFailed && isWebGLAvailable() && (
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
            }}
          >
            <Box sx={{ textAlign: 'center', bgcolor: mapOverlaySurface(0.9), borderRadius: 2, px: 4, py: 3, boxShadow: 2 }}>
              <ExploreIcon sx={{ fontSize: 40, color: 'primary.main', mb: 1 }} />
              <Typography variant="body1" sx={{ fontWeight: 600 }}>
                Select a kind in the tree
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                Click a kind's tag (e.g. World Heritage 42) to see its places on the map
              </Typography>
            </Box>
          </Box>
        )}
        {/* Hover preview card (map marker hover) — its own subscriber to the
            hover store, so a marker hover re-renders it and not this view. */}
        <DiscoverHoverCard />
      </Box>

      {/* Experience list (below map, only when active view) */}
      {activeView && (
        <DiscoverExperienceList
          activeView={activeView}
          experiences={experiences}
          listTotal={listTotal}
          filteredExperiences={filteredExperiences}
          tail={tailSection}
          tailPlaces={tail.places.get(activeView.kindId)}
          onTailToggle={tail.toggle}
          isLoading={isLoading}
          sections={kindSections}
          onNoLongerToggle={noLonger.toggle}
          listYear={listYear}
          search={search}
          setSearch={setSearch}
          offer={offer}
          onNarrow={setChosen}
          shortKindName={shortKindName}
          rejectedCount={rejectedCount}
          hasCuratorScope={hasCuratorScope}
          isAuthenticated={isAuthenticated}
          visitedIds={visitedIds}
          progressOf={progressOf}
          visitWritePending={visitWritePending}
          selectedExperienceId={selectedExperienceId}
          onBack={onBack}
          onSelectExperience={onSelectExperience}
          onCardMouseEnter={onCardMouseEnter}
          onCardMouseLeave={onCardMouseLeave}
          onVisitedToggle={handleVisitedToggle}
          onCurate={curate}
          onAdd={() => setAddDialogOpen(true)}
        />
      )}
      {/* Curation Dialog */}
      <LazyCurationDialog
        experience={curationTarget}
        regionId={activeView?.regionId ?? null}
        curatesRegion={curatesRegion}
        onClose={() => setCurationTarget(null)}
      />

      {/* Add Experience Dialog */}
      {activeView?.regionId && (
        <LazyAddExperienceDialog
          open={addDialogOpen}
          onClose={() => setAddDialogOpen(false)}
          regionId={activeView.regionId}
          regionName={activeView.regionName}
          defaultKindId={activeView.kindId}
        />
      )}
    </Box>
  );
}
