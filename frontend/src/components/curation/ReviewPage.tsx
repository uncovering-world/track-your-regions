/**
 * The review screen: the queue on the left, the question under decision on the right.
 *
 * It was one column of cards, and the cards are the reason that stopped working. Each one
 * now carries what its decision rests on — both versions of a disputed text in full, the
 * object with its picture and its place, the works a rule counted — so nineteen of them
 * stacked meant reaching the twentieth question by scrolling past nineteen answers' worth
 * of evidence. Splitting them is not decoration: the evidence is what makes a list
 * necessary.
 *
 * The list's column can show the same questions on a map instead (#2477, `view=map`): the
 * card stays where it is, and a marker opens it the way a row does, by the address's `row`.
 * The ticks and the batch answers stay the list's.
 *
 * What the page decides is smaller than it was. **The address owns the filters, the order
 * and the selected row** (ADR-0051 decision 5) — the toolbar reports a change, this page
 * writes it into the URL through `useReviewAddress`, and the URL is what the query is
 * asked with, so a filtered feed is a link and Back undoes a filter. **`useReviewQueue`
 * owns the read**: the cursor pages of the one union and the three offsets the answered
 * lists still page by. What is left here is the curator's side of it — which question is
 * open, the line that says what the last answer did, and where the two columns sit. The
 * cards answer for themselves, as they always did.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Stack, Tab, Tabs, Typography,
} from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import {
  bringRunBack, setRunAside, type ReviewQueueItem, type ReviewQueueKind,
} from '../../api/reviewQueue';
import { LoadingSpinner } from '../shared/LoadingSpinner';
import { buildReviewUrl, isFilteredReview } from '../../utils/appUrl';
import { plural } from '../../utils/plural';
import { useReviewAddress, type ReviewPatch } from '../../hooks/useReviewAddress';
import type { ReviewAddress } from '../../utils/appUrl';
import { nextSelection, skipTarget, type QueueRow, type RowKind } from './queueRows';
import { useReviewQueue } from './useReviewQueue';
import { useAnswerStage } from './useAnswerStage';
import { queryKeys } from '../../api/queryKeys';
import { ReviewQueueList } from './ReviewQueueList';
import { ReviewToolbar } from './feed/ReviewToolbar';
import { dayOf } from './feed/rowDate';
import { BenchHolder, ReviewBench } from './ReviewBench';
import { SteppedAside } from './SteppedAside';
import { AnsweredSection } from './AnsweredSection';
import { RefusedPartsCard } from './RefusedPartsCard';
import { KeptOutCard } from './RefusedCards';
import { AnsweredWithdrawalCard } from './WithdrawnPoints';
import { useRowSelection } from './selection/useRowSelection';
import { useAnswerSelection } from './selection/useAnswerSelection';
import { SelectionBar } from './selection/SelectionBar';
import { SelectionSummary } from './selection/SelectionSummary';
import { answerVerb, lostOfferedFor } from './selection/answerWords';
import { PinnedAnswers } from '../shared/AdmissionPins';
import { LazyCrowdedCities } from './crowding/LazyCrowdedCities';
import { LeaveStagedDialog } from './crowding/LeaveStagedDialog';
import { LazyReviewQueueMap } from './queueMap/LazyReviewQueueMap';
import { useMapWalk } from './queueMap/useMapWalk';
import { useShadowedArrivals } from './crowding/useShadowedArrivals';
import type { GroupStagings } from './crowding/crowdedGroups';

/**
 * What to add to "nothing here has changed what visitors see", which is not always true.
 *
 * Two kinds are exceptions, for opposite reasons, and both have to be named when they are
 * on the page — a promise a curator can see a counter-example to on the same screen is
 * worse than no promise. A refusal was never shown at all; a withdrawn point *was*, and
 * stopped being the moment the run marked it, since the queue asks only about points whose
 * `missing_since` is set and whose row a reader could reach. The other kinds are genuinely
 * exempt: an object flagged `missing` still reads as ordinary everywhere (ADR-0022, and
 * `offeredLocationSql`'s note in `backend/src/db/readerPredicates.ts` on why a *location* is
 * filtered on the same flag where an experience is not).
 *
 * A clause per kind rather than one covering both, because they are different facts and a
 * curator with only one of them on screen should not be told about the other.
 */
