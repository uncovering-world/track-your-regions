/**
 * When a list line's part joined the World Heritage List, on its row of the
 * curate dialog's *Parts* or *Part of* section (#2662): "Joined in 2024, after
 * the site · Change…" on Gracehill of Moravian Church Settlements, with what a
 * run knew it by where no curator set it (ADR-0322). *Change…*
 * opens a form with the day it joined, or *With the site*; the day it left, on
 * a part a curator judged former; how the curator knows; and one button that
 * says what it records. Dates no curator set can be saved as they stand, which
 * keeps later runs from dating the part again.
 */

import { useState } from 'react';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Typography } from '@mui/material';
import { PART_LISTING_REASON_CODES } from '@tyr/shared/curationLog';
import { samePlaceDate } from '@tyr/shared/lifetime';
import { correctPartListing, type PartRow } from '../../../api/parts';
import { useReviewAnswer } from '../../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../../shared/AnswerButton';
import { chosenDay, DayChoice, dayWords, NOTHING_TYPED, typedOf, type DayPick, type PickedDay } from '../../shared/DayChoice';
import { ReasonPick, saveLabel, type PickedReason } from '../../shared/ReasonPick';
import { joinedWords, listingWords } from './partListingWords';
import { placeInSentence } from '@tyr/shared/commemorates';
import { NamedPlace } from '../../shared/PlaceTitle';

type Line = NonNullable<PartRow['list']>;
type Dates = Line['dates'];
type Reason = (typeof PART_LISTING_REASON_CODES)[number];

const REASON_WORDS = { 'source-page': 'UNESCO’s own page says so' } as const;

interface Props {
  /** The place whose dialog the row is in, one of the pair. */
  placeId: number;
  wholeId: number;
  wholeName: string;
  partId: number;
  partName: string;
  line: Line;
  /** The caller may answer for the pair. */
  canChange: boolean;
  /** The region the curator has open, which the history names. */
  regionId: number | null;
  onSaved: () => void;
}

/** A picked day against a stored one: the same date, to its precision. */
const sameDay = (picked: PickedDay | null, stored: Dates['joined']): boolean =>
  samePlaceDate(picked && { ...picked, span: null, circa: false }, stored);

/** What the form's button records, each date it changes or confirms: "joined in 2024", "joined with the site, left in 2010". */
function recordWords(joined: PickedDay | null | false, left: PickedDay | null | false): string {
  const said: string[] = [];
  if (joined !== false) said.push(joined ? `joined in ${dayWords(joined)}` : 'joined with the site');
  if (left !== false) said.push(left ? `left in ${dayWords(left)}` : 'left on a date not known');
  return said.join(', ');
}

function ListingDialog({ placeId, wholeId, wholeName, partId, partName, line, regionId, onClose, onSaved }: Omit<Props, 'canChange'> & { onClose: () => void }) {
  // The dates as the form opened on them: a refetch meanwhile turns no untouched field into a change.
  const [seen] = useState<Dates>(line.dates);
  const [pick, setPick] = useState<DayPick>(seen.with_site ? 'unknown' : 'other');
  const [typed, setTyped] = useState(seen.with_site ? NOTHING_TYPED : typedOf(seen.joined));
  const [leftPick, setLeftPick] = useState<DayPick>(seen.left ? 'other' : 'unknown');
  const [leftTyped, setLeftTyped] = useState(typedOf(seen.left));
  const [why, setWhy] = useState<PickedReason<Reason> | null>(null);
  const joined = chosenDay(pick, null, typed);
  const left = seen.ended ? chosenDay(leftPick, null, leftTyped) : null;
  const joinedMoved = joined !== undefined && (joined === null ? !seen.with_site : !sameDay(joined, seen.joined));
  const leftMoved = left !== undefined && !sameDay(left, seen.left);
  const answer = useReviewAnswer({ placeId, regionId, scope: 'part-listing', waitsForQueue: false });
  const save = () => why && joined !== undefined && answer.press({
    send: () => correctPartListing(wholeId, {
      partId, reference: line.reference, joined, ...(seen.ended ? { left } : {}),
      reasonCode: why.reasonCode, ...(why.note ? { note: why.note } : {}), ...(regionId ? { regionId } : {}),
      expected: { joined: seen.joined, withSite: seen.with_site, left: seen.left },
    }),
    onSaved,
  });
  // Untouched dates no curator set are confirmed as they stand.
  const confirms = !seen.by_curator && !joinedMoved && !leftMoved;
  const ready = joined !== undefined && left !== undefined && (joinedMoved || leftMoved || confirms);
  const saving = answer.busy;

  return (
    <Dialog open onClose={saving ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>When <NamedPlace name={partName} /> joined the World Heritage List</DialogTitle>
      <DialogContent>
        <Typography variant="body2" sx={{ mb: 2 }}>
          A part of <NamedPlace name={wholeName} />. Lists of a past year show the site in a region from the year its first part there joined.
        </Typography>
        <Stack spacing={2}>
          <DayChoice
            label="It joined" offer={null} pick={pick} onPick={setPick} typed={typed} onType={setTyped}
            unknownLabel={seen.site_joined ? `With the site, in ${seen.site_joined.year}` : 'With the site'}
          />
          {seen.ended && (
            <DayChoice label="It left" offer={null} pick={leftPick} onPick={setLeftPick} typed={leftTyped} onType={setLeftTyped} />
          )}
          <ReasonPick
            label="How do you know?" reasons={PART_LISTING_REASON_CODES} words={REASON_WORDS} value={why} onChange={setWhy} disabled={saving}
          />
          <Typography variant="caption" color="text.secondary">Later runs keep what you set here.</Typography>
          <AnswerRefusal reason={answer.refusal} />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>Cancel</Button>
        <AnswerButton variant="contained" busy={saving} disabled={!ready || !why} onClick={save}>
          {saveLabel(ready ? recordWords((joinedMoved || confirms) && joined, leftMoved && left) : null)}
        </AnswerButton>
      </DialogActions>
    </Dialog>
  );
}

export function PartListing({ canChange, ...props }: Props) {
  const [open, setOpen] = useState(false);
  const { dates } = props.line;
  return (
    <Box>
      <Typography variant="caption" color="text.secondary">
        {listingWords({ joined: dates.joined, withSite: dates.with_site, ended: dates.ended, left: dates.left, byCurator: dates.by_curator, joinedBy: dates.joined_by })}
      </Typography>
      {canChange && (
        <Button
          size="small" variant="text" sx={{ ml: 0.5, py: 0, minWidth: 0 }} onClick={() => setOpen(true)}
          aria-label={`Change when ${placeInSentence(props.partName)} joined the List, ${joinedWords(dates.joined, dates.with_site)}`}
        >
          Change…
        </Button>
      )}
      {open && <ListingDialog {...props} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); props.onSaved(); }} />}
    </Box>
  );
}
