import { useState, useEffect, useCallback, useRef } from 'react';
import { Box, Typography, IconButton, Tooltip } from '@mui/material';
import OpenPanelIcon from '@mui/icons-material/ChevronLeft';
import { RegionMapVT } from './RegionMapVT';
import { RegionDescriptionSection } from './RegionDescriptionSection';
import { SetupInstructions } from './SetupInstructions';
import { useNavigation } from '../hooks/useNavigation';
import { useAuth } from '../hooks/useAuth';
import { useAppAddress } from '../hooks/useAppAddress';
import { useDocumentTitle } from '../hooks/useDocumentTitle';
import { ExperienceProvider, useExperienceContext } from '../hooks/useExperienceContext';
import { RegionsFailedNote } from './shared/RegionsFailedNote';
import { RegionCreditLine } from './shared/ViewCreditLine';

// Notify App.tsx about exploration mode changes
let onExplorationModeChange: ((exploring: boolean) => void) | null = null;
export function setExplorationModeListener(listener: (exploring: boolean) => void) {
  onExplorationModeChange = listener;
}

/** The tab names the place: the open card, then the region. */
function MapPageTitle() {
  const { selectedRegion } = useNavigation();
  const { selectedExperienceId, getExperienceById } = useExperienceContext();
  const experience = selectedExperienceId === null ? undefined : getExperienceById(selectedExperienceId);
  useDocumentTitle([experience?.name, selectedRegion?.name].filter(Boolean).join(' · ') || null);
  return null;
}

