/**
 * One answer a curator gives, on the review page or in the curate dialog, and what the screen
 * shows while it is sent (#2718).
 *
 * Every answer goes through here, and the rule is one for all of them:
 *
 * - **the pressed button works at once**: a small spinner beside its label, in the render the
 *   press causes (`AnswerButton`), and the card's other answers are disabled, so no second
 *   press goes out (`busy`);
 * - **an answer that settles the card's question steps it aside** (`said`): on the review page
 *   the row leaves the list and the counts at once, a quiet line names the answer given, and
 *   the next question opens (`AnswerStage`, kept by the page). The line keeps a spinner until
 *   the server answers, then a tick, and goes once the queue has been read again;
 * - **the queue is read again behind it**: a stepped-aside answer does not wait for the re-read,
 *   which is the slow half (#2719). An answer that leaves the card standing — one field of
 *   several, a part — keeps its button working until the re-read lands, since until then the
 *   card would offer the answered field again;
 * - **a refusal brings the card back as it was**, reopened at its place in the list with its
 *   answers enabled and the reason in one plain line (`refusal`), and the counts go back up.
 *
 * One hook per card, however many calls its answers make: each press names its own call
 * (`send`), so the card's busy state and its refusal line are one. A part of a card that
 * answers (a row's buttons, the other-kind form) is handed the card's hook rather than
 * holding its own.
 *
 * The step-aside is an overlay, not an edit of the cached pages: the page hides the rows its
 * stage holds, and stops hiding one when its answer is refused or once a read of the queue no
 * longer holds it. So an answer given while another's re-read is in flight is never brought
 * back by that read, and a refusal has nothing to restore.
 */

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { ApiError } from '../api/fetchUtils';
import { queryKeys } from '../api/queryKeys';
import { invalidateExperiences } from '../utils/queryInvalidation';

/** The question on the review page's bench, as far as an answer's step aside needs it. */
export interface AnswerRow {
  /** The list's key of the row, `waiting:126`. */
  key: string;
  /** The place the row asks about. */
  id: number;
  name: string;
}

/** One stepped-aside answer, from the press until the queue no longer holds its row. */
export interface AsideLine {
  /** Which press it is: the line is replaced, not edited, when the server answers. */
  id: number;
  row: AnswerRow;
  /** The answer given, as the line names it: "Let in", "Kept out". */
  said: string;
  /** The server has said yes; the line shows a tick until the queue is read again. */
  saved: boolean;
  /** Where its yes falls among the queue's reads (`nextMark`): a read past it has the answer in it. */
  savedMark: number | null;
}

/** What the review page keeps of the answers stepped aside, lent to each card on its bench. */
export interface AnswerStage {
  stepAside: (row: AnswerRow, said: string) => AsideLine;
  /** The server said yes. The line goes once a read of the queue lands after it (`settle`). */
  saved: (line: AsideLine) => void;
  /** The server said no: the row comes back and opens again, with the reason on it. */
  refused: (line: AsideLine, scope: string, reason: string) => void;
  refusalFor: (rowKey: string, scope: string) => string | null;
  clearRefusal: (rowKey: string, scope: string) => void;
}

/** The row on the bench and the page's stage, for the answers of the card drawn there. */
export const AnswerBenchContext = createContext<{ row: AnswerRow; stage: AnswerStage } | null>(null);

/** One press: the call it makes, and what the screen says of it. */
export interface AnswerPress<R> {
  send: () => Promise<R>;
  /**
   * The answer in the quiet line's words, given where the answer settles the card's question:
   * "Let in", "Kept out", "Kept what readers see", "Moved to Towers". On the review page the
   * card steps aside under it. Left out, the card stays, and its button works until the
   * queue has been read again.
   */
  said?: string;
  /** What the answer did beyond itself, for the page's notice line. */
  outcome?: (data: R) => string | undefined;
  /** What else the card does with a saved answer: a form closed, a staging cleared. */
  onSaved?: (data: R) => void;
  /** What else the card does with a refusal, beside its line: a batch half applied is reported. */
  onRefused?: (error: unknown) => void;
}

export interface ReviewAnswer {
  /** Sends the answer; a press while one is in flight is dropped. */
  press: <R>(press: AnswerPress<R>) => void;
  /** The same, as a promise that rejects with the refusal: for a form that shows it under a field. */
  send: <R>(press: AnswerPress<R>) => Promise<R>;
  /** An answer of this card is in flight: its other answers are disabled. */
  busy: boolean;
  /** Why the last answer was not saved, in one plain line; null where it was, or none was given. */
  refusal: string | null;
}

