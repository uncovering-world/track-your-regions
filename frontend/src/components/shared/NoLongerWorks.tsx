/**
 * The works a place holds no longer (#2622, mock V1): a folded row at the end
 * of its works, "No longer here (2)", which opens the works that left on a
 * known day. The Gardner's ends with *The Concert* and *The Storm on the Sea of
 * Galilee*, each "Missing since 1990". A work its source merely stopped placing
 * is not here: only a dated departure is. Drawn by Map mode's card and by
 * Discover's panel.
 *
 * A traveller who saw one of them here may tick it, unless it left before 1900
 * (`left.tickable`), the year visits are recorded back to, or waits for a
 * curator (`tickable`). A work they ticked already, at the venue it went to,
 * shows its tick, to be taken back from here too.
 */

import { useLayoutEffect, useState } from 'react';
import { Box, ButtonBase, Checkbox, Chip, Tooltip, Typography } from '@mui/material';
import ExpandLess from '@mui/icons-material/ExpandLess';
import ExpandMore from '@mui/icons-material/ExpandMore';
import type { NoLongerWork } from '../../api/experiences';
import { creatorsBrief } from '../../utils/creatorList';
import { madeWords } from './periodWords';
import { NO_LONGER_HERE, NO_TICK_BEFORE_1900, workLeftWords } from './noLongerWords';

interface NoLongerWorksProps {
  works: readonly NoLongerWork[];
  isAuthenticated: boolean;
  viewedIds: ReadonlySet<number>;
  onToggleViewed: (treasureId: number) => void;
  /** A visit write of the traveller is on its way: seeing a work writes its venue's visit (#2120). */
  toggleDisabled?: boolean;
  /** Told before paint when opening or shutting changes the height, for a virtualised list's row. */
  onHeightChange?: () => void;
}

/** One work that left: its name, its makers and date, and when and how it left. */
function LeftWork({ work, isAuthenticated, isViewed, onToggle, toggleDisabled }: {
  work: NoLongerWork;
  isAuthenticated: boolean;
  isViewed: boolean;
  onToggle: () => void;
  toggleDisabled: boolean;
}) {
  const { label, title } = workLeftWords(work.left);
  // The box: none signed out; a tick where the reader has seen it, wherever
  // they ticked it, so it can be taken back; the reason where it left before
  // 1900; a tick where they may mark it seen; else only its room, for a work a
  // curator's list shows before it is published (#2856).
  let box: 'tick' | 'floor' | 'none' | null = null;
  if (isAuthenticated) {
    if (isViewed) box = 'tick';
    else if (!work.left.tickable) box = 'floor';
    else box = work.tickable ? 'tick' : 'none';
  }
  const line = [creatorsBrief(work.artists, work.attributed_artists, work.artists_curated), madeWords(work.made), work.treasure_type].filter(Boolean).join(' · ');
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
      {box === 'tick' && (
        <Checkbox
          size="small"
          checked={isViewed}
          inputProps={{ 'aria-label': isViewed ? `Mark ${work.name} as not seen` : `Mark ${work.name} as seen` }}
          onClick={(event) => { event.stopPropagation(); onToggle(); }}
          disabled={toggleDisabled}
          sx={{ p: 0.25, flexShrink: 0, '&.Mui-checked': { color: 'success.main' } }}
        />
      )}
      {box === 'floor' && (
        // A box that cannot be ticked, its reason on hover and on keyboard focus.
        <Tooltip title={NO_TICK_BEFORE_1900}>
          <Box component="span" tabIndex={0} role="img" aria-label={NO_TICK_BEFORE_1900} sx={{ display: 'inline-flex', flexShrink: 0 }}>
            <Checkbox size="small" disabled tabIndex={-1} inputProps={{ 'aria-hidden': true }} sx={{ p: 0.25 }} />
          </Box>
        </Tooltip>
      )}
      {box === 'none' && <Box sx={{ width: 24, flexShrink: 0 }} />}
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Typography variant="body2" noWrap sx={{ lineHeight: 1.3, color: 'text.secondary' }}>{work.name}</Typography>
        {/* One line, but where a maker is held by attribution, a word the cut would lose (ADR-0320). */}
        {line && (
          <Typography variant="caption" color="text.secondary" noWrap={work.attributed_artists.length === 0} sx={{ display: 'block' }}>{line}</Typography>
        )}
      </Box>
      <Tooltip title={title}>
        <Chip
          label={label}
          size="small"
          variant="outlined"
          color="warning"
          sx={{ height: 18, fontSize: '0.6rem', fontWeight: 700, flexShrink: 0, '& .MuiChip-label': { px: 0.5 } }}
        />
      </Tooltip>
    </Box>
  );
}

export function NoLongerWorks({
  works, isAuthenticated, viewedIds, onToggleViewed, toggleDisabled = false, onHeightChange,
}: NoLongerWorksProps) {
  const [open, setOpen] = useState(false);
  // Before paint, so the row below a virtualised card never draws over it for a frame:
  // on opening or shutting, and when a choice of kinds changes how many works it lists.
  useLayoutEffect(() => {
    onHeightChange?.();
  }, [open, works.length, onHeightChange]);
  if (works.length === 0) return null;
  return (
    <Box sx={{ mt: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
      <ButtonBase
        component="div"
        role="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        sx={{ display: 'flex', width: '100%', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, textAlign: 'inherit' }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, flex: 1 }}>
          {NO_LONGER_HERE} ({works.length})
        </Typography>
        {open ? <ExpandLess fontSize="small" color="action" /> : <ExpandMore fontSize="small" color="action" />}
      </ButtonBase>
      {open && works.map((work) => (
        <LeftWork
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
