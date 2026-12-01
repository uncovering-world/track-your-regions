/**
 * A World Heritage Site UNESCO's list stopped naming, and the one question
 * that leaves (#2648): was it removed from the List?
 *
 * "Yes, removed" ends its listing, which moves the site to its country's
 * "No longer listed" section of World Heritage Sites (ADR-0217 decision 7),
 * on the day the curator picks from a pop-up list: the day
 * Wikidata states the designation ended, where it states one (Liverpool –
 * Maritime Mercantile City, 21 July 2021), another day typed in, or none
 * known. "No, still listed" says the source missed it, and the listing stays
 * open. The question opens the card, and the source is named as the page that
 * was read (docs/tech/interface-writing.md, rules 8 and 10).
 */

import { useState } from 'react';
import { Stack, TextField, Typography } from '@mui/material';
import { setExperienceState } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import { chosenDay, DayChoice, NOTHING_TYPED, type DayPick } from '../shared/DayChoice';
import { formatApproximateDate } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { listingSaid } from './selection/answerWords';

/** An ISO time as the day it falls on, "3 Aug 2021", in the reader's locale. */
function dayOfIso(iso: string): string {
  const date = new Date(iso);
  return formatApproximateDate({ year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() });
}

/** The card's question and the line under it. */
export function heritageMissingQuestion(item: Pick<ReviewQueueItem, 'name' | 'missing_since'>): { question: string; line: string } {
  return {
    question: `Was ${item.name} removed from the List?`,
    // The day the run first read the list without it, which is not the day it was removed.
    line: item.missing_since
      ? `Not on UNESCO’s list as read on ${dayOfIso(item.missing_since)}.`
      : 'Not on UNESCO’s list when it was last read.',
  };
}

type OnDone = (message?: string) => void;

/**
 * The question, the day it was removed on, and the two answers. `membershipId` names the World
 * Heritage membership on a card of several kinds, where an answer leaves the others asked and
 * the card stays (`settles` false).
 */
export function HeritageMissingAnswer({ item, onDone, membershipId, settles = true }: {
  item: ReviewQueueItem; onDone: OnDone; membershipId?: number; settles?: boolean;
}) {
  const wikidata = item.listing_end_offer?.wikidata ?? null;
  const offered = wikidata ? { year: wikidata.year, month: wikidata.month, day: wikidata.day } : null;
  const [choice, setChoice] = useState<DayPick>(offered ? 'source' : 'other');
  const [typed, setTyped] = useState(NOTHING_TYPED);
  const [note, setNote] = useState('');
  const removedOn = chosenDay(choice, offered, typed);
  const { question, line } = heritageMissingQuestion(item);
  const pageHref = safeHref(wikidata ? wikidataItemUrl(wikidata.item) : null);

  const answer = useReviewAnswer({ placeId: item.id, onDone, scope: membershipId === undefined ? 'card' : `kind:${membershipId}` });
  const decide = (membership: SourceMembership) => answer.press({
    said: settles ? listingSaid(membership) : undefined,
    send: () => setExperienceState(item.id, {
      membership,
      note: note || undefined,
      ...(membershipId !== undefined ? { membershipId } : {}),
      ...(membership === 'former' ? { listingEnded: removedOn ?? null } : {}),
      // What this card shows, its flag included: the server compares it with what is stored.
      expected: { membership: item.source_membership, flagged: item.missing_since != null },
    }),
  });

  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{question}</Typography>
        <Typography variant="body2" color="text.secondary">{line}</Typography>
      </div>
      <DayChoice
        label="Removed on"
        offer={offered}
        source={wikidata ? { href: pageHref, name: wikidata.label ?? item.name } : null}
        pick={choice}
        onPick={setChoice}
        typed={typed}
        onType={setTyped}
      />
      <TextField
        size="small"
        fullWidth
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <AnswerRefusal reason={answer.refusal} />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <AnswerButton variant="outlined" busy={answer.busy} disabled={removedOn === undefined} onClick={() => decide('former')}>
          Yes, removed
        </AnswerButton>
        <AnswerButton variant="text" busy={answer.busy} onClick={() => decide('present')}>
          No, still listed
        </AnswerButton>
      </Stack>
    </Stack>
  );
}
