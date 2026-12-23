/**
 * What an answer to a held card did, in one line above the queue.
 *
 * The card steps aside at the press (#2718), so this is the only place a publication's
 * skipped claim — or a refusal's "and four things are still waiting" — can be said at all.
 *
 * Its own module because two screens read it: the gated card writes it, and
 * `ReviewQueue.tsx` says the same sentence after an admission override that
 * publishes — and neither screen imports from the other for a string.
 */

import {
  type DeclineHeldResult,
  type PublishResult,
} from '../../api/curation';
import { plural } from '../../utils/plural';
import { fieldLabel } from './fieldMeaning';
import { placeInSentence } from '@tyr/shared/commemorates';

/**
 * What the publication did to the object's parts, one clause per part.
 *
 * Each part written to is named as the card's group named it, with its fields in
 * the same words (ADR-0037) and the ones left as the curator wrote them, singular
 * where there is one. A part the proposal named that the source has since
 * withdrawn is said rather than dropped: nothing was written and nothing readers
 * see changed, and a line that omitted it would read as though it had been.
 */
function partOutcomes(data: PublishResult): string[] {
  const said: string[] = [];
  for (const part of data.appliedParts ?? []) {
    const clauses: string[] = [];
    if (part.fields.length > 0) clauses.push(`${part.fields.map(fieldLabel).join(', ')} applied`);
    if (part.claimedFieldsSkipped.length > 0) {
      const them = part.claimedFieldsSkipped.length === 1 ? 'it' : 'them';
      clauses.push(`${part.claimedFieldsSkipped.map(fieldLabel).join(', ')} left as you wrote ${them}`);
    }
    if (clauses.length > 0) said.push(`${part.name}: ${clauses.join(', ')}`);
  }
  for (const part of data.partsNotFound ?? []) {
    // Two reasons, two sentences: the first asks nothing of the curator, the
    // second asks them to look at the siblings — a component listed once per
    // country under one reference, each carrying a curator's name (#833). No
    // count in the sentence: the rule says "more than one" and nothing finer,
    // and W-Arly-Pendjari lists three rows under one reference.
    said.push(part.reason === 'ambiguous'
      ? `${part.name} answers to more than one place and nothing tells them apart, so nothing was written to any of them`
      : `${part.name} is no longer offered, so nothing was written to it`);
  }
  return said;
}

/**
 * One answer sent as two requests — a kind section's held rows by name, then
 * its unread contents (#1599) — reported as the one answer it was: the held
 * half from the first response, the contents from the second.
 */
export function mergedPublishResult(held: PublishResult, contents: PublishResult): PublishResult {
  return {
    ...contents,
    appliedFields: held.appliedFields,
    claimedFieldsSkipped: held.claimedFieldsSkipped,
    appliedParts: held.appliedParts,
    partsNotFound: held.partsNotFound,
    fromSyncLogId: held.fromSyncLogId,
    heldLeftOpen: held.heldLeftOpen,
  };
}

/** What the publication did, in one sentence. */
export function publishOutcomeFor(
  item: { name: string }, data?: PublishResult,
): string | undefined {
  if (!data) return undefined;
  const parts: string[] = [];
  // Field names in the reader's words here too — this line answers the same card whose
  // rows are labelled through `fieldLabel`.
  if (data.appliedFields.length > 0) {
    parts.push(`${data.appliedFields.map(fieldLabel).join(', ')} applied`);
  }
  if (data.claimedFieldsSkipped.length > 0) {
    parts.push(`${data.claimedFieldsSkipped.map(fieldLabel).join(', ')} left as you wrote them`);
  }
  parts.push(...partOutcomes(data));
  const released: string[] = [];
  if (data.locationsPublished > 0) released.push(plural(data.locationsPublished, 'point'));
  // The same works counted from two axes — the link says a work has been passed
  // *here*, the work says it has been passed at all — so this is one number for
  // a curator, not two.
  const worksPublished = Math.max(data.treasureLinksPublished, data.treasuresPublished);
  if (worksPublished > 0) released.push(plural(worksPublished, 'work'));
  if (released.length > 0) parts.push(`${released.join(' and ')} now visible`);
  if (parts.length === 0) parts.push('published');
  // What the click did *not* reach, said the way a refusal says it (#722): a
  // publication of one row of six leaves the card standing, and the refetch
  // shows a card that looks unanswered. As a state and not a number, for the
  // reason `heldRefusalOutcomeFor` documents — `heldLeftOpen` counts changeset
  // fields and the table does not draw all of them.
  if (data.heldLeftOpen > 0) parts.push('the rest of the card is still waiting');

  return `${placeInSentence(item.name, 'start')}: ${parts.join('; ')}.`;
}


/**
 * What refusing held rows settled, since the card steps aside at the press (#2718).
 *
 * Named rather than counted, and the run named with them: the answer is about
 * *those values*, so a curator who meets the same field again next month is
 * being told the source changed its mind, not that the click failed. The same
 * sentence `refusalOutcomeFor` says one card over, about the other kind of
 * refusal.
 *
 * Whether anything is still open is said, because it is the difference between
 * "that was the last of it" and "the card is still standing" — and the card
 * going or staying is the only other signal the curator gets.
 *
 * Said as a state and not as a number, deliberately. `heldLeftOpen` counts the
 * changeset fields the run held, and the card does not draw all of them: `tags`
 * is a field publishing writes and the table never shows (#570). Refusing one of
 * Bamiyan's two visible rows really does leave two fields open, and a line
 * reading "2 things still waiting" over a card showing one is a line a curator
 * counts and disagrees with. The server's number is right for the audit row,
 * where the vocabulary is the record's; it is wrong for a sentence about what is
 * on screen.
 */
export function heldRefusalOutcomeFor(
  item: { name: string },
  data?: DeclineHeldResult,
): string | undefined {
  if (!data) return undefined;
  const named = [
    ...data.declinedFields.map(fieldLabel),
    // A part's fields are named with the part, as a publication names them:
    // "artist of The Wine Glass" is answerable, "artist" on a museum with two
    // hundred works is not.
    ...data.declinedParts.flatMap(part => part.fields.map(f => `${fieldLabel(f)} of ${part.name}`)),
  ];
  if (named.length === 0) return undefined;
  const settled = `${placeInSentence(item.name, 'start')}: ${named.join(', ')} refused — readers keep what they see, `
    + `and run ${data.fromSyncLogId} has to propose something different to ask again.`;
  if (data.heldLeftOpen === 0) return settled;
  return `${settled} The rest of the card is still waiting.`;
}