export function visibilityCaveat(kinds: Set<RowKind>): string {
  const clauses: string[] = [];
  if (kinds.has('withdrawn')) {
    clauses.push('the places an object lost outside a serial site, which readers stopped seeing'
      + ' when the run noticed');
  }
  if (kinds.has('refused')) {
    clauses.push('the rows our own rule for a list turned down, which are hidden already'
      + ' and say why');
  }
  if (clauses.length === 0) return '.';
  return `, except ${clauses.join(', and ')}.`;
}

/**
 * The card on the bench: the selected row, or, while that row is looked for, the one it
 * last was (#1779). An answer can move a row past the loaded pages; until the server says
 * whether it is still open and the list is read again at it, the card stays mounted under
 * the same key, rather than closing, reopening and losing what the curator typed into it.
 */
function useBenchRow(shown: QueueRow | undefined, row: string | null, looking: boolean): QueueRow | undefined {
  const [last, setLast] = useState<QueueRow | undefined>(undefined);
  if (shown !== undefined && shown !== last) setLast(shown);
  return shown ?? (looking && last?.key === row ? last : undefined);
}

/**
 * What an answered block says when a chip it does not follow is set. The search and the
 * source chip narrow the answered blocks as they narrow the questions; the region, the run
 * and the kind of question do not, since they choose among open questions and these are
 * answers (`getReviewQueue`). Said where a block is open and one of those is set, so a
 * narrowed page never reads as though they reached it. Null when none is set.
 */
function unfilteredNote(address: ReviewAddress): string | null {
  const unreached = [
    address.regionId !== null && 'the region',
    address.runId !== null && 'the run',
    address.kinds.length > 0 && 'the kind of question',
  ].filter((name): name is string => Boolean(name));
  if (unreached.length === 0) return null;
  const phrase = unreached.length > 1
    ? unreached.slice(0, -1).join(', ') + ' and ' + unreached.at(-1)
    : unreached[0];
  return `Not narrowed by ${phrase} you chose — only the search and the source reach this block.`;
}

/** A tab's name and, once read, how much waits under it. */
function TabLabel({ name, count }: { name: string; count: number | undefined }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1 }}>
      {name}
      {count !== undefined && (
        <Box component="span" sx={{ typography: 'body2', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
          {count.toLocaleString('en')}
        </Box>
      )}
    </Box>
  );
}

/** A card's "Not sure": the next question opened, or none where there is no other to open. */
function skipHandler(rows: QueueRow[], openIndex: number, go: (patch: { row: string }) => void): (() => void) | undefined {
  const to = skipTarget(rows, openIndex);
  return to === undefined ? undefined : () => go({ row: to });
}

