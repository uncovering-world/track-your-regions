/**
 * The one question a curator is looking at, and everything it rests on.
 *
 * The cards are unchanged from when they were a stack — they were already the right size
 * for this; what changes is that exactly one is on screen. That is the point of the split:
 * the evidence a decision needs (both versions in full, the object, the works a rule
 * counted) is what made a scrollable stack unworkable, and it is exactly what a curator
 * wants when the question is the one in front of them.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Box, Typography, type Theme } from '@mui/material';
import type { QueueRow, RowKind } from './queueRows';
import { MissingCard, ConflictCard } from './ReviewQueue';
import { RefusedCard } from './RefusedCards';
import { PinQuestionCard } from './PinQuestionCard';
import { VisitQuestionCard } from './VisitQuestionCard';
import { ApproximatePointsCard } from './ApproximatePointsCard';
import { FindSitesCard } from './FindSitesCard';
import { SuccessorsCard } from './SuccessorsCard';
import { HeldPeriodCard } from './HeldPeriodCard';
import { lazyChunk } from '../../utils/lazyChunk';
import { ChunkBoundary } from '../shared/ChunkBoundary';
import { TimeProposalCard } from './TimeProposalCard';
import { HandPlacementCard } from './HandPlacementCard';
import { SourcesCard } from './SourcesCard';
import { ComponentItemsCard } from './ComponentItemsCard';
import { MergeProposalsCard } from './MergeProposalsCard';
import { KindMissingCard } from './KindMissingCard';
import { asksOfKinds } from './kindQuestions';
import { GatedCard } from './WaitingToPublish';
import { WithdrawnCard } from './WithdrawnPoints';
import { SteppedAside } from './SteppedAside';
import { JevIntroProvider } from './JevReading';
import { AnswerBenchContext, type AnswerStage, type AsideLine } from '../../hooks/useReviewAnswer';
import { NamedPlace } from '../shared/PlaceTitle';

// Its own chunk, loaded when a border ask comes up: the review page's chunk stays within its budget.
const BorderAskCard = lazyChunk(() => import('./BorderAskCard').then(m => ({ default: m.BorderAskCard })));
const UnplacedWorkCard = lazyChunk(() => import('./UnplacedWorkCard').then(m => ({ default: m.UnplacedWorkCard })));
const SeriesQuestionCard = lazyChunk(() => import('./SeriesQuestionCard').then(m => ({ default: m.SeriesQuestionCard })));

/**
 * What this kind of question means, above the card that answers it.
 *
 * These were section preambles when the page was one column, and they have to survive the
 * split — they are the only place the *class* of question is explained, and a curator
 * meeting their first refusal needs to know that the row is already hidden from readers
 * before they read a word of the rule. On the bench they are better placed than they were:
 * shown once, beside the decision, rather than once above nineteen of them.
 */
// One plain sentence above a card, saying what its list is (#2703); none where the card
// already says it: the disagreement's table, an arrival's or a held change's foot, the
// closure card's question.
const KIND_NOTE: Record<RowKind, string> = {
  conflicts: 'Your versions of places, which a source keeps proposing to change.',
  sources: '',
  waiting: '',
  refused: 'Places a rule of ours kept out of a list, though a source lists them there.',
  missing: 'Places a source stopped finding in a run that finished without errors.',
  withdrawn: 'Places still listed whose source no longer lists one or more of their locations.',
  'component-items': 'Parts of a serial site with no Wikidata entry for their UNESCO number, and entries found beside them.',
  'merge-proposals': '',
  'pin-question': 'A curator’s pinned answer about a place in a list, which a run asks about again.',
  'visit-question': 'Places a list offers that little says a visitor goes to.',
  'approximate-points': 'World Heritage components the list places only roughly, with hints of where they stand.',
  'approximate-unhinted': 'World Heritage components the list places only roughly, with nothing else saying where they stand.',
  'find-sites': 'Finds a museum holds whose own point stands on this place.',
  successors: '',
  'held-periods': 'Places whose dates a source reads otherwise than readers see them.',
  'time-proposals': '',
  'hand-placements': '',
  'series-questions': '',
  'border-asks': '',
  'unplaced-works': '',
};

