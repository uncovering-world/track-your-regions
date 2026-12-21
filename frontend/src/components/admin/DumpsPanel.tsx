/**
 * The public dumps the catalogue reads (ADR-0101, #1433), grouped by who
 * publishes them: for each, what it holds, how its last build ended, and a
 * button that reads its newest complete file from the host and verifies it.
 * Earlier builds open under the row. A dump something is built from (the
 * local Wikidata subset, #1434; readership, #1436; English Wikipedia's
 * structure, #1440) also has a button that builds it, and its row says which
 * dump the build in place was made from. Such a dump can also cut a
 * sample of its local copy and try the build on it, which keeps nothing and
 * says what it kept and how long each step took (#1527). A button queues the build for
 * the dump worker (ADR-0106); the row follows it through its ledger row until
 * it ends, whatever restarts the backend in between.
 */

import { Fragment, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip, Collapse, IconButton, LinearProgress, ListItemText, Menu, MenuItem,
  Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cancelDumpBuild, getDumps, startDumpBuild, startDumpKeep, startDumpRederive, startDumpSample, startDumpTrial,
  type DumpBuild, type DumpBuildFrom, type DumpBuildProgress, type DumpsDumpsItem,
} from '../../api/admin/dumps';
import { queryKeys } from '../../api/queryKeys';
import { DumpArchiveLine } from './DumpArchiveLine';
import { DumpScheduleLine } from './DumpScheduleLine';
import { BuildProgressDetails, compact, dumpDate, inFlight, size } from './DumpBuildProgress';
import { CopyCard } from './CopyCard';
import { InputOfLine, Kept, LocalCopy, OUTCOME, REDERIVE_WORDS, SampleLine } from './DumpRowLines';
import { formatDateTime, formatDuration, formatRelativeTime } from '../../utils/dateFormat';

/** One column grid for every table on the page, so the groups and the earlier builds line up. */
const COLUMN_WIDTHS = ['30%', '18%', '10%', '8%', '7%', '11%', '16%'];

function Columns() {
  return <colgroup>{COLUMN_WIDTHS.map((width, i) => <col key={i} style={{ width }} />)}</colgroup>;
}

/**
 * Whether a build read the dump's own file, which its host's checksum or size
 * verifies: not a keeping build that brought a kept copy forward from its own
 * source (the OpenStreetMap layer's current planet).
 */
const readsTheDump = (build: DumpBuild) => (build.kind === 'verify' || build.kind === 'keep') && !build.broughtForward;

/** What a build that ended well is called, by what it did; one that read the dump is verified, and a re-derive says what it made (`REDERIVE_WORDS`). */
const DONE: Partial<Record<DumpBuild['kind'], string>> = { sample: 'Cut', trial: 'Tried' };

/** What a dump's re-derive makes again, which names it; undefined where the dump has none. */
type Rederives = NonNullable<DumpsDumpsItem['keeps']>['rederives'] | undefined;

/** What a verified build was checked against, in the words of the check; the other kinds read no file of the host's. */
function checkedBy(build: DumpBuild): string {
  if (build.status !== 'success' || !readsTheDump(build)) return '—';
  return build.checksumKind ? `${build.checksumKind} matched` : 'size matched';
}

/** What a build's chip says: the kind's own word for one that ended well, *Built* for one that read no file of the host's. */
export function outcomeLabel(build: DumpBuild, rederives?: Rederives): string {
  if (build.status !== 'success') return OUTCOME[build.status].label;
  if (build.kind === 'rederive') return REDERIVE_WORDS[rederives ?? 'subset'].done;
  if (DONE[build.kind]) return DONE[build.kind]!;
  return readsTheDump(build) ? OUTCOME.success.label : 'Built';
}

/**
 * What a build that did not end well says beyond its chip, or nothing: a
 * reason that only restates the chip (*Cancelled.* beside *Cancelled*) says
 * nothing more (#1494).
 */
export function reasonBeyondChip(build: DumpBuild): string | null {
  if (build.status === 'success' || !build.error) return null;
  const fold = (text: string) => {
    let t = text.trim().toLowerCase();
    while (t.endsWith('.') || t.endsWith('!')) t = t.slice(0, -1);
    return t;
  };
  return fold(build.error) === fold(outcomeLabel(build)) ? null : build.error;
}

