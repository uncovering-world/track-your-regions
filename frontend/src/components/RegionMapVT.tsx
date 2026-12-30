/**
 * RegionMapVT - Vector Tile based Region Map
 *
 * Uses Martin tile server for fast map rendering instead of fetching GeoJSON.
 * This significantly improves load speed for the user-facing map.
 *
 * Key differences from GeoJSON approach:
 * - Geometries are streamed as vector tiles from Martin
 * - Uses setFeatureState for user-specific styling (visited regions)
 * - Keeps lightweight metadata fetch for tooltips and navigation
 *
 * Logic is split across extracted hooks in ./regionMap/:
 * - layerStyles.ts — paint/layout config factories
 * - useRegionMetadata.ts — region/division metadata queries + lookup
 * - useTileUrls.ts — Martin tile URL construction
 * - useMapFeatureState.ts — visited/hover/tiles-ready state
 * - useMapInteractions.ts — click/hover handlers, fly-to, navigation
 */

import { useCallback, useDeferredValue, useEffect, useRef, useState, useMemo } from 'react';
import Map, { Source, Layer, NavigationControl, type MapRef } from 'react-map-gl/maplibre';
import { Box, CircularProgress, Typography, IconButton, Tooltip, useTheme } from '@mui/material';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import { useNavigation } from '../hooks/useNavigation';
import { useAppAddress } from '../hooks/useAppAddress';
import { useVisitedRegions } from '../hooks/useVisitedRegions';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { HoverPreviewCard } from './regionMap/HoverPreviewCard';
import { AtlasStreets } from './regionMap/AtlasLayers';
import { mapButtonLook } from './regionMap/mapButtonLook';
import { NorthUpButton } from './regionMap/NorthUpButton';
import { ShapeNames } from './regionMap/ShapeNames';
import { RegionNames } from './regionMap/RegionNames';
import { HoveredRegionTooltip } from './regionMap/HoveredRegionTooltip';
import { ExperienceMarkers } from './ExperienceMarkers';
import { WorldExperiencePoints } from './WorldExperiencePoints';
import { WorldLayerControls } from './regionMap/WorldLayerControls';
import { MapUnavailable } from './shared/MapUnavailable';
import { MapFailure } from './regionMap/MapFailure';
import { hasRegions } from './panelTabs';
import { NORTH_UP, openingBox } from '../utils/mapUtils';
import { MAP_LIBRARY } from '../utils/mapLibrary';
import { isWebGLAvailable } from '../utils/webgl';
import { ATLAS_ATTRIBUTION_CONTROL, ATLAS_MAP_STYLES, PLACES_SLOT } from '../constants/atlasStyle';
import { useRegionMetadata } from './regionMap/useRegionMetadata';
import { ROOT_BORDER_TO, useTileUrls } from './regionMap/useTileUrls';
import { CountedRegions, CountedWash, isLand } from './regionMap/CountedRegions';
import { countedElsewhere, visitPaints } from './regionMap/visitPaint';
import { useMapFeatureState } from './regionMap/useMapFeatureState';
import { openingView, useMapInteractions } from './regionMap/useMapInteractions';
import { OpeningFrame } from './regionMap/OpeningFrame';
import { useMapStart, useOpenedOn } from './regionMap/openingPlace';
import { useWorldLayer } from './regionMap/useWorldLayer';
import { mapOverlaySurface } from '../theme/mapOverlay';
import { MAP } from '../theme/tokens';
import {
  hullFillPaint,
  hullOutlinePaint,
  regionFillPaint,
  regionOutlinePaint,
  visitedBandPaint,
  visitedEdgePaint,
  contextFillPaint,
  contextOutlinePaint,
  islandFillPaint,
  islandOutlinePaint,
  rootRegionBorderPaint,
  type ExploringParams,
} from './regionMap/layerStyles';

function goToParentTitle(isCustomWorldView: boolean, parentId: number | null | undefined): string {
  if (isCustomWorldView) return parentId ? 'Go to parent region' : 'Go to world view root';
  return parentId ? 'Go to parent division' : 'Go to world view';
}

/**
 * Which level the map is drawing: the selected thing's own children where it
 * has them, its siblings where it is a leaf, and the root otherwise.
 *
 * Module scope so that the component reads as what it renders. They were two
 * if/else chains inside it, and the map has enough branches of its own.
 */
