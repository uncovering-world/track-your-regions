import { Box } from '@mui/material';
import { formatDayMonth } from '../../utils/dateFormat';

/** The day an account is erased after, kept on one line. */
export function ErasureDay({ after }: { after: string }) {
  return <Box component="time" dateTime={after} sx={{ whiteSpace: 'nowrap' }}>{formatDayMonth(after)}</Box>;
}
