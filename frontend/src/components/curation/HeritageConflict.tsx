/**
 * A World Heritage fact a curator corrected, and a later run that still reads
 * UNESCO's data otherwise (#2648): "Keep your criteria for Cathedral, Alcázar
 * and Archivo de Indias in Seville?" over the curator's answer beside UNESCO's,
 * with *Keep my answer* and *Use UNESCO's*, and each fact's own pair where it
 * asks about several.
 *
 * The question opens the card, the two values stand side by side with UNESCO's
 * marked, and UNESCO's is named by the page that was read
 * (docs/tech/interface-writing.md, rules 8 to 10). The answers are the conflict
 * card's own (`ConflictCard`): keeping writes nothing and settles the question
 * for the value UNESCO read, using UNESCO's writes it and hands the fact back.
 *
 * The curator's side is the value the record holds now, read with the place's
 * record (`fetchPlaceHeritage`), since that is what *Keep* keeps: a correction
 * made after the run asked replaces the value the run's record saw. Each fact
 * is its own claimant's: where Ana corrected the criteria and Ben the area,
 * the card says so row by row.
 */

import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Box, Card, CardContent, Link, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { HERITAGE_FIELDS } from '@tyr/shared/heritage';
import { fetchPlaceHeritage, type HeritageRecord } from '../../api/heritage';
import { queryKeys } from '../../api/queryKeys';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { useAuth } from '../../hooks/useAuth';
import { formatApproximateDate } from '../../utils/dateFormat';
import { areaText, criteriaApart, heritageValueText, inWords, staysText, type HeritageSpan } from '../../utils/heritageWords';
import { leadingNameOf } from '../../utils/displayName';
import { safeHref } from '../../utils/safeHref';
import { CriteriaChips } from './CriteriaChips';
import { heritagePage } from './HeritageArrival';

type Proposed = NonNullable<ReviewQueueItem['proposed']>[number];

const FACT_NAMES: Record<string, { question: string; row: string }> = {
  [HERITAGE_FIELDS.criteria]: { question: 'criteria', row: 'Inscription criteria' },
  [HERITAGE_FIELDS.area]: { question: 'area', row: 'Area' },
  [HERITAGE_FIELDS.danger]: { question: 'Danger List stays', row: 'Danger List stays' },
};

/** Whether every field a conflict asks about is a World Heritage fact a curator corrects. */
export function isHeritageConflict(proposed: readonly Proposed[]): boolean {
  return proposed.length > 0 && proposed.every((entry) => entry.field in FACT_NAMES);
}

/** A fact's value as the card draws it. */
function valueOf(field: string, value: unknown): ReactNode {
  if (field === HERITAGE_FIELDS.criteria) return <CriteriaChips criteria={Array.isArray(value) ? value.map(String) : []} />;
  if (field === HERITAGE_FIELDS.area) return areaText(typeof value === 'number' ? value : null);
  return staysText(Array.isArray(value) ? value as HeritageSpan[] : null);
}

/** Each fact as the record holds it now, where the record is read. */
function storedOf(record: HeritageRecord | null | undefined, field: string): unknown {
  if (!record) return undefined;
  const { facts: held } = record;
  if (field === HERITAGE_FIELDS.criteria) return held.criteria;
  if (field === HERITAGE_FIELDS.area) return held.area_ha;
  return held.stays;
}

/** Whether a fact's claim is the viewer's own: one with no claimant named is. */
function isMine(entry: Proposed, viewer: string | null): boolean {
  return !entry.claim || (viewer !== null && entry.claim.by === viewer);
}

/** Who corrected the facts, the viewer as "You": "You and Ben". */
function claimants(proposed: readonly Proposed[], viewer: string | null): string[] {
  const names = proposed.map((entry) => (isMine(entry, viewer) ? 'You' : entry.claim!.by));
  // "You" first, as a sentence names the reader: "You and Ben", never "Ben and You".
  const [first, ...rest] = [...new Set(names)].sort((a, b) => Number(b === 'You') - Number(a === 'You'));
  return [leadingNameOf(first)!, ...rest];
}

/** Whether two values of a fact say the same: criteria in any order, the area, the stays as read. */
function sameFact(field: string, a: unknown, b: unknown): boolean {
  const sorted = (v: unknown) => (Array.isArray(v) ? [...v].map(String).sort((x, y) => x.localeCompare(y)) : v);
  const text = (v: unknown) => heritageValueText(field, field === HERITAGE_FIELDS.criteria ? sorted(v) : v);
  return text(a) === text(b);
}

/**
 * How UNESCO's reading differs from the curator's value, in words that give
 * the curator no act they did not do: "UNESCO’s data leaves out “Tied to events
 * or ideas”." A difference is not an edit, since the run may read a criterion
 * the curator never touched. A fact corrected back to UNESCO's reading after
 * the run asked says so, since the claim still stands and the card still asks.
 * Empty where the table alone says it: the area, the stays.
 */