export interface ReviewAnswerOptions {
  /** The place whose caches an answer re-reads; the bench's row where the card stands on one. */
  placeId?: number;
  /** The region the curate dialog was opened in, whose list re-reads too. */
  regionId?: number | null;
  /** Told of each answer saved, with the notice line's words where it has any. */
  onDone?: (message?: string) => void;
  /**
   * Which of a card's answer lines this is, where one card holds two: the refusal that comes
   * back with a reopened card is shown by the line that sent it.
   */
  scope?: string;
  /**
   * What an answer re-reads, where it is narrower than the place and the queue: a reading's
   * yes or no moves no question. Resolves once read.
   */
  reread?: (queryClient: QueryClient) => Promise<unknown>;
  /**
   * Whether an answer that stays on the card waits for the queue's re-read before its button
   * stops working. The curate dialog closes or shows its own result, and does not.
   */
  waitsForQueue?: boolean;
}

/** What the server said, as the refusal's one plain line. */
export function refusalLine(error: unknown): string {
  // The server's own sentence where it sent one: it is written for the curator (#2719).
  if (error instanceof ApiError) {
    return error.sentence && error.status < 500 ? error.sentence : 'The server did not answer. Try again.';
  }
  // A failed fetch is a TypeError with the browser's words, which name nothing a curator can do.
  if (error instanceof TypeError || !(error instanceof Error) || !error.message) {
    return 'The server did not answer. Try again.';
  }
  return error.message;
}

/** The place's caches and the queue, re-read; resolves once the queue's active pages are in. */
function rereadAll(queryClient: QueryClient, placeId: number | undefined, regionId: number | null | undefined) {
  invalidateExperiences(queryClient, { experienceId: placeId, regionId });
  // `invalidateExperiences` has started the queue's re-read; this waits for that read rather
  // than starting a second one.
  return queryClient.refetchQueries({ queryKey: queryKeys.curation.reviewQueueAll, type: 'active' }, { cancelRefetch: false });
}

interface Sent {
  press: AnswerPress<unknown>;
}

export function useReviewAnswer(options: ReviewAnswerOptions = {}): ReviewAnswer {
  const bench = useContext(AnswerBenchContext);
  const queryClient = useQueryClient();
  const scope = options.scope ?? 'card';
  const placeId = options.placeId ?? bench?.row.id;
  const [refused, setRefused] = useState<string | null>(null);
  // Set in the press itself, so the button works in the render the press causes rather than
  // the one after the mutation's observer reports it.
  const [pressing, setPressing] = useState(false);
  const inFlight = useRef(false);
  // The latest of what a settled answer calls, since a stepped-aside card is gone by then.
  const latest = useRef(options);
  useEffect(() => { latest.current = options; });

  const mutation = useMutation<unknown, unknown, Sent, { line: AsideLine | null; stage: AnswerStage | null }>({
    mutationFn: ({ press }) => press.send(),
    onMutate: ({ press }) => {
      if (!bench) return { line: null, stage: null };
      bench.stage.clearRefusal(bench.row.key, scope);
      return press.said
        ? { line: bench.stage.stepAside(bench.row, press.said), stage: bench.stage }
        : { line: null, stage: bench.stage };
    },
    // Called whether or not the card is still mounted: a stepped-aside card is not.
    onSuccess: async (data, { press }, context) => {
      const { onDone, reread, regionId, waitsForQueue = true } = latest.current;
      onDone?.(press.outcome?.(data));
      press.onSaved?.(data);
      // Marked saved before the re-read starts, so the read that goes on to land is one that
      // holds the answer: a read cancelled by a later answer's lands nothing, and the line
      // stays until one does, rather than going with a cache that still holds its row.
      if (context.line && context.stage) context.stage.saved(context.line);
      const read = reread ? reread(queryClient) : rereadAll(queryClient, placeId, regionId);
      // A card stepped aside waits on nothing: its line says the rest.
      if (context.line) return;
      // Awaited, so the answer stays in flight, and its button working, until the card is read.
      if (waitsForQueue) await read;
    },
    onError: (error, { press }, context) => {
      press.onRefused?.(error);
      const reason = refusalLine(error);
      if (context?.line && context.stage) context.stage.refused(context.line, scope, reason);
      else setRefused(reason);
    },
    onSettled: () => {
      inFlight.current = false;
      setPressing(false);
    },
  });

  const start = (): boolean => {
    if (inFlight.current) return false;
    inFlight.current = true;
    setPressing(true);
    setRefused(null);
    return true;
  };

  return {
    press: press => {
      if (start()) mutation.mutate({ press: press as AnswerPress<unknown> });
    },
    send: async <R,>(press: AnswerPress<R>) => {
      if (!start()) return Promise.reject(new Error('An answer is already being saved.'));
      return mutation.mutateAsync({ press: press as AnswerPress<unknown> }) as Promise<R>;
    },
    busy: pressing || mutation.isPending,
    refusal: refused ?? (bench ? bench.stage.refusalFor(bench.row.key, scope) : null),
  };
}
