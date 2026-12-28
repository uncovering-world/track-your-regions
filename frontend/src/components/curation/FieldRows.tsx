/**
 * A place's proposed fields as rows of data (#2700, the maintainer's mock of
 * 2026-12-01): Field | Now | Proposed | Read from | the two answers. One table
 * per place, a row per field, so the value, its source and the answer sit on
 * one line and nothing waits in a fold. The proposed value is the tinted one;
 * a text's changed words are marked on each side.
 *
 * The Statue of Liberty's two proposals read "Commemorates | nothing |
 * Centennial Exposition | Wikipedia (English), opening paragraph, two readers
 * agreed | Keep nothing, Add" and "Depicts | nothing | Liberty and Libertas |
 * Wikidata Q9202, depicts (P180) | Keep nothing, Add".
 *
 * Where the card is narrower than the five columns need, each row stacks into
 * a block: the field, then Now, Proposed and From, each labelled, then the
 * answers. The width is the card's, read by a container query, since the card
 * sits beside the queue's list on a laptop.
 */

import { useState, type ReactNode } from 'react';
import { alpha, type Theme } from '@mui/material/styles';
import { Box, Link, Stack, Tooltip, Typography } from '@mui/material';
import { AnswerButton } from '../shared/AnswerButton';
import type { ProposedField } from '../../api/reviewQueue';
import { offeredArticleName } from '../../utils/articleName';
import { safeHref } from '../../utils/safeHref';
import { FactValue, isTextChange, Term } from './FactTable';
import type { FactRow } from './factRows';
import { MoveFact } from './MoveFact';
import { ProvenanceTrail } from './ProvenanceTrail';
import { SMALL, STACK_CONTAINER, STACKED, STACKED_CELL, STACKED_ROW, StackLabel } from './stackedRows';
import { KEEP_SETTLES } from './selection/answerWords';
import { answerWords, fieldName, moveNote, readFromOf, standsNote, type ReadFrom, type ReadPlace } from './fieldRowWords';

/** One field of the place, as the queue proposes it, and the rows it makes. */
export interface FieldRowsField {
  field: ProposedField;
  rows: FactRow[];
}

/** The fields whose note is said elsewhere on the row: the move's own note, or the source's credit in Read from. */
const NOTE_IN_ITS_CELL: ReadonlySet<string> = new Set(['location', 'description', 'subjects.commemorates', 'subjects.depicts']);

export const PROPOSED_TINT = (theme: Theme) => alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.18 : 0.1);

function Nothing() {
  return <Typography variant="body2" component="span" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>nothing</Typography>;
}

/**
 * A row's own fact, named over its value where one field makes several rows (a bare
 * `metadata` split into its keys): one name in the Field cell would put a year under
 * "Website".
 */
function RowName({ row, several }: { row: FactRow; several: boolean }) {
  if (!several) return null;
  return (
    <Typography variant="body2" color="text.secondary" component="div" sx={SMALL}>
      <Term meaning={row.meaning} name={fieldName(row.id, row.meaning.label)} />
    </Typography>
  );
}

