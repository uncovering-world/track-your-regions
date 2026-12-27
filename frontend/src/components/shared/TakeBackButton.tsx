/**
 * The button that takes an act of the curation log back, the same on a place's
 * History and on the admin's trail (#958). Its words are `takeBackLabel`'s.
 */

import UndoIcon from '@mui/icons-material/Undo';
import { AnswerButton } from './AnswerButton';

/** A row's one button folds onto two lines, so the column of buttons does not take the values' room. */
const IN_ITS_COLUMN = { whiteSpace: 'normal', textAlign: 'right', maxWidth: 118, lineHeight: 1.3 } as const;

export function TakeBackButton({ label, placeName, busy, onClick, ownLine = false }: {
  label: string;
  /** The place of the row, where a screen lists many: said after the label to who does not see the row. */
  placeName?: string;
  /** A take-back of the screen's is in flight: the pressed one works, the rest wait (#2718). */
  busy: boolean;
  onClick: () => void;
  /** One of several of a row, each on a line of its own. */
  ownLine?: boolean;
}) {
  return (
    <AnswerButton
      size="small"
      aria-label={placeName ? `${label}: ${placeName}` : undefined}
      startIcon={<UndoIcon fontSize="small" />}
      busy={busy}
      onClick={onClick}
      sx={{ py: 0, minHeight: 24, textTransform: 'none', fontSize: '0.8125rem', ...(ownLine ? { display: 'flex' } : IN_ITS_COLUMN) }}
    >
      {label}
    </AnswerButton>
  );
}
