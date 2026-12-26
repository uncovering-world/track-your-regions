/**
 * A proposal as a table of facts: one fact per row, both values in their own columns,
 * the kind of change readable at a glance, one sentence about what it means.
 *
 * The shape is the one the tools built for exactly this decision converge on. Wikidata's
 * Mismatch Finder lays a disagreement between Wikidata and an external database out as
 * *property · Wikidata value · external value · review status*, one row per property,
 * the decision in its own column; OSMCha colours a changeset added / modified / deleted
 * before a reviewer opens a single feature; Wikimedia's visual diffs show a change as
 * the reader would see it rather than as it is stored. What replaced them here was a
 * stack of captions — "readers see", "the run proposed", a question mark, a note — five
 * lines per fact and no line more important than another, which a curator read as a
 * pile of text (#570).
 *
 * So: the fact's name anchors the row, with its definition on the term itself (dotted,
 * hover or focus) rather than on an icon; a 3 px stripe says the kind — green arriving,
 * amber changing, red removed — and the summary above the table counts the same kinds
 * before the rows do; a value is rendered as readers see it (the In Danger badge is the
 * badge, the criteria are chips, empty is a dash); the one sentence a fact has about its
 * change sits under the proposed value, and an event gets an arrow. Long text keeps the
 * two-column comparison with the differing words marked, which is the one place
 * side-by-side beats a line.
 *
 * Rows come grouped by subject. The object's group has no heading of its own — the card
 * is its heading. A part's group (a place of a serial site, a work in a museum) is headed
 * by the part's name and a way to open it, so a change inside the object reads on the
 * object's card and can be looked at where it lives.
 *
 * On a narrow card each fact stacks into a block (`stackedRows.tsx`): its name and kind,
 * the two values under their columns' names, then its answers.
 */

import { type ReactNode } from 'react';
import { alpha, type Theme } from '@mui/material/styles';
import {
  Box, Chip, Link, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material';
import { wordDiff, type DiffPart } from '../../utils/wordDiff';
import type { ChangeContext, FactSide, FieldMeaning } from './fieldMeaning';
import { summarize, type FactGroup, type FactKind, type FactRow, type FactSubject } from './factRows';
import { rowsByField } from './fieldRowWords';
import { ProvenanceTrail } from './ProvenanceTrail';
import { STACKED, STACKED_CELL, STACKED_ROW, STACKED_VALUE, StackLabel } from './stackedRows';

/** Whose two columns these are — the caller's to say, since the same table answers two questions. */
export interface FactLabels {
  before: string;
  after: string;
}

const KIND_COLOR: Record<FactKind, string> = { new: 'success.main', changed: 'warning.main', removed: 'error.main' };
const KIND_WORD: Record<FactKind, string> = { new: 'new', changed: 'changed', removed: 'removed' };

/** The kind as a small mark: a dot in the kind's colour and the word, set the same way everywhere. */
function KindMark({ kind, count }: { kind: FactKind; count?: number }) {
  return (
    <Box
      component="span"
      sx={{
        display: 'inline-flex', alignItems: 'center', gap: 0.6, fontSize: 13, color: 'text.secondary',
      }}
    >
      <Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: KIND_COLOR[kind] }} />
      {count !== undefined ? `${count} ${KIND_WORD[kind]}` : KIND_WORD[kind]}
    </Box>
  );
}

/**
 * What the run proposes, counted by kind and named, before a single row.
 *
 * The first thing a curator needs to know is which question this card asks: a value
 * replacing one readers can see, or a fact appearing where there was none. On this
 * catalogue the second is the whole batch — 1272 held cards on which the criteria and a
 * picture credit arrive — and the line says so in one glance rather than after the rows.
 */
export function ProposalSummary({ lead, rows, trailing }: {
  /** "The source proposes", "Public art and Monuments & memorials propose". */
  lead: string;
  rows: ReadonlyArray<FactRow>;
  /** Something said after the counts: "over an edit claimed on 4 Aug". */
  trailing?: string | null;
}) {
  const byKind = summarize(rows);
  const kinds = (['changed', 'new', 'removed'] as const).filter(kind => byKind[kind].length > 0);
  const names = (kind: FactKind) => [...new Set(byKind[kind].map(r => r.meaning.label))].join(', ');
  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap sx={{ py: 1, fontSize: 13 }}>
      <Typography variant="body2" color="text.secondary">{lead}</Typography>
      {kinds.map((kind, i) => (
        <Stack key={kind} direction="row" spacing={1} alignItems="center">
          {i > 0 && <Typography variant="body2" color="text.secondary">·</Typography>}
          <KindMark kind={kind} count={byKind[kind].length} />
          <Typography variant="body2">{names(kind)}</Typography>
        </Stack>
      ))}
      {kinds.length === 0 && <Typography variant="body2" color="text.secondary">nothing</Typography>}
      {/* From the facts, not from the kind: a picture arriving is a fact appearing, and
          readers see it. Said only where every row arrives *and* no reader surface shows
          what arrives — the criteria, the region, the area — which the vocabulary knows. */}
      {rows.length > 0 && rows.every(r => r.kind === 'new' && r.meaning.unseen) && (
        <Typography variant="body2" color="text.secondary">· nothing readers see changes</Typography>
      )}
      {trailing && <Typography variant="body2" color="text.secondary">· {trailing}</Typography>}
    </Stack>
  );
}

