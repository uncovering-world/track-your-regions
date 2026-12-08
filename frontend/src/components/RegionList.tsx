import { useCallback, useRef, useState } from 'react';
import {
  List,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Paper,
  Typography,
  Box,
  IconButton,
  Tooltip,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import EventNoteIcon from '@mui/icons-material/EventNote';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useNavigation } from '../hooks/useNavigation';
import { useRegionHoverActions, useRegionHoverSelector } from '../hooks/useRegionHover';
import { useVisitedRegions } from '../hooks/useVisitedRegions';
import { fetchRootDivisions, fetchSubdivisions, fetchSubregions, fetchRootRegions } from '../api';
import { LoadingSpinner } from './shared/LoadingSpinner';
import { MovedVisitCards } from './MovedVisitCards';
import { LazyTripsSection, LazyVisitDateLine } from './shared/lazyVisitTrips';
import { regionRowKey } from './shared/visitRemovals';
import type { AdministrativeDivision, Region } from '../types';
import type { WorldView } from '../api/worldViews';
import { queryKeys } from '../api/queryKeys';

async function fetchDivisionsForView(
  worldView: WorldView | null,
  selectedDivision: AdministrativeDivision | null,
): Promise<AdministrativeDivision[]> {
  if (!worldView) return [];
  if (selectedDivision) return fetchSubdivisions(selectedDivision.id, worldView.id);
  return fetchRootDivisions();
}

function pickLoadingFlag(args: {
  isCustomWorldView: boolean;
  selectedRegion: Region | null;
  divisionsLoading: boolean;
  rootRegionsLoading: boolean;
  subregionsLoading: boolean;
  siblingsLoading: boolean;
}): boolean {
  if (!args.isCustomWorldView) return args.divisionsLoading;
  if (!args.selectedRegion) return args.rootRegionsLoading;
  return args.selectedRegion.hasSubregions === true ? args.subregionsLoading : args.siblingsLoading;
}

function pickRegions(args: {
  isCustomWorldView: boolean;
  selectedRegion: Region | null;
  rootRegions: Region[];
  subregions: Region[];
  siblings: Region[];
}): Region[] {
  if (!args.isCustomWorldView) return [];
  if (!args.selectedRegion) return args.rootRegions;
  return args.selectedRegion.hasSubregions === true ? args.subregions : args.siblings;
}

function emptyListMessage(
  isCustomWorldView: boolean,
  selectedRegion: Region | null,
  selectedDivision: AdministrativeDivision | null,
): string {
  if (isCustomWorldView) {
    return selectedRegion ? 'No subregions' : 'No regions defined. Click Edit to add regions.';
  }
  return selectedDivision ? 'No subdivisions' : 'No divisions found';
}

/** The placement the virtualiser hands a row: everything it needs to sit still. */
interface RowPlacement {
  size: number;
  start: number;
}

interface DivisionRowProps {
  division: AdministrativeDivision;
  placement: RowPlacement;
  onClick: (division: AdministrativeDivision) => void;
  /** The store's setter — stable, so hovering costs this row's render alone. */
  onHoverChange: (id: number | null) => void;
}

/**
 * One division row, subscribed to its own "am I the hovered one" boolean.
 *
 * Subscribed to its own hovered-ness rather than to `NavigationContext`: hover
 * held as context state re-renders the whole list and every other consumer of
 * that context per mouse move, since the map shares the id (#573). A move
 * re-renders the row entered and the row left, which is the invariant
 * `regionHoverStore.test.tsx` pins.
 */
function DivisionRow({ division, placement, onClick, onHoverChange }: DivisionRowProps) {
  const isHovered = useRegionHoverSelector(id => id === division.id);
  return (
    <ListItemButton
      onClick={() => onClick(division)}
      onMouseEnter={() => onHoverChange(division.id)}
      onMouseLeave={() => onHoverChange(null)}
      selected={isHovered}
      sx={{
        position: 'absolute',
        top: 0,
        left: 0,
        width: '100%',
        height: `${placement.size}px`,
        transform: `translateY(${placement.start}px)`,
        backgroundColor: isHovered ? 'action.hover' : 'transparent',
      }}
    >
      <ListItemIcon sx={{ minWidth: 28 }}>
        <Box
          sx={{
            width: division.hasChildren ? 10 : 8,
            height: division.hasChildren ? 10 : 8,
            borderRadius: '50%',
            bgcolor: division.hasChildren ? 'primary.main' : 'grey.400',
          }}
        />
      </ListItemIcon>
      <ListItemText
        primary={division.name}
        primaryTypographyProps={{
          noWrap: true,
          sx: { fontSize: '0.9rem' },
        }}
      />
    </ListItemButton>
  );
}

