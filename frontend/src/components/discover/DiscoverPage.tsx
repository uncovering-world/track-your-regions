/**
 * DiscoverPage — Three-panel layout for tree-based experience browsing.
 *
 * Layout:
 *   Left (380px)  — world view switcher + breadcrumbs + region tree with source count badges
 *   Center (flex)  — persistent map + experience list (when a source badge is clicked)
 *   Right (~480px) — detail panel that slides in without dimming, pushing center narrower
 */

import { useMemo, useState, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { Experience } from '../../api/experiences';
import { fetchMyAccount } from '../../api/auth';
import { LazyAddExperienceDialog, LazyCurationDialog } from '../shared/lazyCurationDialogs';
import {
  Box,
  Chip,
  Breadcrumbs,
  Link,
} from '@mui/material';
import HomeIcon from '@mui/icons-material/Home';
import NavigateNextIcon from '@mui/icons-material/NavigateNext';
import { useDiscoverExperiences } from '../../hooks/useDiscoverExperiences';
import { useAuth } from '../../hooks/useAuth';
import { useVisitedRegions } from '../../hooks/useVisitedRegions';
import { useNavigation } from '../../hooks/useNavigation';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { HoverProvider } from '../../hooks/useHoverContext';
import { DiscoverRegionList } from './DiscoverRegionList';
import { DiscoverWorldViewSelect } from './DiscoverWorldViewSelect';
import { DiscoverExperienceView } from './DiscoverExperienceView';
import { ExperienceDetailPanel } from './ExperienceDetailPanel';
import { DiscoverPointCard } from './DiscoverPointCard';
import { locationLabel, pointOfRow } from '../../utils/locationLabel';
import { partOfPin } from '../experienceMarkers/partOfPin';
import { RegionsFailedNote } from '../shared/RegionsFailedNote';
import { kindColor, shortKindName } from '../../utils/kindColors';
import { nameInKind } from '../../utils/placeKinds';
import { queryKeys } from '../../api/queryKeys';

const LEFT_PANEL_WIDTH = 380;
const DETAIL_PANEL_WIDTH = 480;

export function DiscoverPage() {
  const {
    worldViewsHere,
    selectedWorldView,
    changeWorldView,
    breadcrumbs,
    regionCounts,
    countsLoading,
    navigateToRegion,
    navigateToBreadcrumb,
    kinds,
    activeKinds,
    levelTotals,
    activeView,
    openExperienceView,
    closeExperienceView,
    experiences,
    experiencesLoading,
    listTotal,
    placeRowOf,
    curatesRegion,
    experienceSet,
    noLonger,
    selectedExperienceId,
    setSelectedExperienceId,
    selectedPointId,
    openPoint,
    openPart,
    closePoint,
    dropPoint,
    selectedExperienceLocations,
    selectedExperienceGround,
    selectedPartGrounds,
    selectedLocationsResolved,
    findExperience,
    tail,
  } = useDiscoverExperiences();

  const { isCurator, isAdmin, isAuthenticated } = useAuth();
  // How the reader's visits paint this view's regions, as Map mode reads them (#2653).
  const { howOf } = useVisitedRegions(selectedWorldView?.id);
  const { isLoading: worldViewsLoading, worldViewsFailed } = useNavigation();
  // A link that names its world view reads the tree without the list of views, so a tree that came is drawn.
  const treeFailed = worldViewsFailed && !countsLoading && regionCounts.length === 0;

  // Fetch curator scopes (for determining which regions show "+" button)
  const { data: curatorScopes } = useQuery({
    queryKey: queryKeys.curation.scopes,
    queryFn: () => fetchMyAccount().then(account => account.curatorScopes ?? []),
    enabled: isCurator,
    staleTime: 300_000,
  });

  // Compute scope-aware canAddToRegion function
  const canAddToRegion = useMemo(() => {
    if (!isCurator) return undefined; // not a curator → no "+" button at all

    // Admins have implicit global scope
    if (isAdmin) return (_regionId: number) => true;

    const scopes = curatorScopes ?? [];
    if (scopes.length === 0) return undefined;

    // Global or kind scope → can add to any region
    const hasGlobalOrKindScope = scopes.some(
      s => s.scopeType === 'global' || s.scopeType === 'source'
    );
    if (hasGlobalOrKindScope) return (_regionId: number) => true;

    // Region-scoped: check if any breadcrumb ancestor or the region itself is assigned
    const curatorRegionIds = new Set(
      scopes.filter(s => s.scopeType === 'region' && s.regionId != null).map(s => s.regionId!)
    );
    // If any breadcrumb is in the curator's region assignments, all descendants are in scope
    const ancestorInScope = breadcrumbs.some(bc => bc.regionId != null && curatorRegionIds.has(bc.regionId));

    if (ancestorInScope) return (_regionId: number) => true;

    // Per-region check: only the specific assigned regions
    return (regionId: number) => curatorRegionIds.has(regionId);
  }, [isCurator, isAdmin, curatorScopes, breadcrumbs]);

  const selectedExperience = useMemo(() => {
    if (selectedExperienceId == null) return null;
    // The list's row, or the tail's for a place a crowded city leaves out (#2224).
    return findExperience(selectedExperienceId) ?? null;
  }, [selectedExperienceId, findExperience]);

  // A dot on the map opens one part of the open object on its own card
  // (#1271), and only where the object has several (`partOfPin`): a museum's
  // one point is the museum, and a cast's dot is the work, whose card is open.
  const castGroup = selectedExperience?.cast_group === true;
  const openPointByDot = useMemo(() => {
    const places: { id?: number; name?: string; externalRef?: string; lng: number; lat: number }[] =
      selectedExperienceLocations ?? [];
    if (castGroup || places.length < 2) return undefined;
    return (locationId: number) => {
      const place = partOfPin(places, locationId, castGroup);
      // Named as the row and the steps name it, so a part opened from its dot
      // gets the address it gets from its row: an unnamed Via Appia part reads
      // by its reference.
      if (place) {
        openPoint(locationId, locationLabel(pointOfRow({
          name: place.name ?? null, externalRef: place.externalRef ?? null, latitude: place.lat, longitude: place.lng,
        })));
      }
    };
  }, [selectedExperienceLocations, openPoint, castGroup]);

  // The tab names the place: the open card, then the region in question — the
  // list's region when one is open, otherwise the level the tree stands at.
  const placeName = activeView?.regionName ?? breadcrumbs[breadcrumbs.length - 1]?.regionName;
  useDocumentTitle([selectedExperience && nameInKind(selectedExperience), placeName].filter(Boolean).join(' · ') || null);

  // Curation dialog state (for detail panel curate button)
  const [detailCurationTarget, setDetailCurationTarget] = useState<Experience | null>(null);

  // Add experience dialog state (for tree-level "+" button)
  const [addTarget, setAddTarget] = useState<{ regionId: number; regionName: string } | null>(null);
  const handleAddExperience = useCallback((regionId: number, regionName: string) => {
    setAddTarget({ regionId, regionName });
  }, []);

  const detailOpen = selectedExperienceId !== null && selectedExperience !== null;

  // The hover store serves this whole page: the map and list (the view), and
  // the detail panel's location list — a panel-row hover rings the place on the
  // map, and a highlight-dot hover scrolls the panel, both through the store
  // rather than through state here, which re-rendered all three panels per
  // pointer move (#573).
  return (
    <HoverProvider>
    <Box sx={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
      {/* ── Left Panel: Tree Navigation ── */}
      <Box
        sx={{
          width: LEFT_PANEL_WIDTH,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          borderRight: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <DiscoverWorldViewSelect
          worldViews={worldViewsHere}
          selected={selectedWorldView}
          loading={worldViewsLoading}
          onChange={changeWorldView}
        />

        {/* Breadcrumbs */}
        <Box sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid', borderColor: 'divider' }}>
          <Breadcrumbs
            separator={<NavigateNextIcon sx={{ fontSize: 14 }} />}
            sx={{ '& .MuiBreadcrumbs-ol': { flexWrap: 'nowrap' } }}
          >
            <Link
              component="button"
              underline="hover"
              color={breadcrumbs.length === 0 ? 'text.primary' : 'inherit'}
              onClick={() => navigateToBreadcrumb(-1)}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                fontSize: '0.8rem',
                fontWeight: breadcrumbs.length === 0 ? 600 : 400,
              }}
            >
              <HomeIcon sx={{ fontSize: 16 }} />
              {selectedWorldView?.name || 'Root'}
            </Link>
            {breadcrumbs.map((bc, i) => {
              const isLast = i === breadcrumbs.length - 1;
              return (
                <Link
                  key={`${bc.regionId}-${i}`}
                  component="button"
                  underline={isLast ? 'none' : 'hover'}
                  color={isLast ? 'text.primary' : 'inherit'}
                  onClick={() => navigateToBreadcrumb(i)}
                  sx={{
                    fontSize: '0.8rem',
                    fontWeight: isLast ? 600 : 400,
                    maxWidth: 150,
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {bc.regionName}
                </Link>
              );
            })}
          </Breadcrumbs>
        </Box>

        {/* Level summary — total counts per kind */}
        {!countsLoading && Object.keys(levelTotals).length > 0 && (
          <Box sx={{ px: 1.5, py: 0.75, display: 'flex', gap: 0.75, flexWrap: 'wrap', borderBottom: '1px solid', borderColor: 'divider' }}>
            {activeKinds.map(kind => {
              const count = levelTotals[kind.id] || 0;
              if (!count) return null;
              const color = kindColor(kind.id);
              return (
                <Chip
                  key={kind.id}
                  label={`${shortKindName(kind.name)} ${count}`}
                  size="small"
                  sx={{
                    height: 24,
                    fontSize: '0.7rem',
                    fontWeight: 600,
                    color,
                    bgcolor: `${color}12`,
                    border: `1px solid ${color}30`,
                    '& .MuiChip-label': { px: 0.75 },
                  }}
                />
              );
            })}
          </Box>
        )}

        {/* Region tree list */}
        {treeFailed ? <RegionsFailedNote /> : (
          <DiscoverRegionList
            regions={regionCounts}
            kinds={kinds}
            isLoading={countsLoading}
            onNavigate={navigateToRegion}
            onKindClick={openExperienceView}
            onAddExperience={canAddToRegion ? handleAddExperience : undefined}
            canAddToRegion={canAddToRegion}
            howOf={isAuthenticated ? howOf : undefined}
          />
        )}
      </Box>

      {/* ── Center Panel: Map + Experience List (always visible, shrinks when detail opens) ── */}
      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          transition: 'margin-right 0.3s ease',
          marginRight: detailOpen ? `${DETAIL_PANEL_WIDTH}px` : 0,
        }}
      >
        <DiscoverExperienceView
          activeView={activeView}
          experiences={experiences}
          listTotal={listTotal}
          tail={tail}
          findExperience={findExperience}
          placeRowOf={placeRowOf}
          curatesRegion={curatesRegion}
          isLoading={experiencesLoading}
          treeFailed={treeFailed}
          experienceSet={experienceSet}
          noLonger={noLonger}
          onBack={closeExperienceView}
          onSelectExperience={setSelectedExperienceId}
          onOpenPoint={openPointByDot}
          onOpenPart={openPart}
          selectedExperienceId={selectedExperienceId}
          selectedExperienceLocations={selectedExperienceLocations}
          selectedExperienceGround={selectedExperienceGround}
          selectedPartGrounds={selectedPartGrounds}
          selectedLocationsResolved={selectedLocationsResolved}
        />
      </Box>

      {/* ── Right Panel: Detail (slides in, no backdrop, push layout) ── */}
      <Box
        sx={{
          position: 'fixed',
          top: 64,
          right: 0,
          bottom: 0,
          width: DETAIL_PANEL_WIDTH,
          bgcolor: 'background.paper',
          borderLeft: '1px solid',
          borderColor: 'divider',
          boxShadow: detailOpen ? '-4px 0 16px rgba(0,0,0,0.08)' : 'none',
          transform: detailOpen ? 'translateX(0)' : `translateX(${DETAIL_PANEL_WIDTH}px)`,
          transition: 'transform 0.3s ease',
          zIndex: 3,
          overflowY: 'auto',
        }}
      >
        {selectedExperience && selectedPointId !== null && (
          // One part of the object on its own card, in the object's place (#1271).
          <DiscoverPointCard
            key={`${selectedExperience.id}:point`}
            experience={selectedExperience}
            pointId={selectedPointId}
            onBack={closePoint}
            onOpenPoint={openPoint}
            onPointGone={dropPoint}
            sidesIn={selectedWorldView?.id}
          />
        )}
        {selectedExperience && selectedPointId === null && (
          // Keyed on the object, because a panel for a different museum is a
          // different panel: unkeyed, everything the last one held reconciled
          // into this one — the works filter (the Prado's list showing only what
          // matched "Borghese"), whether the works section was open, whether all
          // of them were shown, and the place or work a curator had opened to
          // correct, which would then carry one object's row under another
          // object's name. Nothing here is meant to survive the move.
          <ExperienceDetailPanel
            key={selectedExperience.id}
            experience={selectedExperience}
            onClose={() => setSelectedExperienceId(null)}
            onOpenPoint={openPoint}
            sidesIn={selectedWorldView?.id}
            onCurate={selectedExperience.can_curate
              ? () => setDetailCurationTarget(placeRowOf(selectedExperience))
              : undefined}
          />
        )}
      </Box>

      {/* Curation Dialog (from detail panel) */}
      <LazyCurationDialog
        experience={detailCurationTarget}
        regionId={activeView?.regionId ?? null}
        curatesRegion={curatesRegion}
        onClose={() => setDetailCurationTarget(null)}
      />

      {/* Add Experience Dialog (from tree-level "+" button) */}
      {addTarget && (
        <LazyAddExperienceDialog
          open={!!addTarget}
          onClose={() => setAddTarget(null)}
          regionId={addTarget.regionId}
          regionName={addTarget.regionName}
        />
      )}
    </Box>
    </HoverProvider>
  );
}
