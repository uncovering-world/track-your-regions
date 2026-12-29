/**
 * Sync History Panel
 *
 * Shows history of sync operations with details.
 */

import { useState } from 'react';
import {
  Box,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  Chip,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  CircularProgress,
  TablePagination,
  Alert,
  Tooltip,
} from '@mui/material';
import SuccessIcon from '@mui/icons-material/CheckCircle';
import ErrorIcon from '@mui/icons-material/Error';
import WarningIcon from '@mui/icons-material/Warning';
import InfoIcon from '@mui/icons-material/Info';
import CancelIcon from '@mui/icons-material/Cancel';
import { useQuery } from '@tanstack/react-query';
import { getSyncLogs, getSyncLogDetails, type SyncLog } from '../../api/admin';
import { formatDateTime, formatDuration } from '../../utils/dateFormat';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { SyncChangeList } from './SyncChangeList';
import { dumpDate } from './DumpBuildProgress';
import { ComponentItemsSummary } from './ComponentItemsSummary';
import { RunAskedSummary } from './RunAskedSummary';
import { leadingNameOf } from '../../utils/displayName';
import { queryKeys } from '../../api/queryKeys';

export function SyncHistoryPanel() {
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [selectedLog, setSelectedLog] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.syncLogs(page, rowsPerPage),
    queryFn: () => getSyncLogs(undefined, rowsPerPage, page * rowsPerPage),
  });

  const handleChangePage = (_event: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: React.ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  if (isLoading) {
    return <LoadingSpinner padding={4} />;
  }

  return (
    <Box>
      <Typography variant="h4" gutterBottom>
        Sync History
      </Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        View past sync operations and their results.
      </Typography>

      <TableContainer component={Paper}>
        <Table>
          <TableHead>
            <TableRow>
              <TableCell>Status</TableCell>
              <TableCell>Source</TableCell>
              <TableCell>Started</TableCell>
              <TableCell>Duration</TableCell>
              <TableCell align="right">Fetched</TableCell>
              <TableCell align="right">Created</TableCell>
              <TableCell align="right">Updated</TableCell>
              <TableCell align="right">Held</TableCell>
              <TableCell align="right">Errors</TableCell>
              <TableCell>Triggered By</TableCell>
              <TableCell></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {data?.logs.map((log) => (
              <SyncLogRow
                key={log.id}
                log={log}
                onViewDetails={() => setSelectedLog(log.id)}
              />
            ))}
            {(!data?.logs || data.logs.length === 0) && (
              <TableRow>
                <TableCell colSpan={11} align="center">
                  <Typography color="text.secondary" sx={{ py: 4 }}>
                    No sync history found
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <TablePagination
          rowsPerPageOptions={[5, 10, 25]}
          component="div"
          count={data?.total || 0}
          rowsPerPage={rowsPerPage}
          page={page}
          onPageChange={handleChangePage}
          onRowsPerPageChange={handleChangeRowsPerPage}
        />
      </TableContainer>

      {/* Details Dialog */}
      <SyncLogDialog logId={selectedLog} onClose={() => setSelectedLog(null)} />
    </Box>
  );
}

interface SyncLogRowProps {
  log: SyncLog;
  onViewDetails: () => void;
}

/**
 * Which pass a later run belongs to (ADR-0132): it read the gather its
 * pass's first run made, and the list keeps the two together.
 */
export function PassNote({ log }: { log: Pick<SyncLog, 'pass_log_id' | 'pass_source_name'> }) {
  if (log.pass_log_id === null) return null;
  return (
    <Typography variant="caption" color="text.secondary" display="block">
      One pass with the {log.pass_source_name ?? 'first'} run #{log.pass_log_id}, from its gather
    </Typography>
  );
}

/**
 * Readership's fold as the run history says it (#2415): which redirects its
 * twelve months were folded with, by their dump date, and how many months
 * each where a refold was halfway. Nothing for a copy whose date says it all.
 */
export function foldWords(revision: string | null): string {
  if (!revision) return '';
  const folds = revision.split(',').map(fold => {
    const [build, months] = fold.split('×');
    const date = build.split('@')[1];
    return { said: date ? `the redirects of ${dumpDate(date, 'day')}` : 'no redirects', months: Number(months) };
  });
  if (folds.length === 1) return `, folded with ${folds[0].said}`;
  const parts = folds.map((fold, i) => `${i === 0 ? fold.said : fold.said.replace('the redirects of ', '')} (${fold.months}${i === 0 ? ' months' : ''})`);
  return `, folded with ${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`;
}

/**
 * The copies a run read (#2415): the dump date of each, as it stood when the
 * run started. Two runs compared against each other stand on the same inputs
 * when these match.
 */
export function CopiesReadNote({ log }: { log: Pick<SyncLog, 'copies_read'> }) {
  if (!log.copies_read || log.copies_read.length === 0) return null;
  return (
    <Tooltip title={<>{log.copies_read.map(copy => (
      <div key={copy.dump}>{copy.title}: {dumpDate(copy.dumpDate, copy.datedBy)}{foldWords(copy.revision)}</div>
    ))}</>}>
      <Typography variant="caption" color="text.secondary" display="block" tabIndex={0}>
        Read {log.copies_read.length === 1 ? 'one copy' : `${log.copies_read.length} copies`} of the public dumps
      </Typography>
    </Tooltip>
  );
}

function SyncLogRow({ log, onViewDetails }: SyncLogRowProps) {
  const getStatusChip = () => {
    switch (log.status) {
      case 'success':
        return <Chip icon={<SuccessIcon />} label="Success" color="success" size="small" />;
      case 'partial':
        return <Chip icon={<WarningIcon />} label="Partial" color="warning" size="small" />;
      case 'failed':
        return <Chip icon={<ErrorIcon />} label="Failed" color="error" size="small" />;
      case 'cancelled':
        return <Chip icon={<CancelIcon />} label="Cancelled" color="default" size="small" />;
      case 'running':
        return <Chip icon={<CircularProgress size={14} />} label="Running" color="primary" size="small" />;
      default:
        return <Chip label={log.status} size="small" />;
    }
  };


  return (
    <TableRow hover>
      <TableCell>{getStatusChip()}</TableCell>
      <TableCell>
        {log.source_name}
        {log.mode === 'preview' && (
          <Chip label="Preview" size="small" color="info" variant="outlined" sx={{ ml: 1 }} />
        )}
        <PassNote log={log} />
        <CopiesReadNote log={log} />
      </TableCell>
      <TableCell>{formatDateTime(log.started_at)}</TableCell>
      <TableCell>{formatDuration(log.started_at, log.completed_at)}</TableCell>
      <TableCell align="right">{log.total_fetched.toLocaleString()}</TableCell>
      <TableCell align="right">{log.total_created.toLocaleString()}</TableCell>
      <TableCell align="right">
        {log.total_updated.toLocaleString()}
        {/* Not on a lost record, on a run a restart stopped or on one still
            going: each counted the new way and has no changeset for a reason
            of its own, which its card says. Starring them here would have the
            list and the card disagree about one run. */}
        {!log.has_changeset && !log.changeset_lost && !log.stopped_by_restart && log.status !== 'running'
          && log.total_updated > 0 && (
          <Tooltip title="Counted every row touched, not only those that changed — not comparable with later runs">
            <Typography component="span" color="text.secondary" sx={{ ml: 0.5 }}>*</Typography>
          </Tooltip>
        )}
      </TableCell>
      <TableCell align="right">
        {/* A chip above zero, like Errors, because it is the same kind of
            number: how much of this run is still waiting on a person. Without
            it a gated run reads "Updated 0" here and nothing else (#523). */}
        {log.total_held > 0 ? (
          <Chip label={log.total_held.toLocaleString()} color="warning" size="small" />
        ) : (
          '0'
        )}
      </TableCell>
      <TableCell align="right">
        {log.total_errors > 0 ? (
          <Chip label={log.total_errors} color="error" size="small" />
        ) : (
          '0'
        )}
      </TableCell>
      <TableCell>{leadingNameOf(log.triggered_by_name) ?? 'An admin'}</TableCell>
      <TableCell>
        <IconButton aria-label="View run details" size="small" onClick={onViewDetails}>
          <InfoIcon />
        </IconButton>
      </TableCell>
    </TableRow>
  );
}

interface SyncLogDialogProps {
  logId: number | null;
  onClose: () => void;
}

/**
 * What a run declined to do, and why: one line per guard that refused it.
 *
 * Three guards leave a reason on the log row. Missing detection guards the
 * objects — a listing's floor — withdrawal guards a museum's works — the
 * pool's floor (ADR-0044) — and the admission sweep guards the places the
 * kind's own rule would delist (ADR-0024). Kept apart rather than folded into
 * one sentence because they answer different questions, "did anything get
 * delisted", "did anything leave a museum" and "was the rule applied to what
 * the run admitted", and a museum run always carries the first (its source is
 * ranked) while carrying the others only on a run that went wrong or saw too
 * little. Folded, those would hide behind the first on every run.
 *
 * Exported for its test, like `changesetNote`: the lines are the whole of what
 * the card says about a refusal.
 */
export function skippedNotes(log: SyncLog): Array<{ label: string; reason: string }> {
  const notes: Array<{ label: string; reason: string }> = [];
  if (log.detection_skipped_reason) {
    notes.push({ label: 'Missing detection skipped', reason: log.detection_skipped_reason });
  }
  if (log.withdrawal_skipped_reason) {
    notes.push({ label: 'Withdrawals skipped', reason: log.withdrawal_skipped_reason });
  }
  if (log.admission_sweep_skipped_reason) {
    notes.push({ label: 'Admission sweep skipped', reason: log.admission_sweep_skipped_reason });
  }
  return notes;
}

/**
 * Why a run's per-object record is missing or short, which is not one question
 * but five.
 *
 * A missing changeset means "no record kept", and that has separate causes with
 * separate consequences: a run from before this slice existed, a run whose
 * changeset write failed minutes ago, and a run that legitimately had nothing
 * to record. Only the first says anything about what `Changed` means. The
 * fourth is a record that is there and short: the insert goes in batches of
 * 500 with no transaction around them, so a failure on the third batch of run
 * 68's 1272 rows leaves a thousand committed under the same lost-changeset
 * marker, and `has_changeset` alone cannot tell that list from a whole one.
 * The fifth is a run the server was restarted under, which never got to
 * write one, and a run still going has not written its yet.
 */
export function changesetNote(log: SyncLog) {
  // A run still going writes its counters as it goes and its changeset only
  // at its close (#1131).
  if (log.status === 'running') {
    return (
      <Alert severity="info" sx={{ mb: 2 }}>
        This run is still going: the counters below are how far it has got, and its per-object
        record is written when it ends.
      </Alert>
    );
  }

  // A run the server was restarted under kept its changeset in memory until
  // its close, which never came, while its counters were written as it went
  // (#1131). Asked first: read off `has_changeset` and the counters, it is a
  // run from before change provenance.
  if (log.stopped_by_restart) {
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        The server was restarted under this run, so it stopped where the counters below say, and
        its per-object record never left memory: there is no breakdown of what it did.
      </Alert>
    );
  }

  // `changeset_lost` is the server's reading of the marker the run leaves, and
  // it is proof where the counters and `has_changeset` are inference:
  // `recordSyncChanges` inserts in batches and an empty changeset cannot
  // throw, so the marker is only ever stamped when records existed and did
  // not land — some, or all of them. Asked first for that reason, ahead even
  // of `has_changeset`: a partial landing has rows to list, and a list drawn
  // over them with no note reads as the whole run beside a Held tile saying
  // 1,272. And a gated run from before migration 038 that held every row and
  // lost its record has every counter at 0 — the migration leaves marker runs
  // unfilled — so read off the counters alone it would say nothing at all
  // under a Held tile of 0, which is the conflation this function exists to
  // prevent.
  if (log.changeset_lost) {
    return (
      <Alert severity="warning" sx={{ mb: 2 }}>
        {log.has_changeset ? (
          <>This run&apos;s per-object record could not be written in full: the breakdown at the
            bottom is missing the rows that did not land, and its total counts only those that
            did. The counters below are the run&apos;s own. See the error details.</>
        ) : (
          <>This run&apos;s per-object record could not be written, so the breakdown is missing
            even though the counters below are real. See the error details.</>
        )}
      </Alert>
    );
  }

  if (log.has_changeset) return null;

  // Every counter a stored row could stand behind, the two refusals included,
  // so that a run that only refused things is not called a run with nothing
  // to record.
  const touched = log.total_created + log.total_updated + log.total_missing
    + log.total_held + log.total_curated_conflicts;
  if (touched === 0) return null; // nothing happened; "no changes" is accurate

  return (
    <Alert severity="info" sx={{ mb: 2 }}>
      Run predates change provenance, so it kept no per-object record.
      {log.total_updated > 0 && (
        <> Its <strong>Changed</strong> figure also counts every row the sync touched, whether or
          not a field differed — later runs count only rows that actually changed, so the two are
          not comparable.</>
      )}
    </Alert>
  );
}

function Tile({ value, label, bg }: { value: number; label: string; bg: string }) {
  return (
    <Box sx={{ p: 2, bgcolor: bg, borderRadius: 1 }}>
      <Typography variant="h6" component="div" sx={{ fontSize: '2rem', lineHeight: 1.2 }}>{value.toLocaleString()}</Typography>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
    </Box>
  );
}

function SyncLogDialog({ logId, onClose }: SyncLogDialogProps) {
  const { data: log, isLoading } = useQuery({
    queryKey: queryKeys.admin.syncLog(logId),
    queryFn: () => getSyncLogDetails(logId!),
    enabled: !!logId,
  });

  return (
    <Dialog open={!!logId} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>Sync Log Details</DialogTitle>
      {/* In the tab order, so that the keyboard scrolls a long run's details. */}
      <DialogContent tabIndex={0}>
        {isLoading && <LoadingSpinner padding={4} />}
        {!isLoading && log && (
          <Box>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: '1fr 1fr', mb: 3 }}>
              <Box>
                <Typography variant="subtitle2" color="text.secondary">Source</Typography>
                <Typography>{log.source_name}</Typography>
                <PassNote log={log} />
              </Box>
              <Box>
                <Typography variant="subtitle2" color="text.secondary">Status</Typography>
                <Typography>{log.status}</Typography>
              </Box>
              <Box>
                <Typography variant="subtitle2" color="text.secondary">Started</Typography>
                <Typography>{formatDateTime(log.started_at)}</Typography>
              </Box>
              <Box>
                <Typography variant="subtitle2" color="text.secondary">Completed</Typography>
                <Typography>{formatDateTime(log.completed_at ?? null)}</Typography>
              </Box>
            </Box>

            {log.mode === 'preview' && (
              <Chip label="Preview — nothing was written" color="info" sx={{ mb: 2 }} />
            )}

            {changesetNote(log)}

            {/* Three columns for nine tiles. Held sits right after Unchanged: it
                counts the rows waiting on a person, beside their own bucket,
                Unchanged where nothing was written and Changed where something
                passed beside the hold (#523, #1719). */}
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(3, 1fr)', mb: 3 }}>
              <Tile value={log.total_fetched} label="Fetched" bg="grey.100" />
              <Tile value={log.total_created} label="Created" bg="success.light" />
              <Tile value={log.total_updated} label="Changed" bg="info.light" />
              <Tile value={log.total_unchanged} label="Unchanged" bg="grey.100" />
              <Tile value={log.total_held} label="Held" bg={log.total_held > 0 ? 'warning.light' : 'background.shade100'} />
              <Tile value={log.total_missing} label="Missing" bg={log.total_missing > 0 ? 'warning.light' : 'background.shade100'} />
              <Tile value={log.total_curated_conflicts} label="Conflicts" bg={log.total_curated_conflicts > 0 ? 'warning.light' : 'background.shade100'} />
              <Tile value={log.total_filtered} label="Filtered" bg="grey.100" />
              <Tile value={log.total_errors} label="Errors" bg={log.total_errors > 0 ? 'error.light' : 'background.shade100'} />
            </Box>

            {log.closing_line && (
              <Typography variant="body2" sx={{ mb: 2, overflowWrap: 'anywhere' }}>{log.closing_line}</Typography>
            )}

            {skippedNotes(log).map(({ label, reason }) => (
              <Typography key={label} variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                {label}: {reason}
              </Typography>
            ))}

            <RunAskedSummary log={log} />

            {log.component_items && <ComponentItemsSummary items={log.component_items} />}

            {log.has_changeset && <SyncChangeList logId={log.id} />}

            {log.error_details && log.error_details.length > 0 && (
              <Box>
                <Typography variant="subtitle2" color="text.secondary" sx={{ mb: 1 }}>
                  Error Details
                </Typography>
                <Box
                  sx={{
                    maxHeight: 200,
                    overflow: 'auto',
                    bgcolor: 'grey.100',
                    p: 2,
                    borderRadius: 1,
                    fontFamily: 'monospace',
                    fontSize: '0.875rem',
                  }}
                >
                  {log.error_details.map((err, i) => (
                    <Box key={i} sx={{ mb: 1 }}>
                      {JSON.stringify(err)}
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
