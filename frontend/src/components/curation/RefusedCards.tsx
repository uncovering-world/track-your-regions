/**
 * A kind's rule refusing a place, and the answers to it: the open question on
 * the bench, and the confirmed refusal in the kept-out list at the page's foot.
 *
 * A refusal is a kind's: its rule refused that kind's membership (#1264). A
 * place in two kinds can be refused by one and offered by the other — the
 * Capitoline Museums kept out of Archaeology are still an art museum on every
 * map — so each card says where readers still see the place, and a place two
 * rules refused is one card with a section per kind.
 */

import { useState } from 'react';
import {
  Box, Typography, Card, CardContent, Checkbox, FormControlLabel, Stack, TextField,
} from '@mui/material';
import { setExperienceAdmission, type AdmissionResult } from '../../api/curation';
import { namedMembership } from '../../utils/namedMembership';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { publishOutcomeFor } from './publishOutcome';
import { formatDateTime } from '../../utils/dateFormat';
import { ItemHeader } from './queueCard';
import { RefusalLine } from './RefusalLine';
import { CURATOR_CODES, type KeptOutBy } from './admissionWords';
import { PlaceFacts } from './ArrivalFacts';
import type { ReadRow } from './ReadFold';
import { FiguresUnread, RuleTests, useAdmissionFigures } from './ruleTests/RuleTests';
import type { AdmissionFigures } from '../../api/admissionFigures';
import { HelpHint } from './HelpHint';
import { answerNote, ReasonedButton } from '../shared/ReasonPick';
import { ADDITION_REASON_CODES } from '@tyr/shared/curationLog';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import { SAID } from './selection/answerWords';

type OnDone = (message?: string) => void;
/** Why a place goes back against its kind's rule: the rule missed it, or another reason. */
type PutBackReason = (typeof ADDITION_REASON_CODES)[number];

/**
 * Where readers still see a place a kind's rule kept out, said beside the refusal. Only
 * the kept-out list carries it: an open refusal is asked only where no other kind offers
 * the place (#1838), so there is nowhere else readers see it.
 */
function SeenElsewhere({ item }: { item: ReviewQueueItem }) {
  const seen = item.seen_in ?? [];
  if (seen.length === 0) return null;
  const kinds = seen.length > 1 ? `${seen.slice(0, -1).join(', ')} and ${seen[seen.length - 1]}` : seen[0];
  return (
    <Typography color="text.secondary" sx={{ fontSize: 13, mt: 1.5 }}>
      Readers still see this place under {kinds}. This keeps it out of {item.kind_name} alone.
    </Typography>
  );
}

/**
 * A place one or more kinds' rules refused, with each objection on it.
 *
 * The reason is the whole point of the card. "Refused" alone leaves a curator
 * guessing, and the rule's own note — `not a museum class — named by Column of
 * Phocas (36 sitelinks)` — names internal tests and states no threshold, so
 * `RefusalLine` says what was found in ordinary words and keeps the recorded
 * wording behind the question mark beside it. Either way a bad rule shows up
 * here as a run of near-identical cards rather than as a mystery.
 */
