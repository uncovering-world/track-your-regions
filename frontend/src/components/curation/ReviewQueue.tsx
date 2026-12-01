/**
 * What a sync run could not decide for itself.
 *
 * Two kinds of question, kept apart because they are answered differently. A
 * site the source stopped listing needs a verdict on what that means —
 * delisted, destroyed, or never gone. A field the source wants to change but a
 * curator has claimed needs a choice between two versions. Neither has changed
 * anything for users yet; that is the point of asking. A kind's rule refusing
 * a place is the third, answered in `RefusedCards.tsx`.
 */

import { useState } from 'react';
import {
  Typography, Card, CardContent, Stack,
  TextField,
} from '@mui/material';
import {
  setExperienceState, setExperienceStanding,
  acceptSourceValue,
  declineSourceValue,
  type AcceptSourceResult,
} from '../../api/curation';
import type { ReviewQueueItem } from '../../api/reviewQueue';
import { formatDateTime } from '../../utils/dateFormat';
import { worldViewList } from '../../utils/worldViewList';
import { ItemHeader } from './queueCard';
import { FieldRows } from './FieldRows';
import { footLine, proposedOf, rowsByField } from './fieldRowWords';
import { askedSince } from './askedSince';
import { ROWLESS_PROPOSAL, rowsFor } from './factRows';
import { fieldLabel } from './fieldMeaning';
import { CHANGE_ANSWERS, listingSaid, SAID } from './selection/answerWords';
import { useReviewAnswer } from '../../hooks/useReviewAnswer';
import { AnswerButton, AnswerRefusal } from '../shared/AnswerButton';
import type { SourceMembership } from '@tyr/shared/lifecycle';
import { GONE_REASON_CODES } from '@tyr/shared/curationLog';
import { HELD_CREDIT_FIELD } from '@tyr/shared/pictures';
import type { Reasoned } from '../shared/ReasonMenu';
import { ReasonedButton } from '../shared/ReasonPick';
import { HeritageMissingAnswer } from './HeritageMissing';
import { HeritageConflictCard, isHeritageConflict } from './HeritageConflict';


/**
 * An object a clean run stopped finding, and the three things that can mean.
 *
 * Delisted, destroyed, or the source hiccupped — and the first two are different
 * facts that can both be true, which is why they are two buttons and not one
 * status. Nothing here has changed what visitors see; the card is the asking.
 */
export function MissingCard({ item, onDone }: { item: ReviewQueueItem; onDone: (message?: string) => void }) {
  // A World Heritage Site asks whether the List removed it, and on which day (#2648).
  if (item.listing_end_offer !== undefined) {
    return (
      <Card variant="outlined">
        <CardContent>
          <ItemHeader item={item} />
          <HeritageMissingAnswer item={item} onDone={onDone} />
        </CardContent>
      </Card>
    );
  }
  return <PlaceMissingCard item={item} onDone={onDone} />;
}

function PlaceMissingCard({ item, onDone }: { item: ReviewQueueItem; onDone: (message?: string) => void }) {
  const [note, setNote] = useState('');
  const answer = useReviewAnswer({ placeId: item.id, onDone });
  const decide = (decision: { membership: SourceMembership } | ({ gone: true } & Reasoned<typeof GONE_REASON_CODES>)) => answer.press({
    said: 'gone' in decision ? SAID.lost : listingSaid(decision.membership),
    send: (): Promise<unknown> => ('gone' in decision
        // Lost is the place's standing, its own answer: it closes the standing
        // periods, with the card's view of whether the place was gone.
        ? setExperienceStanding(item.id, {
          answer: 'gone', reasonCode: decision.reasonCode, note: decision.note ?? (note || undefined),
          expected: { gone: item.gone },
        })
        : setExperienceState(item.id, {
          // Words written under "Other…" are the answer's; else the card's note.
          note: note || undefined,
          membership: decision.membership,
          // What this card is showing, flag included. The server compares it
          // with what is stored, which is the only way it can tell a card drawn
          // before the question was answered from a correction made with the
          // current state in view — and the second must stay possible, or a
          // mis-clicked verdict could never be taken back. The flag matters on
          // its own: a run that re-lists the object clears it and leaves the
          // listing alone, so this card would otherwise still match.
          expected: {
            membership: item.source_membership,
            flagged: item.missing_since != null,
          },
        })),
  });

  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Last listed before {item.missing_since ? formatDateTime(item.missing_since) : 'an earlier run'}.
        </Typography>

        {/* Who reads it, said on the field. A box labelled only "Note (optional)" asks a
            curator to write for nobody in particular, which is why they mostly do not. */}
        <TextField
          size="small"
          fullWidth
          label="Note (optional)"
          helperText="Kept with your answer in this object’s curation history."
          value={note}
          onChange={(e) => setNote(e.target.value)}
          sx={{ mb: 2 }}
        />

        <AnswerRefusal reason={answer.refusal} />
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <AnswerButton
            variant="outlined"
            busy={answer.busy}
            onClick={() => decide({ membership: 'former' })}
          >
            Former — delisted, still there
          </AnswerButton>
          {/* Recording a place as gone by hand says why (#863): the rule that
              reads a place as gone missed it, or another reason. The pick only
              chooses; the button it becomes records (#2673). */}
          <ReasonedButton
            label="Lost — no longer exists"
            heading="Why record it as gone by hand"
            reasons={GONE_REASON_CODES}
            color="warning"
            busy={answer.busy}
            onRecord={(reasonCode, words) => decide({ gone: true, reasonCode, ...(words ? { note: words } : {}) })}
          />
          <AnswerButton
            variant="text"
            busy={answer.busy}
            onClick={() => decide({ membership: 'present' })}
          >
            Still listed
          </AnswerButton>
        </Stack>
      </CardContent>
    </Card>
  );
}

