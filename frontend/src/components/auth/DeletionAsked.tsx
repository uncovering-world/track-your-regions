import { Container, Paper, Typography } from '@mui/material';
import { ErasureDay } from './ErasureDay';

/** Takes the focus the dialog that asked had, so the statement is read out. */
const takeFocus = (element: HTMLElement | null) => { element?.focus(); };

/** What the Account page is once its account is asked to be deleted (#1176). */
export function DeletionAsked({ erasedAfter }: { erasedAfter: string }) {
  return (
    <Container maxWidth="sm" sx={{ py: 4 }}>
      <Paper variant="outlined" sx={{ p: 3 }}>
        <Typography
          variant="h5" component="h1" gutterBottom tabIndex={-1} ref={takeFocus}
          aria-describedby="deletion-asked" sx={{ outline: 'none' }}
        >
          Your account is hidden
        </Typography>
        <Typography id="deletion-asked" variant="body1">
          You are signed out everywhere, and the account is erased for good after <ErasureDay after={erasedAfter} />.
          To keep it, sign in before then and choose “Keep my account”.
        </Typography>
      </Paper>
    </Container>
  );
}
