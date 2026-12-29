/**
 * What a run asked outside the catalogue and what it paid (#3439), in the
 * run's details: its requests by service, and its paid questions by model.
 * Nothing for a run from before either was kept.
 */

import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { SyncLogDetail } from '../../api/admin';
import { plural } from '../../utils/plural';

type LiveRequests = NonNullable<SyncLogDetail['live_requests']>;
type PaidQuestions = NonNullable<SyncLogDetail['paid_questions']>;

const JEV_HOST = 'api.typesafe.ai';

/**
 * The services as the table names them. The Wikipedias are one line: a run
 * asks sixty of them once each, and which languages those were says nothing.
 * Jev is named, since its address does not say whose it is.
 */
export function servicesOf(byHost: LiveRequests['by_host']): Array<{ name: string; requests: number }> {
  const wikipedias = byHost.filter(({ host }) => host.endsWith('.wikipedia.org'));
  const others = byHost.filter(({ host }) => !host.endsWith('.wikipedia.org')).map(({ host, requests }) => ({ name: host === JEV_HOST ? `Jev (${host})` : host, requests }));
  if (wikipedias.length === 0) return others;
  const requests = wikipedias.reduce((sum, one) => sum + one.requests, 0);
  const name = wikipedias.length === 1 ? wikipedias[0].host : `Wikipedia in ${wikipedias.length} languages`;
  return [...others, { name, requests }].sort((a, b) => b.requests - a.requests);
}

/** A cost in dollars, one under a cent said as that. */
export function costOf(usd: number): string {
  return usd > 0 && usd < 0.01 ? 'under $0.01' : `$${usd.toFixed(2)}`;
}

function Requests({ asked }: { asked: LiveRequests }) {
  return (
    <Box>
      <Typography id="run-requests" variant="subtitle2" component="h3" color="text.secondary">Requests to other services</Typography>
      {asked.total === 0 ? <Typography variant="body2">None.</Typography> : (
        <Table size="small" aria-labelledby="run-requests" sx={{ width: 'auto' }}>
          <TableHead>
            <TableRow>
              <TableCell>Service</TableCell>
              <TableCell align="right">Requests</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {servicesOf(asked.by_host).map(({ name, requests }) => (
              <TableRow key={name}>
                <TableCell>{name}</TableCell>
                <TableCell align="right">{requests.toLocaleString()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

function Paid({ paid }: { paid: PaidQuestions }) {
  return (
    <Box>
      <Typography id="run-paid" variant="subtitle2" component="h3" color="text.secondary">Paid questions to AI models</Typography>
      {paid.length === 0 ? <Typography variant="body2">None.</Typography> : (
        <Table size="small" aria-labelledby="run-paid" sx={{ width: 'auto' }}>
          <TableHead>
            <TableRow>
              <TableCell>Model</TableCell>
              <TableCell align="right">Requests</TableCell>
              <TableCell align="right">Cost</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {paid.map(({ model, calls, usd }) => (
              <TableRow key={model}>
                <TableCell>{model}</TableCell>
                <TableCell align="right">{calls.toLocaleString()}</TableCell>
                <TableCell align="right">{costOf(usd)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Box>
  );
}

export function RunAskedSummary({ log }: { log: Pick<SyncLogDetail, 'live_requests' | 'paid_questions' | 'closing_line'> }) {
  if (!log.live_requests && !log.paid_questions) return null;
  return (
    <Box sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 6, rowGap: 2 }}>
        {log.live_requests && <Requests asked={log.live_requests} />}
        {log.paid_questions && <Paid paid={log.paid_questions} />}
      </Box>
      {/* A run that completed says so in its closing line, right above. */}
      {log.live_requests?.stopped && !log.closing_line && (
        <Typography variant="body2" sx={{ mt: 1 }}>
          The run reached its limit of {plural(log.live_requests.share, 'question')} to Wikipedia, Commons and Wikidata. The next run asks the rest.
        </Typography>
      )}
    </Box>
  );
}