function divisionLevel(
  division: { id: number; hasChildren?: boolean; parentId?: number | null } | null,
): number | 'root' {
  if (!division) return 'root';
  if (division.hasChildren) return division.id;
  return division.parentId ?? 'root';
}

function regionLevel(
  region: { id: number; hasSubregions?: boolean; parentRegionId?: number | null } | null,
): number | 'all-leaf' {
  if (!region) return 'all-leaf';
  if (region.hasSubregions === true) return region.id;
  return region.parentRegionId ?? 'all-leaf';
}

// Layer source name in Martin tiles
const REGIONS_SOURCE_LAYER = 'regions';
const DIVISIONS_SOURCE_LAYER = 'divisions';
const ISLANDS_SOURCE_LAYER = 'islands';

/** What the list beside the map lists is named on it. With places drawn, the names on the map are theirs. */
function namedLevel(isNamingRegions: boolean, level: number | 'all-leaf' | null): number | null | undefined {
  if (!isNamingRegions) return undefined;
  return level === 'all-leaf' ? null : level;
}

/** `covered` is how many pixels at the map's foot a phone's sheet lies over (`MainDisplay`). */
export function RegionMapVT({ covered = 0 }: { covered?: number }) {
  const mapRef = useRef<MapRef>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const [isPartMissing, setIsPartMissing] = useState(false);
  const { mode } = useTheme().palette;
  const colours = MAP[mode];

  const {
    selectedDivision,
    selectedWorldView,
    isCustomWorldView,
    selectedRegion,
    regionBreadcrumbs,
  } = useNavigation();
  const { address } = useAppAddress();
  // The map is built only once the region's header has painted (#2795): MapLibre's start is a long
  // task, and where it ran first the hint under the region's name painted 130 ms later. The header is
  // the addressed region's, never a selection kept from before: a map mounted again on a return to
  // another region waits for that region, not the one still selected.
  const addressedId = address?.regionId ?? null;
  const builtOn = useMapStart(addressedId === null || selectedRegion?.id === addressedId, selectedRegion?.id ?? null);
  const { isOnPlace, openedOn, noteLoad } = useOpenedOn(builtOn, selectedRegion);

  // How the reader's visits paint the view's regions (only views of regions)
  const { visitStates, visitedRegions } = useVisitedRegions(
    isCustomWorldView ? selectedWorldView?.id : undefined
  );

  // Check if in exploration mode (right panel open with experiences)
  const { isExploring, setViewBounds, viewToShow, showView, selectedExperienceId } = useExperienceContext();
  // Vienna lists its places and no regions, so the regions round it stay on the map, to be gone to
  // from there. With a place open the map is the place's.
  const areRegionsHidden = isExploring && (!selectedRegion || hasRegions(selectedRegion) || isOnPlace || selectedExperienceId !== null);
  // A region's dots are drawn after the press that lists its places has been answered, never before.
  const drawsPlaces = useDeferredValue(isExploring);

  const viewingParentId = divisionLevel(selectedDivision);
  const viewingRegionId = regionLevel(selectedRegion);
  const namesUnder = namedLevel(isCustomWorldView && !isExploring, viewingRegionId);
  const visitPaint = useMemo(() => visitPaints(visitedRegions, visitStates), [visitedRegions, visitStates]);
  const visited = useMemo(() => [...visitPaint.keys()], [visitPaint]);
  const counted = useMemo(() => [...visitPaint].filter(([, how]) => how === 'counted').map(([id]) => id), [visitPaint]);
  const elsewhere = useMemo(() => countedElsewhere(visitedRegions, visitPaint, viewingRegionId), [visitedRegions, visitPaint, viewingRegionId]);

  // Exploration params for outline paint styling
  const exploringParams: ExploringParams | undefined = areRegionsHidden
    ? { active: true, hasSubregions: selectedRegion?.hasSubregions === true }
    : undefined;

  // Source layer name based on view type
  const sourceLayerName = isCustomWorldView ? REGIONS_SOURCE_LAYER : DIVISIONS_SOURCE_LAYER;

  // Extracted hooks
  const { metadataLoading, metadataById } = useRegionMetadata(viewingRegionId, viewingParentId);

  // The catalogue's own points, drawn while no region is selected (#910).
  const world = useWorldLayer();
  const { leafUrl, tileUrl, islandTileUrl, rootRegionsBorderUrl, contextLayers } = useTileUrls(
    viewingRegionId,
    viewingParentId,
    regionBreadcrumbs.length > 0 ? regionBreadcrumbs : undefined,
    selectedRegion?.hasSubregions === true,
  );

  const { tilesReady, tilesStalled, rootOverlayEnabled } = useMapFeatureState({
    mapRef,
    mapLoaded,
    isCustomWorldView,
    areRegionsHidden,
    visitPaint,
    sourceLayerName,
    tileUrl,
    viewingRegionId,
    contextLayerCount: contextLayers.length,
  });

  const {
    handleMapClick,
    handleMouseMove,
    handleMouseLeave,
    handleGoToParent,
    interactiveLayerIds,
  } = useMapInteractions({
    mapRef,
    mapLoaded,
    metadataById,
    viewingRegionId,
    contextLayerCount: contextLayers.length,
    areRegionsHidden,
    arePlacesDrawn: isExploring,
    isOnPlace,
    isBuiltOnPlace: !!builtOn,
  });

  /**
   * Tell the list what the map is showing (#553).
   *
   * `moveend`, never `move`: recomputing during a pan gesture re-sorts the rows
   * under the reader's eye while they are in the middle of reading them. The
   * camera settling is the moment the question "what is here" has a new answer.
   *
   * The box is passed on exactly as MapLibre reports it, which is *not* this
   * repository's `west > east` convention: `getBounds()` keeps `west <= east`
   * and lets the values leave `[-180, 180]` instead. Normalising here would
   * throw away the only thing that says where the view actually is —
   * `pointInView` reads the box in its own frame and handles both shapes.
   */
  const publishViewBounds = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const { lng, lat } = map.getCenter();
    setViewBounds({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth(), zoom: map.getZoom(), center: [lng, lat] });
  }, [setViewBounds]);

  // Back to the places the list has kept while the map went on.
  useEffect(() => {
    if (!viewToShow?.center) return;
    mapRef.current?.flyTo({ ...NORTH_UP, center: viewToShow.center, zoom: viewToShow.zoom, duration: 800 });
    showView(null);
  }, [viewToShow, showView, mapRef]);

  // The sheet moved: what stood in the middle of the part in view stands there again.
  useEffect(() => {
    const map = mapRef.current?.getMap();
    if (!map || map.getPadding().bottom === covered) return;
    map.easeTo({ padding: { top: 0, right: 0, left: 0, bottom: covered }, duration: 220 });
  }, [covered]);

  const handleMapLoad = useCallback(() => {
    setMapLoaded(true);
    noteLoad(mapRef.current?.getMap());
    // The first view, before any gesture: without it the list answers about the
    // whole region until the reader happens to move the map.
    publishViewBounds();
  }, [publishViewBounds, noteLoad]);

  // Asked before `<Map>` is mounted, not after it fails. react-map-gl builds
  // the map inside its own effect, where MapLibre's `Failed to initialize
  // WebGL` throw would unwind past this component instead of arriving as an
  // error state we could render — there is no error boundary above us to stop
  // it. Every hook above still runs, so this early return does not reorder any.
  if (!isWebGLAvailable()) {
    return (
      <Box sx={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
        <MapUnavailable detail="Choosing regions and browsing their experiences still work — the map is the only part that needs WebGL." />
      </Box>
    );
  }

  return (
    <Box ref={areaRef} sx={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>

      {/* Under the zoom buttons: the region above, and the way back to a straight map */}
      <Box sx={{ position: 'absolute', top: 80, right: 10, zIndex: 1, display: 'flex', flexDirection: 'column', gap: 1 }}>
        {(selectedRegion || selectedDivision) && (
          <Tooltip title={goToParentTitle(isCustomWorldView, isCustomWorldView ? selectedRegion?.parentRegionId : selectedDivision?.parentId)}>
            <IconButton onClick={handleGoToParent} sx={mapButtonLook}>
              <ArrowUpwardIcon sx={{ color: 'text.secondary' }} />
            </IconButton>
          </Tooltip>
        )}
        <NorthUpButton map={mapLoaded ? mapRef.current?.getMap() ?? null : null} />
      </Box>

      {/* Tile loading overlay - covers map until tiles are ready, or until the
          wait has gone on long enough that blocking the map costs more than the
          half-drawn map it is hiding. See TILE_WAIT_TIMEOUT_MS. */}
      <Box
        sx={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 2,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: mapOverlaySurface(0.92),
          backdropFilter: 'blur(4px)',
          opacity: tilesReady || tilesStalled ? 0 : 1,
          // Gone for a screen reader as well, which would read "Loading map..." for as long as the map is open.
          visibility: tilesReady || tilesStalled ? 'hidden' : 'visible',
          transition: 'opacity 0.3s ease-out, visibility 0.3s',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <CircularProgress size={32} color="inherit" aria-hidden />
          <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>
            Loading map...
          </Typography>
        </Box>
      </Box>

      {/* The wait outlived the overlay. The map is interactive now; say why it
          may look incomplete rather than leaving the user to guess. */}
      {tilesStalled && !tilesReady && !isPartMissing && (
        <Box
          sx={{
            position: 'absolute',
            // The note says panning and zooming still work; absorbing the events
            // over its own footprint would make that false where it sits.
            pointerEvents: 'none',
            bottom: 'calc(16px + var(--map-covered, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 2,
            px: 2,
            py: 1,
            borderRadius: 2,
            backgroundColor: mapOverlaySurface(0.95),
            boxShadow: 1,
          }}
        >
          <Typography variant="body2" sx={{ color: 'text.secondary', fontWeight: 500 }}>
            Some map areas are still loading — panning and zooming still work.
          </Typography>
        </Box>
      )}

      {/* Metadata loading indicator (small, top corner) */}
      {metadataLoading && tilesReady && (
        <Box
          sx={{
            position: 'absolute',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1,
            backgroundColor: mapOverlaySurface(0.95),
            backdropFilter: 'blur(8px)',
            py: 1,
            px: 2,
            borderRadius: 2,
            boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            border: 1,
            borderColor: 'divider',
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <CircularProgress size={16} color="inherit" aria-hidden />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            Loading regions...
          </Typography>
        </Box>
      )}

      {builtOn !== undefined && <Map
        ref={mapRef}
        mapLib={MAP_LIBRARY}
        initialViewState={openingView(areaRef.current, builtOn?.box ?? openingBox(selectedRegion), covered, builtOn?.maxZoom)}
        style={{ width: '100%', height: '100%', background: colours.space }}
        mapStyle={ATLAS_MAP_STYLES[mode]}
        attributionControl={ATLAS_ATTRIBUTION_CONTROL}
        onClick={handleMapClick}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        onMoveEnd={publishViewBounds}
        onLoad={handleMapLoad}
        interactiveLayerIds={interactiveLayerIds}
      >
        <MapFailure onChange={setIsPartMissing} />
        <NavigationControl position="top-right" showCompass={false} />
        {!isOnPlace && !builtOn && <OpeningFrame box={openingBox(selectedRegion)} />}

        {/* Ancestor context layers (dimmed ancestor-level tiles behind children) */}
        {isCustomWorldView && contextLayers.map((layer, i) => (
          <Source
            key={`context-${i}:${layer.url}`}
            id={`context-${i}-vt`}
            type="vector"
            tiles={[layer.url]}
            promoteId="region_id"
          >
            <Layer
              beforeId={PLACES_SLOT}
              id={`context-${i}-fill`}
              type="fill"
              source-layer={REGIONS_SOURCE_LAYER}
              paint={contextFillPaint(layer.highlightId, colours)}
            />
            <Layer
              beforeId={PLACES_SLOT}
              id={`context-${i}-outline`}
              type="line"
              source-layer={REGIONS_SOURCE_LAYER}
              paint={contextOutlinePaint(layer.highlightId, colours)}
            />
          </Source>
        ))}

        {/* Main regions/divisions vector tile source */}
        {tileUrl && (
          <Source
            key={tileUrl}
            id="regions-vt"
            type="vector"
            tiles={[tileUrl]}
            promoteId={isCustomWorldView ? 'region_id' : 'division_id'}
          >
            <Layer
              beforeId={PLACES_SLOT}
              id="region-hull"
              type="fill"
              source-layer={sourceLayerName}
              filter={['==', ['get', 'using_hull'], true]}
              paint={hullFillPaint(selectedRegion?.id, colours)}
            />
            <Layer
              beforeId={PLACES_SLOT}
              id="region-fill"
              type="fill"
              source-layer={sourceLayerName}
              filter={['!=', ['get', 'using_hull'], true]}
              paint={regionFillPaint(selectedRegion?.id, colours)}
            />
            {isCustomWorldView && <CountedWash id="region-wash" ids={counted} shown={!areRegionsHidden} overShading={!selectedRegion} colours={colours} />}
            <Layer
              beforeId={PLACES_SLOT}
              id="region-band"
              type="line"
              source-layer={sourceLayerName}
              filter={isLand(visited)}
              layout={{ 'line-join': 'round' }}
              paint={visitedBandPaint(colours)}
            />
            {isCustomWorldView && !selectedRegion && (
              <Layer beforeId="region-band" id="region-edge" type="line" source-layer={sourceLayerName}
                filter={isLand(counted)} layout={{ 'line-join': 'round' }} paint={visitedEdgePaint(colours)} />
            )}
            <Layer
              beforeId={PLACES_SLOT}
              id="region-outline"
              type="line"
              source-layer={sourceLayerName}
              filter={['!=', ['get', 'using_hull'], true]}
              paint={regionOutlinePaint(selectedRegion?.id, exploringParams, colours)}
            />
            <Layer
              beforeId={PLACES_SLOT}
              id="hull-outline"
              type="line"
              source-layer={sourceLayerName}
              filter={['==', ['get', 'using_hull'], true]}
              paint={hullOutlinePaint(selectedRegion?.id, exploringParams, colours)}
            />
          </Source>
        )}

        {leafUrl && elsewhere.length > 0 && <CountedRegions url={leafUrl} ids={elsewhere} shown={!areRegionsHidden} overShading={!selectedRegion} colours={colours} />}

        {/* Island boundaries vector tile source (for hull regions) */}
        {islandTileUrl && isCustomWorldView && (
          <Source
            key={islandTileUrl}
            id="islands-vt"
            type="vector"
            tiles={[islandTileUrl]}
            promoteId="region_id"
          >
            <Layer
              beforeId={PLACES_SLOT}
              id="island-fill"
              type="fill"
              source-layer={ISLANDS_SOURCE_LAYER}
              paint={islandFillPaint(colours)}
            />
            <Layer
              beforeId={PLACES_SLOT}
              id="island-outline"
              type="line"
              source-layer={ISLANDS_SOURCE_LAYER}
              paint={islandOutlinePaint(colours)}
            />
          </Source>
        )}

        {/* Root regions border overlay (for hover highlighting at root level) */}
        {rootRegionsBorderUrl && isCustomWorldView && rootOverlayEnabled && (
          <Source
            key={`root-regions:${rootRegionsBorderUrl}`}
            id="root-regions-vt"
            type="vector"
            tiles={[rootRegionsBorderUrl]}
            promoteId="region_id"
          >
            <Layer
              beforeId={PLACES_SLOT}
              id="root-region-border"
              type="line"
              // Nearer than this no continent is pointed at, and its tiles are not asked for.
              maxzoom={ROOT_BORDER_TO}
              source-layer={REGIONS_SOURCE_LAYER}
              paint={rootRegionBorderPaint(colours)}
            />
          </Source>
        )}

        <AtlasStreets />
        <ShapeNames parentId={namesUnder} />

        {namesUnder !== undefined && <RegionNames parentId={namesUnder} visits={visitStates} />}

        {/* Experience markers - only shown in explore mode */}
        {isCustomWorldView && selectedRegion && isExploring && drawsPlaces && (
          <ExperienceMarkers
            isMapLoaded={mapLoaded}
            openedOn={openedOn}
            regionId={selectedRegion.id}
          />
        )}

        {/* And the whole catalogue, while no region is selected (#910) */}
        {world.active && !world.hidden && (
          <WorldExperiencePoints
            kindId={world.kindId}
            kindNameOf={world.kindNameOf}
          />
        )}
      </Map>}

      {/* Hovered region tooltip - hidden where the places have the map. Its own subscriber to
          the region hover store, so a mouse move re-renders it and not the map. */}
      {!areRegionsHidden && (
        <HoveredRegionTooltip
          mapRef={mapRef}
          visitStates={visitStates}
          metadataById={metadataById}
          sourceLayerName={sourceLayerName}
          contextLayerCount={contextLayers.length}
        />
      )}

      {/* Which kind the world layer draws (#910) */}
      {world.active && <WorldLayerControls world={world} />}

      {/* Experience/location hover preview (explore mode). Its own subscriber to
          the hover context, so a mouse move over a list of places does not
          re-render this map — see the component. */}
      {(isExploring || world.active) && <HoverPreviewCard mapRef={mapRef} mapLoaded={mapLoaded} />}
    </Box>
  );
}
