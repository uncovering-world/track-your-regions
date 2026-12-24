import { Box, ButtonBase, CircularProgress, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { TAIL_FAILED } from '../shared/tailNotice';
import type { Fold } from './wallRows';

/** The line that opens places kept out of the list, and says once open what they are. */
export function FoldRow({ fold }: { fold: Fold }) {
  const loading = fold.open && fold.places === undefined && !fold.failed;
  return (
    <Box sx={{ borderTop: 1, borderColor: 'divider', mt: 1.5 }}>
      {fold.lead && <Typography variant="body2" color="text.secondary" sx={{ pt: 1 }}>{fold.lead}</Typography>}
      <ButtonBase
        onClick={fold.onToggle}
        aria-expanded={fold.open}
        sx={{ display: 'flex', width: '100%', minHeight: 44, gap: 1, textAlign: 'left', justifyContent: 'space-between', fontSize: 'inherit', fontWeight: 600 }}
      >
        {fold.label}
        {loading && <CircularProgress size={16} thickness={5} color="inherit" />}
        {!loading && (fold.open ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />)}
      </ButtonBase>
      {fold.open && (fold.failed || fold.note) && (
        <Typography variant="body2" color="text.secondary" sx={{ pb: 1.5 }}>{fold.failed ? TAIL_FAILED : fold.note}</Typography>
      )}
    </Box>
  );
}
