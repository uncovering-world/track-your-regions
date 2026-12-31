import { Box, Checkbox, Chip, Tooltip, Typography } from '@mui/material';
import type { NoLongerWork } from '../../api/experiences';
import { creatorsBrief } from '../../utils/creatorList';
import { madeWords } from './periodWords';
import { NO_TICK_BEFORE_1900, workLeftWords } from './noLongerWords';

/** One work that left: its name, its makers and date, and when and how it left. */
export function LeftWork({ work, isAuthenticated, isViewed, onToggle, toggleDisabled }: {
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