/** A build's chip and when it ended, and, under them, why it failed: the reason stays with the status it explains. */
function Outcome({ build, rederives }: { build: DumpBuild; rederives?: Rederives }) {
  const when = build.finishedAt ?? build.startedAt;
  const reason = reasonBeyondChip(build);
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Chip
          size="small"
          label={outcomeLabel(build, rederives)}
          color={OUTCOME[build.status].color}
        />
        <Tooltip title={formatDateTime(when)}>
          <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>{formatRelativeTime(when)}</Typography>
        </Tooltip>
      </Box>
      {build.queuedBy && (
        // Who queued it (ADR-0195), so a log of builds the schedule started reads apart from an admin's.
        <Typography variant="caption" color="text.secondary" display="block">
          {build.queuedBy === 'schedule' ? 'Queued by the schedule' : 'Started by an admin'}
        </Typography>
      )}
      {reason && <Typography variant="caption" color="error" display="block" sx={{ mt: 0.5 }}>{reason}</Typography>}
    </Box>
  );
}

/** A build's size, or the local copy's it read where it measured none, or a dash where nothing was measured. */
function BuildSize({ bytes, copyBytes }: { bytes: number; copyBytes: number }) {
  if (bytes > 0) return <>{size(bytes)}</>;
  if (copyBytes === 0) return <>—</>;
  return (
    <Tooltip title="The local copy this build read; the build ended before it measured the file">
      <span>{size(copyBytes)}</span>
    </Tooltip>
  );
}

/** The numbers of one build, as cells: the dump's date, its size, its lines, what verified it. */
function BuildFigures({ build, datedBy, localCopy }: {
  build: DumpBuild; datedBy: DumpsDumpsItem['datedBy']; localCopy?: DumpsDumpsItem['localCopy'];
}) {
  // A build that read the local copy and measured nothing still read a file of a known size (#1494):
  // the copy it named, not any build on disk, since a download to disk is `local` too.
  const copyBytes = build.bytes === 0 && localCopy && build.fileName === localCopy.fileName ? localCopy.bytes : 0;
  return (
    <>
      <TableCell>
        {build.dumpDate
          ? <Tooltip title={build.fileName ?? ''}><span>{dumpDate(build.dumpDate, datedBy)}</span></Tooltip>
          : '—'}
      </TableCell>
      <TableCell align="right"><BuildSize bytes={build.bytes} copyBytes={copyBytes} /></TableCell>
      <TableCell align="right">
        <Tooltip title={`${build.lines.toLocaleString('en')} lines`}>
          <span>{build.lines > 0 ? compact.format(build.lines) : '—'}</span>
        </Tooltip>
      </TableCell>
      <TableCell>{checkedBy(build)}</TableCell>
    </>
  );
}

function ProgressCells({ progress }: { progress: DumpBuildProgress }) {
  return (
    <TableCell colSpan={5}>
      <BuildProgressDetails progress={progress} />
    </TableCell>
  );
}

function howBuilt(build: DumpBuild, rederives: Rederives): string {
  if (build.kind === 'rederive') return REDERIVE_WORDS[rederives ?? 'subset'].how;
  if (build.kind === 'sample') return 'Sample cut from the local copy';
  if (build.kind === 'trial') return 'Trial on the sample, kept nothing';
  if (build.broughtForward) return 'Brought forward from what is kept';
  // `local` is a build that reads a file on the server's disk, downloaded for it or kept from before.
  return build.mode === 'local' ? 'From a copy on disk' : 'Streamed from the host';
}

