/**
 * The pressed answer and the refused one, as every answer on the review page and in the curate
 * dialog draws them (#2718, `useReviewAnswer`).
 *
 * The button knows it was the one pressed: it marks itself on its own click and keeps a small
 * spinner beside its label for as long as the card's answer is in flight, while the card's
 * other answers, handed the same `busy`, are disabled. So a card swaps `Button disabled={busy}`
 * for `AnswerButton busy={busy}` and names no key per button.
 */

import { useState, type MouseEvent } from 'react';
import { Box, Button, CircularProgress, type ButtonProps } from '@mui/material';

/**
 * Whether this button is the one that sent the card's answer. It is marked by its own press
 * and cleared when the card's answer settles.
 */
export function usePressedAnswer(busy: boolean): { working: boolean; disabled: boolean; mark: () => void } {
  const [pressed, setPressed] = useState(false);
  const [wasBusy, setWasBusy] = useState(busy);
  if (wasBusy !== busy) {
    setWasBusy(busy);
    if (!busy) setPressed(false);
  }
  return { working: busy && pressed, disabled: busy && !pressed, mark: () => setPressed(true) };
}

/** The spinner a working answer shows before its label, which stays. */
export function AnswerSpinner() {
  return <CircularProgress size={14} color="inherit" aria-hidden />;
}

/** A button that records an answer: a spinner while it is the one being saved, disabled while another is. */
export function AnswerButton({ busy, disabled, onClick, startIcon, sx, ...props }: ButtonProps & { busy: boolean }) {
  const { working, disabled: other, mark } = usePressedAnswer(busy);
  return (
    <Button
      {...props}
      disabled={Boolean(disabled) || other}
      aria-busy={working || undefined}
      startIcon={working ? <AnswerSpinner /> : startIcon}
      sx={working ? [{ cursor: 'progress' }, ...(Array.isArray(sx) ? sx : [sx])] : sx}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        // A second press while it works sends nothing: the card's answer drops it too.
        if (working) return;
        mark();
        onClick?.(event);
      }}
    >
      {props.children}
    </Button>
  );
}

/**
 * Why an answer was not saved, on the card it was given on: one plain line, in the ink and the
 * grey of the value readers see, never a new colour.
 */
export function AnswerRefusal({ reason }: { reason: string | null }) {
  if (!reason) return null;
  return (
    <Box
      role="alert"
      sx={{
        my: 1.5, px: 1.5, py: 1, fontSize: 14, borderLeft: 3, borderColor: 'text.primary',
        bgcolor: 'action.hover', borderRadius: '0 6px 6px 0',
      }}
    >
      <Box component="span" sx={{ fontWeight: 600 }}>Not saved.</Box> {reason}
    </Box>
  );
}
