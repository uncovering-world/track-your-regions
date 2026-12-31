/**
 * The works a place holds no longer (#2622, mock V1): a folded row at the end
 * of its works, "No longer here (2)", which opens the works that left on a
 * known day. The Gardner's ends with *The Concert* and *The Storm on the Sea of
 * Galilee*, each "Missing since 1990". A work its source merely stopped placing
 * is not here: only a dated departure is.
 *
 * A traveller who saw one of them here may tick it, unless it left before 1900
 * (`left.tickable`), the year visits are recorded back to, or waits for a
 * curator (`tickable`). A work they ticked already, at the venue it went to,
 * shows its tick, to be taken back from here too.
 */

import { useState } from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import type { NoLongerWork } from '../../api/experiences';
import { codeAhead } from '../../utils/codeAhead';
import { NO_LONGER_HERE } from './noLongerWords';

interface NoLongerWorksProps {
  works: readonly NoLongerWork[];
  isAuthenticated: boolean;
  viewedIds: ReadonlySet<number>;
  onToggleViewed: (treasureId: number) => void;
  /** A visit write of the traveller is on its way: seeing a work writes its venue's visit (#2120). */
  toggleDisabled?: boolean;
}

/** The rows, which only an opened one shows. */
const rowCode = codeAhead(() => import('./LeftWork'));

export function NoLongerWorks({
  works, isAuthenticated, viewedIds, onToggleViewed, toggleDisabled = false,
}: NoLongerWorksProps) {
  const [open, setOpen] = useState(false);
  const rows = rowCode.use(open);
  if (works.length === 0) return null;
  return (
    <Box sx={{ mt: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
      <ButtonBase
        component="div"
        role="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        // On its way before the press.
        onPointerEnter={rowCode.ask}
        onFocus={rowCode.ask}
        sx={{ display: 'flex', width: '100%', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, textAlign: 'inherit' }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, flex: 1 }}>
          {NO_LONGER_HERE} ({works.length})
        </Typography>
        {open ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
      </ButtonBase>
      {open && !rows && (
        <Typography role="status" variant="body2" color="text.secondary" sx={{ px: 1.5, py: 0.75 }}>Loading these works…</Typography>
      )}
      {open && rows && works.map((work) => (
        <rows.LeftWork
          key={work.id}
          work={work}
          isAuthenticated={isAuthenticated}
          isViewed={viewedIds.has(work.id)}
          onToggle={() => onToggleViewed(work.id)}
          toggleDisabled={toggleDisabled}
        />
      ))}
    </Box>
  );
}
