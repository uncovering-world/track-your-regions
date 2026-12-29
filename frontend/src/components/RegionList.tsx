import { useCallback, useRef, useState } from 'react';
import {
  List,
  ListItemButton,
  ListItemText,
  ListItemIcon,
  Typography,
  Box,
  IconButton,
  Tooltip,
  alpha,
  type Theme,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import EventNoteIcon from '@mui/icons-material/EventNote';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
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
import { closedRegionWords, regionVisitCount, regionVisitWords } from './shared/visitWords';
import { RegionNarrowLine } from './RegionNarrowLine';
import { PlaceSideLine } from './shared/PlaceSideLine';
import { SCREEN_READER_ONLY } from '../theme/screenReaderOnly';
import { useKindCounts } from '../hooks/useKindCounts';
import { usePlaceSides } from '../hooks/usePlaceSides';
import { useVisitWritePending } from '../hooks/useVisitedExperiences';
import type { RegionVisitHow } from '@tyr/shared/visits';
import type { AdministrativeDivision, Region } from '../types';
import type { WorldView } from '../api/worldViews';
import { queryKeys } from '../api/queryKeys';
import { MAP } from '../theme/tokens';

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
        transition: 'none',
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
  /** The region the traveller has open, in the list of its neighbours. */
  current: boolean;
  placement: RowPlacement & { index: number };
  /** The traveller's own tick is on it. */
  visited: boolean;
  /** How the traveller's visits paint it, ticked or not: counted, somewhere in it, or null. */
  how: RegionVisitHow | null;
  /** The regions directly under it the traveller has been to, of how many; null where there is none to name. */
  inside: { names: string[]; of: number } | null;
  /** How many places of the kind on the map it holds (`useKindCounts`); null while every kind is shown. */
  holds: { count: number; kindName: string } | null;
  /**
   * What the row asks: where in it the traveller's waiting tick was
   * (`RegionNarrowLine`), and which side of each place lying in two of its
   * regions (`PlaceSideLine`); null where it asks nothing.
   */
  narrow: React.ReactNode;
  /** The traveller's trips in the region are open under its row. */
  tripsOpen: boolean;
  onClick: (region: Region) => void;
  onHoverChange: (id: number | null) => void;
  onToggleVisited: (regionId: number) => void;
  onToggleTrips: (regionId: number) => void;
  /** The virtualiser's measure: a row grows with the date line and the trips under it. */
  measure: (element: Element | null) => void;
}

/** A counted region's row is tinted in the colour its land has on the map, one visited somewhere in lighter. */
function regionRowBackground(how: RegionVisitHow | null, isHovered: boolean) {
  return ({ palette }: Theme) => {
    if (how === 'counted') return alpha(MAP[palette.mode].wash, 0.26);
    if (how === 'somewhere') return alpha(MAP[palette.mode].wash, 0.12);
    return isHovered ? palette.action.hover : 'transparent';
  };
}

/**
 * One region row; the same subscription shape as `DivisionRow` above. A
 * region the traveller may tick (`tickable`, ADR-0219 decision 3) offers its
 * tick, and a ticked one its trips (#2653), opened under the row with the
 * date line a tick opens, the row growing to hold them.
 */
