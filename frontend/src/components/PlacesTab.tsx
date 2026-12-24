import { Box } from '@mui/material';
import { useExperienceContext } from '../hooks/useExperienceContext';
import { ExperienceList } from './ExperienceList';
import { CutListLine } from './shared/CutListLine';

/** The places of the selected region, in the map's panel, and a line where the list was cut. */
export function PlacesTab() {
  const { experiences, totalExperiences } = useExperienceContext();
  return (
    <Box sx={{ flex: '1 1 0', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <CutListLine shown={experiences.length} total={totalExperiences} />
      <ExperienceList />
    </Box>
  );
}
