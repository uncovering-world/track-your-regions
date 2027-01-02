import { useState, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { Header } from './Header';
import { MapPanel } from './MapPanel';
import { hasRegions, type PanelTab } from './panelTabs';
import { PanelSheet } from './PanelSheet';
import { mapCovered, type SheetStop } from './sheetStops';
import { SiteFooter } from './shared/SiteFooter';
import { useNavigation } from '../hooks/useNavigation';
import { useAuth } from '../hooks/useAuth';
import { useAppAddress } from '../hooks/useAppAddress';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ExperienceProvider, useExperienceContext } from '../hooks/useExperienceContext';
import { ShownPersonProvider, useShownPerson } from '../hooks/useShownPerson';
import { ShownPersonNote } from './ShownPersonNote';
import { RegionsFailedNote } from './shared/RegionsFailedNote';
import { ChunkBoundary } from './shared/ChunkBoundary';
import { lazyChunk } from '../utils/lazyChunk';
import { MAP } from '../theme/tokens';

// The map is of this screen alone: the pages of text load without it.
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
 * The panel and the map in the window. On a phone the map lies under the sheet and is told how much
 * of its foot the sheet covers, so what it frames and what it credits stand in the part left in view.
 */
function MapFrame({ panel, map }: { panel: ReactNode; map: (covered: number) => ReactNode }) {
  const isPhone = useMediaQuery(useTheme().breakpoints.down('sm'), { noSsr: true });
  const { selectedRegion, selectedDivision } = useNavigation();
  const { selectedExperienceId } = useExperienceContext();
  const { shown: person } = useShownPerson();
  const [stop, setStop] = useState<SheetStop>('half');
  const frame = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setHeight(element.clientHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, []);

  // A place chosen on the map is read in the sheet, and a region found by typing is looked at on the map.
  useEffect(() => { if (selectedExperienceId !== null) setStop(held => (held === 'low' ? 'half' : held)); }, [selectedExperienceId]);
  // A person's places are looked at on the map, each time they are asked for. Lowered with the press
  // itself: the map's flight waits for a move under way, and a later one would cut it short.
  const press = person?.press ?? null;
  const [lowered, setLowered] = useState<object | null>(null);
  if (press !== lowered) {
    setLowered(press);
    if (press) setStop('low');
  }
  useEffect(() => { setStop(held => (held === 'full' ? 'half' : held)); }, [selectedRegion?.id, selectedDivision?.id]);

  const covered = isPhone ? mapCovered(stop, height) : 0;
  return (
    // The panel first in the document, so the keyboard meets the list before the map.
    <Box component="main" ref={frame} sx={{ position: 'relative', display: 'flex', flex: 1, minHeight: 0 }}>
      <PanelSheet stop={stop} onStop={setStop}>{panel}</PanelSheet>
      <Box
        data-map-area=""
        // Under a sheet of the whole screen nothing of the map is in view, so the keyboard passes it by.
        inert={isPhone && stop === 'full'}
        style={{ '--map-covered': `${covered}px` } as CSSProperties}
        sx={{ position: { xs: 'absolute', sm: 'relative' }, inset: { xs: 0, sm: 'auto' }, flex: { sm: '1 1 0' }, minWidth: 0,
          // What lies round the globe, there before the map is.
          bgcolor: t => MAP[t.palette.mode].space,
          '& .maplibregl-ctrl-bottom-right, & .maplibregl-ctrl-bottom-left': { bottom: 'var(--map-covered)' } }}
      >
        {(!isPhone || height > 0) && map(covered)}
        {/* The list says it, with the way out of it, wherever it is in sight. */}
        {person && ((isPhone && stop === 'low') || selectedExperienceId !== null) && <ShownPersonNote />}
      </Box>
    </Box>
  );
}

/**
 * The map screen (ADR-0314): the panel and the map, side by side from the tablet's width, and on a
 * phone the panel as a sheet over the map. Neither pushes the page: the panel's list scrolls inside it.
 */
export function MainDisplay() {
  const { selectedRegion, worldViews, isLoading, worldViewsFailed } = useNavigation();
  const { isAuthenticated } = useAuth();
  const { address } = useAppAddress();
  // Back from another page, the account, the region is on screen already: an address that
  // names one kind of its places opens on them, as the same link does.
  const [chosenTab, setTab] = useState<PanelTab>(
    address !== null && address.kindId !== null && address.regionId !== null && address.regionId === selectedRegion?.id ? 'places' : 'regions',
  );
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
  // A link to a region's places of one kind opens on them as well.
  const openedOnPlacesRef = useRef(address !== null && (address.experienceId !== null || (address.regionId !== null && address.kindId !== null)));
  const arrivedAtPlaces = (openedOnPlacesRef.current && !selectedRegion)
    || (address !== null && address.experienceId !== null && address.regionId === (selectedRegion?.id ?? null));

  // The tab is the reader's and goes with them from region to region: whoever
  // reads the places of Italy and goes on to Tuscany reads Tuscany's. A card
  // opened by a link leaves the places listed once it is closed. The whole
  // world lists its regions only, a link whose region never arrived included:
  // the address drops that region, and the next one opens on its regions.
  useEffect(() => {
    // A place opened from the works goes back to them.
    if (arrivedAtPlaces) setTab(tab => (tab === 'regions' ? 'places' : tab));
  }, [arrivedAtPlaces]);
  const isWorld = selectedRegion === null && address?.regionId == null;
  useEffect(() => {
    if (selectedRegion?.id !== undefined || isWorld) openedOnPlacesRef.current = false;
    if (selectedRegion?.id === undefined && !openedOnPlacesRef.current) setTab('regions');
  }, [selectedRegion?.id, isWorld]);
  // Vienna holds no regions, so it opens on its places; back in Austria the regions are listed again.
  const noRegions = selectedRegion !== null && !hasRegions(selectedRegion);
  const listed = (arrivedAtPlaces || noRegions) && chosenTab === 'regions' ? 'places' : chosenTab;
  const tab = selectedRegion === null ? 'regions' : listed;

  if (worldViewsFailed) {
    return (
      <>
        <Header />
        <Box component="main" sx={{ overflow: 'auto', flex: 1 }}><RegionsFailedNote /></Box>
        <SiteFooter />
      </>
    );
  }

  // Fresh installation: no custom world views — show setup steps
  if (!isLoading && worldViews.length === 0) {
    return (
      <>
        <Header />
        <Box component="main" sx={{ overflow: 'auto', p: 3 }}><ChunkBoundary><SetupInstructions isAuthenticated={isAuthenticated} /></ChunkBoundary></Box>
        <SiteFooter />
      </>
    );
  }

  return (
    <ExperienceProvider regionId={selectedRegion?.id ?? null} isExploring={tab !== 'regions'} listsWorks={tab === 'works'}>
      <MapPageTitle />
      <ShownPersonProvider>
        <MapFrame
          panel={<MapPanel tab={tab} onTab={setTab} />}
          map={covered => !isLoading && <ChunkBoundary isPage><RegionMapVT covered={covered} /></ChunkBoundary>}
        />
      </ShownPersonProvider>
    </ExperienceProvider>
  );
}
