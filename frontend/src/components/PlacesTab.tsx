import { useRef } from 'react';
import { Box } from '@mui/material';
import { useNavigation } from '../hooks/useNavigation';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { useAuth } from '../hooks/useAuth';
import { ExperienceList } from './ExperienceList';
import { CutListLine } from './shared/CutListLine';
import { PastYearControl } from './shared/PastYearControl';

/**
 * The places of the selected region, in the map's panel: a line where the list was cut, the year
 * the lists are read as of for a signed-in traveller (#2653), and the list.
 */
export function PlacesTab() {
  const { selectedRegion } = useNavigation();
  const { experiences, totalExperiences } = useExperienceContext();
  const { isAuthenticated } = useAuth();
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  if (!selectedRegion) return null;

  return (
    <Box sx={{ flex: '1 1 0', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <CutListLine shown={experiences.length} total={totalExperiences} />

      {isAuthenticated && <PastYearControl />}

      {/* Positioned, so that it is the offset parent the list measures its scroll margin against. */}
      <Box ref={scrollContainerRef} tabIndex={-1} sx={{ flex: 1, overflowY: 'auto', minHeight: 0, position: 'relative', outline: 'none' }}>
        <ExperienceList scrollContainerRef={scrollContainerRef} />
      </Box>
    </Box>
  );
}