interface RegionRowProps {
  region: Region;
  placement: RowPlacement & { index: number };
  visited: boolean;
  /** The traveller's trips in the region are open under its row. */
  tripsOpen: boolean;
  onClick: (region: Region) => void;
  onHoverChange: (id: number | null) => void;
  onToggleVisited: (regionId: number) => void;
  onToggleTrips: (regionId: number) => void;
  /** The virtualiser's measure: a row grows with the date line and the trips under it. */
  measure: (element: Element | null) => void;
}

function regionRowBackground(visited: boolean, isHovered: boolean): string {
  if (visited) return 'rgba(76, 175, 80, 0.1)';
  return isHovered ? 'action.hover' : 'transparent';
}

/**
 * One region row; the same subscription shape as `DivisionRow` above. A
 * region the traveller may tick (`tickable`, ADR-0219 decision 3) offers its
 * tick, and a ticked one its trips (#2653), opened under the row with the
 * date line a tick opens, the row growing to hold them.
 */
function RegionRow({
  region, placement, visited, tripsOpen, onClick, onHoverChange, onToggleVisited, onToggleTrips, measure,
}: RegionRowProps) {
  const isHovered = useRegionHoverSelector(id => id === region.id);
  return (
    <Box
      ref={measure}
      // The list's own index attribute: `data-index` is the experience list's,
      // which a page holding both would otherwise read as one list.
      data-region-index={placement.index}
      sx={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${placement.start}px)` }}
    >
      <ListItemButton
        onClick={() => onClick(region)}
        onMouseEnter={() => onHoverChange(region.id)}
        onMouseLeave={() => onHoverChange(null)}
        selected={isHovered}
        sx={{
          height: `${ROW_HEIGHT}px`,
          backgroundColor: regionRowBackground(visited, isHovered),
          borderLeft: `4px solid ${region.color || '#3388ff'}`,
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: region.color || '#3388ff' }} />
        </ListItemIcon>
        <ListItemText
          primary={region.name}
          primaryTypographyProps={{
            noWrap: true,
            sx: { fontSize: '0.9rem' },
          }}
        />
        {visited && (
          <Tooltip title="Your trips">
            <IconButton
              size="small"
              aria-label={`Your trips in ${region.name}`}
              aria-expanded={tripsOpen}
              onClick={(e) => {
                e.stopPropagation();
                onToggleTrips(region.id);
              }}
              sx={{ ml: 1, color: tripsOpen ? 'primary.main' : 'action.active' }}
            >
              <EventNoteIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        )}
        {(visited || region.tickable) && (
          <Tooltip title={visited ? 'Mark as not visited' : 'Mark as visited'}>
            <IconButton
              size="small"
              onClick={(e) => {
                e.stopPropagation();
                onToggleVisited(region.id);
              }}
              sx={{
                ml: 1,
                color: visited ? 'success.main' : 'action.disabled',
              }}
            >
              {visited
                ? <CheckCircleIcon fontSize="small" />
                : <CheckCircleOutlineIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        )}
      </ListItemButton>
      <Box sx={{ px: 2 }}>
        <LazyVisitDateLine at={regionRowKey(region.id)} />
        {visited && tripsOpen && <LazyTripsSection visitOf={{ of: 'region', id: region.id }} />}
      </Box>
    </Box>
  );
}

/** A row's height while nothing is open under it. */
const ROW_HEIGHT = 48;

/**
 * The regions whose moved ticks ask above the list: the selected region and
 * the one whose list it is shown in; none selected, every one of the view.
 */
function movedCardRegions(selected: Region | null): number[] | null {
  if (!selected) return null;
  return selected.parentRegionId ? [selected.id, selected.parentRegionId] : [selected.id];
}

export function RegionList() {
  const {
    selectedWorldView,
    selectedDivision,
    setSelectedDivision,
    isCustomWorldView,
    selectedRegion,
    setSelectedRegion,
    rootRegions,
    rootRegionsLoading,
  } = useNavigation();
  // The setter alone: this component renders none of the hover, so a mouse
  // move across its rows — or across the map, which writes the same store —
  // must not re-render it. Each row subscribes to its own boolean instead.
  const { setHoveredRegionId } = useRegionHoverActions();

  // Visited regions tracking (only for custom world views)
  const { isVisited, toggleVisited } = useVisitedRegions(
    isCustomWorldView ? selectedWorldView?.id : undefined
  );
  // The one region whose trips are open under its row.
  const [tripsOf, setTripsOf] = useState<number | null>(null);
  const toggleTrips = useCallback((regionId: number) => {
    setTripsOf(open => (open === regionId ? null : regionId));
  }, []);

  const parentRef = useRef<HTMLDivElement>(null);

  // Fetch divisions for GADM hierarchy
  const { data: divisions = [], isLoading: divisionsLoading } = useQuery({
    queryKey: queryKeys.divisions.children(selectedWorldView?.id, selectedDivision?.id),
    queryFn: () => fetchDivisionsForView(selectedWorldView, selectedDivision),
    enabled: !!selectedWorldView && !isCustomWorldView,
  });

  // Fetch subregions for selected region (only if it has subregions)
  const { data: subregions = [], isLoading: subregionsLoading } = useQuery({
    queryKey: queryKeys.regions.subregions(selectedRegion?.id),
    queryFn: () => fetchSubregions(selectedRegion!.id),
    enabled: isCustomWorldView && !!selectedRegion && selectedRegion.hasSubregions === true,
  });

  // Fetch siblings for leaf regions (regions with same parent)
  // Also runs if hasSubregions is undefined (treat as no subregions)
  const { data: siblings = [], isLoading: siblingsLoading } = useQuery({
    queryKey: queryKeys.regions.subregions(selectedRegion?.parentRegionId ?? 'root'),
    queryFn: () => selectedRegion?.parentRegionId
      ? fetchSubregions(selectedRegion.parentRegionId)
      : fetchRootRegions(selectedWorldView!.id),
    enabled: isCustomWorldView && !!selectedRegion && selectedRegion.hasSubregions !== true,
  });

  // For custom world views:
  // - If no region selected: show root regions (for navigation)
  // - If region with subregions selected: show subregions
  // - If leaf region selected: show siblings
  const isLoading = pickLoadingFlag({
    isCustomWorldView,
    selectedRegion,
    divisionsLoading,
    rootRegionsLoading,
    subregionsLoading,
    siblingsLoading,
  });
  const regions = pickRegions({
    isCustomWorldView,
    selectedRegion,
    rootRegions,
    subregions,
    siblings,
  });

  // Virtual list for performance
  const itemCount = isCustomWorldView ? regions.length : divisions.length;
  const virtualizer = useVirtualizer({
    count: itemCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
    indexAttribute: 'data-region-index',
  });

  const handleDivisionClick = useCallback((division: AdministrativeDivision) => {
    setSelectedDivision(division);
  }, [setSelectedDivision]);

  const handleRegionClick = useCallback((region: Region) => {
    // Leaf regions get highlighted via selection; non-leaves drill in via the
    // selectedRegion-driven navigation effect.
    setSelectedRegion(region);
  }, [setSelectedRegion]);

  if (isLoading) {
    return <LoadingSpinner />;
  }

  // A tick an edit moved asks above the list of the region it moved to (#2653).
  const moved = isCustomWorldView && (
    <MovedVisitCards worldViewId={selectedWorldView?.id} regionIds={movedCardRegions(selectedRegion)} />
  );

  // Show message if no items
  if (itemCount === 0) {
    return (
      <>
        {moved}
        <Paper sx={{ p: 2 }}>
          <Typography color="text.secondary" align="center">
            {emptyListMessage(isCustomWorldView, selectedRegion, selectedDivision)}
          </Typography>
        </Paper>
      </>
    );
  }

  return (
    <>
      {moved}
      <Paper
        ref={parentRef}
        sx={{
          height: 400,
          overflow: 'auto',
          border: 1,
          borderColor: 'grey.300',
        }}
      >
        <List
          sx={{
            height: `${virtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            if (isCustomWorldView) {
              const region = regions[virtualRow.index];
              return (
                <RegionRow
                  key={region.id}
                  region={region}
                  placement={virtualRow}
                  visited={isVisited(region.id)}
                  tripsOpen={tripsOf === region.id}
                  onClick={handleRegionClick}
                  onHoverChange={setHoveredRegionId}
                  onToggleVisited={toggleVisited}
                  onToggleTrips={toggleTrips}
                  measure={virtualizer.measureElement}
                />
              );
            }
            const division = divisions[virtualRow.index];
            return (
              <DivisionRow
                key={division.id}
                division={division}
                placement={virtualRow}
                onClick={handleDivisionClick}
                onHoverChange={setHoveredRegionId}
              />
            );
          })}
        </List>
      </Paper>
    </>
  );
}
