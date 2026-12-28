/**
 * The hand placement card (#2652, ADR-0219 decisions 6 and 7): a curator
 * placed a record in a region by hand, and an admin's edit of the world view
 * moved that placement to a region that holds other ground. Thieboudienne was
 * placed in the Wikivoyage Senegal; Senegal and The Gambia were merged into
 * Senegambia, and readers now find it there.
 *
 * The review cards' one head names the place (`ItemHeader`), and under it when
 * it was placed by hand. The table, headed by the world view, sets the region
 * and its ground when it was placed beside the region and its ground now, the
 * new ones tinted. Under it, what the admin did and where every other view
 * lists the record, which the answer does not touch. Then the question and its
 * answers, what readers see now first: "Where does Thieboudienne go in
 * Wikivoyage Regions? [Keep it in Senegambia] [Another region ▾] [Leave it
 * out] [Not sure]". A pick only chooses, and one button records it, saying
 * where: "Save: in West Africa". "Not sure" writes nothing and moves on.
 */

import { Fragment, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Box, Card, CardContent, Menu, MenuItem, Stack, Typography } from '@mui/material';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';

import {
  answerHandPlacement, type HandPlacement, type HandPlacementAnswerBody, type HandPlacementChangeAct,
  type HandPlacementOffersItem,
} from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { ApiError } from '../../api/fetchUtils';
import { useReviewAnswer, type ReviewAnswer } from '../../hooks/useReviewAnswer';
import { formatDayMonth } from '../../utils/dateFormat';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { ChoiceButton, NotSure, saveLabel } from '../shared/ReasonPick';
import { PROPOSED_TINT } from './FieldRows';
import { HelpHint } from './HelpHint';
import { ReadFold } from './ReadFold';
import { ItemHeader } from './queueCard';
import { placeInSentence } from '@tyr/shared/commemorates';
import { SentenceWithPlaces } from '../shared/PlaceTitle';

type OnDone = (message?: string) => void;
type Holds = HandPlacement['formerHolds'];

/** An answer chosen and not yet saved: where the placement goes. */
type Picked = { answer: 'keep' } | { answer: 'leave_out' } | { answer: 'move'; to: HandPlacementOffersItem };

/** What the admin did to the region it was placed in, in a few words. */
const CHANGE_WORDS: Record<HandPlacementChangeAct, string> = {
  merged: 'Merged by an admin',
  flattened: 'Flattened into its parent by an admin',
  deleted: 'Deleted by an admin',
  pruned: 'Pruned by an admin',
  split: 'Split by an admin',
  gained_children: 'Divided into smaller regions by an admin',
  view_replaced: 'Replaced with its whole view by an admin',
  closed: 'Closed by an admin',
};

/** The region stayed, and an admin redrew the outline it was drawn with. */
const REDRAWN = 'Its outline was redrawn by an admin';

/** Why the card asks, behind ⓘ. */
const WHY_ASKED = 'Its region now covers other ground, so where it goes is asked again.';

const QUIET = { fontSize: 13, color: 'text.secondary' } as const;

/** A name readers find the record under now and did not before. */
function Tinted({ children }: { children: ReactNode }) {
  return <Box component="span" sx={{ bgcolor: PROPOSED_TINT, px: 0.5, borderRadius: 0.5, fontWeight: 600 }}>{children}</Box>;
}

/** A list of names as it reads in a line, "Senegal, The Gambia", and "and 3 more" past those shown. */
function namesLine(holds: Holds): string {
  const rest = holds.total - holds.names.length;
  return rest > 0 ? `${holds.names.join(', ')} and ${rest.toLocaleString()} more` : holds.names.join(', ');
}

/**
 * What a region holds: its divisions, those whose ids are `added` tinted;
 * ground drawn by hand where it holds none. Told apart by id, since two
 * divisions may share a name.
 */
function HoldsCell({ holds, added = [], drawn }: { holds: Holds; added?: readonly number[]; drawn: string }) {
  if (holds.total === 0) return <>{drawn}</>;
  const rest = holds.total - holds.names.length;
  return (
    <>
      {holds.names.map((name, i) => (
        <Fragment key={holds.ids[i]}>
          {i > 0 && ', '}
          {added.includes(holds.ids[i]) ? <Tinted>{name}</Tinted> : name}
        </Fragment>
      ))}
      {rest > 0 && ` and ${rest.toLocaleString()} more`}
    </>
  );
}

/**
 * Its region then and now, and the ground each holds, headed by the world view.
 * What it held is read from the edit, so the first column is dated by the edit
 * where one is known, and is the region before its redraw where none is; the
 * head line above says when it was placed.
 */
