/**
 * How an act of the trail is taken back where its own row offers no button
 * (#958): the screen that takes it back, or that none does. One short line an
 * opened row ends with, so no act offers nothing silently.
 *
 * Each line is true of the screen it names: a section of the curate dialog, a
 * list at the foot of the review page, or the region's own list. The table is
 * keyed by the whole vocabulary, so a new act has to say which it is.
 */

import type { CurationLogAction } from '@tyr/shared/curationLog';
import type { ActEntry } from '../shared/CurationActTable';
import { editNote, offeredLabels } from '../shared/takeBacks';

type Details = Record<string, unknown>;

const NONE = 'No button takes this back.';
const onCard = (section: string) => `Take it back on the place's card: Curate, under ${section}.`;
const DATES = onCard('Dates');
const KINDS = onCard('Kinds');
const PARTS = onCard('Parts or Part of');
const CLOSURES = onCard('Closures and seasons');
const REPLACEMENT = onCard('What stood here before or after');
/** An act on a part in no kind is in the history of its site, whose own card has no outline to correct. */
const OUTLINE = ({ placeName }: Details) => (placeName === undefined ? onCard('Outline')
  : `Take it back on the card of its part ${String(placeName)}: Curate, under Outline.`);
const KEPT_OUT = 'Take it back on the review page, under “what you have kept out”.';
const LOST_PLACES = 'Take it back on the review page, under “the lost places you have answered”.';
const ASKED_AGAIN = 'It put the question back on the review page. Answer it there.';
const BY_ITS_MERGE = 'Undo the merge it made, in the history of the place that stayed.';

/** What each visit answer did, and so where it is taken back. */
const VISIT: Record<string, string> = { refused: KEPT_OUT, gone: DATES };

const NOTES: Record<CurationLogAction, string | null | ((d: Details) => string)> = {
  // The families whose row has a button; these are the rows of theirs that have none.
  merged: 'Undo this merge in the history of the place that stayed.',
  separated: 'Undo this separation in the history of the place it was separated from.',
  component_items_answered: NONE,
  merge_proposal_answered: (d) => (d.answer === 'one' || d.answer === 'one_with_part' ? BY_ITS_MERGE : NONE),
  series_question_answered: (d) => (d.answer === 'same_place' ? BY_ITS_MERGE : NONE),
  kept_out: null,
  arrival_refused: null,
  // Its put-back goes against the rule, and says why there.
  admission_confirmed: KEPT_OUT,
  // Its region is deleted, and the rejection with it.
  rejected: NONE,
  // Works turned down before the log named them.
  contents_refused: 'Take it back on the review page, under “the points and works you have turned down”.',
  // One kind's listing ended: the place stays listed by its others, and the card then offers nothing.
  marked_former: "Take it back on the place's card: Curate, “It is still listed”. The card offers it only where no source lists the place.",

  // Take-backs themselves, and the questions they opened again.
  merge_undone: NONE,
  component_item_taken_back: ASKED_AGAIN,
  // A no to lying within was never a question: taken back, nothing asks it.
  merge_proposal_taken_back: (d) => (d.foundBy === 'within' ? NONE : ASKED_AGAIN),
  series_question_taken_back: (d) => (d.askedAgain === true ? ASKED_AGAIN : NONE),
  contents_unrefused: ASKED_AGAIN,

  // The place in a region: its list offers these, not the dialog the trail opens, which has no region.
  unrejected: "Reject it again in the region's list: open the place there.",
  added_to_region: "Take it back in the region's list: reject the place there, then remove it from the region.",
  removed_from_region: "Add it again from the region's list.",

  // The place's own facts, in the curate dialog; an edit with old values to put back has its button (`editNote`).
  created: "Take the place out of its kind on its card: Curate, under Kinds.",
  edited: "Change it back on the place's card: Curate.",
  location_edited: "Move or rename it back on the place's card: Curate, under Location.",
  accepted_source: "Change it back on the place's card: Curate.",
  identifier_settled: onCard('Identifiers'),
  find_site_answered: onCard('Finds from this place'),
  portrait_changed: "Change it back on the place's card: Curate, then Change portrait.",
  work_placed: null,
  work_taken_off: NONE,
  work_edited: "Change it back in the museum's list of works, on the work's own picture.",

  // Whether it is listed, and whether it stands.
  marked_lost: DATES,
  // The listing's take-back names the listing it moved; the standing's is in Dates.
  state_restored: (d) => (d.membership === undefined ? DATES : NONE),
  missing_dismissed: NONE,
  location_marked_former: LOST_PLACES,
  location_marked_lost: LOST_PLACES,
  location_state_restored: NONE,
  location_missing_dismissed: NONE,
  // A no kept what the place held, save one that wrote a ruin.
  held_period_answered: (d) => (d.answer === 'yes' || d.ruinWritten === true ? DATES : NONE),
  past_position_changed: DATES,
  ruin_changed: DATES,
  worship_changed: DATES,
  time_proposal_answered: (d) => (d.answer === 'yes' ? CLOSURES : NONE),
  closure_changed: CLOSURES,
  season_changed: CLOSURES,

  // The place in its kinds.
  kind_added: KINDS,
  admission_overridden: KINDS,
  visit_question_answered: (d) => VISIT[String(d.answer)] ?? NONE,
  admission_pin_kept: onCard('Pinned against a kind’s rule'),
  admission_pin_released: NONE,
  admission_pin_handed_back: NONE,
  crowding_answered: (d) => (d.answer === 'refuse' ? KEPT_OUT : 'Take it back on the review page, under Crowded cities.'),
  // A run's own, which the trail leaves out: its place's review card answers it.
  admission_changed: null,

  // The place's parts.
  part_added: PARTS,
  part_put_back: PARTS,
  part_taken_out: PARTS,
  successor_stated: REPLACEMENT,
  successor_removed: REPLACEMENT,
  outline_replaced: OUTLINE,
  outline_removed: OUTLINE,
  outline_handed_back: OUTLINE,
  part_replaced: "Move the line back on the card of the place it is part of: Curate, under Parts.",

  // Answers to what a source proposed.
  published: NONE,
  declined_source: NONE,
  declined_held: NONE,
  views_chosen: NONE,
  border_answered: (d) => (d.answer === 'moved' ? "Move it back on the place's card: Curate, under Location." : NONE),
};

/** The line for one place's act on the trail; null where its row has a button. */
export function takeBackNote(
  { id, action, details, region_id = null, placeId }: Pick<ActEntry, 'id' | 'action' | 'details' | 'region_id'> & { placeId: number },
): string | null {
  if (offeredLabels({ id, action, details, region_id }, placeId).length > 0) return null;
  // An act newer than this build names none.
  const note = NOTES[action] ?? null;
  const line = typeof note === 'function' ? note(details ?? {}) : note;
  return line && (editNote({ action, details }, line) ?? line);
}