/**
 * Two versions of a field a curator claimed, and a decision for each one.
 *
 * Per field rather than per object, because a run improves and damages in the
 * same breath: one answer for the object takes a better description together
 * with a mangled name.
 *
 * Both answers are buttons. Standing by your own value writes a refusal, or the
 * card comes back after every run — Aksum's three times in two days, the source
 * proposing the identical text each time.
 * Refusing writes nothing to the object: the stored value has already won every
 * one of those runs. What it settles is the asking, and only for the value being
 * refused, so a source that changes its mind is heard.
 */
export function ConflictCard({ item, onDone }: { item: ReviewQueueItem; onDone: (message?: string) => void }) {
  const proposed = item.proposed ?? [];
  const context = {
    proposed, inDanger: item.in_danger, dangerSince: item.danger_since, imageCredit: item.image_credit ?? null,
    experienceId: item.id, place: { name: item.name, externalId: item.external_id },
  };
  const rows = rowsFor(proposed, context);
  // A field empty on both sides makes no row (#1774), and only the whole card's answers reach it.
  // A credit folded into its picture's row is answered there.
  const rowless = proposed.some(f => f.field !== HELD_CREDIT_FIELD && !rows.some(row => row.field === f.field));
  // Whose edit the source is proposing over, by name, where its fields make no row to
  // carry the trail: the queue selects the claimant precisely so this card stops
  // calling another curator's work "mine".
  const claimants = [...new Set(proposed.map(f => f.claim?.by).filter((by): by is string => !!by))];
  const answer = useReviewAnswer({ placeId: item.id, onDone });
  // The card steps aside on the answer that leaves none of its fields asked; one field of
  // several stays, its button working until the card is read again.
  const settles = (fields: string[]) => proposed.every(f => f.field === HELD_CREDIT_FIELD || fields.includes(f.field));
  const use = (fields: string[]) => answer.press({
    send: () => acceptSourceValue(item.id, fields, item.sync_log_id ?? 0),
    said: settles(fields) ? SAID.usedProposed : undefined,
    // Report what landed, and the run the values came from, which is the whole
    // mitigation for a later run proposing something else. The card steps aside,
    // so this is the only place either can be said.
    outcome: data => outcomeFor(item, data),
  });
  const keep = (fields: string[]) => answer.press({
    send: () => declineSourceValue(item.id, fields, item.sync_log_id ?? 0),
    said: settles(fields) ? SAID.keptCurrent : undefined,
    outcome: data => refusalOutcomeFor(item, data),
  });
  const { busy } = answer;

  // A World Heritage fact a curator corrected asks its own question (#2648).
  if (isHeritageConflict(proposed)) {
    return (
      <HeritageConflictCard
        item={item} busy={busy} refusal={answer.refusal}
        onKeep={(fields) => keep(fields)} onUse={(fields) => use(fields)}
      />
    );
  }

  return (
    <Card variant="outlined">
      <CardContent>
        <ItemHeader item={item} />

        {/* The claimed half of the shape WaitingToPublish has a branch for: a fact with
            no value on either side makes no row (#1774). No rows to table, and "proposes
            nothing" over the two live buttons would be false — either answer settles it,
            and neither changes what readers see. */}
        {rows.length === 0 && (
          <Typography variant="body2" sx={{ mb: 2 }}>
            The source proposes {ROWLESS_PROPOSAL}, which nothing readers see
            {claimants.length > 0 ? `, over an edit claimed by ${claimants.join(', ')}` : ''}.
            Either answer settles it and changes nothing readers see.
          </Typography>
        )}
        {/* One row per field, as the held card draws them (#2700): the field, the
            value readers see, the proposed one, where it was read and the two answers.
            One field at a time, because a run improves and damages in the same breath:
            one button for a better description arriving with a mangled name takes both
            or neither. The Now cell names the curator whose edit stands. */}
        {rows.length > 0 && (
          <FieldRows
            fields={rowsByField(rows).map(([field, fieldRows]) => ({ field: proposedOf(proposed, field), rows: fieldRows }))}
            place={{ wikidataItem: item.external_id, wikipediaUrl: item.wikipedia_url ?? null }}
            placeId={item.id}
            busy={busy}
            onKeep={field => keep([field])}
            onTake={field => use([field])}
          />
        )}

        {/* Where a field makes no row, the whole card's two answers are what settles it, as on
            the held card: same order as everywhere, what is stored first, and neither is a primary. */}
        <AnswerRefusal reason={answer.refusal} />
        {rowless && (
          <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
            <AnswerButton
              variant="outlined"
              color="inherit"
              busy={busy}
              disabled={proposed.length === 0}
              onClick={() => keep(proposed.map(f => f.field))}
            >
              {CHANGE_ANSWERS.keepAll}
            </AnswerButton>
            <AnswerButton
              variant="outlined"
              color="inherit"
              busy={busy}
              disabled={proposed.length === 0}
              onClick={() => use(proposed.map(f => f.field))}
            >
              {CHANGE_ANSWERS.useAll}
            </AnswerButton>
          </Stack>
        )}
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5, fontSize: 13 }}>
          {footLine(proposed, {
            firstAsked: askedSince(item) ? item.first_asked_at : null,
            readers: 'Readers see the current value until you answer.',
          })}
        </Typography>
      </CardContent>
    </Card>
  );
}

