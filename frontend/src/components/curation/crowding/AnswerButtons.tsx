/**
 * A place's answers in the crowded-city window (ADR-0180, #2358, #3084), by
 * where it stands (`answersOffered`): on a row of the region's list and on the
 * card of its own circle, the same buttons staging the same answer, since an
 * answer is a pin on the place itself. The pressed one is the staged answer,
 * else the pin the place holds; pressing it again takes it back.
 *
 * A refusal — *Take out* for a published place, *Don’t take* for an arrival —
 * says why, as every surface that takes a place out of a kind asks (#863): its
 * button opens the list of a refusal's reasons, and the reason picked stages
 * it, the pressed button then saying it: "Take out: nothing to see".
 */

import { Button, Stack, Typography } from '@mui/material';
import type { CrowdingAnswer } from '../../../api/crowding';
import { useReasonList } from '../../shared/reasonList';
import {
  answersOffered, chosenAnswer, reasonSaid, TAKE_OUT_REASONS, type Answerable, type Offer, type Staging, type TakeOutReason,
} from './crowdingStaging';

/** A pressed button's colour by answer: keeping on the page blue, taking out red, the rest plain. */
const COLOR: Record<CrowdingAnswer, 'primary' | 'inherit' | 'error'> = {
  list: 'primary',
  publish: 'primary',
  shadow: 'inherit',
  clear: 'inherit',
  refuse: 'error',
};

/** Why a place takes no pin, said where its pin buttons would stand; null where it takes them. */
function noPinReason(place: Answerable & { holdsWorks: boolean }): string | null {
  if (!place.canAnswer) return 'Outside your scope';
  if (place.holdsWorks) return 'Always shown: it holds works';
  if (!place.pinnable) return 'Always shown: its kind never hides this type';
  return null;
}

const SX = { minWidth: 0, px: 1, whiteSpace: 'nowrap', textTransform: 'none' } as const;

/** The refusal's button: a press opens the reasons, a reason stages it; pressed, a press takes it back. */
function RefuseButton({ offer, pressed, reason, size, frozen, onAnswer }: {
  offer: Offer;
  pressed: boolean;
  reason: TakeOutReason | undefined;
  size: 'small' | 'medium';
  frozen: boolean;
  onAnswer: (answer: CrowdingAnswer, reason?: TakeOutReason) => void;
}) {
  const reasons = useReasonList({
    reasons: TAKE_OUT_REASONS,
    heading: 'Why does it not belong in this kind?',
    title: `${offer.label}: other`,
    confirm: offer.label,
    confirmColor: 'error',
    onPick: (reasonCode, note) => onAnswer('refuse', { reasonCode, ...(note ? { note } : {}) }),
  });
  return (
    <>
      <Button
        size={size}
        variant={pressed ? 'contained' : 'outlined'}
        color={COLOR.refuse}
        disabled={frozen}
        aria-pressed={pressed}
        aria-haspopup={pressed ? undefined : 'menu'}
        aria-expanded={pressed ? undefined : reasons.expanded}
        onClick={event => (pressed ? onAnswer('refuse') : reasons.open(event.currentTarget))}
        sx={SX}
      >
        {pressed && reason ? `${offer.label}: ${reasonSaid(reason)}` : offer.label}
        {!pressed && <span aria-hidden="true">&nbsp;▾</span>}
      </Button>
      {reasons.element}
    </>
  );
}

export function AnswerButtons({ place, staging, frozen = false, size = 'small', onAnswer }: {
  place: Answerable & { holdsWorks: boolean };
  staging: Staging;
  /** A read on its way: the place's buttons take no new answer until it lands. */
  frozen?: boolean;
  size?: 'small' | 'medium';
  onAnswer: (answer: CrowdingAnswer, reason?: TakeOutReason) => void;
}) {
  const offers = answersOffered(place);
  const chosen = chosenAnswer(place, staging);
  const why = noPinReason(place);
  if (offers.length === 0) {
    return why ? <Typography variant="caption" color="text.secondary">{why}</Typography> : null;
  }
  // A place that takes no pin can still be taken out: why it takes none stands beside the button.
  const pinsOffered = offers.some(offer => offer.answer === 'list' || offer.answer === 'shadow');
  return (
    // A click on a button answers; it does not open the place the row stands for.
    <Stack
      direction="row" spacing={0.5} flexWrap="wrap" useFlexGap alignItems="center"
      onClick={event => event.stopPropagation()}
    >
      {offers.map(offer => (offer.answer === 'refuse'
        ? (
          // Keyed by the place too: a card that moves to another place drops a reason list or words
          // left open for the last one, which would otherwise stage them on the place now shown.
          <RefuseButton
            key={`${place.membershipId}:${offer.answer}`}
            offer={offer}
            pressed={chosen === 'refuse'}
            reason={staging.get(place.membershipId)?.reason}
            size={size}
            frozen={frozen}
            onAnswer={onAnswer}
          />
        )
        : (
          <Button
            key={offer.answer}
            size={size}
            variant={chosen === offer.answer ? 'contained' : 'outlined'}
            color={COLOR[offer.answer]}
            disabled={frozen}
            aria-pressed={chosen === offer.answer}
            onClick={() => onAnswer(offer.answer)}
            sx={SX}
          >
            {offer.label}
          </Button>
        )))}
      {!pinsOffered && place.standing !== 'new' && why && (
        <Typography variant="caption" color="text.secondary">{why}</Typography>
      )}
    </Stack>
  );
}