function RegionRow({
  region, current, placement, visited, how, inside, holds, narrow, tripsOpen, onClick, onHoverChange, onToggleVisited, onToggleTrips, measure,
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
        aria-current={current || undefined}
        sx={{
          height: `${ROW_HEIGHT}px`,
          backgroundColor: regionRowBackground(how, isHovered),
          transition: 'none', // In step with the region on the map, which lights up at once.
          // A line at the row's start, as the open place's row has: the ground is the visit's.
          boxShadow: current ? theme => `inset 3px 0 0 ${theme.palette.text.primary}` : 'none',
        }}
      >
        <ListItemText
          primary={region.name}
          // Where the traveller was, in words, so the tint needs no legend:
          // "Visited", or "Somewhere in France" while they have not said where;
          // on a closed region, when it ended (#2891). Where parts of it were visited, their names:
          // "Toscana, Umbria" under Italy.
          secondary={region.closed && region.period?.until
            ? closedRegionWords(region.period.until, visited)
            : inside?.names.join(', ') ?? regionVisitWords(how, region.name)}
          primaryTypographyProps={{
            noWrap: true,
            sx: { fontSize: '1rem', fontWeight: current ? 700 : 500 },
          }}
          secondaryTypographyProps={{ noWrap: true, variant: 'caption', sx: { display: 'block', lineHeight: 1.3 } }}
          sx={{ my: 0 }}
        />
        {holds && (
          <Typography component="span" sx={{ ml: 2, color: holds.count > 0 ? 'text.primary' : 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
            {holds.count.toLocaleString()}
            <Box component="span" sx={SCREEN_READER_ONLY}>{` ${holds.kindName}`}</Box>
          </Typography>
        )}
        {inside && !holds && (
          <Typography component="span" variant="body2" color="text.secondary" sx={{ ml: 2, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>
            {`${inside.names.length.toLocaleString()} of ${inside.of.toLocaleString()}`}
            <Box component="span" sx={SCREEN_READER_ONLY}> visited</Box>
          </Typography>
        )}
        {visited && region.closed && (
          <Tooltip title="This visit counts toward no region of today.">
            <InfoOutlinedIcon fontSize="small" sx={{ ml: 1, color: 'action.active' }} aria-label="Counts toward no region" />
          </Tooltip>
        )}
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
        {/* A region already visited through its parts asks for no tick of its own: it would say less than they do. */}
        {(visited || (region.tickable && !inside)) && (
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
        {narrow}
        <LazyVisitDateLine at={regionRowKey(region.id)} />
        {visited && tripsOpen && <LazyTripsSection visitOf={{ of: 'region', id: region.id }} />}
      </Box>
    </Box>
  );
}

/** A row's height while nothing is open under it. */
const ROW_HEIGHT = 48;

/** A line of the region list: a region, or the heading the closed ones stand under. */
type ListLine = { region: Region } | { heading: string };

/**
 * The regions of the list, those of today first and the closed ones under
 * "No longer exist" (#2891): Armenia, Azerbaijan and Georgia, then Artsakh,
 * kept with the traveller's visit and counted toward no region of today.
 */
function listLines(regions: Region[]): ListLine[] {
  const open = regions.filter(region => !region.closed);
  const closed = regions.filter(region => region.closed);
  const lines: ListLine[] = open.map(region => ({ region }));
  if (closed.length > 0) lines.push({ heading: 'No longer exist' }, ...closed.map(region => ({ region })));
  return lines;
}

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
  const { isVisited, howOf, insideOf, waits, toggleVisited, narrowTo, canToggle } = useVisitedRegions(
    isCustomWorldView ? selectedWorldView?.id : undefined
  );
  // Which side of a place lying in two regions the traveller was on (#2892).
  const { askedOn, answerSides } = usePlaceSides(isCustomWorldView ? selectedWorldView?.id : undefined);
  const visitWritePending = useVisitWritePending();
  // The regions listed are the open one's own, or its neighbours where it has none.
  const kindCounts = useKindCounts(
    isCustomWorldView ? selectedWorldView?.id : undefined,
    (selectedRegion?.hasSubregions === true ? selectedRegion.id : selectedRegion?.parentRegionId) ?? null,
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

  const lines = listLines(regions);
  // Virtual list for performance
  const itemCount = isCustomWorldView ? lines.length : divisions.length;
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
  // The cards scroll by themselves past half the height, so the list under them is always there.
  const moved = isCustomWorldView && (
    <Box sx={{ flexShrink: 0, maxHeight: '50%', overflowY: 'auto' }}>
      <MovedVisitCards worldViewId={selectedWorldView?.id} regionIds={movedCardRegions(selectedRegion)} />
    </Box>
  );

  // Show message if no items
  if (itemCount === 0) {
    return (
      <>
        {moved}
        <Typography color="text.secondary" align="center" sx={{ p: 2 }}>
          {emptyListMessage(isCustomWorldView, selectedRegion, selectedDivision)}
        </Typography>
      </>
    );
  }

  return (
    <>
      {moved}
      {/* What the traveller has been to of the level on screen (ADR-0219
          decision 3): "Visited 2 of 48 · 1 not yet placed" in Europe. */}
      {isCustomWorldView && (canToggle || kindCounts) && (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, px: 2, py: 0.5 }}>
          <Typography variant="body2" color="text.secondary">
            {canToggle && regionVisitCount(regions.filter(region => !region.closed).map(region => howOf(region.id)))}
          </Typography>
          {/* What the numbers down the rows count. */}
          {kindCounts && <Typography variant="body2" color="text.secondary" align="right">{kindCounts.kindName}</Typography>}
        </Box>
      )}
      <Box ref={parentRef} sx={{ flex: '1 1 0', minHeight: 0, overflow: 'auto' }}>
        <List
          sx={{
            height: `${virtualizer.getTotalSize()}px`,
            width: '100%',
            position: 'relative',
          }}
        >
          {virtualizer.getVirtualItems().map((virtualRow) => {
            if (isCustomWorldView) {
              const line = lines[virtualRow.index];
              if ('heading' in line) {
                return (
                  <Box
                    key="heading"
                    ref={virtualizer.measureElement}
                    data-region-index={virtualRow.index}
                    sx={{
                      position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${virtualRow.start}px)`,
                      px: 2, pt: 1.5, pb: 0.5, borderTop: 1, borderColor: 'divider',
                    }}
                  >
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>{line.heading}</Typography>
                  </Box>
                );
              }
              const { region } = line;
              return (
                <RegionRow
                  key={region.id}
                  region={region}
                  current={region.id === selectedRegion?.id}
                  placement={virtualRow}
                  visited={isVisited(region.id)}
                  how={howOf(region.id)}
                  inside={region.closed ? null : insideOf(region.id)}
                  holds={kindCounts && !region.closed ? { count: kindCounts.of.get(region.id) ?? 0, kindName: kindCounts.kindName } : null}
                  narrow={(
                    <>
                      {waits(region.id) && (
                        <Box sx={{ pl: 2 }}>
                          <RegionNarrowLine
                            region={region}
                            readsVisited={id => howOf(id) !== null}
                            disabled={visitWritePending}
                            onPick={(regionId) => narrowTo(region.id, regionId)}
                          />
                        </Box>
                      )}
                      {askedOn(region.id).map(place => (
                        <PlaceSideLine
                          key={place.experienceId}
                          place={place}
                          named
                          disabled={visitWritePending}
                          onPick={(regionIds) => answerSides(place.experienceId, regionIds)}
                        />
                      ))}
                    </>
                  )}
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
      </Box>
    </>
  );
}