function EarlierBuilds({ builds, dump }: { builds: DumpBuild[]; dump: DumpsDumpsItem }) {
  return (
    <Table size="small" sx={{ mb: 1, tableLayout: 'fixed' }}>
      <Columns />
      <TableBody>
        {builds.map(build => (
          <TableRow key={build.id} sx={{ verticalAlign: 'top', '& > td': { color: 'text.secondary' } }}>
            <TableCell>
              {howBuilt(build, dump.keeps?.rederives)}
              {build.finishedAt && `${build.status === 'success' ? ' in' : ', ended after'} ${formatDuration(build.startedAt, build.finishedAt)}`}
              {build.outcome && <Typography variant="caption" display="block">{build.outcome}</Typography>}
            </TableCell>
            <TableCell><Outcome build={build} rederives={dump.keeps?.rederives} /></TableCell>
            <BuildFigures build={build} datedBy={dump.datedBy} />
            <TableCell />
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

/** One thing a dump's row can start: its words, what it does, and the call. */
interface RowAction {
  label: string;
  hint: string;
  run: () => void;
  disabled: boolean;
}

/**
 * What a dump's row can start, the one a person most often wants first: a dump
 * something is built from builds its newest file, any other verifies it. The
 * rest follow in the order the panel always listed them.
 */
export function rowActions(input: {
  dump: DumpsDumpsItem; copy: DumpsDumpsItem['localCopy']; copyDate: string | null; replaces: string;
  verify: () => void; build: (from: DumpBuildFrom) => void; rederive: () => void; cutSample: () => void; trial: () => void;
  pending: boolean;
}): RowAction[] {
  const { dump, copy, copyDate, replaces, pending } = input;
  const verify: RowAction = {
    label: 'Verify newest', run: input.verify, disabled: pending,
    hint: replaces || 'Download the newest file and check that it arrived whole',
  };
  const out: RowAction[] = [];
  if (dump.keeps) {
    out.push({ label: 'Build newest', run: () => input.build('newest'), disabled: pending, hint: replaces || 'Build from the newest file of the dump' });
    out.push(verify);
  } else {
    out.push(verify);
  }
  if (dump.keeps?.fromCopy && copy) {
    out.push({
      label: `Build ${copyDate} copy`, run: () => input.build('local'), disabled: pending,
      hint: `Build from ${copy.fileName} (${size(copy.bytes)}) without downloading the newest dump`,
    });
  }
  if (dump.keeps?.built && dump.keeps.rederives) {
    const { label, hint } = REDERIVE_WORDS[dump.keeps.rederives];
    out.push({ label, hint, run: input.rederive, disabled: pending });
  }
  if (dump.keeps?.samples && copy) {
    out.push({
      label: 'Cut a sample', run: input.cutSample, disabled: pending,
      hint: `Copy the first part of ${copy.fileName} into a small file of its own, so a change to the build can be tried in minutes instead of hours`,
    });
  }
  if (dump.keeps?.samples && dump.sample) {
    out.push({
      label: 'Try the build', run: input.trial, disabled: pending,
      hint: 'Run every step of the build on the sample, say what it kept and how long each step took, then throw the result away. The subset the runs read is not touched.',
    });
  }
  return out;
}

/** A row's actions on one line: the first as a button, the rest in a menu, so the row keeps one height (#1494). */
function RowActions({ actions }: { actions: RowAction[] }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [first, ...rest] = actions;
  if (!first) return null;
  return (
    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <Tooltip title={first.hint}>
        <span><Button size="small" variant="outlined" onClick={first.run} disabled={first.disabled}>{first.label}</Button></span>
      </Tooltip>
      {rest.length > 0 && (
        <>
          <IconButton size="small" aria-label="More actions" onClick={(e) => setAnchor(e.currentTarget)}>
            <MoreVertIcon fontSize="small" />
          </IconButton>
          <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
            {rest.map((action) => (
              <MenuItem
                key={action.label}
                disabled={action.disabled}
                onClick={() => { setAnchor(null); action.run(); }}
                sx={{ maxWidth: 420, whiteSpace: 'normal' }}
              >
                <ListItemText primary={action.label} secondary={action.hint} />
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
    </Box>
  );
}

function DumpRow({ dump, readBy }: { dump: DumpsDumpsItem; readBy?: DumpsDumpsItem }) {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.admin.dumps });
  const start = useMutation({ mutationFn: (from: DumpBuildFrom) => startDumpBuild(dump.key, from), onSettled: refresh });
  const keep = useMutation({ mutationFn: (from: DumpBuildFrom) => startDumpKeep(dump.key, from), onSettled: refresh });
  const rederive = useMutation({ mutationFn: () => startDumpRederive(dump.key), onSettled: refresh });
  const cutSample = useMutation({ mutationFn: () => startDumpSample(dump.key), onSettled: refresh });
  const trial = useMutation({ mutationFn: () => startDumpTrial(dump.key), onSettled: refresh });
  const copy = dump.localCopy;
  const copyDate = copy ? dumpDate(copy.date, dump.datedBy) : null;
  // A newer file of a daily dump replaces the local copy: once verified, or first when the disk cannot hold both.
  const replaces = copy && dump.datedBy === 'day'
    ? `Downloads the newest dump if it is newer than the local copy of ${copyDate}. That copy is removed once the new one is verified, or before the download if the disk cannot hold both.`
    : '';
  const cancel = useMutation({ mutationFn: () => cancelDumpBuild(dump.key), onSettled: refresh });
  const [open, setOpen] = useState(false);
  const running = inFlight(dump.progress);
  // The build in flight is the progress cell; the rows are the builds that ended. A re-derive,
  // a sample and a trial read none of the host's files, and the re-derive and the trial have
  // their own lines.
  const ended = dump.builds.filter(build => build.status !== 'running');
  // The row's build is the newest verify or keep, a keep that brought a kept copy forward included.
  const last = ended.find(build => build.kind === 'verify' || build.kind === 'keep');
  const derived = ended.find(build => build.kind === 'rederive');
  const tried = ended.find(build => build.kind === 'trial');
  const earlier = ended.filter(build => build !== last);
  const newest = ended[0];
  const refused = start.error ?? keep.error ?? rederive.error ?? cutSample.error ?? trial.error;
  // A refused start is the answer to a button, so it stands under the actions; a failed build's
  // reason stands under its chip (`Outcome`), and one of a build the row shows no chip for
  // (a re-derive, a sample, a trial) under the actions too.
  const unshownFailure = !running && newest && newest !== last ? reasonBeyondChip(newest) : null;
  const problem = refused ? (refused as Error).message : unshownFailure;
  const ruled = !open;
  const actions = rowActions({
    dump, copy, copyDate, replaces,
    verify: () => start.mutate('newest'), build: (from) => keep.mutate(from),
    rederive: () => rederive.mutate(), cutSample: () => cutSample.mutate(), trial: () => trial.mutate(),
    pending: start.isPending || keep.isPending || rederive.isPending || cutSample.isPending || trial.isPending,
  });
  return (
    <Fragment>
      <TableRow sx={{ verticalAlign: 'top', '& > td': ruled ? {} : { borderBottom: 'none' } }}>
        <TableCell>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, pl: dump.inputOf ? 2 : 0 }}>
            <Typography variant="body2" fontWeight={500}>{dump.title}</Typography>
            <Tooltip title={dump.how} describeChild>
              <IconButton size="small" aria-label={`How ${dump.title} is read`} sx={{ p: 0.25 }}>
                <InfoOutlinedIcon sx={{ fontSize: 16 }} color="action" />
              </IconButton>
            </Tooltip>
          </Box>
          <Typography variant="caption" color="text.secondary" display="block" sx={{ pl: dump.inputOf ? 2 : 0 }}>{dump.about}</Typography>
          <InputOfLine dump={dump} copy={readBy} />
          <Kept dump={dump} derived={derived} />
          <DumpScheduleLine dump={dump} />
          <DumpArchiveLine dump={dump} />
          <LocalCopy dump={dump} />
          <SampleLine dump={dump} tried={tried} />
        </TableCell>
        {running && dump.progress && <ProgressCells progress={dump.progress} />}
        {!running && (
          <>
            <TableCell>
              {last && <Outcome build={last} />}
              {!last && !dump.inputOf && <Typography variant="body2" color="text.secondary">Never built</Typography>}
            </TableCell>
            {last ? <BuildFigures build={last} datedBy={dump.datedBy} localCopy={dump.localCopy} /> : <TableCell colSpan={4} />}
          </>
        )}
        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
          {running && <Button size="small" color="inherit" onClick={() => cancel.mutate()} disabled={cancel.isPending}>Cancel</Button>}
          {!running && <RowActions actions={actions} />}
          <Tooltip title={earlier.length ? 'Earlier builds' : 'No earlier builds'}>
            <span>
              <IconButton size="small" onClick={() => setOpen(!open)} disabled={!earlier.length} aria-label="Earlier builds">
                {open ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
              </IconButton>
            </span>
          </Tooltip>
          {problem && (
            <Typography variant="caption" color="error" display="block" sx={{ mt: 0.5, whiteSpace: 'normal', textAlign: 'right' }}>
              {problem}
            </Typography>
          )}
        </TableCell>
      </TableRow>
      {open && (
        <TableRow>
          <TableCell colSpan={7} sx={{ p: 0 }}>
            <Collapse in={open}>
              <EarlierBuilds builds={earlier} dump={dump} />
            </Collapse>
          </TableCell>
        </TableRow>
      )}
    </Fragment>
  );
}

function SourceTable({ source, dumps }: { source: string; dumps: DumpsDumpsItem[] }) {
  return (
    <Box>
      <Typography variant="h6" sx={{ mb: 1 }}>{source}</Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small" sx={{ tableLayout: 'fixed' }}>
          <Columns />
          <TableHead>
            <TableRow>
              <TableCell>Dump</TableCell>
              <TableCell>Last build</TableCell>
              <TableCell>Dump of</TableCell>
              <TableCell align="right">Size</TableCell>
              <TableCell align="right">Lines</TableCell>
              <TableCell>Checked by</TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {dumps.map(dump => <DumpRow key={dump.key} dump={dump} readBy={dumps.find(other => other.key === dump.inputOf)} />)}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

export function DumpsPanel() {
  const dumps = useQuery({
    queryKey: queryKeys.admin.dumps,
    queryFn: getDumps,
    // A queued or running build is polled every three seconds; the worker writes its progress every five.
    // While the dump worker has not yet asked the host for its newest dump, every ten, until it has (#1583, #2353).
    // While a copy updates itself, every minute, so a build its schedule queues shows up to be seen or stopped (ADR-0195).
    refetchInterval: (query) => {
      const all = query.state.data?.dumps ?? [];
      if (all.some(d => inFlight(d.progress))) return 3000;
      if (all.some(d => d.keeps?.newestChecked === 'not-yet')) return 10_000;
      return all.some(d => d.keeps?.schedule.everyDays != null) ? 60_000 : false;
    },
  });
  if (dumps.isLoading) return <LinearProgress />;
  if (dumps.isError || !dumps.data) return <Alert severity="error">The dumps could not be read.</Alert>;
  const all = dumps.data.dumps;
  const sources = [...new Set(all.map(dump => dump.source))];
  return (
    <Box>
      <Typography variant="h4" gutterBottom>Public Dumps</Typography>
      <Typography color="text.secondary" sx={{ mb: 3, maxWidth: 900 }}>
        The catalogue keeps its own copies of what Wikimedia and OpenStreetMap publish, so syncs never wait on a live service.
        Each copy updates itself when a newer dump is out.
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mb: 4 }}>
        {/* One card per copy the catalogue reads (#2415), each naming the dumps its build reads beside its own. */}
        {all.filter(dump => dump.keeps).map(dump => (
          <CopyCard key={dump.key} dump={dump} inputs={all.filter(input => input.inputOf === dump.key)} />
        ))}
      </Box>
      {/* Every dump, every build and its history: for a change to how a copy is made (#1583). */}
      <Accordion disableGutters variant="outlined" sx={{ maxWidth: 1200 }}>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Box>
            <Typography>For developers</Typography>
            <Typography variant="caption" color="text.secondary">
              Every dump the catalogue reads, its builds, and the tools for trying a change to how a copy is made.
            </Typography>
          </Box>
        </AccordionSummary>
        <AccordionDetails>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            <em>Verify newest</em> downloads the latest file and checks that it arrived whole. {dumps.data.localCopy
              ? 'A download that stops picks up where it left off.'
              : 'This server keeps no copy of the files (DUMPS_DIR is not set), so every build downloads its file again.'}
          </Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {sources.map(source => (
              <SourceTable key={source} source={source} dumps={all.filter(dump => dump.source === source)} />
            ))}
          </Box>
        </AccordionDetails>
      </Accordion>
    </Box>
  );
}