/** A long text, clamped to a few lines until the curator opens it whole. */
function Clamped({ text, children }: { text: boolean; children: ReactNode }) {
  const [whole, setWhole] = useState(false);
  if (!text) return <>{children}</>;
  return (
    <Box>
      <Box sx={whole ? undefined : { display: '-webkit-box', WebkitLineClamp: 6, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {children}
      </Box>
      <Link component="button" type="button" underline="hover" sx={{ ...SMALL, mt: 0.25 }} onClick={() => setWhole(v => !v)} aria-expanded={whole}>
        {whole ? 'shorter' : 'whole text'}
      </Link>
    </Box>
  );
}

/** One side's value: nothing, the text with its words marked, or the value in a tint (the proposed one teal). */
function SideValue({ row, side }: { row: FactRow; side: 'before' | 'after' }) {
  const absent = side === 'before' ? row.kind === 'new' : row.kind === 'removed';
  if (absent) return <Nothing />;
  if (isTextChange(row)) {
    const long = String((side === 'before' ? row.before : row.after) ?? '').length > 280;
    return <Clamped text={long}><FactValue row={row} side={side} /></Clamped>;
  }
  return (
    <Box sx={{
      display: 'inline-block', maxWidth: '100%', px: 1, py: 0.25, borderRadius: 1,
      bgcolor: side === 'after' ? PROPOSED_TINT : 'action.hover',
    }}
    >
      <FactValue row={row} side={side} />
    </Box>
  );
}

/** The note under the current value: where a moved point stands now, as the proposed side says where it goes. */
function CurrentNote({ field }: { field: ProposedField }) {
  const note = field.field === 'location' ? standsNote(field) : null;
  if (!note) return null;
  return <Typography variant="body2" color="text.secondary" component="div" sx={{ ...SMALL, mt: 0.5 }}>{note}</Typography>;
}

/** The note under the proposed value: where a point goes and the way to both on the map, or the row's own sentence. */
function ProposedNote({ field, row, placeId }: { field: ProposedField; row: FactRow; placeId?: number }) {
  if (field.field === 'location') {
    const note = moveNote(field);
    if (!note) return null;
    return (
      <Typography variant="body2" color="text.secondary" component="div" sx={{ ...SMALL, mt: 0.5 }}>
        {note} · <MoveFact before={row.before} after={row.after} placeId={placeId} label="both on the map" />
      </Typography>
    );
  }
  const sentence = row.sentence && !NOTE_IN_ITS_CELL.has(field.field) ? row.sentence : null;
  // A fact no reader surface shows (`unseen`): said, since the tint alone reads as a change readers will see.
  const unseen = row.kind === 'new' && row.meaning.unseen ? 'Readers don’t see this.' : null;
  if (!sentence && !unseen) return null;
  return (
    <>
      {sentence && (
        <Typography variant="body2" component="div" sx={{ ...SMALL, mt: 0.5, color: row.event ? 'text.primary' : 'text.secondary' }}>
          {sentence}
        </Typography>
      )}
      {unseen && <Typography variant="body2" color="text.secondary" component="div" sx={{ ...SMALL, mt: 0.5 }}>{unseen}</Typography>}
    </>
  );
}

/** Where the value was read: the page, linked, and what of it, one line each. */
function ReadFromCell({ field, place }: { field: ProposedField; place: ReadPlace }) {
  return <ReadFromList sources={readFromOf(field, place)} />;
}

/** The sources a value was read from, each its page, linked, and what of it, one line each. */
export function ReadFromList({ sources }: { sources: readonly ReadFrom[] }) {
  if (sources.length === 0) return <Typography variant="body2" color="text.disabled" component="span">—</Typography>;
  return (
    <Stack spacing={0.5} sx={{ minWidth: 0 }}>
      {sources.map(source => {
        const href = source.href ? safeHref(source.href) : null;
        return (
          <Box key={`${source.label}-${source.detail}`} sx={SMALL}>
            {href
              ? <Link href={href} target="_blank" rel="noopener noreferrer" underline="hover">{source.label}</Link>
              : <Box component="span">{source.label}</Box>}
            {source.detail && <Box component="span" sx={{ display: 'block', color: 'text.secondary' }}>{source.detail}</Box>}
          </Box>
        );
      })}
    </Stack>
  );
}

export const cell = {
  py: 1.25, pr: 1.5, verticalAlign: 'top', textAlign: 'left', borderBottom: 1, borderColor: 'divider', minWidth: 0,
  [STACKED]: STACKED_CELL,
} as const;

/** The table the rows sit in: its five columns headed, stacking into blocks on a narrow card. */
export function FieldTable({ children }: { children: ReactNode }) {
  return (
    <Box sx={STACK_CONTAINER}>
      <Box component="table" sx={{
        width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', borderTop: 1, borderColor: 'divider',
        [STACKED]: { display: 'block', '& tbody': { display: 'block' } },
      }}
      >
        <Box component="thead" sx={{ [STACKED]: { display: 'none' } }}>
          <tr>
            {([['Field', 130], ['Now', undefined], ['Proposed', undefined], ['Read from', 180], ['Answer', 210]] as const).map(([name, width]) => (
              <Box component="th" key={name} scope="col" sx={{ ...cell, ...SMALL, width, fontWeight: 500, color: 'text.secondary', py: 1 }}>
                {name}
              </Box>
            ))}
          </tr>
        </Box>
        <tbody>{children}</tbody>
      </Box>
    </Box>
  );
}

/** A row's two answers, current first, and neither coloured (#2650): a wrong proposal reaches the card as often as a right one, and the tint already marks the change. */
export function AnswerCell({ words, busy, onKeep, onTake, other }: {
  words: { keep: string; take: string };
  busy: boolean;
  onKeep: () => void;
  onTake: () => void;
  /** One more value to choose, shown in the row's Proposed cell. */
  other?: { label: string; onUse: () => void } | null;
}) {
  return (
    <Box component="td" sx={{ ...cell, pr: 0, [STACKED]: { ...STACKED_CELL, pt: 1 } }}>
      <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
        <Tooltip title={KEEP_SETTLES} enterDelay={400} describeChild>
          <AnswerButton size="small" variant="outlined" color="inherit" busy={busy} onClick={onKeep}>{words.keep}</AnswerButton>
        </Tooltip>
        <AnswerButton size="small" variant="outlined" color="inherit" busy={busy} onClick={onTake}>{words.take}</AnswerButton>
        {other && <AnswerButton size="small" variant="outlined" color="inherit" busy={busy} onClick={other.onUse}>{other.label}</AnswerButton>}
      </Stack>
    </Box>
  );
}

export function FieldRows({ fields, place, placeId, busy, articleName, onKeep, onTake, onUseName }: {
  fields: FieldRowsField[];
  /** The place's item and article, which a value read from it is linked to. */
  place: ReadPlace;
  /** The place a moved point belongs to, whose outline the map draws. */
  placeId?: number;
  busy: boolean;
  /** The title of the place's English article, offered in the name's row where it is neither name there (#3476). */
  articleName?: string | null;
  /** "Keep": settles the field and changes nothing readers see. */
  onKeep: (field: string) => void;
  /** "Add", "Move", "Use new text": writes the proposed value. */
  onTake: (field: string) => void;
  /** "Use Wikipedia's title": gives the place that name instead of either. */
  onUseName?: (name: string) => void;
}) {
  return (
    <FieldTable>
          {fields.map(({ field, rows }) => {
            const first = rows[0];
            if (!first) return null;
            const words = answerWords(field.field, first.kind);
            const several = rows.length > 1;
            const title = field.field === 'name' && onUseName ? offeredArticleName(articleName, [first.before, first.after]) : null;
            return (
              <Box component="tr" key={field.field} sx={{ [STACKED]: STACKED_ROW }}>
                <Box component="th" scope="row" sx={{ ...cell, fontWeight: 600 }}>
                  <Typography variant="body2" component="span" sx={{ fontWeight: 600 }}>
                    {several
                      ? fieldName(field.field, 'details')
                      : <Term meaning={first.meaning} name={fieldName(field.field, first.meaning.label)} />}
                  </Typography>
                </Box>
                <Box component="td" sx={cell}>
                  <StackLabel>Now</StackLabel>
                  <Stack spacing={0.75} sx={{ minWidth: 0, flex: 1 }}>
                    {rows.map(row => (
                      <Box key={row.id}>
                        <RowName row={row} several={several} />
                        <SideValue row={row} side="before" />
                        <CurrentNote field={field} />
                        {/* On a conflict, who claimed the value readers see, and what was answered before. */}
                        {row.provenance && <ProvenanceTrail field={row.provenance} />}
                      </Box>
                    ))}
                  </Stack>
                </Box>
                <Box component="td" sx={cell}>
                  <StackLabel>Proposed</StackLabel>
                  <Stack spacing={0.75} sx={{ minWidth: 0, flex: 1 }}>
                    {rows.map(row => (
                      <Box key={row.id}>
                        <RowName row={row} several={several} />
                        <SideValue row={row} side="after" />
                        <ProposedNote field={field} row={row} placeId={placeId} />
                      </Box>
                    ))}
                    {title && (
                      <Typography variant="body2" color="text.secondary" component="div" sx={SMALL}>
                        Wikipedia’s title: <Box component="span" sx={{ color: 'text.primary' }}>{title}</Box>
                      </Typography>
                    )}
                  </Stack>
                </Box>
                <Box component="td" sx={cell}>
                  <StackLabel>From</StackLabel>
                  <ReadFromCell field={field} place={place} />
                </Box>
                <AnswerCell
                  words={words} busy={busy} onKeep={() => onKeep(field.field)} onTake={() => onTake(field.field)}
                  other={title && onUseName ? { label: 'Use Wikipedia’s title', onUse: () => onUseName(title) } : null}
                />
              </Box>
            );
          })}
    </FieldTable>
  );
}
