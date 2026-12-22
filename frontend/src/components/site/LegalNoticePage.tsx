import { Container, Link, Typography } from '@mui/material';
import type { Link as RouterLink } from 'react-router';
import { useDocumentTitle } from '../../hooks/useDocumentTitle';
import { useSiteDetails } from '../../hooks/useSiteDetails';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { ReadFailedNote } from '../shared/ReadFailedNote';
import { EmailLink } from './EmailLink';

/** Who runs this deployment and how to reach them, as its settings say it (#1177). The router's link is handed over, as on the privacy page. */
export function LegalNoticePage({ PageLink }: { PageLink: typeof RouterLink }) {
  useDocumentTitle('Legal notice');
  const { data, isPending, isError, refetch } = useSiteDetails();
  return (
    <Container component="main" maxWidth="sm" sx={{ py: 4 }}>
      <Typography variant="h5" component="h1" gutterBottom>Legal notice</Typography>
      {isPending && <LoadingSpinner />}
      {isError && <ReadFailedNote onRetry={() => void refetch()}>The name of who runs this site did not load.</ReadFailedNote>}
      {data && !data.operatorName && <Typography>The operator of this site has published no legal notice.</Typography>}
      {data?.operatorName && (
        <>
          <Typography>This site is run by:</Typography>
          <Typography component="address" sx={{ my: 2, fontStyle: 'normal', whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
            <strong>{data.operatorName}</strong>
            {data.operatorAddress && `\n${data.operatorAddress}`}
            {data.operatorEmail && <>{'\n'}<EmailLink address={data.operatorEmail} /></>}
          </Typography>
        </>
      )}
      {data && (
        <Typography>
          What the site records about you is on the <Link component={PageLink} to="/privacy">privacy page</Link>.
        </Typography>
      )}
    </Container>
  );
}