export function ReviewPage() {
  const queryClient = useQueryClient();
  const { address, go } = useReviewAddress();
  const [notice, setNotice] = useState<string | null>(null);
  // The answers stepped aside (#2718): their rows leave the list and the counts at the press,
  // and a refused one opens again, the way a click on it does.
  const answers = useAnswerStage(useCallback((key: string) => go({ row: key }, { replace: true }), [go]));
  const queue = useReviewQueue(address, answers.asideKeys);
  // A read that landed after an answer was saved holds that answer: its line goes.
  const { settle } = answers;
  useEffect(() => { settle(queue.readMark); }, [settle, queue.readMark]);
  const { rows, total } = queue;
  // The queue's tab, listed or on a map (#2477): the same questions, read and selected alike.
  const questionsOpen = address.view !== 'crowded';
  const mapOpen = address.view === 'map';
  const tab: 'questions' | 'crowded' = questionsOpen ? 'questions' : 'crowded';

  /**
   * The *Crowded cities* tab (#2282): its count, read here for the tab's label, and the
   * answers staged in its windows, by city. They are the page's, not the tab's, so a
   * curator who leaves the tab by Back finds them on return; leaving it by its own tab
   * asks first, since the queue's tab shows none of them.
   */
  const shadowed = useShadowedArrivals();
  const shadowedCount = shadowed.data?.groups.reduce((sum, group) => sum + group.arrivals, 0);
  const [crowdStagings, setCrowdStagings] = useState<GroupStagings>(new Map());
  const crowdStaged = [...crowdStagings.values()].reduce((sum, staging) => sum + staging.size, 0);
  const [leavingCrowd, setLeavingCrowd] = useState(false);
  const openTab = (view: typeof tab) => {
    if (view === tab) return;
    if (view === 'questions' && crowdStaged > 0) setLeavingCrowd(true);
    else go({ view, crowd: null });
  };
  // A group opened opens on its region's list; a place opened in it is a step of its own (#2358). The group a
  // way in's place belongs to is written in beside the place, which stays open (#2487).
  const openCrowd = useCallback(
    (crowd: string, opts?: { replace?: boolean; place?: number }) => go({ crowd, crowdPlace: opts?.place ?? null }, opts),
    [go],
  );
  const openCrowdPlace = useCallback((crowdPlace: number | null) => go({ crowdPlace }), [go]);

  /**
   * The selected row is the address's, when the list still holds it.
   *
   * `row` naming nothing — a deep link into a question someone else answered, or the row
   * this curator just answered away — is not an error and not an empty bench: the page
   * picks the next question below and writes it back.
   */
  const selected = address.row !== null && rows.some(r => r.key === address.row)
    ? address.row : null;
  const selectedIndex = rows.findIndex(r => r.key === selected);

  /**
   * Where the curator was, kept across the refetch that removes the row they answered.
   *
   * `selectedIndex` is recomputed from the *current* rows, so the instant the answered row
   * leaves the queue it reads -1 — and -1 means "nothing was selected", which sends the
   * selection to the top of the list. That is the behaviour this page was built to avoid,
   * and it survived because `nextSelection` is tested in isolation while the wiring that
   * feeds it was not tested at all.
   */
  const lastIndex = useRef(0);

  // A filter is a different list, in which the index the curator had reached says nothing:
  // `nextSelection` clamps, so row 40 of the old list would open the new one at the last
  // of its three rows. A filtered list starts at the top.
  //
  // Declared *before* the tracker below, because effects run in declaration order within
  // one commit and Back can change the filter and restore a row in the same one: reset
  // last and the restored row's index is thrown away — the curator lands back on their
  // question, answers it, and is sent to row 1.
  //
  // Order is only half the guard, though: the tracker also has to *run* in that commit,
  // and `selectedIndex` on its own does not make it. The restored row can sit at the same
  // index it had before, and the order toggle — the one filter change that keeps `row`
  // (see `onFilterChange`) — usually leaves the index alone entirely. So the tracker
  // watches `queue.filterKey` too, and re-reads the real index after every reset. A
  // toolbar filter that clears `row` is unaffected either way: `selectedIndex` is -1 and
  // the tracker declines to write.
  useEffect(() => { lastIndex.current = 0; }, [queue.filterKey]);

  useEffect(() => {
    if (selectedIndex >= 0) lastIndex.current = selectedIndex;
  }, [selectedIndex, queue.filterKey]);

  // On the map, the question after an answer is the nearest open one the map holds.
  const { step: mapStep, nextAfterAnswer } = useMapWalk(address, selected, mapOpen);

  const onBench = useBenchRow(
    selectedIndex >= 0 ? rows[selectedIndex] : undefined, address.row, queue.settling || queue.stale,
  );

  // Follow the list rather than hold a key that no longer exists. Answering removes a row,
  // and the selection has to land on the question that took its place — the alternative is
  // an empty bench after every answer, which is a scroll and a click per card. Written
  // with `replace`: the page moved the selection, the curator did not, so Back must not
  // have to step back through it.
  // `queue.stale` is the guard that makes this safe beside `keepPreviousData`: through a
  // filter change the previous answer's rows stay on screen so the page does not blank,
  // and writing a `row` out of them would put a question the new address does not contain
  // into the address — which the next render would then have to correct. It waits.
  // `queue.settling` holds it while a row that left the loaded pages is looked for: a row
  // that only moved keeps its card (#1779), and only an answered one hands over.
  // Only on the queue's tab: the other tab's address is not the queue's to correct.
  // On the map the question that takes the answered one's place is not the list's next row
  // but the nearest open one the map holds (`useMapWalk`), and nothing once the map holds none.
  useEffect(() => {
    if (!questionsOpen || queue.stale || queue.settling || rows.length === 0 || selected !== null) return;
    const next = nextAfterAnswer(() => nextSelection(rows, lastIndex.current));
    if (next !== undefined) go({ row: next }, { replace: true });
  }, [rows, selected, go, queue.stale, queue.settling, questionsOpen, nextAfterAnswer]);

  // A change that names a different list clears the row with it: the question the curator
  // had open was chosen out of a list that no longer exists, and the effect above picks the
  // first row of the new one.
  //
  // The question is asked of the *list*, not of which keys the patch carries. A control's
  // patch mirrors the raw input it took — the search box's `q` is what the curator typed,
  // trailing space and all — while the address only ever holds the normalised form
  // (`normaliseReviewQ`, applied inside `buildReviewUrl`). Asking "does the patch carry `q`"
  // would clear the row on a keystroke whose *normalised* value never moved; asking "does
  // the built URL move" does not, because a patch that resolves to the same list builds the
  // same URL as the one already open.
  //
  // **Order and the set-aside toggle are the two exemptions**, and for the same reason:
  // reordering is the same questions read the other way round, and showing set-aside rows
  // adds to the list without narrowing it — either way the row a curator was reading is
  // still on the list, so clearing the selection would take them off the card they were
  // deciding on for no reason the curator asked for. `sort` and `showAside` are pinned to
  // their current values before the comparison, so a patch touching only one of them (or
  // both) always reads as the same list; a patch that carries a real filter alongside one of
  // them still clears the row, because the filter half of the comparison moves regardless.
  // (`filterKey`, below, still changes on the `showAside` path, so `lastIndex` resets to 0
  // there even though `row` survives — the remembered scroll position is lost, the row on
  // screen is not, which is the part a curator can see.)
  //
  // A control may report its change as a function of the address rather than as a finished
  // patch — a chip ticked twice in one open menu computes the second tick from the first
  // (`useReviewAddress`'s docblock says why the rendered address is not enough) — so the
  // patch is resolved inside `go`, against the address `go` itself is about to merge onto,
  // and only then compared for the exemption.
  const onFilterChange = useCallback((next: ReviewPatch) => {
    go(current => {
      const patch = typeof next === 'function' ? next(current) : next;
      const sameList = buildReviewUrl({
        ...current, ...patch, sort: current.sort, showAside: current.showAside, row: null,
      }) === buildReviewUrl({ ...current, row: null });
      return sameList ? patch : { ...patch, row: null };
    });
  }, [go]);

  // "Not sure" on a card (#2673): nothing is written, and the next question opens.
  const skip = skipHandler(rows, selectedIndex, go);

  // What an answer did beyond itself, in the notice line. The answer re-reads the queue and
  // the place's caches itself (`useReviewAnswer`), and says why it was refused on its card.
  const said = (message?: string) => setNotice(message ?? null);

  /**
   * A run's batch put aside or brought back (ADR-0051 decision 4), then the queue re-read.
   *
   * Re-read either way, for the reason every answer here does — a failure usually means
   * the server already holds the state that was asked for, which makes this page the stale
   * one. The reason lands in the same notice line an answer's does: there is nowhere else
   * on this page to say it, and a menu row that silently does nothing is worse.
   */
  const runAside = (call: Promise<unknown>, failure: string) => {
    setNotice(null);
    call
      .catch((e: unknown) => {
        const reason = e instanceof Error ? `: ${e.message}` : '.';
        setNotice(`${failure}${reason}`);
      })
      .finally(() => { queryClient.invalidateQueries({ queryKey: queryKeys.curation.reviewQueueAll }); });
  };

  /**
   * The ticks (#852), transient and cleared when the list changes under them —
   * with a line saying so, since a curator who ticked forty rows and changed a
   * chip has to know the forty are gone before they press Accept.
   */
  const onSelectionCleared = useCallback((count: number) => {
    setNotice(`The ${plural(count, 'ticked question')} ${count === 1 ? 'was' : 'were'} cleared: `
      + 'the filters changed, so the list it was ticked on is a different one.');
  }, []);
  const selection = useRowSelection(rows, queue.filterKey, onSelectionCleared);
  // Batch answers are the list's. The map opens one question at a time, and may open one the
  // list's page does not hold, so it holds no ticks however it is reached: the switch, Back or Forward.
  const clearSelection = selection.clear;
  useEffect(() => {
    if (mapOpen) clearSelection();
  }, [mapOpen, clearSelection]);
  const tickedRows = rows.filter(row => selection.keys.has(row.key));
  const answering = useAnswerSelection({
    address, rows: tickedRows, selection, total, pageSize: queue.pageSize, facets: queue.facets, setNotice,
  });
  const batchOpen = tickedRows.length > 0 || selection.allMatching;
  // *Lost* is decided against the filters as well as the ticks: an all-matching
  // selection reaches rows the ticks do not show.
  const lost = lostOfferedFor(tickedRows, selection.allMatching, address.kinds);

  /** One answered list's own pager, under its rows inside the collapsed block. */
  const pagerOver = (kind: ReviewQueueKind) => {
    const { offset, hasMore } = queue.pageOf(kind);
    if (!hasMore && offset === 0) return null;
    return (
      <Stack direction="row" spacing={1} sx={{ px: 2, py: 1 }}>
        <Button size="small" disabled={offset === 0} onClick={() => queue.step(kind, -1)}>
          Previous
        </Button>
        <Button size="small" disabled={!hasMore} onClick={() => queue.step(kind, 1)}>
          Show more
        </Button>
      </Stack>
    );
  };

  const unfiltered = unfilteredNote(address);

  /**
   * The three lists of answered work, which are not questions and do not join `rows`.
   *
   * Same shape and same reason — a row that is answered appears on no other surface, so
   * this page is the only place a mis-click can be undone — one about an object a rule
   * refused, one about a point a curator decided about (#544), one about a point or work
   * a curator turned down (#859). Written as a list rather than as three blocks, because
   * everything below treats them alike.
   */
  const answeredLists: Array<{
    kind: ReviewQueueKind;
    /** The noun the toggle offers, addressed to the curator. */
    label: string;
    explanation: string;
    items: ReviewQueueItem[];
    /**
     * How many the toggle says the block holds, **in the unit its label names**.
     *
     * Not `items.length` for all, because the lists count different things. A
     * kept-out row is one object and one kept-out thing, so the rows are the number. An
     * answered withdrawal is one *object* carrying up to a page of answered *places*, and
     * the label says places — so the rows would read "(1)" over a serial nomination
     * holding ninety-three of them, and the number that corrects it would appear only
     * after the click, which is the one thing the count exists to prevent.
     *
     * All three count this page rather than the whole backlog, as the block's pager implies.
     */
    count: number;
    card: (item: ReviewQueueItem) => React.ReactNode;
  }> = [
    {
      kind: 'keptOut',
      label: 'what you have kept out',
      explanation: 'Answered, so not waiting on you — listed because this page is the only '
        + 'place they appear in that kind at all. A kept-out row is hidden from that kind’s list, '
        + 'and where it is in no other kind, from every list and from its own address; if one of '
        + 'these was a mis-click, this is where it comes back.',
      items: queue.keptOut,
      count: queue.keptOut.length,
      card: item => <KeptOutCard key={`${item.id}:${item.membership_id ?? ''}`} item={item} onDone={said} />,
    },
    {
      kind: 'answeredWithdrawals',
      label: 'the lost places you have answered',
      explanation: 'Answered, so not waiting on you — and here for the same reason as the '
        + 'block above: a point with a verdict on it is on no other screen. Readers stopped '
        + 'seeing it, and it gives nothing back at its own address. Each answer is taken '
        + 'back on its own, and the place returns to the map only once nothing is left '
        + 'holding it.',
      items: queue.answeredWithdrawals,
      count: queue.answeredWithdrawals.reduce(
        (n, item) => n + (item.answered_points_total ?? item.answered_points?.length ?? 0), 0),
      card: item => <AnsweredWithdrawalCard key={item.id} item={item} onDone={said} />,
    },
    {
      kind: 'refusedParts',
      label: 'the points and works you have turned down',
      explanation: 'Answered, so not waiting on you — and here for the reason both blocks '
        + 'above are: a part you turned down is on no screen at all. Readers never saw it, '
        + 'and turning it down took it out of every question. Asking about one again puts '
        + 'the question back and nothing else: it returns to the object’s contents card, '
        + 'where publishing it is still what shows it — unless the source has stopped '
        + 'listing the part since, or the object itself has a question of its own, which '
        + 'its row says. Then the question comes back and nothing else follows.',
      items: queue.refusedParts,
      // Parts, not rows, and both kinds of them: the label names points and works,
      // and one object can hold twelve of each.
      count: queue.refusedParts.reduce(
        (n, item) => n
          + (item.refused_points_total ?? item.refused_points?.length ?? 0)
          + (item.refused_works_total ?? item.refused_works?.length ?? 0), 0),
      card: item => <RefusedPartsCard key={item.id} item={item} onDone={said} />,
    },
  ];

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h4" gutterBottom>Review</Typography>
      {/* Exceptions are named only where they are on the page. Said unconditionally the
          sentence tells a curator with none of them in front of them that something here
          is already hidden from readers, which is the opposite of what it promises. */}
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Decisions a sync run cannot make on its own. Nothing here has changed what visitors
        see{visibilityCaveat(new Set(rows.map(r => r.kind)))}
      </Typography>

      {notice && (
        <Alert severity="info" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(_, view: typeof tab) => openTab(view)}
        aria-label="What to review"
        sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}
      >
        <Tab value="questions" label={<TabLabel name="Questions" count={queue.isLoading ? undefined : total} />} sx={{ textTransform: 'none' }} />
        {/* The arrivals a crowded city would shadow (#2282), which no question asks about:
            asked a city and a type at a time, whatever the queue's filters say. */}
        <Tab value="crowded" label={<TabLabel name="Crowded cities" count={shadowedCount} />} sx={{ textTransform: 'none' }} />
      </Tabs>

      {!questionsOpen && (
        <LazyCrowdedCities
          selected={address.crowd}
          selectedPlace={address.crowdPlace}
          onSelect={openCrowd}
          onSelectPlace={openCrowdPlace}
          stagings={crowdStagings}
          onStagings={setCrowdStagings}
          // The answers re-read the queue and the places themselves (`useReviewAnswer`).
          onApplied={() => said()}
        />
      )}
      <LeaveStagedDialog
        staged={leavingCrowd ? crowdStaged : null}
        onStay={() => setLeavingCrowd(false)}
        onDiscard={() => {
          setLeavingCrowd(false);
          setCrowdStagings(new Map());
          go({ view: 'questions', crowd: null });
        }}
      />

      {questionsOpen && queue.isError && (
        <Alert severity="error">
          Could not load the review queue
          {queue.error instanceof Error ? `: ${queue.error.message}` : '.'}
        </Alert>
      )}

      {questionsOpen && !queue.isError && (
        <>
          {/* Outside the loading branch on purpose: a filter that matches nothing takes the
              list away with it, and *Clear all* is the way back out of that. */}
          <ReviewToolbar
            address={address}
            facets={queue.facets}
            total={total}
            onChange={onFilterChange}
            // Not a filter: the same list drawn another way, so the open row stays.
            onShow={view => go({ view })}
            onSetAside={runId => runAside(setRunAside(runId), `Could not set run ${runId} aside`)}
            onBringBack={runId => runAside(bringRunBack(runId), `Could not bring run ${runId} back`)}
          />

          {queue.isLoading && <LoadingSpinner padding={4} />}

          {/* The last question answered steps aside here, where the bench was: its line stays
              until the server has said yes and the queue is read again, or it comes back. */}
          {!queue.isLoading && rows.length === 0 && <SteppedAside lines={answers.lines} />}
          {!queue.isLoading && rows.length === 0 && (
            <Alert severity="success">
              {isFilteredReview(address)
                ? 'Nothing matches. Clear a filter or the search.'
                : 'Nothing waiting. Every flagged object has been answered.'}
            </Alert>
          )}

          {!queue.isLoading && rows.length > 0 && (
            <Stack direction={{ xs: 'column', md: 'row' }} spacing={0} alignItems="flex-start">
              {/* The two columns scroll on their own, and that is not a nicety: sharing the
                  page's scroll meant clicking a row near the foot of a nineteen-row list left
                  the card rendered far above the viewport — the curator clicked and the screen
                  appeared not to react. The list keeps its own scrollbar, and the bench sticks
                  to the top, so the answer to a click is always where the click was. */}
              {mapOpen ? (
                <Box
                  sx={{
                    // Wider than the list: a map of a city reads at this width, and the card keeps the rest.
                    width: { xs: '100%', md: 440, lg: 520 },
                    flexShrink: 0,
                    pr: { md: 2 },
                    mb: { xs: 2, md: 0 },
                    position: { md: 'sticky' },
                    top: { md: 16 },
                  }}
                >
                  <LazyReviewQueueMap
                    address={address}
                    onOpen={key => go({ row: key })}
                    onShowList={() => go({ view: 'questions' })}
                    step={mapStep}
                  />
                </Box>
              ) : (
                <Box
                  sx={{
                    // 400, not 320: a row carries an object's name and, under it, its kind
                    // and what is being asked of it. At 320 both truncate after a few words —
                    // "Cultural Landscape and Archaeolo…" over "UNESCO World Heritage Sites ·
                    // holds a change: …" — which leaves the list unable to do the one thing it
                    // is for, which is telling one question from the next without opening it.
                    width: { xs: '100%', md: 400 },
                    flexShrink: 0,
                    maxHeight: { xs: 320, md: 'calc(100vh - 220px)' },
                    overflowY: 'auto',
                    position: { md: 'sticky' },
                    top: { md: 16 },
                  }}
                >
                  <ReviewQueueList
                    rows={rows}
                    selected={selected}
                    onSelect={key => go({ row: key })}
                    sort={address.sort}
                    today={dayOf(new Date().toISOString())}
                    hasMore={queue.hasMore}
                    startsPastTop={queue.startsPastTop}
                    onTop={() => { lastIndex.current = 0; queue.openAtTop(); }}
                    loadingMore={queue.loadingMore}
                    onMore={queue.more}
                    total={total}
                    stale={queue.stale}
                    selection={selection}
                  />
                </Box>
              )}
              {/* The full width on a phone, where the column's flex-start would size the card to
                  its longest unwrapped line and push the page sideways (#2700). */}
              <Box sx={{ flexGrow: 1, minWidth: 0, width: { xs: '100%', md: 'auto' } }}>
                {/* The selected row — kept while it is looked for after an answer moved it —
                    or nothing for the one render before the effect above picks the next one. Falling back to `rows[0]` would flash the top of the
                    list as the answer to a click somewhere else. With more than one row
                    ticked the bench sums the selection instead (#852); one tick, or none,
                    and the card is what it always was. */}
                {!mapOpen && (tickedRows.length > 1 || selection.allMatching)
                  ? (
                    <SelectionSummary
                      rows={tickedRows}
                      allMatching={selection.allMatching}
                      reach={answering.reach}
                      facets={queue.facets}
                      sourceIds={address.sourceIds}
                      runId={address.runId}
                      showAside={address.showAside}
                      lost={lost}
                      total={total}
                    />
                  )
                  // Keyed by the row: a card's unsaved answers are about its own object,
                  // and another row of the same question must not inherit them (#1397).
                  : (
                    <BenchHolder rowKey={onBench?.key}>
                      <ReviewBench key={onBench?.key} row={onBench} onDone={said} onSkip={skip} stage={answers.stage} aside={answers.lines} />
                    </BenchHolder>
                  )}
              </Box>
            </Stack>
          )}

          {/* The batch answers are the list's: the map opens one question at a time. */}
          {!mapOpen && (
            <SelectionBar
              rows={tickedRows}
              allMatching={selection.allMatching}
              reach={answering.reach}
              lost={lost}
              total={total}
              progress={answering.progress}
              onAnswer={answering.answer}
              onClear={selection.clear}
            />
          )}
          {/* Room under the columns for the bar, which is page-fixed: without it the
              last rows of a long list sit behind it. */}
          {!mapOpen && batchOpen && <Box sx={{ height: 96 }} />}

          {/* Asked once: past one page and for all matching — otherwise the count is on
              the bar and every answer can be undone from the foot of this page. Names what
              it will do per kind, in the cards' words, so "Accept 1,078 proposals" is never
              the whole of what a curator agrees to. */}
          <Dialog open={answering.confirming !== null} onClose={answering.cancel}>
            <DialogTitle>
              {answerVerb(answering.confirming)}
              {' '}
              {selection.allMatching
                ? `all ${total.toLocaleString('en')} matching these filters?`
                : `${plural(tickedRows.length, 'proposal')}?`}
            </DialogTitle>
            <DialogContent>
              <DialogContentText component="div">
                <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
                  {answering.confirmLines.map(line => <li key={line}>{line}</li>)}
                </Box>
                {answering.confirmNote && (
                  <Box component="p" sx={{ mb: 0 }}>{answering.confirmNote}</Box>
                )}
                {selection.allMatching && (
                  <Box component="p" sx={{ mb: 0 }}>
                    The counts above are every question these filters match, not only the rows
                    on screen; the answer goes to all of them, a page at a time, and the bar says
                    how far it has got.
                  </Box>
                )}
                <Box component="p" sx={{ mb: 0 }}>
                  Each object is answered on its own and recorded on its own, so the line
                  afterwards names anything that refused. Every answer has a take-back, at the
                  foot of this page.
                </Box>
              </DialogContentText>
            </DialogContent>
            <DialogActions>
              <Button onClick={answering.cancel}>Cancel</Button>
              <Button variant="contained" onClick={answering.confirm}>
                {answerVerb(answering.confirming)}
              </Button>
            </DialogActions>
          </Dialog>

          {/* Drawn on its offset as well as its rows: a block paged forward and then answered
              down to nothing would otherwise vanish with the only control that could go back,
              stranding the offset until a reload. */}
          {answeredLists
            .filter(list => list.items.length > 0 || queue.pageOf(list.kind).offset > 0)
            .map(list => (
              <AnsweredSection
                key={list.kind}
                label={list.label}
                count={list.count}
                explanation={list.explanation}
                unfiltered={unfiltered}
                pager={pagerOver(list.kind)}
              >
                {queue.answeredFailed(list.kind) && (
                  <Alert severity="error">Could not load this page of the list. Previous goes back to the one before.</Alert>
                )}
                {list.items.map(list.card)}
              </AnsweredSection>
            ))}
          {/* The answers pinned against a rule (#1369): answered work like the blocks
              above, read on their own, until curators have a home screen (#614). */}
          <PinnedAnswers />
        </>
      )}
    </Box>
  );
}