function PlacementTable({ placement }: { placement: HandPlacement }) {
  const { change } = placement;
  const now = change ? `Now, since ${formatDayMonth(change.decidedAt)}` : 'Now';
  const then = change ? `Until ${formatDayMonth(change.decidedAt)}` : 'Before the redraw';
  return (
    <ReadFold
      folded={false}
      field={placement.worldViewName}
      columns={[then, now]}
      rows={[
        {
          label: 'Its region',
          cells: [placement.formerRegionName, change ? <Tinted>{placement.regionName}</Tinted> : placement.regionName],
        },
        {
          label: 'That region holds',
          cells: [
            <HoldsCell key="then" holds={placement.formerHolds} drawn="Ground drawn by hand" />,
            <HoldsCell key="now" holds={placement.nowHolds} added={placement.nowHolds.added}
              drawn={change ? 'Ground drawn by hand' : 'That ground, redrawn'} />,
          ],
        },
      ]}
      footer={(
        <Typography component="div" sx={{ ...QUIET, mt: 0.75 }}>
          <div>
            {change ? CHANGE_WORDS[change.act] : REDRAWN}
            <HelpHint text={WHY_ASKED} label="why this is asked" />
          </div>
          {placement.otherViews.map((view) => (
            <div key={view.regionId}>
              In the {view.worldViewName} view it is still in {view.regionName}.
            </div>
          ))}
        </Typography>
      )}
    />
  );
}

/** Where the answer puts it, in the button's words: "in West Africa", "leave it out". */
function pickedWords(picked: Picked, placement: HandPlacement): string {
  if (picked.answer === 'leave_out') return 'leave it out';
  return `in ${picked.answer === 'move' ? picked.to.name : placement.regionName}`;
}

/**
 * The answer in the quiet line's words, once the card steps aside: "Moved to
 * West Africa". Leave out withdraws the placement by hand, which is all the line
 * can say before the answer comes back: the place's own location may still keep
 * it in the region, and the notice then says so.
 */
function saidWords(picked: Picked, placement: HandPlacement): string {
  if (picked.answer === 'leave_out') return `No longer placed by hand in ${placement.worldViewName}`;
  return picked.answer === 'move' ? `Moved to ${picked.to.name}` : `Kept in ${placement.regionName}`;
}

/** An offered region as its menu names it: "West Africa · holds Senegambia". */
function offerWords(offer: HandPlacementOffersItem): string {
  return offer.holds.total > 0 ? `${offer.name} · holds ${namesLine(offer.holds)}` : offer.name;
}