/**
 * The fact's name with its definition on the term: dotted underline, tooltip on hover
 * and on keyboard focus — the pattern the refusal line and the source id already use, and
 * no icon, since nineteen question marks per card were most of the pile.
 */
export function Term({ meaning, name }: {
  meaning: FieldMeaning;
  /** How the row names the fact, where not by its label: the field rows say "Commemorates". */
  name?: string;
}) {
  return (
    <Tooltip
      arrow
      enterDelay={300}
      slotProps={{ tooltip: { sx: { maxWidth: 360 } } }}
      title={(
        <Box sx={{ fontSize: 12, lineHeight: 1.45 }}>
          <Box component="p" sx={{ m: 0, mb: 0.75 }}>{meaning.what}</Box>
          <Box component="p" sx={{ m: 0 }}><strong>When it changes. </strong>{meaning.whenItChanges}</Box>
        </Box>
      )}
    >
      <Box
        component="span"
        tabIndex={0}
        aria-label={`${name ?? meaning.label} — what this fact is`}
        sx={{
          fontWeight: 600, cursor: 'help', borderBottom: '1px dotted', borderColor: 'text.disabled',
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        }}
      >
        {name ?? meaning.label}
      </Box>
    </Tooltip>
  );
}

function readable(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

/** Text against text, or text against nothing: what a word comparison can say something about. */
function comparableText(a: unknown, b: unknown): boolean {
  const textOrEmpty = (v: unknown) => typeof v === 'string' || v === null || v === undefined;
  return textOrEmpty(a) && textOrEmpty(b) && (typeof a === 'string' || typeof b === 'string');
}

/**
 * One tint for both sides: the marking says "these words differ", the same fact about
 * both columns, and the column headings already say whose text each is. Green against
 * orange would read as a verdict on a screen whose premise is that the curator's version
 * stands until they say otherwise.
 */
/** What a side's changed words are marked with: struck from the current text, added to the proposed one. */
const MARK_TINT: Record<FactSide, (theme: Theme) => string> = {
  before: theme => alpha(theme.palette.error.main, 0.16),
  after: theme => alpha(theme.palette.success.main, 0.2),
};

function Marked({ parts, side }: { parts: DiffPart[]; side: FactSide }) {
  return (
    <Typography variant="body2" component="p" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', m: 0 }}>
      {parts.map((part, i) => (part.changed
        ? <Box key={i} component={side === 'before' ? 'del' : 'ins'} sx={{ bgcolor: MARK_TINT[side], color: 'text.primary', textDecoration: 'none', borderRadius: 0.5, px: 0.25 }}>{part.text}</Box>
        : <Box key={i} component="span">{part.text}</Box>))}
    </Typography>
  );
}

const EMPTY = '—';

/** Whether a side holds nothing to read. */
const isAbsent = (value: unknown) => value === null || value === undefined || value === ''
  || (Array.isArray(value) && value.length === 0);

/** A value as readers see it, or as stored where the vocabulary has nothing to add; nothing as a dash. */
function Value({ value, meaning, context, side }: {
  value: unknown; meaning: FieldMeaning; context: ChangeContext; side: FactSide;
}) {
  if (isAbsent(value) && !meaning.render) return <Typography variant="body2" color="text.disabled">{EMPTY}</Typography>;
  const content = meaning.render ? meaning.render(value, context, side) : readable(value);
  return (
    <Typography variant="body2" component="div" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
      {content === '' ? <Box component="span" sx={{ color: 'text.disabled' }}>{EMPTY}</Box> : content}
    </Typography>
  );
}

/**
 * One side of a row as a curator reads it. Text a person wrote is compared word by word
 * across the two sides; anything the vocabulary can say is said that way on both sides and
 * read whole — "listed since 2003" against "not listed" is not a word diff. The standing
 * side carries who claimed it; the proposed side what the change means.
 */
/** Whether a row's two sides are texts compared word by word, rather than values drawn by the vocabulary. */
export function isTextChange(row: FactRow): boolean {
  return !row.meaning.render && comparableText(row.before, row.after);
}

function diffOf(row: FactRow) {
  return isTextChange(row) ? wordDiff(readable(row.before), readable(row.after)) : null;
}

/** One side's value alone: the text with its changed words marked, or the value as the vocabulary draws it. */
export function FactValue({ row, side }: { row: FactRow; side: FactSide }) {
  const value = side === 'before' ? row.before : row.after;
  const diff = diffOf(row);
  if (diff && !isAbsent(value)) return <Marked parts={diff[side]} side={side} />;
  return <Value value={value} meaning={row.meaning} context={row.context} side={side} />;
}

export function FactSideValue({ row, side }: { row: FactRow; side: FactSide }) {
  const diff = diffOf(row);
  if (side === 'before') {
    return (
      <>
        <FactValue row={row} side="before" />
        {row.provenance && <ProvenanceTrail field={row.provenance} />}
      </>
    );
  }
  return (
    <>
      <FactValue row={row} side="after" />
      {row.sentence && (
        <Typography variant="body2" sx={{ mt: 0.5, color: row.event ? 'text.primary' : 'text.secondary' }}>
          {row.sentence}
        </Typography>
      )}
      {row.meaning.door && (
        <Box sx={{ mt: 0.5 }}>{row.meaning.door(row.before, row.after, row.context)}</Box>
      )}
      {diff?.capped && (
        <Typography variant="caption" color="text.secondary">
          Too long to compare word by word — both values are shown in full.
        </Typography>
      )}
    </>
  );
}

/** The two value cells of a row, each named by its column where the row stacks. */
function ValueCells({ row, labels }: { row: FactRow; labels: FactLabels }) {
  // An enlarged picture stands under the words of the columns it was pressed in.
  const named = { ...row, context: { ...row.context, columns: labels } };
  return (
    <>
      {(['before', 'after'] as const).map(side => (
        <TableCell key={side} sx={{ verticalAlign: 'top', [STACKED]: STACKED_VALUE }}>
          <StackLabel>{labels[side]}</StackLabel>
          <Box sx={{ minWidth: 0, flex: 1 }}><FactSideValue row={named} side={side} /></Box>
        </TableCell>
      ))}
    </>
  );
}

/**
 * A part's heading: its name, what tells it from its siblings, and the way to open it.
 * The object's own group renders none — the card is its heading.
 */
function SubjectRow({ group, columns }: { group: FactGroup; columns: number }) {
  const { subject } = group;
  if (subject.kind === 'object') return null;
  return (
    <TableRow sx={{ [STACKED]: { display: 'block' } }}>
      <TableCell colSpan={columns} sx={{ bgcolor: 'action.hover', py: 0.75, [STACKED]: { display: 'block', border: 0 } }}>
        <Stack direction="row" spacing={1} alignItems="baseline" flexWrap="wrap" useFlexGap>
          <Typography color="text.secondary" sx={{ fontSize: 13 }}>
            {subject.kind === 'place' ? 'a place of this object' : 'a work in this object'}
          </Typography>
          {/* The part's name is its door, as a work's name is in the arrived
              table: one way in to the same dialog on every row of the card. */}
          {subject.onOpen
            ? (
              <Link component="button" type="button" variant="body2" color="inherit" underline="hover"
                onClick={subject.onOpen} sx={{ fontWeight: 600 }}>
                {subject.label}
              </Link>
            )
            : <Typography variant="body2" sx={{ fontWeight: 600 }}>{subject.label}</Typography>}
          {subject.detail && <Typography variant="body2" color="text.secondary">{subject.detail}</Typography>}
          {/* Beside the name, which opens our own row: the source's page, in a new tab,
              where a curator reads what the work is before judging its change (#1777). */}
          {subject.source && (
            <Link href={subject.source.href} target="_blank" rel="noopener noreferrer" variant="caption" underline="hover">
              {subject.source.label}
            </Link>
          )}
          {/* A claim a curator already holds on the stored part: the run below is
              proposing over a pin somebody put there, not over the source's own. */}
          {subject.claim && <Chip label={subject.claim} size="small" color="primary" variant="outlined" />}
        </Stack>
      </TableCell>
    </TableRow>
  );
}

export function FactTable({ groups, labels, answer }: {
  groups: FactGroup[];
  labels: FactLabels;
  /**
   * The answer to one field — rendered once per field, in its own column, spanning every
   * row the field made. Absent on a card answered whole.
   *
   * The subject comes with it because a field name is not an identity across groups: two
   * works in one museum both have an `artist` row, and the held card has to say which
   * work it is answering about (#722). The conflict card ignores it — its table is the
   * object's group and nothing else.
   */
  answer?: (field: string, rows: FactRow[], subject: FactSubject) => ReactNode;
}) {
  const columns = answer ? 4 : 3;
  const head = (text: string) => (
    <TableCell sx={{ fontSize: 13, fontWeight: 500, color: 'text.secondary' }}>
      {text}
    </TableCell>
  );

  return (
    // Capped rather than stretched to the window. Left to fill it, the proposed
    // value took 897px on a wide screen and pushed the buttons that answer it
    // some 750px to the right of the words they are about, across empty space --
    // a curator reading a value has to cross the table to answer it, and a long
    // measure is the harder half of that to read in the first place.
    <TableContainer sx={{ overflowX: 'auto' }}>
      <Table size="small" sx={{ '& td, & th': { px: 1.5 }, minWidth: 640, maxWidth: 1180, [STACKED]: { display: 'block', minWidth: 0 } }}>
        <TableHead sx={{ [STACKED]: { display: 'none' } }}>
          <TableRow>
            {head('Fact')}
            {head(labels.before)}
            {head(labels.after)}
            {answer && head('Your answer')}
          </TableRow>
        </TableHead>
        {groups.map(group => (
          // The subject's own key where it has one: two works with one name are
          // two groups, and a key built from the label would hand one the other's rows.
          <GroupRows key={group.subject.key ?? `${group.subject.kind}:${group.subject.label}`} group={group} labels={labels} columns={columns} answer={answer} />
        ))}
      </Table>
    </TableContainer>
  );
}

/**
 * A group's heading and its facts, one table body per field: an answer applies to a field,
 * never to a key inside one, so its cell spans the field's rows. Where the field stacks its
 * body is one block, and the answer goes under every row it answers rather than under the
 * first: that row steps out of the layout (`contents`), which leaves its answer cell beside
 * the other rows, to be ordered after them.
 */
function GroupRows({ group, labels, columns, answer }: {
  group: FactGroup;
  labels: FactLabels;
  columns: number;
  answer?: (field: string, rows: FactRow[], subject: FactSubject) => ReactNode;
}) {
  return (
    <>
      <TableBody sx={{ [STACKED]: { display: 'block' } }}><SubjectRow group={group} columns={columns} /></TableBody>
      {rowsByField(group.rows).map(([field, rows]) => {
        const span = rows.length;
        return (
          <TableBody key={field} sx={{ [STACKED]: { ...STACKED_ROW, display: 'flex', flexDirection: 'column' } }}>
            {rows.map((row, i) => (
              <TableRow key={row.id} sx={{ verticalAlign: 'top', [STACKED]: { display: i === 0 ? 'contents' : 'block' } }}>
                <TableCell
                  component="th"
                  scope="row"
                  sx={{
                    verticalAlign: 'top', borderLeft: '3px solid', borderLeftColor: KIND_COLOR[row.kind], width: 180,
                    // The mark beside the name says the kind in the stripe's colour.
                    [STACKED]: { ...STACKED_CELL, gap: 1 },
                  }}
                >
                  <Term meaning={row.meaning} />
                  <Box sx={{ mt: 0.75, [STACKED]: { mt: 0 } }}><KindMark kind={row.kind} /></Box>
                </TableCell>
                <ValueCells row={row} labels={labels} />
                {answer && i === 0 && (
                  // Centred rather than top-aligned wherever the cell spans more
                  // than its own row: pinned to the top, the buttons sat beside the
                  // first row and every row under it read as a fact with no answer,
                  // which is how a curator comes to think a fact cannot be answered
                  // at all. What spans is a key whose value is an object the
                  // vocabulary cannot draw, split into rows that all carry one field
                  // (`rowsFor`). There this caption is the only thing on screen
                  // saying that one answer covers several rows.
                  <TableCell
                    rowSpan={span}
                    sx={{
                      verticalAlign: span > 1 ? 'middle' : 'top', width: 160,
                      [STACKED]: { ...STACKED_CELL, display: 'block', order: 1 },
                    }}
                  >
                    {answer(field, rows, group.subject)}
                    {span > 1 && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                        {`Answers all ${span}.`}
                      </Typography>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        );
      })}
    </>
  );
}
