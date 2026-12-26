/**
 * The button that takes an act of the curation log back, the same on a place's
 * History and on the admin's trail (#958). Its words are `takeBackLabel`'s.
 */

import UndoIcon from '@mui/icons-material/Undo';
import { AnswerButton } from './AnswerButton';

export function TakeBackButton({ label, busy, onClick, ownLine = false }: {
  label: string;
  /** A take-back of the screen's is in flight: the pressed one works, the rest wait (#2718). */
  busy: boolean;
  onClick: () => void;
  /** One of several of a row, each on a line of its own. */
  ownLine?: boolean;
}) {
  return (
    <AnswerButton
      size="small"
      startIcon={<UndoIcon fontSize="small" />}
      busy={busy}
      onClick={onClick}
      sx={{ py: 0, textTransform: 'none', fontSize: '0.7rem', ...(ownLine ? { display: 'flex' } : {}) }}
    >
      {label}
    </AnswerButton>
  );
}