function howItDiffers(entry: Proposed): string {
  if (sameFact(entry.field, entry.old, entry.new)) return ' It now matches UNESCO’s data.';
  if (entry.field !== HERITAGE_FIELDS.criteria) return '';
  const held = Array.isArray(entry.old) ? entry.old.map(String) : null;
  const read = Array.isArray(entry.new) ? entry.new.map(String) : null;
  const leftOut = criteriaApart(held, read).map((label) => `“${label}”`);
  const added = criteriaApart(read, held).map((label) => `“${label}”`);
  const parts = [
    ...(leftOut.length > 0 ? [`leaves out ${inWords(leftOut)}`] : []),
    ...(added.length > 0 ? [`lists ${inWords(added)}`] : []),
  ];
  return ` UNESCO’s data ${parts.join(' and ')}.`;
}

/** Whose answers the card asks about: the viewer's, another curator's, or more than one curator's. */
type Owner = 'mine' | 'theirs' | 'mixed';

const OWNER_WORDS: Record<Owner, {
  asked: string; shownStays: string; shown: string; kept: string; column: string; keepOne: string; keepAll: string; useOne: string;
}> = {
  mine: {
    asked: 'your', shownStays: 'Readers see your Danger List stays until you answer.', shown: 'Readers see your value until you answer.', kept: 'Your value stays until you answer.',
    column: 'Your answer', keepOne: 'Keep my answer', keepAll: 'Keep all my answers', useOne: 'Use UNESCO’s',
  },
  theirs: {
    asked: 'the curator’s', shownStays: 'Readers see that curator’s Danger List stays until you answer.', shown: 'Readers see that value until you answer.', kept: 'That value stays until you answer.',
    column: 'The curator’s answer', keepOne: 'Keep their answer', keepAll: 'Keep all their answers', useOne: 'Use UNESCO’s',
  },
  mixed: {
    asked: 'the corrected', shownStays: 'Readers see the corrected Danger List stays until you answer.', shown: 'Readers see these values until you answer.', kept: 'These values stay until you answer.',
    column: 'Curators’ answers', keepOne: 'Keep all the answers', keepAll: 'Keep all the answers', useOne: 'Use all of UNESCO’s',
  },
};

/** Whose answers the facts are, from each fact's own claim. */
function ownerOf(proposed: readonly Proposed[], viewer: string | null): Owner {
  const who = claimants(proposed, viewer);
  if (who.length > 1) return 'mixed';
  return who[0] === 'You' ? 'mine' : 'theirs';
}

/**
 * The card's question and the line under it. `viewer` is the signed-in
 * curator's name, to say "you" for their own answer. Where the facts are more
 * than one curator's (`mixed`), the card names each row's claimant.
 */
export function heritageConflictQuestion(
  name: string, proposed: readonly Proposed[], viewer: string | null,
): { question: string; line: string; owner: Owner } {
  const facts = proposed.length === 1 ? FACT_NAMES[proposed[0].field].question : 'World Heritage facts';
  const owner = ownerOf(proposed, viewer);
  const words = OWNER_WORDS[owner];
  const claim = owner === 'mixed' ? null : proposed.find((entry) => entry.claim)?.claim ?? null;
  const when = claim ? ` on ${formatApproximateDate(dayOf(claim.at))}` : '';
  const single = proposed.length === 1;
  const what = single ? `corrected the ${FACT_NAMES[proposed[0].field].question}` : 'corrected these facts';
  const differs = single ? howItDiffers(proposed[0]) : '';
  // Only the stays are shown to readers: the criteria and the area are read by curators and placement.
  const shown = proposed.some((entry) => entry.field === HERITAGE_FIELDS.danger);
  // Of several facts only the stays are shown to readers, so the line names them.
  const seen = single ? words.shown : words.shownStays;
  return {
    question: `Keep ${words.asked} ${facts} for ${name}?`,
    line: `${inWords(claimants(proposed, viewer))} ${what}${when}.${differs} ${shown ? seen : words.kept}`,
    owner,
  };
}

/** Where the read of the place's record stands: read fresh and there, being read, or not to be had. */
type RecordState = 'known' | 'reading' | 'missing';

function recordState(fetching: boolean, failed: boolean, record: HeritageRecord | null | undefined): RecordState {
  if (fetching) return 'reading';
  if (failed || record === null) return 'missing';
  return record === undefined ? 'reading' : 'known';
}

/** The line under the question until the record is read: no word of the run's snapshot. */
const RECORD_STATE_LINE: Record<Exclude<RecordState, 'known'>, string> = {
  reading: 'Reading the place’s record…',
  missing: 'The place’s record could not be read, so Keep waits. Reload the page to try again.',
};

const RECORD_STATE_CELL: Record<Exclude<RecordState, 'known'>, string> = { reading: 'Reading…', missing: 'Not read' };