/** The note above a kind whose source stopped listing a place other sources still list (#1264). */
const KIND_MISSING_NOTE = 'Places one source stopped listing in a kind while other sources still list them.';

export function ReviewBench({ row, onDone, onSkip, stage, aside = [] }: {
  row: QueueRow | undefined;
  /** Told of each answer saved, with what it did beyond itself where it says. */
  onDone: (message?: string) => void;
  /** Opens the next question without answering this one: a card's "Not sure". */
  onSkip?: () => void;
  /** The page's answers stepped aside (#2718): lent to the card's answers, and drawn above it. */
  stage?: AnswerStage;
  aside?: readonly AsideLine[];
}) {
  if (!row) {
    return (
      <Box sx={{ p: 4 }}>
        <SteppedAside lines={aside} />
        {/* Reachable for the one render between a row being answered away and the page
            choosing the next one — and only that, since the list always has a selection
            otherwise, and a row an answer only moved keeps its card (`ReviewPage`, #1779). No mention of keys: nothing in this branch binds one, and the
            keyboard is deliberately deferred to 1.0. */}
        <Typography color="text.secondary">
          Pick a question on the left.
        </Typography>
      </Box>
    );
  }

  // A kind whose source stopped listing a place others still list asks something
  // narrower than the place's own card, and its note must not offer what it does not.
  const note = row.kind === 'missing' && asksOfKinds(row.items) ? KIND_MISSING_NOTE : KIND_NOTE[row.kind];
  // The bench is keyed by its row, so each card on it introduces Jev afresh, by its first reading.
  const card = <JevIntroProvider><BenchCard row={row} onDone={onDone} onSkip={onSkip} /></JevIntroProvider>;

  return (
    <Box sx={{ p: 3 }}>
      <SteppedAside lines={aside} />
      {note && (
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {note}
        </Typography>
      )}
      {/* The card's answers step it aside through the page's stage, under the row they answer. */}
      {stage
        ? <AnswerBenchContext.Provider value={{ row: { key: row.key, id: row.id, name: row.name }, stage }}>{card}</AnswerBenchContext.Provider>
        : card}
    </Box>
  );
}

/** How long a card that has just taken the bench ignores the pointer. */
const SETTLING_MS = 400;

/**
 * Around the bench, which is keyed by its row, so that the next question's card is a card of
 * its own (#2718). Two things a step aside would otherwise get wrong:
 *
 * - **The pointer.** The next card's answers land where the answered card's were, under a
 *   pointer that has not moved: the button under it lit as hovered, and a double click
 *   answered the next card too. For a moment after a card takes the bench it ignores the
 *   pointer, so it shows only its own rest state and takes no click meant for the one before.
 * - **The focus.** The answered card's button leaves the page with the focus on it. The focus
 *   goes to the bench as a whole, with the theme's focus ring and nothing else, so a keyboard
 *   answer keeps its place rather than starting again at the top of the page.
 */
