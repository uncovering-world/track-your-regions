import { useState, useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import { Header } from './Header';
import { MapPanel } from './MapPanel';
import { SiteFooter } from './shared/SiteFooter';
import { useNavigation } from '../hooks/useNavigation';
import { useAuth } from '../hooks/useAuth';
import { useAppAddress } from '../hooks/useAppAddress';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ExperienceProvider, useExperienceContext } from '../hooks/useExperienceContext';
import { RegionsFailedNote } from './shared/RegionsFailedNote';
import { ChunkBoundary } from './shared/ChunkBoundary';
import { lazyChunk } from '../utils/lazyChunk';

// The map is of this screen alone: Discover and the pages of text load without it.
const loadRegionMap = () => import('./RegionMapVT').then(m => ({ default: m.RegionMapVT }));
const RegionMapVT = lazyChunk(loadRegionMap);

// Seen on a fresh installation alone, so it is no part of what every page loads.
const SetupInstructions = lazyChunk(() => import('./SetupInstructions').then(m => ({ default: m.SetupInstructions })));

/** The tab names the place: the open card, then the region. */
function MapPageTitle() {
  const { selectedRegion } = useNavigation();
  const { selectedExperienceId, getExperienceById } = useExperienceContext();
  const experience = selectedExperienceId === null ? undefined : getExperienceById(selectedExperienceId);
  useDocumentTitle([experience?.name, selectedRegion?.name].filter(Boolean).join(' · ') || null);
  return null;
}

/**
 * A phone's map: a good third of the screen, so the list under it keeps the rest (#2784). The small
 * viewport, so the map does not change size as the browser's bars slide in and out.
 */
const PHONE_MAP_HEIGHT = '36svh';

/**
 * The map screen (ADR-0314): the panel and the map, side by side from the tablet's width, and on a
 * phone the map above the panel. Neither pushes the page: the panel's list scrolls inside it.
 */
export function MainDisplay() {
  const { selectedRegion, worldViews, isLoading, worldViewsFailed } = useNavigation();
  const { isAuthenticated } = useAuth();
  const { address } = useAppAddress();
  const [listsPlaces, setListsPlaces] = useState(false);
  // Asked for beside the world views the map waits for, so its code costs the map no wait of its own.
  // A failure is told where the map would stand.
  useEffect(() => { void loadRegionMap().catch(() => undefined); }, []);
  // A place in the address opens over the panel with the places listed under it, so its way back lands on them.
  //
  // Scoped to the region the card belongs to, the way `ExperienceProvider`
  // scopes the selection it derives. A selection made in the app sets the region
  // urgently and writes the address through the router's transition, so there is
  // a commit holding the new region beside the *previous* region's card, which
  // is no card of the region the reader has just moved to.
  //
  // Until the page's first region arrives, a card in the address is the card
  // the page opened on, so the places' tab is the first one painted (#1639).
  const openedOnCardRef = useRef(address !== null && address.experienceId !== null);
  const arrivedAtCard = address !== null
    && address.experienceId !== null
    && ((openedOnCardRef.current && !selectedRegion) || address.regionId === (selectedRegion?.id ?? null));

  // The tab is the reader's and goes with them from region to region: whoever
  // reads the places of Italy and goes on to Tuscany reads Tuscany's. A card
  // opened by a link leaves the places listed once it is closed. The whole
  // world lists its regions only, a link whose region never arrived included:
  // the address drops that region, and the next one opens on its regions.
  useEffect(() => {
    if (arrivedAtCard) setListsPlaces(true);
  }, [arrivedAtCard]);
  const isWorld = selectedRegion === null && address?.regionId == null;
  useEffect(() => {
    if (selectedRegion?.id !== undefined || isWorld) openedOnCardRef.current = false;
    if (selectedRegion?.id === undefined && !openedOnCardRef.current) setListsPlaces(false);
  }, [selectedRegion?.id, isWorld]);
  const isExploring = selectedRegion !== null && (listsPlaces || arrivedAtCard);

  if (worldViewsFailed) {
    return (
      <>
        <Header />
        <Box sx={{ overflow: 'auto', flex: 1 }}><RegionsFailedNote /></Box>
        <SiteFooter />
      </>
    );
  }

  // Fresh installation: no custom world views — show setup steps
  if (!isLoading && worldViews.length === 0) {
    return (
      <>
        <Header />
        <Box sx={{ overflow: 'auto', p: 3 }}><ChunkBoundary><SetupInstructions isAuthenticated={isAuthenticated} /></ChunkBoundary></Box>
        <SiteFooter />
      </>
    );
  }

  return (
    <ExperienceProvider regionId={selectedRegion?.id ?? null} isExploring={isExploring}>
      <MapPageTitle />
      {/* The panel first in the document, so the keyboard meets the list before the map. */}
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column-reverse', sm: 'row' }, flex: 1, minHeight: 0 }}>
        <Box
          sx={{
            flex: { xs: '1 1 0', sm: '0 0 auto' }, width: { xs: '100%', sm: 320, md: 'clamp(400px, 42vw, 640px)' }, minHeight: 0,
            borderStyle: 'solid', borderColor: 'divider', borderWidth: { xs: '1px 0 0', sm: '0 1px 0 0' },
          }}
        >
          <MapPanel tab={isExploring ? 'places' : 'regions'} onTab={tab => setListsPlaces(tab === 'places')} />
        </Box>
        <Box data-map-area="" sx={{ position: 'relative', flex: { xs: `0 0 ${PHONE_MAP_HEIGHT}`, sm: '1 1 0' }, minWidth: 0 }}>
          {!isLoading && <ChunkBoundary isPage><RegionMapVT /></ChunkBoundary>}
        </Box>
      </Box>
    </ExperienceProvider>
  );
}
