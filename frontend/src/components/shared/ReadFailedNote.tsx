/**
 * A read a card or a dialog waited on that failed: what is missing because of
 * it, and a way to ask again. A failure is said, never drawn as the empty
 * answer a successful read can give (#657).
 */

import type { ReactNode } from 'react';
import { Alert, Button, type SxProps, type Theme } from '@mui/material';

export function ReadFailedNote({ children, onRetry, sx }: {
  /** What did not load, and what is missing here because of it. */
  children: ReactNode;
  onRetry: () => void;
  sx?: SxProps<Theme>;
}) {
  return (
    <Alert
      severity="error"
      sx={sx ?? { mb: 1.5 }}
      action={<Button color="inherit" size="small" onClick={onRetry} sx={{ whiteSpace: 'nowrap' }}>Try again</Button>}
    >
      {children}
    </Alert>
  );
}
