import { Container, Paper, Typography } from '@mui/material';
import { takeFocus } from '../../utils/takeFocus';
import { ErasureDay } from './ErasureDay';

/** What the Account page is once its account is asked to be deleted (#1176). Its heading takes the focus the dialog that asked had. */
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
