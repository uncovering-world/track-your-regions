import { useId, type ReactNode } from 'react';
import { Box, Skeleton, Typography } from '@mui/material';
import { useNavigation } from '../hooks/useNavigation';
import { useAppAddress } from '../hooks/useAppAddress';
import { useAuth } from '../hooks/useAuth';
import { useVisitedExperiences } from '../hooks/useVisitedExperiences';
import { useVisitedRegions } from '../hooks/useVisitedRegions';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { usePlacesHere, usePlacesUnderOthers } from '../hooks/usePlacesUnderOthers';
import { BreadcrumbNavigation } from './BreadcrumbNavigation';
import { HierarchySwitcher } from './HierarchySwitcher';
import { ListTabs } from './ListTabs';
import { PanelBar } from './PanelBar';
import { hasRegions, type PanelTab } from './panelTabs';
import { MovedVisitCards } from './MovedVisitCards';
import { PlacesTab } from './PlacesTab';
import { usePlacePageAhead } from './place/placePageAhead';
import { PlaceView } from './place/PlaceView';
import { RegionVisitButton } from './RegionVisitButton';
import { RegionList } from './RegionList';
import { OpenRegionAsksWhere } from './RegionNarrowLine';
import { lazyChunk } from '../utils/lazyChunk';
import { ChunkBoundary } from './shared/ChunkBoundary';
import { SiteFooter } from './shared/SiteFooter';
import { LazyVisitDateLine } from './shared/lazyVisitTrips';
import { regionRowKey } from './shared/visitRemovals';
import { RegionCreditLine } from './shared/ViewCreditLine';

// Fetched when somebody asks for the works: the map opens on regions and places.
const WorksTab = lazyChunk(() => import('./works/WorksTab').then(m => ({ default: m.WorksTab })));

interface MapPanelProps {
  tab: PanelTab;
  onTab: (tab: PanelTab) => void;
}

/**
 * The one panel beside the map (ADR-0314): the search, where the traveller is, and a list that
 * fills the rest of the height. Nothing in it moves when the map does, and a region's lists share
 * the one place: its regions, its places, or the works they show.
 */
export function MapPanel({ tab, onTab }: MapPanelProps) {
  const { selectedRegion, selectedDivision, selectedWorldView, isCustomWorldView } = useNavigation();
  const { address } = useAppAddress();
  const { selectedExperienceId, worksTotal } = useExperienceContext();
  const placesHere = usePlacesHere();
  const id = useId();
  // The address names a region that has not arrived: its place is held, not the whole world's list shown.
  const awaited = !selectedRegion && address?.regionId != null;

  usePlacePageAhead(address?.regionId != null, address?.experienceId != null);

  const placeIsOpen = selectedRegion !== null && selectedExperienceId !== null;
  return (
    <Box component="section" aria-label="Regions and places" data-map-panel="" sx={{ ...FILL, height: '100%', bgcolor: 'background.paper' }}>
      <PanelBar />
      <Box sx={{ ...FILL, position: 'relative' }}>
        {/* Under an open place the region keeps its scroll, and nothing in it can be reached. */}
        <Box inert={placeIsOpen} sx={{ ...FILL, overflowY: 'auto', visibility: placeIsOpen ? 'hidden' : 'visible' }}>
          <Box sx={{ px: SIDES, pt: 1, flexShrink: 0 }}>
            {!awaited && <BreadcrumbNavigation />}
            {!awaited && <PanelTitle />}
          </Box>
          {!awaited && isCustomWorldView && (
            // They scroll by themselves past half the height, so the list under them is always there.
            <Box sx={{ flexShrink: 0, maxHeight: '50%', overflowY: 'auto' }}>
              <MovedVisitCards worldViewId={selectedWorldView?.id} regionIds={selectedRegion ? [selectedRegion.id] : null} />
            </Box>
          )}
          {awaited && <RegionOnItsWay />}
          {!awaited && (selectedRegion ? (
            <>
              <ListTabs
                label={`What to list of ${selectedRegion.name}`}
                tabs={[
                  ...(hasRegions(selectedRegion) ? [{ value: 'regions', label: 'Regions' } as const] : []),
                  { value: 'places', label: placesHere > 0 ? `Places (${placesHere.toLocaleString()})` : 'Places' },
                  { value: 'works', label: worksTotal === undefined ? 'Works' : `Works (${worksTotal.toLocaleString()})` },
                ]}
                value={tab}
                onChange={onTab}
                id={id}
              />
              <Box role="tabpanel" id={`${id}-list`} aria-labelledby={`${id}-${tab}`} sx={{ ...FILL, minHeight: LIST_AT_LEAST }}><PanelList tab={tab} /></Box>
            </>
          ) : <PanelList tab="regions" />)}
          <PanelFoot>
            {/* Another division of the world is chosen from the top of this one, where the way back leads. */}
            {!awaited && !selectedRegion && !selectedDivision && <HierarchySwitcher />}
            <SiteFooter sx={{ mt: 0, px: 0 }} />
          </PanelFoot>
        </Box>
        {placeIsOpen && <PlaceView />}
      </Box>
    </Box>
  );
}