export function RefusedCard({ items, onDone }: { items: ReviewQueueItem[]; onDone: OnDone }) {
  const several = items.length > 1;
  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={items[0]} kinds={several ? items : undefined} />
        <Stack spacing={2}>
          {items.map(item => (
            <RefusalSection
              key={`${item.id}:${item.membership_id ?? ''}`}
              item={item}
              heading={several ? `${item.kind_name}’s rule turned it down` : undefined}
              settles={!several}
              onDone={onDone}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}

/**
 * One kind's refusal and its two answers, written under that kind's membership.
 * Keyed by its caller on the place and the membership, so a note typed here is
 * never carried onto the next refusal. On a card of several kinds an answer
 * leaves the others asked, so the card stays (`settles` false).
 */
function RefusalSection({ item, heading, settles, onDone }: {
  item: ReviewQueueItem; heading?: string; settles: boolean; onDone: OnDone;
}) {
  const [note, setNote] = useState('');
  // A put-back is remembered unless the curator says otherwise (#1368): they
  // read this one row, which is what a pin stands for.
  const [remember, setRemember] = useState(true);
  const [puttingBack, setPuttingBack] = useState(false);
  const underBars = isUnderBars(item);
  // A keep-out agrees with the rule and gives no reason; a put-back goes
  // against it and always gives one (#863). Words typed under "Other…" and the
  // note field's are both sent (#3112).
  const answer = useReviewAnswer({
    placeId: item.id, onDone, scope: settles ? 'card' : `kind:${item.membership_id ?? ''}`,
  });
  const decide = (
    chosen: { decision: 'confirm' } | { decision: 'override'; reasonCode: PutBackReason; note?: string }, said: string,
  ) => answer.press({
    said: settles ? said : undefined,
    send: () => setExperienceAdmission(item.id, chosen.decision === 'confirm'
      ? { decision: 'confirm', note: note || undefined, ...namedMembership(item.membership_id) }
      : {
        decision: 'override', reasonCode: chosen.reasonCode, note: answerNote(chosen, note),
        ...namedMembership(item.membership_id), remember,
      }),
    // "Put back" on a row nobody had passed publishes it as well, and a
    // curator watching an object stay invisible after un-refusing it would go
    // looking for a second button that does not exist.
    outcome: data => admissionOutcomeFor(item, data),
  });

  return (
    <Stack sx={heading ? { border: 1, borderColor: 'divider', borderRadius: 1, p: 2 } : undefined}>
      {heading && (
        <Typography component="h3" sx={{ fontSize: 15, fontWeight: 600, mb: 1 }}>{heading}</Typography>
      )}
      {/* What the rule read, as the arrival's table (#2703), then the answers, current first and
          neither coloured; the note and the put-back's memory follow, being the answer's. */}
      <RefusalFacts item={item} />

      <Box sx={{ mt: 2 }}>
        <AnswerRefusal reason={answer.refusal} />
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <AnswerButton
            variant="outlined"
            color="inherit"
            busy={answer.busy}
            onClick={() => decide({ decision: 'confirm' }, SAID.keptOut)}
          >
            Keep out
          </AnswerButton>
          <ReasonedButton
            label="Put back"
            reasons={ADDITION_REASON_CODES}
            words={underBars ? UNDER_BARS_WORDS : undefined}
            heading="Why put it back?"
            color="inherit"
            busy={answer.busy}
            onPick={() => setPuttingBack(true)}
            onRecord={(reasonCode, words) => decide({ decision: 'override', reasonCode, note: words }, SAID.putBack)}
          />
        </Stack>
      </Box>

      {/* This one really is read again, and soon: a kept-out row shows its note in the
          list at the foot of the page, which is where someone decides whether the
          refusal was a mis-click. Saying so is what makes writing one worth the time. */}
      <TextField
        size="small"
        fullWidth
        label="Note (optional)"
        helperText="Shown beside this row in the kept-out list, and in its curation history."
        value={note}
        onChange={(e) => setNote(e.target.value)}
        sx={{ mt: 2 }}
      />

      {/* Whether a put-back is remembered belongs to that answer, so it shows once a reason to put back is picked. */}
      {puttingBack && (
        <Box sx={{ mt: 1 }}>
          <FormControlLabel
            control={<Checkbox size="small" checked={remember} onChange={(e) => setRemember(e.target.checked)} />}
            label={<Typography variant="body2">Remember a put-back on later runs</Typography>}
          />
          <Stack direction="row" spacing={0.5} alignItems="center" sx={{ ml: 4 }}>
            <Typography variant="caption" color="text.secondary">
              {remember ? rememberedWords(item.kind_name, underBars) : 'It is back for now: the next run applies the rule again, and asks you again if it still turns it down.'}
            </Typography>
            {remember && underBars && <HelpHint text="A bar that moves or a count that ticks asks you nothing." label="what asks again" />}
          </Stack>
        </Box>
      )}
    </Stack>
  );
}

/**
 * What a remembered put-back means: later runs keep it while the rule's reason
 * and what that reason names stay the same (`ASKED_EVIDENCE`), so a class, a
 * container or a note that changes asks again. Under the bars that is the
 * marks a guide or a list gives, never the counts or the bars.
 */
function rememberedWords(kindName: string, underBars: boolean): string {
  if (!underBars) return `Later runs keep it in ${kindName} while the rule turns it down for this same reason. A new reason asks you again.`;
  return `Later runs keep it in ${kindName}. They ask you again only for another reason, or if a guide or a list starts or stops naming it.`;
}

/** A refusal under every bar of the world tier (`below-world-bars`). */
const isUnderBars = (item: ReviewQueueItem): boolean => item.admission_why?.code === 'below-world-bars';

/** The refusals by fame, the world tier's and the surroundings tier's, which the rule's tests answer (#2179). */
const BY_FAME = new Set([
  'below-world-bars', 'below-surroundings-cut', 'under-surroundings-editions', 'under-surroundings-readers', 'too-few-neighbours',
]);
const isByFame = (item: ReviewQueueItem): boolean => BY_FAME.has(item.admission_why?.code ?? '');

/** A put-back of a place under the bars, in the card's words: its figures are low, and it is worth it all the same. */
const UNDER_BARS_WORDS = { 'missing-from-rule': 'Worth a visit, though its figures are low' } as const;

/**
 * Why the rule kept it out, as the table's row: a refusal under every bar of
 * the world tier in the card's words, the rule's ⓘ beside it; any other in its
 * code's words with the works it names (`RefusalLine`), or a curator's. A
 * refusal by fame opens into the rule's tests under it (#2179).
 */
function whyOut(item: ReviewQueueItem, keptOut: KeptOutBy | undefined, figures: AdmissionFigures | undefined): ReadRow {
  const said = isUnderBars(item) && !keptOut
    ? (
      <Stack direction="row" spacing={0.5} alignItems="center">
        <span>Under every bar of the world tier</span>
        <HelpHint text="A place already in may stay a little under a bar, but not this far under." label="how this rule decides" />
      </Stack>
    )
    : <RefusalLine why={item.admission_why} keptOut={keptOut} works={item.counted_works} held={item.counted_works_total} name={item.name} kindId={item.kind_id} inCell />;
  return {
    label: 'Why it is out',
    cells: [<RuleTests key="why" summary={said} figures={figures} name={item.name} membershipId={item.membership_id ?? null}
      kind={{ id: item.kind_id, name: item.kind_name, type: item.kind_type }} />],
    source: <Box component="span" sx={{ fontSize: 13, color: 'text.secondary' }}>{outBy(item, keptOut)}</Box>,
  };
}

/** Who decided it is out: a curator, the source's own run, or the kind's rule. */
function outBy(item: ReviewQueueItem, keptOut?: KeptOutBy): string {
  const code = item.admission_why?.code;
  if (keptOut || (code && CURATOR_CODES.has(code))) return 'a curator';
  return code === 'not-in-run' || code === 'gone-from-source' ? 'its source’s last run' : 'the kind’s rule';
}

/** The refusal's table, its "Why it is out" opened into the rule's tests where fame refused it. */
function RefusalFacts({ item, keptOut }: { item: ReviewQueueItem; keptOut?: KeptOutBy }) {
  const read = useAdmissionFigures(isByFame(item) ? item.membership_id : null);
  return (
    <>
      <PlaceFacts item={item} why={whyOut(item, keptOut, read.data)} />
      {read.isError && <FiguresUnread onRetry={read.refetch} />}
    </>
  );
}

/**
 * A refusal a curator confirmed, and the one way back from it.
 *
 * Deliberately not the two-button card above: the question has been answered,
 * and re-asking it would invite a second answer to a settled thing. What this
 * offers is a correction — one button, in the direction that reveals. One card
 * per kept-out membership, so its chip names the kind it was kept out of.
 */
export function KeptOutCard({ item, onDone }: { item: ReviewQueueItem; onDone: OnDone }) {
  const answer = useReviewAnswer({ placeId: item.id, onDone });
  const putBack = (reasonCode: PutBackReason, note?: string) => answer.press({
    said: SAID.putBack,
    send: () => setExperienceAdmission(item.id, {
      decision: 'override', reasonCode, note, ...namedMembership(item.membership_id),
    }),
    outcome: data => admissionOutcomeFor(item, data),
  });

  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        {/* The same table and the same evidence as the open card above. This is the
            list a mis-click is undone from, so it is the last place to make someone
            re-read the rule's own wording to work out what they are putting back. */}
        <RefusalFacts item={item} keptOut={{ reasonCode: item.answer_reason_code ?? null }} />
        <Box sx={{ mt: 2 }}>
          <AnswerRefusal reason={answer.refusal} />
          <ReasonedButton
            label="Put back"
            reasons={ADDITION_REASON_CODES}
            words={isUnderBars(item) ? UNDER_BARS_WORDS : undefined}
            heading="Why put it back?"
            color="inherit"
            busy={answer.busy}
            onRecord={(reasonCode, note) => putBack(reasonCode, note)}
          />
        </Box>
        <Typography color="text.secondary" sx={{ fontSize: 13, mt: 1.5 }}>
          Kept out{item.answered_at ? ` on ${formatDateTime(item.answered_at)}` : ''}
          {item.answer_note ? `: “${item.answer_note}”` : ''}.
          {/* A script's words about how the answer came about: the system's, never
              in the curator's quotes (#2195), as on the pin card. */}
          {item.answer_system_note ? ` Recorded by the system: ${item.answer_system_note}` : ''}
        </Typography>
        <SeenElsewhere item={item} />
      </CardContent>
    </Card>
  );
}

/**
 * Whether putting a row back also put it in front of readers, and if so,
 * everything that came with it.
 *
 * An override on a row nobody had passed publishes it in the same transaction
 * (ADR-0025 § 4.5) — otherwise the button says "Put back" and puts nothing
 * anywhere. It publishes the arrival's contents too, not only the object —
 * "Put back" does considerably more than it says, and a curator who clicks
 * it deserves to be told what happened, in the same sentence shape the publish
 * card already uses (`publishOutcomeFor`): a curator who clicks "Put back"
 * and quietly gets twelve paintings published as a side effect deserves the
 * same sentence a curator who clicks "Publish" gets, not a vaguer one because
 * the button had a different label. Never a held field or a run id — an
 * override does not answer a proposal, so `publishOutcomeFor`'s clauses for
 * those two simply have nothing to say and are silent on their own.
 */
export function admissionOutcomeFor(
  item: { name: string }, data?: AdmissionResult,
): string | undefined {
  if (!data?.published) return undefined;
  return publishOutcomeFor(item, data);
}
