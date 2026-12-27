/**
 * The curation log as an audit table (#956): one act a row, under the day it
 * happened, with the fact it changed and the value before and after. One table
 * for both readers of the log:
 *
 * - **the trail** an admin audits a curator by (`variant="trail"`): the time,
 *   the place with its picture and a way to open it, and the curator in the
 *   feed across curators;
 * - **a place's History** in the Curate dialog (`variant="history"`): the
 *   date and time, and who acted, the place being the dialog's own.
 *
 * An act one click took on many places (#957) reads as one: in the trail one
 * row for the batch, its places under it; in a History the act, said to have
 * been taken on many places at once. A considered act carries neither.
 *
 * An act against what the rule decided — a place put back, an arrival turned
 * away, a place taken out of a kind — is marked on its row, since that is what
 * an auditor checks first. The curator's own words stand under the facts they
 * explain (#959), and an act with none says nothing in their place. Why the rule
 * decided and the whole of what the act recorded open under the row (*Why*, or
 * *More*), so no field the log holds goes unshown. No raw record is shown: the table is the
 * record, read.
 */

import { Fragment, useState, type ReactNode } from 'react';
import { Box, Button, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import type { ImageCredit } from '../../api/client.generated';
import { formatLongDay } from '../../utils/dateFormat';
import { DenseThumbnail } from './DenseThumbnail';
import { PlaceTitle } from './PlaceTitle';
import { actionLabel } from './curationLog';
import { actRecord, actRows, actWhy, againstTheRule, curatorWords, type Act, type ActRow, type CuratorWords } from './actRows';

/** One act as the table needs it. */
export interface ActEntry extends Act {
  id: number;
  created_at: string | null;
  /** Who acted, named as the screen names them. */
  who: string;
  /** The region the act was about or taken in, for the trail's take-back of a rejection (#958). */
  region_id?: number | null;
  /** The place the act was about, for the trail; the History is the place's own. */
  place?: { id: number; name: string; imageUrl: string | null; credit: ImageCredit | null };
  /** In a History, the entry a merge folded into this place that the act was about. */
  about?: string;
  /**
   * The batch this entry stands for in the trail (#957): one row for the acts
   * one click took on many places, as `readCurationActivity` folds them, its
   * places under *Show places*.
   */
  batch?: { id: string; count: number; names: string[] } | null;
  /** In a History, how many places the one click took this act on, where it was a batch's (#957). */
  batchOf?: number;
}

/** An act one click took on many places, said the same on the trail and in a History. */
const atOnce = (count: number) => `on ${count} places at once`;

/** A batch's places as *More* lists them: the first names, and how many more. */
function batchNames({ count, names }: { count: number; names: string[] }): string {
  const rest = count - names.length;
  return rest > 0 ? `${names.join(', ')} and ${rest} more` : names.join(', ');
}

/** The day an act happened, "16 November", with its year where it is not this one. */
function dayOf(iso: string | null): string {
  return iso ? formatLongDay(iso) : 'Date not recorded';
}

/** The local calendar day an act happened, as a key: two years' 10 Novembers are two days. */
function dayKeyOf(iso: string | null): string {
  if (!iso) return 'none';
  const date = new Date(iso);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}
const timeOf = (iso: string | null) =>
  (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '');

/** A value as the cell reads it: a dash for empty, and "not recorded" where the log kept none. */
function Value({ value }: { value: string | null | undefined }) {
  if (value === null) return <Typography component="span" variant="body2" color="text.secondary">not recorded</Typography>;
  if (value === undefined || value === '' || value === '(empty)') return <>—</>;
  return <>{value}</>;
}

/** Group the entries, newest first, under the day each falls on. */
function byDay(entries: readonly ActEntry[]): Array<{ key: string; day: string; entries: ActEntry[] }> {
  const days: Array<{ key: string; day: string; entries: ActEntry[] }> = [];
  for (const entry of entries) {
    const key = dayKeyOf(entry.created_at);
    const last = days.at(-1);
    if (last?.key === key) last.entries.push(entry);
    else days.push({ key, day: dayOf(entry.created_at), entries: [entry] });
  }
  return days;
}

/** The trail's column of buttons: held at the panel's right edge where the table is wider than it (#958). */
const TRAIL_BUTTONS = {
  whiteSpace: 'nowrap', position: 'sticky', right: 0, bgcolor: 'background.paper',
  // A shadow and not a border: the table's borders are collapsed, and one does not move with a held cell.
  boxShadow: ({ palette }: Theme) => ({ xs: `inset 1px 0 0 ${palette.divider}`, xl: 'none' }),
} as const;

/** A line across the table, kept to the part of it in sight where the table is wider than its panel (#958). */
const IN_SIGHT = { position: 'sticky', left: 8, width: 'fit-content', maxWidth: 'calc(100cqi - 16px)' } as const;

export function CurationActTable({ entries, variant, showCurator = false, rowActions, rowUnder, rowNote, batchActs }: {
  entries: readonly ActEntry[];
  variant: 'trail' | 'history';
  /** The feed across curators names who acted; one curator's own trail does not need to. */
  showCurator?: boolean;
  /**
   * What a row offers beside the act: the trail's way to open the place, a
   * History's undo or take-back. The caller's, since opening a place is the
   * Curate dialog, which a History sits inside.
   */
  rowActions?: (entry: ActEntry) => ReactNode;
  /** What a row's own action answered, drawn across the table under the row; null for none (#958). */
  rowUnder?: (entry: ActEntry) => ReactNode;
  /** One more line of an opened row, the last of them: the trail's, on how the act is taken back (#958). */
  rowNote?: (entry: ActEntry) => string | null;
  /** A batch's own acts, under its row once opened: the trail's, which reads them (#957). */
  batchActs?: (batch: NonNullable<ActEntry['batch']>, entry: ActEntry) => ReactNode;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const trail = variant === 'trail';
  const columns = 7 + (trail && showCurator ? 1 : 0);
  return (
    <Box sx={{ overflowX: 'auto', containerType: 'inline-size' }}>
      {/* The trail's columns are wide on a wide panel and close up on a narrow one, where its buttons stay in sight
          over the columns that scroll (`TRAIL_BUTTONS`); a History sits in the Curate dialog and closes up to its width,
          so a row's button is in sight there too. */}
      <Table size="small" sx={trail ? { minWidth: 740, '& th, & td': { px: { xs: 1, xl: 2 } } } : { '& th, & td': { px: 1 } }}>
        <TableHead>
          <TableRow>
            <TableCell>{trail ? 'Time' : 'When'}</TableCell>
            {!trail && <TableCell>Who</TableCell>}
            <TableCell>Action</TableCell>
            {trail && <TableCell>Place</TableCell>}
            {trail && showCurator && <TableCell>Curator</TableCell>}
            <TableCell>Fact</TableCell>
            <TableCell>Before</TableCell>
            <TableCell>After</TableCell>
            <TableCell />
          </TableRow>
        </TableHead>
        <TableBody>
          {byDay(entries).map(({ key, day, entries: ofDay }) => (
            <Fragment key={key}>
              {trail && (
                <TableRow>
                  <TableCell colSpan={columns} sx={{ bgcolor: 'action.hover', color: 'text.secondary', fontWeight: 500, py: 0.5 }}>
                    {day}
                  </TableCell>
                </TableRow>
              )}
              {ofDay.map((entry) => (
                <ActRows
                  key={entry.id}
                  entry={entry}
                  trail={trail}
                  showCurator={showCurator}
                  columns={columns}
                  open={open === entry.id}
                  onToggle={() => setOpen(open === entry.id ? null : entry.id)}
                  actions={rowActions?.(entry)}
                  under={rowUnder?.(entry)}
                  lastLine={rowNote?.(entry) ?? null}
                  batchActs={batchActs}
                />
              ))}
            </Fragment>
          ))}
        </TableBody>
      </Table>
    </Box>
  );
}

/** What the curator said of the act, told apart from what the rule said (#959). */
function SaidByTheCurator({ picked, written }: CuratorWords) {
  return (
    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
      <Box component="span" sx={{ color: 'text.secondary' }}>The curator said: </Box>
      {picked}
      {picked && written && ' — '}
      {written && <Box component="span" sx={{ fontStyle: 'italic' }}>“{written}”</Box>}
    </Typography>
  );
}

/**
 * A batch's rows: a publish took its places from waiting to shown, in its kind
 * where all of them were in one; any other act reads as its newest place's did.
 */
function batchRows(entry: ActEntry): ActRow[] {
  return entry.action === 'published'
    ? [{ fact: entry.kind_name ?? null, before: 'Waiting', after: 'Shown to readers' }]
    : actRows(entry);
}

function ActRows({ entry, trail, showCurator, columns, open, onToggle, actions, under, lastLine, batchActs }: {
  entry: ActEntry;
  trail: boolean;
  showCurator: boolean;
  columns: number;
  open: boolean;
  onToggle: () => void;
  actions?: ReactNode;
  under?: ReactNode;
  lastLine: string | null;
  batchActs?: (batch: NonNullable<ActEntry['batch']>, entry: ActEntry) => ReactNode;
}) {
  // A batch is one row, its places under *Show places*: their own acts where the
  // trail reads them, else their names.
  const batch = entry.batch ?? null;
  const rows: ActRow[] = batch ? batchRows(entry) : actRows(entry);
  const named = actionLabel(entry.action);
  const against = againstTheRule(entry);
  const why = batch ? null : actWhy(entry);
  const words = curatorWords(entry);
  const record = batch ? batchNames(batch) : actRecord(entry);
  const many = batch?.count ?? entry.batchOf;
  const more = Boolean(why || record || lastLine);
  let opens = 'More';
  if (batch) opens = 'Show places';
  else if (why) opens = 'Why';
  const span = rows.length + (words ? 1 : 0);
  const mark = against ? { borderLeft: '3px solid', borderLeftColor: 'warning.main' } : {};
  return (
    <>
      {rows.map((row, i) => (
        <TableRow
          key={i}
          // The curator's words belong to the facts above them: no line between the two.
          sx={{ verticalAlign: 'top', ...(words && i === rows.length - 1 ? { '& > td:not([rowspan])': { borderBottom: 0, pb: 0 } } : {}) }}
        >
          {i === 0 && (
            <>
              <TableCell rowSpan={span} sx={{ whiteSpace: 'nowrap', color: 'text.secondary', ...mark }}>
                {trail ? timeOf(entry.created_at) : <>{dayOf(entry.created_at)} <br />{timeOf(entry.created_at)}</>}
              </TableCell>
              {!trail && (
                <TableCell rowSpan={span}>
                  {entry.who}
                  {entry.about && <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>About {entry.about}</Typography>}
                </TableCell>
              )}
              <TableCell rowSpan={span} sx={{ whiteSpace: 'nowrap', fontWeight: 500, color: named?.color }}>
                {named?.label ?? entry.action.replace(/_/g, ' ')}
                {many !== undefined && many > 1 && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 400 }}>
                    {atOnce(many)}
                  </Typography>
                )}
                {against && (
                  <Typography variant="caption" sx={{ display: 'block', color: 'warning.dark', fontWeight: 500 }}>
                    against the rule
                  </Typography>
                )}
              </TableCell>
              {trail && (
                <TableCell rowSpan={span}>
                  {batch && <Typography variant="body2" sx={{ fontWeight: 500 }}>{batch.count} places</Typography>}
                  {!batch && entry.place && (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <DenseThumbnail
                        imageUrl={entry.place.imageUrl}
                        title={entry.place.name}
                        credit={entry.place.credit}
                        width={32}
                        height={32}
                        reserve
                      />
                      <Typography variant="body2" sx={{ fontWeight: 500 }}><PlaceTitle name={entry.place.name} /></Typography>
                    </Box>
                  )}
                </TableCell>
              )}
              {trail && showCurator && <TableCell rowSpan={span}>{entry.who}</TableCell>}
            </>
          )}
          <TableCell sx={{ color: 'text.secondary' }}>{row.fact ?? ''}</TableCell>
          {row.note !== undefined ? (
            <TableCell colSpan={2} sx={{ color: 'text.secondary' }}>{row.note}</TableCell>
          ) : (
            <>
              <TableCell sx={{ color: 'text.secondary' }}><Value value={row.before} /></TableCell>
              {/* A long value folds rather than widening the table under the held buttons. */}
              <TableCell sx={{ overflowWrap: 'anywhere' }}><Value value={row.after} /></TableCell>
            </>
          )}
          {i === 0 && (
            <TableCell rowSpan={span} align="right" sx={trail ? TRAIL_BUTTONS : { whiteSpace: 'nowrap' }}>
              {more && (
                <Button size="small" onClick={onToggle} aria-expanded={open} sx={{ textTransform: 'none', minWidth: 0, minHeight: 24, py: 0 }}>
                  {open ? 'Hide' : opens}
                </Button>
              )}
              {actions}
            </TableCell>
          )}
        </TableRow>
      ))}
      {words && (
        <TableRow>
          <TableCell colSpan={3} sx={{ pt: 0.25 }}><SaidByTheCurator {...words} /></TableCell>
        </TableRow>
      )}
      {under && (
        <TableRow>
          <TableCell colSpan={columns}><Box sx={IN_SIGHT}>{under}</Box></TableCell>
        </TableRow>
      )}
      {open && more && (
        <TableRow>
          <TableCell colSpan={columns} sx={{ bgcolor: 'action.hover' }}>
            {why && <Typography variant="body2"><Box component="span" sx={{ color: 'text.secondary' }}>The rule said: </Box>{why}</Typography>}
            {batch && batchActs ? batchActs(batch, entry) : record && (
              <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', mt: 0.5 }}>{record}</Typography>
            )}
            {lastLine && <Typography variant="body2" color="text.secondary" sx={IN_SIGHT}>{lastLine}</Typography>}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}