/** The list's height in a window too low for it, as one read at 200 %: the panel scrolls then. */
const LIST_AT_LEAST = 260;

function PanelList({ tab }: { tab: PanelTab }) {
  if (tab === 'places') return <PlacesTab />;
  if (tab === 'works') return <ChunkBoundary><WorksTab /></ChunkBoundary>;
  return <Box sx={{ px: 1, pt: 1, ...FILL }}><RegionList /></Box>;
}

/** How far the panel's text stands from its sides. */
const SIDES = { xs: 2, sm: 3 } as const;

/** A column that takes the height its parent leaves and lets a child of it scroll. */
const FILL = { flex: '1 1 0', minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' } as const;

/** Where the traveller is, whether they have been, and what its author says of it and whose work it is. */
function PanelTitle() {
  const { selectedRegion, selectedDivision, selectedWorldView, isCustomWorldView, isLoading: whoIsUnknown } = useNavigation();
  const { visitStates, isLoading: visitsOnTheirWay, canToggle: signedIn } = useVisitedRegions(isCustomWorldView ? selectedWorldView?.id : undefined);
  const world = !selectedRegion && !selectedDivision;
  return (
    <Box sx={{ pb: 1 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        {/* Whose map it is waits for the session: a traveller's own must not open as a stranger's. */}
        {world && whoIsUnknown ? <Typography variant="h4" component="div" aria-hidden><Skeleton width="8em" /></Typography> : (
          <Typography variant="h4" component="h2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            {selectedRegion?.name ?? selectedDivision?.name ?? (signedIn ? 'My map' : 'Track Your Regions')}
          </Typography>
        )}
        {selectedRegion && <RegionVisitButton region={selectedRegion} />}
      </Box>
      {/* A person who has marked nothing may not know what this is: said once, where the list starts. */}
      {world && !whoIsUnknown && !visitsOnTheirWay && visitStates.size === 0 && (
        <Typography color="text.secondary">
          Mark where you have been, and find what is worth seeing next. Start with a region.
        </Typography>
      )}
      {selectedRegion && <SeenHere />}
      {/* When they were there, asked after the tick above (#2120). */}
      {selectedRegion && <LazyVisitDateLine at={regionRowKey(selectedRegion.id)} />}
      {selectedRegion && <OpenRegionAsksWhere region={selectedRegion} />}
      {selectedRegion?.description && (
        // A long one scrolls, so on a phone it leaves the tabs and the list their room.
        <Typography variant="body2" color="text.secondary" sx={{ maxHeight: '6em', overflowY: 'auto' }}>{selectedRegion.description}</Typography>
      )}
      {/* Whose work the region is, its own article where it has one (#2086, ADR-0248). */}
      {selectedRegion && <RegionCreditLine credit={selectedWorldView?.credit} sourceUrl={selectedRegion.sourceUrl} />}
    </Box>
  );
}

/**
 * How much of the region the traveller has seen: "You saw 3 of 130 places". Counted over the list,
 * so a region whose list is cut (`WHOLE_REGION_LIMIT`), as Europe's is, says nothing rather than too little.
 */
function SeenHere() {
  const { isAuthenticated } = useAuth();
  const { experiences, totalExperiences } = useExperienceContext();
  const { visitedStatusOf, isRead } = useVisitedExperiences();
  const placesHere = usePlacesHere();
  const { under } = usePlacesUnderOthers();
  if (!isAuthenticated || !isRead || placesHere === 0 || experiences.length < totalExperiences) return null;
  const seen = experiences.filter(place => !place.is_rejected && !under.has(place.id) && visitedStatusOf(place.id) === 'visited').length;
  return (
    <Typography color="text.secondary">
      {`You saw ${seen.toLocaleString()} of ${placesHere.toLocaleString()} ${placesHere === 1 ? 'place' : 'places'}`}
    </Typography>
  );
}

/** The way to the region, its name and its tabs, at their own heights, while the region loads (#1639). */
function RegionOnItsWay() {
  return (
    <Box data-testid="region-on-its-way" aria-busy sx={FILL}>
      <Box sx={{ px: SIDES, pb: 1 }}>
        <Skeleton width="60%" height={20} sx={{ mb: 0.5 }} />
        <Skeleton width="45%" height={32} />
      </Box>
      <Box sx={{ height: 45, borderBottom: 1, borderColor: 'divider' }} />
    </Box>
  );
}

/** What is changed rarely: which division of the world is on the map, and the site's own pages. */
function PanelFoot({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0, px: SIDES, py: 0.75, borderTop: 1, borderColor: 'divider',
        '& > :not(footer)': { flex: 1, minWidth: 0 },
      }}
    >
      {children}
    </Box>
  );
}
