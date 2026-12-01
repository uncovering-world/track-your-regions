/**
 * One held or claimed field of a place, asked as a question (#2650, the
 * maintainer's rule of 2026-11-30): who proposes what in one line, the
 * question, the answers right under it, and nothing between them. What was
 * read, and where, folds under the answers (`ReadFold`): the field now and as
 * proposed, the statement it was read from, linked, and the day it was read.
 *
 * Aqua Virgo, a claimed point: "Wikidata proposes moving it about 12 km east,
 * to near Salone." / "Should Aqua Virgo's location change?" ⓘ / Keep current,
 * Use proposed / the fold with the two points and Wikidata Q600139's P625.
 */

import type { ReactNode } from 'react';
import { Box, Link, Stack, Typography } from '@mui/material';
import type { ProposedField } from '../../api/reviewQueue';
import { FactSideValue } from './FactTable';
import type { FactRow } from './factRows';
import { HelpHint } from './HelpHint';
import { ReadFold } from './ReadFold';
import { CHANGE_COLUMNS, KEEP_SETTLES } from './selection/answerWords';
import { claimLine, evidenceLink, fieldQuestion, questionName, readOnLine, type ClaimCircumstance } from './fieldQuestionWords';

/** Where a value was read, linked; a dash where nothing says. */
function SourceCell({ field }: { field: ProposedField }) {
  const link = field.evidence ? evidenceLink(field.evidence) : null;
  if (!link) return <Typography variant="body2" color="text.disabled">—</Typography>;
  return (
    <Link href={link.href} target="_blank" rel="noopener noreferrer" variant="body2" underline="hover">
      {link.label}
    </Link>
  );
}

/** The fold's "What" cell, in sentence case: "Location", "Picture", "Wikipedia article". */
function whatLabel(field: string, label: string): string {
  const name = questionName(field, label);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)}`;
}

export function FieldQuestion({ place, field, rows, answers, asked, run, over }: {
  /** The place the card is about, as its heading names it. */
  place: string;
  /** The field as the queue proposes it: its evidence and, for a point, where it would go. */
  field: ProposedField;
  /** The rows the field makes (`rowsFor`): one, or one per named part of an object value. */
  rows: FactRow[];
  /** The two labelled buttons that record an answer (#2673). */
  answers: ReactNode;
  /** When the question was first asked, where a later run asks it again (`askedSince`). */
  asked?: string | null;
  /** The run or runs that propose it, as a sentence: "Proposed by run 47." */
  run?: string | null;
  /** On a conflict card, the curators whose edit the proposal is over. */
  over?: ClaimCircumstance['over'];
}) {
  const first = rows[0];
  if (!first) return null;
  const readOn = [field.evidence ? readOnLine(field.evidence) : '', run ?? '',
    asked ? `${asked.charAt(0).toUpperCase()}${asked.slice(1)}.` : '']
    .filter(Boolean).join(' ');
  const unseen = rows.every(row => row.kind === 'new' && row.meaning.unseen);
  return (
    <Box>
      <Typography variant="body1" color="text.secondary">{claimLine(field, first.meaning.label, first.kind, { over, unseen })}</Typography>
      {/* What "Keep current" does is behind the ⓘ, not under the answers: it is
          read once, and the answers stand right under the question. */}
      <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 1.5 }}>
        <Typography variant="h6" component="h3">{fieldQuestion(place, field.field, first.meaning.label, first.kind)}</Typography>
        <HelpHint label="what keeping the current value does" text={KEEP_SETTLES} />
      </Stack>
      {answers}
      <ReadFold
        columns={[CHANGE_COLUMNS.before, CHANGE_COLUMNS.after]}
        rows={rows.map(row => ({
          label: whatLabel(row.field, row.meaning.label),
          cells: [<FactSideValue key="before" row={row} side="before" />, <FactSideValue key="after" row={row} side="after" />],
          source: <SourceCell field={field} />,
        }))}
        caption={readOn && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>{readOn}</Typography>
        )}
      />
    </Box>
  );
}