export function BenchHolder({ rowKey, children }: { rowKey: string | undefined; children: ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  const shown = useRef(rowKey);
  const focusWasHere = useRef(false);
  const [settling, setSettling] = useState(false);
  // Read before the answered card leaves the page: once it has, the focus is on nothing.
  if (shown.current !== rowKey) {
    focusWasHere.current = holder.current?.contains(document.activeElement) ?? false;
    shown.current = rowKey;
  }
  useEffect(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (focusWasHere.current && lost) holder.current?.focus({ preventScroll: true });
    focusWasHere.current = false;
    if (rowKey === undefined) return undefined;
    setSettling(true);
    const timer = setTimeout(() => setSettling(false), SETTLING_MS);
    return () => clearTimeout(timer);
  }, [rowKey]);
  return (
    <Box
      ref={holder}
      tabIndex={-1}
      data-settling={settling || undefined}
      sx={{
        outline: 'none',
        // The theme's ring, as `MuiButtonBase` draws it on a focused button.
        '&:focus-visible': { outline: (theme: Theme) => `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 },
        pointerEvents: settling ? 'none' : undefined,
      }}
    >
      {children}
    </Box>
  );
}

/** The card that answers the row's kind of question. */
function BenchCard({ row, onDone, onSkip }: { row: QueueRow; onDone: (message?: string) => void; onSkip?: () => void }) {
  return (
    <>
      {row.kind === 'conflicts' && row.item && <ConflictCard item={row.item} onDone={onDone} />}
      {row.kind === 'sources' && row.item && <SourcesCard item={row.item} onDone={onDone} />}
      {row.kind === 'component-items' && row.item && <ComponentItemsCard item={row.item} onDone={onDone} />}
      {row.kind === 'merge-proposals' && row.item && <MergeProposalsCard item={row.item} onDone={onDone} onSkip={onSkip} />}
      {row.kind === 'refused' && row.items && <RefusedCard items={row.items} onDone={onDone} />}
      {row.kind === 'pin-question' && row.items && <PinQuestionCard items={row.items} onDone={onDone} />}
      {row.kind === 'visit-question' && row.items && <VisitQuestionCard items={row.items} onDone={onDone} />}
      {row.kind === 'find-sites' && row.item && <FindSitesCard item={row.item} onDone={onDone} />}
      {row.kind === 'successors' && row.item && <SuccessorsCard item={row.item} onDone={onDone} />}
      {row.kind === 'held-periods' && row.items && <HeldPeriodCard items={row.items} onDone={onDone} onSkip={onSkip} />}
      {row.kind === 'time-proposals' && row.items && <TimeProposalCard items={row.items} onDone={onDone} onSkip={onSkip} />}
      {row.kind === 'hand-placements' && row.items && <HandPlacementCard items={row.items} onDone={onDone} onSkip={onSkip} />}
      {row.kind === 'series-questions' && row.item && (
        <ChunkBoundary><SeriesQuestionCard item={row.item} onDone={onDone} onSkip={onSkip} /></ChunkBoundary>
      )}
      {row.kind === 'border-asks' && row.item && (
        <ChunkBoundary><BorderAskCard item={row.item} onDone={onDone} onSkip={onSkip} /></ChunkBoundary>
      )}
      {row.kind === 'unplaced-works' && row.work && (
        <ChunkBoundary><UnplacedWorkCard work={row.work} onDone={onDone} onSkip={onSkip} /></ChunkBoundary>
      )}
      {(row.kind === 'approximate-points' || row.kind === 'approximate-unhinted') && row.item && (
        <ApproximatePointsCard item={row.item} onDone={onDone} />
      )}
      {row.kind === 'missing' && row.items && asksOfKinds(row.items) && <KindMissingCard items={row.items} onDone={onDone} />}
      {row.kind === 'missing' && row.item && !asksOfKinds(row.items) && <MissingCard item={row.item} onDone={onDone} />}
      {row.kind === 'withdrawn' && row.item && <WithdrawnCard item={row.item} onDone={onDone} />}
      {row.kind === 'waiting' && row.sections && <GatedCard sections={row.sections} onDone={onDone} />}
      {/* A row whose payload is missing is a bug in the row builder rather than a state a
          curator can be in — but silence here would read as "nothing to decide", which is
          the one answer this screen must never give by accident. */}
      {!row.item && !row.sections && !row.work && (
        <Alert severity="warning">
          This question could not be opened. Reload the page. If it still does not open, the
          queue and the screen disagree about what <NamedPlace name={row.name} /> is asking.
        </Alert>
      )}
    </>
  );
}
