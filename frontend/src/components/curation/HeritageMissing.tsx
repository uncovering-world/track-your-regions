/**
 * A World Heritage Site UNESCO's list stopped naming, and the one question
 * that leaves (#2648): was it removed from the List?
 *
 * "Yes, removed" keeps the site under World Heritage Sites as former and ends
 * its listing on the day the curator picks from a pop-up list: the day
 * Wikidata states the designation ended, where it states one (Liverpool –
 * Maritime Mercantile City, 21 July 2021), another day typed in, or none
 * known. "No, still listed" says the source missed it, and the listing stays
 * open. The question opens the card, and the source is named as the page that
 * was read (docs/tech/interface-writing.md, rules 8 and 10).
 */

import { useState } from 'react';
import { Button, Link, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useMutation } from '@tanstack/react-query';
import { setExperienceState } from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import { isValidPlaceDate, latestDayOnEarth, periodOf } from '@tyr/shared/lifetime';
import { formatApproximateDate, monthNames } from '../../utils/dateFormat';
import { safeHref } from '../../utils/safeHref';
import { wikidataItemUrl } from '../../utils/wikidataLinks';
import { messageFor } from './queueCard';

/** The day a listing ended as the answer sends it: a year, or its month, or its day; null where it is not known. */
export interface ListingDay { year: number; month: number | null; day: number | null }

type Choice = 'wikidata' | 'other' | 'unknown';

/**
 * The day the card's choice stands for, or undefined while "another date" is
 * not a day yet: a day that exists, by the rule the server holds the answer to
 * (`isValidPlaceDate`), and not still ahead. 31 February is not one.
 */
export function listingDayOf(choice: Choice, offer: ListingDay | null, typed: { year: string; month: string; day: string }): ListingDay | null | undefined {
  if (choice === 'wikidata') return offer;
  if (choice === 'unknown') return null;
  const year = Number(typed.year);
  if (!Number.isInteger(year) || year < 1 || typed.year.trim() === '') return undefined;
  const month = typed.month === '' ? null : Number(typed.month);
  const day = month === null || typed.day.trim() === '' ? null : Number(typed.day);
  const date = { year, month, day, span: null, circa: false };
  const today = latestDayOnEarth(new Date());
  if (!isValidPlaceDate(date, today.year) || periodOf(date).first > periodOf({ ...today, span: null, circa: false }).first) return undefined;
  return { year, month, day };
}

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

type OnDone = (message?: string, experienceId?: number) => void;

/** The question, the day it was removed on, and the two answers. `membershipId` names the World Heritage membership on a card of several kinds. */
export function HeritageMissingAnswer({ item, onDone, membershipId }: { item: ReviewQueueItem; onDone: OnDone; membershipId?: number }) {
  const wikidata = item.listing_end_offer?.wikidata ?? null;
  const offered = wikidata ? { year: wikidata.year, month: wikidata.month, day: wikidata.day } : null;
  const [choice, setChoice] = useState<Choice>(offered ? 'wikidata' : 'other');
  const [typed, setTyped] = useState({ year: '', month: '', day: '' });
  const [note, setNote] = useState('');
  const removedOn = listingDayOf(choice, offered, typed);
  const { question, line } = heritageMissingQuestion(item);
  const pageHref = safeHref(wikidata ? wikidataItemUrl(wikidata.item) : null);

  const decide = useMutation({
    mutationFn: (membership: SourceMembership) => setExperienceState(item.id, {
      membership,
      note: note || undefined,
      ...(membershipId !== undefined ? { membershipId } : {}),
      ...(membership === 'former' ? { listingEnded: removedOn ?? null } : {}),
      // What this card shows, its flag included: the server compares it with what is stored.
      expected: { membership: item.source_membership, gone: item.gone, flagged: item.missing_since != null },
    }),
    onSettled: (_data, error) => onDone(error ? messageFor(item, error) : undefined, item.id),
  });

  return (
    <Stack spacing={1.5}>
      <div>
        <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }}>{question}</Typography>
        <Typography variant="body2" color="text.secondary">{line}</Typography>
      </div>
      <TextField
        select
        size="small"
        label="Removed on"
        value={choice}
        onChange={(e) => setChoice(e.target.value as Choice)}
        sx={{ maxWidth: 320 }}
        helperText={choice === 'wikidata' && pageHref
          ? <Link href={pageHref} target="_blank" rel="noopener noreferrer">From Wikidata: {wikidata?.label ?? item.name}</Link>
          : undefined}
      >
        {offered && <MenuItem value="wikidata">{formatApproximateDate(offered)}</MenuItem>}
        <MenuItem value="other">Another date…</MenuItem>
        <MenuItem value="unknown">Not known</MenuItem>
      </TextField>
      {choice === 'other' && (
        <Stack direction="row" spacing={1}>
          <TextField
            size="small" label="Year" value={typed.year} sx={{ width: 100 }}
            inputProps={{ inputMode: 'numeric' }}
            onChange={(e) => setTyped({ ...typed, year: e.target.value })}
          />
          <TextField
            select size="small" label="Month" value={typed.month} sx={{ width: 150 }}
            onChange={(e) => setTyped({ ...typed, month: e.target.value, day: e.target.value === '' ? '' : typed.day })}
          >
            <MenuItem value="">Not known</MenuItem>
            {monthNames().map((name, index) => <MenuItem key={name} value={String(index + 1)}>{name}</MenuItem>)}
          </TextField>
          <TextField
            size="small" label="Day" value={typed.day} sx={{ width: 80 }} disabled={typed.month === ''}
            inputProps={{ inputMode: 'numeric' }}
            onChange={(e) => setTyped({ ...typed, day: e.target.value })}
          />
        </Stack>
      )}
      <TextField
        size="small"
        fullWidth
        label="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
        <Button variant="outlined" disabled={decide.isPending || removedOn === undefined} onClick={() => decide.mutate('former')}>
          Yes, removed
        </Button>
        <Button variant="text" disabled={decide.isPending} onClick={() => decide.mutate('present')}>
          No, still listed
        </Button>
      </Stack>
    </Stack>
  );
}
