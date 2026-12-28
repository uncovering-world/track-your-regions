import type { SxProps, Theme } from '@mui/material';
import { mapOverlaySurface } from '../../theme/mapOverlay';

/** A round button that stands over the traveller's map, under its zoom buttons. */
export const mapButtonLook: SxProps<Theme> = {
  backgroundColor: mapOverlaySurface(0.98),
  backdropFilter: 'blur(8px)',
  border: 1,
  borderColor: 'divider',
  '&:hover': { backgroundColor: 'background.paper', borderColor: 'text.primary' },
  boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
};
