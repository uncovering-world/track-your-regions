/**
 * The quiet lines above the bench, one per answer stepped aside (#2718): "Let in · Statue of
 * Liberty (Seattle)", with a small spinner while the server works and a tick once it has said
 * yes. A line goes once the queue has been read again. It is not a second notice: the notice at
 * the top of the page still says what an answer did beyond itself.
 */

import { Box } from '@mui/material';
import type { AsideLine } from '../../hooks/useReviewAnswer';
import { AnswerSpinner } from '../shared/AnswerButton';
import { SPOKEN_ONLY } from '../shared/CopyButton';

export function SteppedAside({ lines }: { lines: readonly AsideLine[] }) {
  if (lines.length === 0) return null;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mb: 1.5 }}>
      {lines.map(line => (
        <Box
          key={line.id}
          role="status"
          sx={{
            display: 'flex', gap: 1.25, alignItems: 'center', minWidth: 0, fontSize: 14,
            color: 'text.secondary', border: 1, borderColor: 'divider', borderRadius: 2,
            px: 2.5, py: 1, opacity: 0.8,
          }}
        >
          <Box component="span" sx={{ flex: 'none', width: 14, display: 'inline-flex', justifyContent: 'center' }}>
            {line.saved ? <span aria-hidden>✓</span> : <AnswerSpinner />}
          </Box>
          <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
            <Box component="span" sx={{ color: 'text.primary', fontWeight: 500 }}>{line.said}</Box>
            {' · '}{line.row.name}
            {/* Said to a screen reader, which hears no spinner and no tick. */}
            <Box component="span" sx={SPOKEN_ONLY}>{line.saved ? ', saved' : ', saving'}</Box>
          </Box>
        </Box>
      ))}
    </Box>
  );
}