/** A moment as its day. */
function dayOf(iso: string): { year: number; month: number; day: number } {
  const date = new Date(iso);
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export function HeritageConflictCard({ item, busy, refusal, onKeep, onUse }: {
  item: ReviewQueueItem;
  busy: boolean;
  /** Why the last answer was not saved (#2718), above the answers. */
  refusal: string | null;
  onKeep: (fields: string[]) => void;
  onUse: (fields: string[]) => void;
}) {
  const { user } = useAuth();
  const viewer = user?.displayName?.trim() || null;
  const read = useQuery({
    queryKey: queryKeys.curation.placeHeritage(item.id),
    queryFn: () => fetchPlaceHeritage(item.id),
    staleTime: 0,
  });
  // The curator's side as the record holds it now. *Keep* keeps that value, so it waits for a
  // fresh read of a record that is there, rather than stand beside the run's snapshot or a cached
  // copy being refreshed; *Use UNESCO's* takes the value shown.
  // A refresh paused offline is still a read in progress: `isFetching` is false then, `fetchStatus` is not idle.
  const state = recordState(read.fetchStatus !== 'idle', read.isError, read.isSuccess ? read.data?.heritage ?? null : undefined);
  const known = state === 'known';
  const record = known ? read.data?.heritage : undefined;
  const proposed = (item.proposed ?? []).map((entry) => {
    const stored = storedOf(record, entry.field);
    return stored === undefined ? entry : { ...entry, old: stored };
  });
  const fields = proposed.map((entry) => entry.field);
  const { question, line, owner } = heritageConflictQuestion(item.name, proposed, viewer);
  const words = OWNER_WORDS[owner];
  const mixed = owner === 'mixed';
  const place = { name: item.name, externalId: item.external_id };
  // Several facts are answered one by one too: Seville's criteria kept while UNESCO's area is taken.
  const several = proposed.length > 1;
  const whoseOf = (entry: Proposed) => (isMine(entry, viewer) ? 'my' : 'their');
  const keepAll = several ? words.keepAll : words.keepOne;
  const useAll = several ? 'Use all of UNESCO’s' : words.useOne;

  return (
    <Card variant="outlined">
      <CardContent>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{question}</Typography>
        <Typography variant="body2" color={state === 'missing' ? 'error' : 'text.secondary'} sx={{ mb: 1.5 }}>
          {known ? line : RECORD_STATE_LINE[state]}
        </Typography>
        <Box sx={{ overflowX: 'auto' }}>
          <Table size="small" sx={{ minWidth: 480 }}>
            <TableHead>
              <TableRow>
                <TableCell>Fact</TableCell>
                <TableCell>{words.column}</TableCell>
                <TableCell>UNESCO’s data</TableCell>
                {several && <TableCell>Answer</TableCell>}
              </TableRow>
            </TableHead>
            <TableBody>
              {proposed.map((entry) => {
                const page = heritagePage(place, entry.field === HERITAGE_FIELDS.danger && Array.isArray(entry.new) ? entry.new : []);
                const href = safeHref(page.href);
                return (
                  <TableRow key={entry.field}>
                    <TableCell sx={{ verticalAlign: 'top' }}>{FACT_NAMES[entry.field].row}</TableCell>
                    <TableCell sx={{ verticalAlign: 'top', color: 'text.secondary' }}>
                      {known ? valueOf(entry.field, entry.old) : RECORD_STATE_CELL[state]}
                      {mixed && (
                        <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
                          {isMine(entry, viewer) ? 'Yours' : `${leadingNameOf(entry.claim!.by)}’s`}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ verticalAlign: 'top', bgcolor: 'action.selected', fontWeight: 500 }}>
                      {valueOf(entry.field, entry.new)}
                      <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                        From {href ? <Link href={href} target="_blank" rel="noopener noreferrer">{page.label}</Link> : page.label}
                      </Typography>
                    </TableCell>
                    {several && (
                      <TableCell sx={{ verticalAlign: 'top' }}>
                        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                          <AnswerButton
                            size="small" busy={busy} disabled={!known} aria-label={`Keep ${whoseOf(entry)} ${FACT_NAMES[entry.field].question}`}
                            onClick={() => onKeep([entry.field])}
                          >Keep</AnswerButton>
                          <AnswerButton
                            size="small" color="inherit" busy={busy} aria-label={`Use UNESCO’s ${FACT_NAMES[entry.field].question}`}
                            onClick={() => onUse([entry.field])}
                          >Use UNESCO’s</AnswerButton>
                        </Stack>
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        <AnswerRefusal reason={refusal} />
        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} flexWrap="wrap" useFlexGap>
          <AnswerButton variant="outlined" busy={busy} disabled={!known} onClick={() => onKeep(fields)}>{keepAll}</AnswerButton>
          <AnswerButton variant="outlined" color="inherit" busy={busy} onClick={() => onUse(fields)}>{useAll}</AnswerButton>
        </Stack>
      </CardContent>
    </Card>
  );
}