export function MainDisplay() {
  const { selectedRegion, selectedWorldView, worldViews, isLoading, worldViewsFailed } = useNavigation();
  const { isAuthenticated } = useAuth();
  const { address, go } = useAppAddress();
  const [exploring, setExploring] = useState(false);
  // A card in the address is open in the panel, so the panel is open: a link to
  // a card lands on the card, not on a closed panel with a card inside it.
  //
  // Scoped to the region the card belongs to, the way `ExperienceProvider`
  // scopes the selection it derives. A selection made in the app sets the region
  // urgently and writes the address through the router's transition, so there is
  // a commit holding the new region beside the *previous* region's card — and
  // reading that as "a card is open here" would leave the panel open on a region
  // the reader has just moved to.
  //
  // Until the page's first region arrives, a card in the address is the card
  // the page opened on, so the panel is laid out open from the first paint: a
  // panel that opened once the region came slid the map and its header under a
  // reader following a shared link (#1639).
  // Read here and cleared by the region effect below, never written in render,
  // so a render React abandons cannot clear it.
  const openedOnCardRef = useRef(address !== null && address.experienceId !== null);
  const arrivedAtCard = address !== null
    && address.experienceId !== null
    && ((openedOnCardRef.current && !selectedRegion) || address.regionId === (selectedRegion?.id ?? null));
  const isExploring = exploring || arrivedAtCard;

  // Read rather than depended on: this effect answers a change of *region*, and
  // depending on the address would re-run it when the card closes — which is
  // the moment the panel must survive.
  const arrivedAtCardRef = useRef(arrivedAtCard);
  arrivedAtCardRef.current = arrivedAtCard;

  // A new region closes the panel — unless its address names a card of that
  // region, which is a link straight to one. That is also what keeps the panel
  // open when a reader
  // who followed such a link closes the card: they came for the place, and are
  // now browsing the rest of it, so the list must not vanish under them. The
  // region arrives after the address on a restore, so this effect is where the
  // flag can be set from it; seeding the initial state instead would be undone
  // by this very run.
  useEffect(() => {
    if (selectedRegion?.id !== undefined) openedOnCardRef.current = false;
    // With no region yet, the layout comes from the address alone: a link whose
    // region never arrives (hidden, missing) drops its card and must close again.
    setExploring(selectedRegion?.id !== undefined && arrivedAtCardRef.current);
  }, [selectedRegion?.id]);

  // Closing the panel closes the card it holds, as a step: Back reopens it.
  const closeExploration = useCallback(() => {
    setExploring(false);
    if (address !== null && address.experienceId !== null) go(at => ({ ...at, experienceId: null }));
  }, [address, go]);

  // Notify parent about exploration mode changes
  useEffect(() => {
    onExplorationModeChange?.(isExploring);
  }, [isExploring]);

  if (worldViewsFailed) return <RegionsFailedNote />;

  // Fresh installation: no custom world views — show setup steps
  if (!isLoading && worldViews.length === 0) {
    return <SetupInstructions isAuthenticated={isAuthenticated} />;
  }

  if (isLoading) {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <Typography>Loading...</Typography>
      </Box>
    );
  }

  return (
    <ExperienceProvider regionId={selectedRegion?.id ?? null} isExploring={isExploring}>
      <MapPageTitle />
      {/* On a phone the page is one column, and this box fills what the shell
          leaves of the screen: the map at a fixed share of it and the panel
          under it taking the rest (#2784). A laptop keeps the two side by side. */}
      <Box sx={{ display: { xs: 'flex', sm: 'block' }, flexDirection: 'column', flex: { xs: 1 } }}>
        {/* Header. Marked for the shell, which lays the navigation's folded
            toggle over its start on a phone and makes room for it. */}
        <Box data-map-title="" sx={{ mb: { xs: 1, sm: 1.5 } }}>
          <Typography variant="h5" component="h2" sx={{ mb: selectedRegion?.description ? 0.5 : 0 }}>
            {selectedRegion?.name || 'Select a region'}
          </Typography>
          {selectedRegion?.description && (
            <Typography variant="body2" color="text.secondary">
              {selectedRegion.description}
            </Typography>
          )}
          {selectedRegion && !selectedRegion.description && (
            <Typography variant="body2" color="text.secondary">
              {selectedRegion.hasSubregions
                ? 'Select a subregion from the list or click on the map.'
                : 'This is a leaf region with no further subdivisions.'}
            </Typography>
          )}
          {/* Whose work the region is, its own article where it has one (#2086, ADR-0248). */}
          {selectedRegion && <RegionCreditLine credit={selectedWorldView?.credit} sourceUrl={selectedRegion.sourceUrl} />}
          {/* Held while the addressed region loads, so its line arriving does not push the map down (#1639). */}
          {!selectedRegion && address?.regionId != null && (
            <Typography variant="body2" aria-hidden>{'\u00a0'}</Typography>
          )}
        </Box>

        {/* Main content: Map + Experience List side by side, stacked on a phone */}
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            gap: { xs: 1, sm: 2 },
            alignItems: { xs: 'stretch', sm: 'flex-start' },
            flex: { xs: '1 0 auto' },
          }}
        >
          {/* Map - sticky when scrolling */}
          <Box
            sx={{
              flex: { xs: '0 0 auto', sm: isExploring ? '0 0 65%' : '1 1 100%' },
              position: { xs: 'relative', sm: 'sticky' },
              top: { sm: 16 },
              alignSelf: { sm: 'flex-start' },
              transition: 'flex 0.3s ease',
            }}
          >
            <Box sx={{ position: 'relative' }}>
              <RegionMapVT />
              {/* Edge tab to open Explore panel: on the map's right edge, where
                  the panel opens, and on a phone on its bottom edge, pointing
                  down at where the panel opens there. */}
              {selectedRegion && !isExploring && (
                <Tooltip title="Explore experiences in this region" placement="left">
                  <IconButton
                    onClick={() => setExploring(true)}
                    sx={{
                      position: 'absolute',
                      right: { xs: 'auto', sm: -18 },
                      left: { xs: '50%', sm: 'auto' },
                      top: { xs: 'auto', sm: '50%' },
                      bottom: { xs: -18, sm: 'auto' },
                      transform: { xs: 'translateX(-50%) rotate(-90deg)', sm: 'translateY(-50%)' },
                      zIndex: 10,
                      width: 36,
                      height: 36,
                      bgcolor: 'primary.main',
                      color: 'primary.contrastText',
                      border: 1,
                      borderColor: 'primary.dark',
                      boxShadow: 2,
                      '&:hover': {
                        bgcolor: 'primary.dark',
                      },
                    }}
                  >
                    <OpenPanelIcon fontSize="small" />
                  </IconButton>
                </Tooltip>
              )}
            </Box>
          </Box>

          {/* Experience List - right side, only when exploring */}
          {isExploring && selectedRegion && (
            <Box
              data-experience-panel=""
              sx={{
                // On a phone: the whole width, and the height the map leaves,
                // but never under a few rows' worth — a short screen scrolls the
                // page to the rest of the panel instead.
                flex: { xs: '1 0 0', sm: '0 0 35%' },
                minWidth: { sm: 280 },
                minHeight: { xs: 240 },
                height: { sm: 'calc(100vh - 200px)' },
                position: { xs: 'relative', sm: 'sticky' },
                top: { sm: 16 },
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              <RegionDescriptionSection onClose={closeExploration} />
            </Box>
          )}
        </Box>
      </Box>
    </ExperienceProvider>
  );
}
