/**
 * RegionDescriptionSection - Right panel for region exploration
 *
 * Displays:
 * - Experiences header with count and close button
 * - The year the lists are read as of, for a signed-in traveller (#2653)
 * - List of experiences grouped by source (UNESCO, Museums, Parks, etc.)
 */

import { useEffect, useRef } from 'react';
import { Box, Typography, Paper, IconButton, Tooltip } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ExploreIcon from '@mui/icons-material/Explore';
import { useNavigation } from '../hooks/useNavigation';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { ExperienceList } from './ExperienceList';
import { CutListLine } from './shared/CutListLine';
import { PastYearControl } from './shared/PastYearControl';
import { useAuth } from '../hooks/useAuth';

interface RegionDescriptionSectionProps {
  onClose: () => void;
}

export function RegionDescriptionSection({ onClose }: RegionDescriptionSectionProps) {
  const { selectedRegion } = useNavigation();
  const { experiences, totalExperiences, selectedExperienceId } = useExperienceContext();
  const { isAuthenticated } = useAuth();
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // A place chosen on the map opens its card in this panel, and the list aims
  // the card inside its own scroll. On a phone the panel is under the map, and
  // a short screen can leave it partly below the fold (#2784), so the page is
  // brought to it as well. `nearest` moves nothing where the panel is already
  // in view, which beside the map on a laptop it always is.
  useEffect(() => {
    if (selectedExperienceId === null) return;
    panelRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedExperienceId]);

  if (!selectedRegion) {
    return null;
  }

  return (
    <Paper ref={panelRef} sx={{ overflow: 'hidden', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Experiences header with close button */}
      <Box sx={{ p: 1.5, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.shade100' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <ExploreIcon fontSize="small" color="primary" />
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              Experiences
            </Typography>
            {totalExperiences > 0 && (
              <Typography variant="body2" color="text.secondary">
                ({totalExperiences})
              </Typography>
            )}
          </Box>
          <Tooltip title="Close exploration">
            <IconButton size="small" onClick={onClose}>
              <CloseIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      <CutListLine shown={experiences.length} total={totalExperiences} />

      {isAuthenticated && <PastYearControl />}

      {/* Experience list grouped by source - scrollable. Positioned, so that it
          is the offset parent the list measures its scroll margin against. */}
      <Box ref={scrollContainerRef} sx={{ flex: 1, overflowY: 'auto', minHeight: 0, position: 'relative' }}>
        <ExperienceList scrollContainerRef={scrollContainerRef} />
      </Box>
    </Paper>
  );
}