/**
 * What a refusal settled, since the card steps aside at the press (#2718).
 *
 * Named fields rather than a count, and the run they were refused from: the answer is
 * about *those values*, so a curator who sees this line and then meets the field again
 * next month is being told the source changed its mind, not that the click failed.
 */
export function refusalOutcomeFor(
  item: { name: string },
  data?: { declined: string[]; fromSyncLogId: number },
): string | undefined {
  if (!data || data.declined.length === 0) return undefined;
  // "not asked about again", not "not proposed again": the source goes on proposing it
  // every run and each one still records a changeset row an admin can see. What the
  // refusal ends is the question, which is the whole of what this feature does.
  return `${item.name}: ${data.declined.map(fieldLabel).join(', ')} — kept as curated, `
    + `and run ${data.fromSyncLogId}’s version will not be asked about again.`;
}

/** What landed, and from which run — neither survives the refetch otherwise. */
export function outcomeFor(
  item: { name: string },
  data?: AcceptSourceResult,
): string | undefined {
  if (!data) return undefined;
  const parts: string[] = [];
  // Through `fieldLabel` for the reason the headings are: the card the curator just read
  // said "picture", and an answer that says `imageUrl` reads as a
  // different subject — our word for the column, in the one line confirming their click.
  if (data.applied.length > 0) parts.push(`${data.applied.map(fieldLabel).join(', ')} applied now`);
  // A kind's own fact, the one entry an answer releases without a write.
  if (data.released.length > 0) {
    parts.push(`${data.released.map(fieldLabel).join(', ')} at the kind’s next run`);
  }
  // Accepting the coordinate does something to a row the card never mentioned:
  // it hands back the pin a curator moved, and puts it on the source's
  // coordinate where the run offered one. A side effect on a place is not a
  // side effect to leave a curator to discover on the map.
  const pins = data.movedPoints?.length ?? 0;
  const handed = data.releasedPoints?.length ?? 0;
  // Either array, not only the second: the server derives one from the other
  // today, and a line that goes silent about a pin that moved is the failure this
  // sentence exists to prevent — not something to make conditional on a
  // relationship between two response fields holding.
  if (pins > 0 || handed > 0) {
    const counted = pins > 0 ? pins : handed;
    const subject = counted === 1 ? 'its point' : `${counted} points`;
    parts.push(pins > 0
      ? `${subject} moved back to the source's coordinate`
      : `${subject} handed back to the source`);
  }
  // The same argument as the pin, one field over: accepting the picture also
  // deletes the credit the curator's own edit wrote, and the card said nothing
  // about a photographer. Without this line the name under the picture simply
  // stops being there.
  if (data.releasedCredit) parts.push('its picture credit dropped with it');
  // Through `worldViewList`, like every other placement report, and in the same
  // sentence rather than a second one: a pin that moved and whose region rows
  // did not follow is a place on the map and absent from the country's list, and
  // the curator cannot re-assign anything themselves. Read before the empty check
  // below, because a failure nobody is told about is worse than a line with
  // nothing else in it.
  const stale = data.placementFailed
    ? ` The point moved, but its regions could not be recomputed in ${worldViewList(data.placementFailedWorldViews)}`
      + ' — they are out of date until an admin re-runs placement.'
    : '';
  if (parts.length === 0) return stale === '' ? undefined : `${item.name}:${stale}`;
  return `${item.name}: ${parts.join('; ')} — from run ${data.fromSyncLogId}.${stale}`;
}
