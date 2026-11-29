/**
 * A site's inscription criteria as chips, each named by its short label with its
 * meaning one hover away (`unescoCriteria.ts`). The numeral is the data's key and is
 * never shown (#2648).
 */

import { Chip, Stack, Tooltip } from '@mui/material';
import { parseCriteria } from '../../utils/unescoCriteria';

/** The criteria as stored (`['(ii)', '(iv)']`) or as the source's string (`(ii)(iv)`). */
export function CriteriaChips({ criteria }: { criteria: readonly string[] | string }) {
  const parsed = parseCriteria(typeof criteria === 'string' ? criteria : criteria.join(''));
  if (parsed.length === 0) return <>Not given</>;
  return (
    <Stack direction="row" spacing={0.5} useFlexGap flexWrap="wrap" component="span">
      {parsed.map((criterion) => (
        <Tooltip key={criterion.numeral} title={criterion.meaning ?? 'Not one of the ten criteria UNESCO names'} arrow>
          {/* A tab stop, so the meaning opens from the keyboard as it does on hover. */}
          <Chip
            size="small" variant="outlined" label={criterion.label} tabIndex={0}
            sx={{ cursor: 'help', '&:focus-visible': { outline: 2, outlineColor: 'primary.main', outlineOffset: 1 } }}
          />
        </Tooltip>
      ))}
    </Stack>
  );
}