/** "Another region ▾": the regions offered instead, the one picked named on the button. */
function AnotherRegion({ offers, picked, busy, onPick }: {
  offers: HandPlacementOffersItem[]; picked: Picked | null; busy: boolean; onPick: (to: HandPlacementOffersItem) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (offers.length === 0) return null;
  const chosen = picked?.answer === 'move' ? picked.to : null;
  return (
    <>
      <ChoiceButton on={!!chosen} disabled={busy} aria-haspopup="menu" aria-expanded={!!anchor}
        endIcon={<ArrowDropDownIcon />} onClick={(event) => setAnchor(event.currentTarget)}>
        {chosen ? chosen.name : 'Another region'}
      </ChoiceButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {offers.map((offer) => (
          <MenuItem key={offer.id} selected={offer.id === chosen?.id}
            onClick={() => { onPick(offer); setAnchor(null); }}>
            {offerWords(offer)}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/**
 * The answer as the offers stand: a region picked that is no longer offered
 * (the queue read again after another edit) is no answer, so the button and
 * Save go with it, and one still offered is read from the offers as they are.
 */
function currentPick(choice: Picked | null, offers: readonly HandPlacementOffersItem[]): Picked | null {
  if (choice?.answer !== 'move') return choice;
  const to = offers.find((offer) => offer.id === choice.to.id);
  return to ? { answer: 'move', to } : null;
}

function PlacementQuestion({ item, placement, answering, settles, refusal, onSend, onSkip }: {
  item: ReviewQueueItem; placement: HandPlacement;
  /** The card's answer, which every question of it sends through. */
  answering: ReviewAnswer;
  /** This placement is the last the card asks: its answer steps the card aside. */
  settles: boolean;
  /** Why this question's answer was not saved, where it was the one sent. */
  refusal: string | null;
  onSend: () => void;
  onSkip?: () => void;
}) {
  const [choice, setPicked] = useState<Picked | null>(null);
  const picked = currentPick(choice, placement.offers);
  // A region no longer offered is forgotten, not hidden: offered again, it is not picked until picked.
  if (choice !== null && picked === null) setPicked(null);
  const queryClient = useQueryClient();
  const busy = answering.busy;
  const question = `Where does ${placeInSentence(item.name)} go in ${placement.worldViewName}?`;
  const save = () => {
    if (!picked) return;
    const body: HandPlacementAnswerBody = picked.answer === 'move'
      ? { regionId: placement.regionId, answer: 'move', toRegionId: picked.to.id }
      : { regionId: placement.regionId, answer: picked.answer };
    onSend();
    answering.press({
      send: () => answerHandPlacement(item.id, body),
      said: settles ? saidWords(picked, placement) : undefined,
      // Left out, a place is still found there where its own location or a placement in a region under it puts it.
      outcome: (answered) => (picked.answer === 'leave_out' && answered.regionId !== null
        ? `${placement.regionName} still lists ${placeInSentence(item.name)}, by its location or by a placement in a region inside it.`
        : undefined),
      // Answered elsewhere, or its region changed: the queue is read again, so
      // the card shows where it is now rather than offering the same answer.
      onRefused: (error) => {
        if (error instanceof ApiError && error.status === 409) invalidateExperiences(queryClient, { experienceId: item.id });
      },
    });
  };
  return (
    <div>
      <Typography sx={{ fontSize: 14, color: 'text.secondary', mb: 1.5 }}>
        {placement.addedByCurator ? 'Added by a curator · placed' : 'Placed'} by hand on {formatDayMonth(placement.placedAt)}
      </Typography>
      <PlacementTable placement={placement} />
      <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mt: 2, mb: 1 }}><SentenceWithPlaces sentence={question} names={[item.name]} /></Typography>
      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap role="group" aria-label={question}>
        <ChoiceButton on={picked?.answer === 'keep'} disabled={busy} onClick={() => setPicked({ answer: 'keep' })}>
          Keep it in {placement.regionName}
        </ChoiceButton>
        <AnotherRegion offers={placement.offers} picked={picked} busy={busy} onPick={(to) => setPicked({ answer: 'move', to })} />
        <ChoiceButton on={picked?.answer === 'leave_out'} disabled={busy} onClick={() => setPicked({ answer: 'leave_out' })}>
          Leave it out
        </ChoiceButton>
        <NotSure onSkip={onSkip} busy={busy} sx={{ ml: 'auto' }} />
      </Stack>
      {!picked && refusal && <Box sx={{ mt: 2 }}><AnswerRefusal reason={refusal} /></Box>}
      {picked && (
        <Box sx={{ mt: 2, pt: 1.75, borderTop: 1, borderColor: 'divider' }}>
          <AnswerRefusal reason={refusal} />
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" useFlexGap>
            <AnswerButton variant="contained" busy={busy} onClick={save}>{saveLabel(pickedWords(picked, placement))}</AnswerButton>
            <Typography component="span" sx={QUIET}>Until you save, it stays in {placement.regionName}.</Typography>
          </Stack>
        </Box>
      )}
    </div>
  );
}

/**
 * One card per place: a question for each of its hand placements an admin's
 * edit moved, one per world view at most. "Not sure" passes over its question
 * to the place's next one, and on its last calls `onSkip`, which opens the next
 * place; a question passed over comes back once the others are answered.
 * Without `onSkip` the card offers no "Not sure".
 */
export function HandPlacementCard({ items, onDone, onSkip }: { items: ReviewQueueItem[]; onDone: OnDone; onSkip?: () => void }) {
  const [passed, setPassed] = useState<ReadonlySet<number>>(new Set());
  const first = items[0];
  // One answer for the card, whichever placement sends it: they are one place's, and an
  // answer in flight holds the others. Its refusal is drawn by the question that sent it.
  const answering = useReviewAnswer({ placeId: first?.id, onDone });
  const [sentBy, setSentBy] = useState<number | null>(null);
  if (!first) return null;
  const open = items.flatMap((item) => (item.hand_placement ? [{ item, placement: item.hand_placement }] : []));
  // A card of one placement steps aside on its answer, and a refusal comes back to it with no sender named.
  const settles = open.length === 1;
  const unpassed = open.filter(({ placement }) => !passed.has(placement.regionId));
  const asked = unpassed.length > 0 ? unpassed : open;
  const passOver = (regionId: number) => (asked.length > 1
    ? () => setPassed((before) => new Set(before).add(regionId))
    : onSkip);
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={first} />
        <Stack spacing={3}>
          {asked.map(({ item, placement }) => (
            <PlacementQuestion key={placement.regionId} item={item} placement={placement} answering={answering}
              settles={settles} refusal={sentBy === placement.regionId || settles ? answering.refusal : null}
              onSend={() => setSentBy(placement.regionId)} onSkip={onSkip && passOver(placement.regionId)} />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
