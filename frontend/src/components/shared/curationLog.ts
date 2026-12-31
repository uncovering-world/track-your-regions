/**
 * What a screen makes of the trail `experience_curation_log` holds.
 *
 * The table records twenty distinct actions, and two screens name one as a chip: an
 * object's own History, which is the only place a verdict's note is readable at all, and
 * the admin's curator-activity table, which asks what one curator has done. Both take an
 * act's words from here. The History adds a line under the chip saying what the row
 * carries that the chip cannot — the note a curator typed, the fields a publication
 * applied, the value taken from the source; the admin table shows the payload itself,
 * being an audit.
 *
 * `ProvenanceTrail` is the deliberate exception, and stays one. It reads the same two
 * source verdicts off the same table and puts them in a sentence — the curator's name,
 * then "refused the source's value on 14 August" — where a chip's noun phrase cannot go:
 * "Kept ours" names an act on its own, and a clause needs a verb with the person in
 * front of it. What must not diverge is which answer a row records, and that is the
 * action itself, which both read straight.
 *
 * Every action in the table needs both halves. One missing from the labels reaches the
 * chip's fallback and prints the column value itself, so the History says
 * `admission_overridden` on a screen a person reads; one missing from the details carries
 * something nothing renders — six actions hold a curator's note, which the cards that ask
 * for one promise "in this object's curation history" (#691).
 *
 * Its own module rather than a block inside `CurationDialog`, because the presentation
 * is not the dialog's — the admin table proves it, and the cross-curator feed (#611) is
 * to render these rows as well. A second rendering of a curator's act is how the two
 * that existed came to disagree.
 */

import { admissionLine, recordedWhy } from '../curation/admissionWords';
import { POINT_VERDICT_ACTIONS, type CurationLogAction } from '@tyr/shared/curationLog';
import { commemoratesOf, placeInSentence } from '@tyr/shared/commemorates';
import { startWord } from '@tyr/shared/lifetime';
import { fieldLabel } from '../curation/fieldMeaning';
import { heritageValueText } from '../../utils/heritageWords';
import { plural } from '../../utils/plural';
import { formatCoordinates } from '../../utils/coordinateParser';
import { dayWords, type PickedDay } from './DayChoice';
import { madeWords, periodDateWords, type PeriodDate } from './periodWords';
import { periodDays } from './stayWords';
import { wordsOfUse } from './noLongerWords';
import type { MadeDate } from '../../api/experiences';
import { creators } from '../../utils/creatorList';
import { makersSentence } from '../../utils/makerList';
import { typeLabelFor } from '../../utils/experienceTypes';
import { creditSentence } from './ImageCreditLine';
import type { ImageCredit } from '../../api/experiences';
import type { CurationLogEntry } from '../../api/curation';
import { formatClosureChanged, formatSeasonChanged, formatTimeProposalAnswered } from './closureLogWords';
import { formatPastPositionChanged } from './pastPositionLogWords';
import { formatConditionChanged } from './conditionLogWords';
import { formatPortraitChanged } from './portraitLogWords';
import { markedLineParts } from './lifeWords';
import { listingWords, type LoggedListing } from '../curation/parts/partListingWords';

// Six hues, and the sense each carries. The colour is the reader's first cue down a
// column of chips, so two acts that mean opposite things must not share one.
/** The object is out: refused, kept out, or gone from the world. */
const RED = '#EF4444';
/** Something was withheld or dropped — a region, the source's word, the source's listing. */
const AMBER = '#F59E0B';
/** It is in, or back in. */
const GREEN = '#22C55E';
/** Values moved. */
const BLUE = '#3B82F6';
/** It entered the catalogue: made, or made visible. */
const VIOLET = '#8B5CF6';
/** Its regions changed. */
const TEAL = '#0D9488';

// Keyed by the vocabulary both sides import (ADR-0065), which the schema's CHECK
// is held to by a type on the storing side: an act with no label here, or a
// label for an act that cannot happen, is a type error rather than a chip
// printing the column value on a screen a person reads.
export const ACTION_LABELS: Record<CurationLogAction, { label: string; color: string }> = {
  rejected: { label: 'Rejected', color: RED },
  unrejected: { label: 'Unrejected', color: GREEN },
  edited: { label: 'Edited', color: BLUE },
  created: { label: 'Created', color: VIOLET },
  added_to_region: { label: 'Added to region', color: TEAL },
  removed_from_region: { label: 'Removed from region', color: AMBER },
  // The verdicts on one point (ADR-0026). Unlabelled, the row printed the raw
  // `location_marked_former` through the fallback below, which is machine noise on a
  // screen a person reads — and this is the only screen that has a point's verdict at
  // all, since answering one takes it off every list (#544).
  location_marked_former: { label: 'Place: source dropped it', color: AMBER },
  location_marked_lost: { label: 'Place: no longer exists', color: RED },
  location_state_restored: { label: 'Place: verdict taken back', color: GREEN },
  location_missing_dismissed: { label: 'Place: false alarm', color: GREEN },
  // The fifth member of the same family (ADR-0029) and the one that lands in this list
  // beside the four above, so leaving it out would have the History read "Place: source
  // dropped it" on one row and `location_edited` on the next.
  location_edited: { label: 'Place corrected', color: BLUE },
  // The same correction to a work rather than to a point (#720). Its own words and
  // not "Place corrected" widened: a work is shared by every museum holding it and a
  // point is not, so a trail that said one for both would hide how far the act reached.
  work_edited: { label: 'Work corrected', color: BLUE },
  // The same four verdicts about the whole object, and deliberately the same words
  // without the prefix: the prefix is the entire difference between a component's
  // departure and the whole site's (ADR-0026), and two sentences that differ in more
  // than that would hide it rather than show it.
  marked_former: { label: 'Source dropped it', color: AMBER },
  marked_lost: { label: 'No longer exists', color: RED },
  state_restored: { label: 'Verdict taken back', color: GREEN },
  missing_dismissed: { label: 'False alarm', color: GREEN },
  // The catalogue's own acts, close to the words their cards use: the queue's buttons
  // say "Use proposed" and "Keep current" about a source's proposal, and "keep it out" /
  // "put it back" about a refusal.
  published: { label: 'Published', color: VIOLET },
  accepted_source: { label: 'Took the source’s', color: BLUE },
  declined_source: { label: 'Kept ours', color: AMBER },
  // The gate's own refusal, and a different act from the one above it: that one
  // stands by a curator's claim, this one says "not this value" where nobody
  // claimed anything (#722). One word apart on purpose — a reader scanning a
  // history has to be able to tell which question was answered.
  declined_held: { label: 'Not this', color: AMBER },
  admission_confirmed: { label: 'Kept out', color: RED },
  admission_overridden: { label: 'Put back', color: GREEN },
  // A person's no to what a gated source proposed (#852, ADR-0053): the same
  // act on an arrival as confirming a rule's refusal, one word apart because a
  // reader scanning a history has to tell "agreed with the rule" from "turned
  // it down myself"; and the no to unread contents, which stay hidden.
  arrival_refused: { label: 'Kept out by hand', color: RED },
  contents_refused: { label: 'Turned down', color: AMBER },
  // And the way back from the second of those (#859), green like the other
  // take-backs: the mark comes off and the part is asked about again. Named for
  // what a reader needs to see beside "Turned down" a line above it.
  contents_unrefused: { label: 'Asked again', color: GREEN },
  // Two rows that are one place made one, and that taken back (ADR-0086): the
  // place each history belongs to says which side of the merge it was on.
  merged: { label: 'Merged', color: VIOLET },
  merge_undone: { label: 'Merge undone', color: GREEN },
  separated: { label: 'Separated', color: VIOLET },
  // Which of two sources' names, pictures or points a place shows, where the
  // two describe it differently (#1246).
  views_chosen: { label: 'Source chosen', color: BLUE },
  // Which Wikidata items the components of a serial site are, where no item
  // records their reference and the finder proposed candidates (#1272): the
  // ones a curator confirmed and the ones turned down, in one act.
  component_items_answered: { label: 'Items answered', color: BLUE },
  // And the way back from one of those (#1317), green like the other
  // take-backs: the item comes off the point, and the candidate stays turned
  // down.
  component_item_taken_back: { label: 'Item taken back', color: GREEN },
  // A curator's answer to a near place with a name alike (#1249): one place,
  // which the merged row beside it records; two places; or one part of the other.
  merge_proposal_answered: { label: 'Pair answered', color: BLUE },
  // And the way back from a *part of* or *two places* (#1991), green like the
  // other take-backs: the pair is asked about again.
  merge_proposal_taken_back: { label: 'Answer taken back', color: GREEN },
  // A curator's answer to a run's question about an offered place with nothing
  // to see (#1770): refused from the kind, or kept.
  visit_question_answered: { label: 'Visit answered', color: BLUE },
  held_period_answered: { label: 'Dates answered', color: BLUE },
  // A closure or a season OpenStreetMap proposed, answered; and the curate
  // dialog's end, correction or removal of one (#2649).
  time_proposal_answered: { label: 'Closure or season answered', color: BLUE },
  // Whether a place is one place or a group of places (#2126), and the way back
  // from that answer, green like the other take-backs: it is asked again.
  series_question_answered: { label: 'One place or a group answered', color: BLUE },
  series_question_taken_back: { label: 'Answer taken back', color: GREEN },
  // Which side of a border a place near one is on (#2999): where its point is,
  // its point moved, or the border reported as drawn off.
  border_answered: { label: 'Border answered', color: BLUE },
  closure_changed: { label: 'Closure changed', color: BLUE },
  season_changed: { label: 'Season changed', color: BLUE },
  past_position_changed: { label: 'Earlier site changed', color: BLUE },
  // A ruin set, dated, ended or taken back in the Dates section (#3135).
  ruin_changed: { label: 'Ruins changed', color: BLUE },
  // A span not in worship set, dated, ended or taken back in the Dates section (#3254).
  worship_changed: { label: 'Not in worship changed', color: BLUE },
  // The portrait of a person whose life the place was part of, which changes at each of their places (ADR-0316).
  portrait_changed: { label: 'Portrait changed', color: BLUE },
  // A famous work no source places, which a curator said is shown here (#1751).
  work_placed: { label: 'Work added', color: GREEN },
  // And taken off again (#3741).
  work_taken_off: { label: 'Work taken off', color: RED },
  // A run that refuses a place it had let in, which asks the curator again (#2650).
  admission_changed: { label: 'Taken out by a run', color: AMBER },
  // A published place taken out of one kind from its own card, with no
  // question asked (#2022): red like the other refusals, named for the kind.
  kept_out: { label: 'Taken out of a kind', color: RED },
  // And the other way (#2035): a place put into a kind no run offers it in,
  // green like a put-back, named for the kind.
  kind_added: { label: 'Added to a kind', color: GREEN },
  // A site's curator said whether a find comes from the site (#2242): blue
  // like the other answers to a run's question.
  find_site_answered: { label: 'Find answered', color: BLUE },
  // A curator's answer to a crowded city (#2282, ADR-0180): the place kept in
  // the list, kept in the shadow, or handed back to the rule.
  crowding_answered: { label: 'Crowding answered', color: BLUE },
  // A curator's word on a place in a whole (#2118), on both places' histories:
  // a part added, green like a put-back; taken out, red like a kept-out row;
  // and put back after it was kept out.
  part_added: { label: 'Part added', color: GREEN },
  part_taken_out: { label: 'Part taken out', color: RED },
  part_put_back: { label: 'Part put back', color: GREEN },
  // A list line moved from the place that held it to the place it names
  // (#2527), on all three places' histories: a correction, blue like an edit.
  part_replaced: { label: 'List line moved', color: BLUE },
  // What stands where a place stood (#3022), on both places' histories.
  successor_stated: { label: 'Replacement stated', color: GREEN },
  successor_removed: { label: 'Replacement removed', color: RED },
  // A curator's word on the place's outline (#2471, ADR-0354).
  outline_replaced: { label: 'Outline replaced', color: BLUE },
  outline_removed: { label: 'Outline removed', color: RED },
  outline_handed_back: { label: 'Outline handed back', color: AMBER },
  // A pin released, with the rule's verdict written in its place: one an
  // unread batch answer made (#1365, ADR-0096), or one a curator let the rule
  // decide once a run asked about it again (#1367). Red like a kept-out row,
  // since the place mostly leaves that kind.
  admission_pin_released: { label: 'Pin released', color: RED },
  // And the other answer to a run that asked again (#1367): the pin kept,
  // answering what the run now says.
  admission_pin_kept: { label: 'Pin kept', color: BLUE },
  // A pin handed back with no question asked (#1369): the curator's word
  // withdrawn, nothing moved yet, and the next run decides.
  admission_pin_handed_back: { label: 'Pin handed back', color: AMBER },
  // A curator's word on one of the place's identifiers (#1896, ADR-0143
  // decision 5): the value names the place, only refers to it, the place does
  // not carry it, or the word is taken back and the sources decide again.
  identifier_settled: { label: 'Identifier settled', color: BLUE },
};

/**
 * The chip for an act a row records, or `undefined` for one the vocabulary does
 * not name.
 *
 * A row's `action` arrives as a string: the log is read from the API, and a row
 * can be older than this build or written by a schema newer than it. The table
 * above is closed, so the lookup is by own key, and each screen keeps its own
 * fallback for the miss — which is a chip in the column's words, the thing #691
 * was about, so a miss is a defect and never a design.
 */
export function actionLabel(action: string): { label: string; color: string } | undefined {
  return Object.hasOwn(ACTION_LABELS, action) ? ACTION_LABELS[action as CurationLogAction] : undefined;
}

/**
 * The verdict actions, in the two families the prefix keeps apart (ADR-0026).
 *
 * One formatter serves both — an object's verdict is a point's without the place — but
 * the sets stay separate because everything else about them does: they are written by
 * different endpoints, answered on different cards, and mean different things.
 */
const POINT_VERDICTS = new Set<string>(POINT_VERDICT_ACTIONS);

const OBJECT_VERDICT_ACTIONS = new Set([
  'marked_former', 'marked_lost', 'state_restored', 'missing_dismissed',
]);

const ADMISSION_ACTIONS = new Set(['admission_confirmed', 'admission_overridden', 'admission_pin_released', 'admission_pin_kept', 'admission_pin_handed_back']);

/**
 * Whether a recorded value is a picture's credit.
 *
 * Known by its shape, because `details` is untyped JSON: the two fields
 * `creditForOneImage` always writes, either of which may be null. A coordinate
 * pair has neither, and a creator list is an array.
 */
function isImageCredit(value: unknown): value is ImageCredit {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && ('author' in value || 'license' in value);
}

/** A founding edit's fields as the history names them (#3174). */
export const FOUNDING_FIELDS: Partial<Record<string, string>> = { founded: 'Founding', stoodFrom: 'Standing from' };

/**
 * A founding, or a standing's start, as an act logged it: "1830", or with its
 * word, "opened 1902", where the act kept whether each side is an opening
 * (#3355).
 */
function loggedStartWords(field: string, value: PeriodDate | null): string {
  if (!value) return 'none';
  const day = periodDateWords(value);
  if (value.opening === undefined) return day;
  return `${startWord(field === 'founded' ? 'founding' : 'place', value).toLowerCase()} ${day}`;
}

/**
 * A dated value of an edit in the words its row reads, for the History's line
 * and the audit table alike: a work's made date ("16th century"), a kind's
 * start ("since 1966", "since it was built", #3133), a place's use ("A
 * mosque from 785 until 1236"), a founding ("1830", "opened 1902", #3174); null for a value
 * of another field.
 */
export function datedValueWords(field: string, value: unknown): string | null {
  if (field === 'made') return madeWords(value as MadeDate | null) ?? 'not known';
  if (field === 'kindStart') return value ? `since ${periodDateWords(value as PeriodDate)}` : 'since it was built';
  if (field in FOUNDING_FIELDS) return loggedStartWords(field, value as PeriodDate | null);
  if (field === 'use') return loggedUseWords(value);
  if (field === 'partListing') return listingWords(value as LoggedListing);
  return null;
}

/**
 * A work's made date, or a kind's start or a use a curator changed in the
 * Dates section (#3133), in the words its row reads: "In Monuments & memorials: "since it was built" →
 * "since 1966"", "Use: "none" → "A mosque from 786 until 1236""; null for
 * another field.
 */
function datesChangeWords(field: string, val: { kind?: unknown; part?: unknown }, change: { old?: unknown; new?: unknown }): string | null {
  const words = (value: unknown) => datedValueWords(field, value);
  if (field === 'made') return `made: "${words(change.old)}" → "${words(change.new)}"`;
  if (field === 'kindStart') return `In ${String(val.kind ?? 'its kind')}: "${words(change.old)}" → "${words(change.new)}"`;
  if (field === 'partListing') return `${partListingLabel(val)}: "${words(change.old)}" → "${words(change.new)}"`;
  if (field === 'use') return `Use: "${words(change.old)}" → "${words(change.new)}"`;
  return null;
}

/** What a correction of a part's dates on the World Heritage List is of, which both places' histories carry (#2662). */
export const partListingLabel = (value: unknown): string =>
  `${String((value as { part?: unknown }).part ?? 'A part')} on the World Heritage List`;

/** A use as the log keeps it (`datedFacts.ts` in the backend), in its Dates row's words, to the month and day it states, or "none". */
function loggedUseWords(value: unknown): string {
  const use = value as { what?: string | null; from?: PickedDay | null; until?: PickedDay | null; ended?: boolean } | null;
  if (!use) return 'none';
  return `${use.what ? wordsOfUse(use.what) ?? use.what : 'In use'} ${periodDays(use.from ?? null, use.ended === true, use.until ?? null)}`;
}

/**
 * A value as text, and the shapes `String()` cannot render: a coordinate pair, a
 * creator list, a picture's credit.
 *
 * The object-level `edited` action records scalar column updates, so nearly every
 * value it carries stringifies. A *point* edit does not: `location_edited` writes a move as
 * `{ old: { lon, lat }, new: { lon, lat } }` (ADR-0029), and without this branch the row
 * whose whole purpose is saying what moved reads
 * `location: "[object Object]" → "[object Object]"`.
 *
 * Latitude first, as every other coordinate in the product is written — and **unrounded**,
 * unlike `coordinateLabel` on the queue's own cards, which cuts at four decimals because
 * that is finer than naming a place needs. Here it would be wrong: a correction inside the
 * writer's ten-metre tolerance is exactly what this row exists to show, and four decimals
 * would print both sides of it identically — the failure the withdrawal card documents at
 * 1.2 cm (#543).
 *
 * `attributed` is the names of a work's list held by attribution (ADR-0320),
 * which the act keeps beside the list.
 */
export function logValue(value: unknown, max = 40, attributed: readonly string[] = []): string {
  const pair = value as { lat?: unknown; lon?: unknown } | null;
  if (pair && typeof pair === 'object'
    && typeof pair.lat === 'number' && typeof pair.lon === 'number') {
    return `${pair.lat}, ${pair.lon}`;
  }
  // A place's makers are a list of names in roles (#2651), written as the card groups them.
  const makers = makersSentence(value);
  if (makers !== null) return makers;
  // A work's makers are a list (#720), and `String(['a', 'b'])` is "a,b" — a shape
  // no other line in the product uses for the same fact. Through the shared
  // sentence, so a corrected attribution reads here as it reads on the card it
  // was corrected from. Empty is a value a curator can mean, and says so.
  if (Array.isArray(value)) return creators(value.map(String), attributed) ?? '(nobody recorded)';
  // A picture's credit is an object too: an edit that replaces or removes the
  // picture records `metadata.imageCredit` beside `image_url` (the photographer
  // whose name went with it, ADR-0043), and through `String()` the row read
  // `"[object Object]" → "(empty)"` — everything but the name. The same sentence
  // the line under the picture renders, whole rather than cut at forty: an
  // author string is often that long on its own, and the licence, which is the
  // half that binds, would be the part to go. Naming nobody is the same absence
  // as no credit at all, and is called what that is called.
  if (isImageCredit(value)) return creditSentence(value) ?? '(empty)';
  // Whom a place commemorates is an object too (#2144): the names, as the card
  // says them with each role after its figures (#2485), whole rather than cut at
  // forty, since a role stands at the end of its group and a change of role
  // alone would otherwise read as no change; and a curator's empty list as the
  // nobody it means.
  const commemorated = commemoratesOf(value);
  if (commemorated) {
    // On a famous person's marker, what each did there too (ADR-0279), the only thing a correction of it changes.
    return markedLineParts(commemorated.subjects, true).map(part => ('text' in part ? part.text : part.subject.label)).join('') || '(nobody)';
  }
  // Absent rather than falsy. A flag is a boolean and the counters are numbers, so a
  // source proposal this catalogue really receives — `artworkCount: 0`, a flag set to
  // false — read as "(empty)" under `value || …`, which is not what the row
  // says. Only a value that is genuinely missing is called empty; an empty string is,
  // since a field cleared and a field never set look the same to a reader.
  const str = value === null || value === undefined || value === '' ? '(empty)' : String(value);
  return str.length > max ? str.slice(0, max) + '...' : str;
}

/** An edited field the history names in words. */
const EDITED_WORDS: Readonly<Record<string, string>> = { copy_image_url: 'Picture of this museum’s own copy' };

function formatEditedChanges(d: Record<string, unknown>): string | null {
  const group = d.groupCertification as { certified?: boolean; members?: unknown[] } | undefined;
  if (group && Array.isArray(group.members)) {
    const places = group.members.map(id => `#${id}`).join(', ');
    const action = group.certified ? 'Confirmed the complete list' : 'Removed the group visit total';
    return `${action} · ${group.members.length} places · ${places}`;
  }
  const changes: string[] = [];
  for (const [field, val] of Object.entries(d)) {
    const change = val as { old?: unknown; new?: unknown; attributed?: { old: string[]; new: string[] } } | undefined;
    if (change?.old === undefined || change?.new === undefined) continue;
    // A World Heritage fact a curator corrected (#2648): by its name on the cards, its values in words.
    const old = heritageValueText(field, change.old);
    if (old !== null) {
      changes.push(`${fieldLabel(field)}: "${old}" → "${heritageValueText(field, change.new)}"`);
      continue;
    }
    const dates = datesChangeWords(field, val as { kind?: unknown }, change);
    if (dates !== null) {
      changes.push(dates);
      continue;
    }
    // An institution's founding (#3174), in the words the Dates section reads, "none" where it was taken off,
    // and the standing's start that moved with it.
    if (field in FOUNDING_FIELDS) {
      changes.push(`${FOUNDING_FIELDS[field]}: "${datedValueWords(field, change.old)}" → "${datedValueWords(field, change.new)}"`);
      continue;
    }
    const { attributed } = change;
    changes.push(`${EDITED_WORDS[field] ?? field}: "${logValue(change.old, 40, attributed?.old)}" → "${logValue(change.new, 40, attributed?.new)}"`);
  }
  return changes.length > 0 ? changes.join('\n') : null;
}

/**
 * A verdict, in the two facts the label cannot carry.
 *
 * Which place — where the act was about one — and what the curator wrote about it. The
 * transition is not repeated: the chip beside this already names it, and `details`
 * carries both axes whether or not the act moved them, so printing them would say
 * `gone: false → false` beside a membership verdict.
 *
 * This is the note's **only** screen, which is what makes it worth a branch of its own:
 * the place keeps no note of its own, so the note goes with the answer it explained
 * rather than being reattributed, and the wording survives here or nowhere (#544). The card that asks for the note says as much on the field: "Kept
 * with your answer in this object's curation history."
 *
 * The place is a bare id because the log has no name to give: the audit row hangs off the
 * experience and names the part whose line the list withdrew in `details.placeId`, which
 * is what stops a serial site's seven components recording seven indistinguishable
 * verdicts. Printed as an id
 * and said to be one, rather than as a number a reader has to guess the meaning of. An
 * object's own verdict names none, and prints the note alone.
 */
function formatVerdict(d: Record<string, unknown>): string | null {
  const parts: string[] = [];
  const place = d.placeId;
  if (place !== undefined && place !== null) parts.push(`Place #${place}`);
  if (d.note) parts.push(`“${d.note}”`);
  return parts.length > 0 ? parts.join(' — ') : null;
}

/** A count the details carry, or zero — `details` is untyped JSON and an old row may lack it. */
function countOf(value: unknown): number {
  if (typeof value === 'number') return value;
  return Array.isArray(value) ? value.length : 0;
}

/** The field names an action applied, refused or left alone, as the changeset names them. */
function fieldNames(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((f): f is string => typeof f === 'string') : [];
}

/** The per-field records `accept-source` and `decline-source` write, each with its value. */
function fieldEntries(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is Record<string, unknown> =>
    !!entry && typeof entry === 'object' && typeof (entry as { field?: unknown }).field === 'string');
}

/**
 * The other subject line a taken or published line moved a subject off, as it
 * was written (`details.reconciled`, #2476): the card never asked about it, so
 * the history says why it changed: 'now "Mustafa Kemal Atatürk", without the
 * subjects listed under Depicts'.
 */
export function reconciledLines(d: Record<string, unknown>): Array<{ field: string; sentence: string }> {
  if (!Array.isArray(d.reconciled)) return [];
  return d.reconciled
    .filter((e): e is { field: string; written: unknown } => !!e && typeof e === 'object' && typeof (e as { field?: unknown }).field === 'string')
    .map(({ field, written }) => {
      const other = field === 'subjects.commemorates' ? 'subjects.depicts' : 'subjects.commemorates';
      const now = written === null ? 'names nobody' : `"${logValue(written, Number.POSITIVE_INFINITY)}"`;
      const line = fieldLabel(other);
      return { field, sentence: `now ${now}, without the subjects listed under ${line.charAt(0).toUpperCase()}${line.slice(1)}` };
    });
}

/**
 * What a publication released, in the numbers the queue's own sentence uses.
 *
 * The two work counts are the same works from two sides — the link says a work has been
 * passed *here*, the work says it has been passed at all — so this is one number for a
 * curator, not two, exactly as `publishOutcomeFor` renders it on the card that published.
 */
export function releasedContents(d: Record<string, unknown>): string[] {
  const lines: string[] = [];
  const released: string[] = [];
  const points = countOf(d.locations);
  const works = Math.max(countOf(d.treasureLinks), countOf(d.treasures));
  if (points > 0) released.push(plural(points, 'point'));
  if (works > 0) released.push(plural(works, 'work'));
  if (released.length > 0) lines.push(`${released.join(' and ')} now visible`);
  return lines;
}

/** What a run read in letting in a place gone at a dated end, unasked (ADR-0228): "Gone since 2007, as Wikidata dates it". */
export function datedEndLine(d: Record<string, unknown>): string | null {
  if (d.catalogue !== 'dated-end' || typeof d.endYear !== 'number') return null;
  return `Gone since ${dayWords({ year: d.endYear, month: null, day: null })}, as Wikidata dates it`;
}

/**
 * A publication, in what it wrote and what it made visible.
 *
 * Field names through `fieldLabel` for the reason the cards' are: the queue names them
 * the way the changeset does — `imageUrl`, `heritage.listing` — and that is
 * our word for a column, not a curator's for a thing. The skipped list is not decoration:
 * it is the difference between a publication that overwrote a curator's text and one that
 * left it standing, which the entry would otherwise be read as having done either way.
 */
function formatPublished(d: Record<string, unknown>): string | null {
  const lines: string[] = [];
  const datedEnd = datedEndLine(d);
  if (datedEnd) lines.push(datedEnd);
  const applied = fieldNames(d.fields);
  const kept = fieldNames(d.claimedFieldsSkipped);
  if (applied.length > 0) lines.push(`Applied: ${applied.map(fieldLabel).join(', ')}`);
  if (kept.length > 0) lines.push(`Kept as curated: ${kept.map(fieldLabel).join(', ')}`);
  lines.push(...reconciledLines(d).map(({ field, sentence }) => `${fieldLabel(field)}: ${sentence}`));
  lines.push(...releasedContents(d));
  // What the click did not reach, which is the difference between publishing a
  // proposal and publishing one row of six (#722). The audit row carries the
  // number for exactly this reader; without the line, the two publications read
  // the same on the screen a person reconstructs a decision from. Said as a
  // count here rather than as the card's "the rest is still waiting": the log's
  // vocabulary is the record's, and the record counts the fields the run held.
  if (typeof d.heldLeftOpen === 'number' && d.heldLeftOpen > 0) {
    lines.push(`Left waiting: ${d.heldLeftOpen}`);
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * A source value taken, per field, with what landed.
 *
 * Two kinds of acceptance, because the endpoint has two: five fields are written on the
 * spot and the rest are handed back for the next run to apply, which is a promise about
 * the future rather than a value in the row — so an entry that printed a value for them
 * would claim something that has not happened yet.
 *
 * The credit is a side effect on something the card never mentioned: accepting a picture
 * deletes the credit the curator's own edit wrote. A history that leaves it out is where a
 * curator goes looking when the line under the picture changed and nothing says why.
 */
function formatAcceptedSource(d: Record<string, unknown>): string | null {
  const lines = fieldEntries(d.fields).map(entry => (entry.appliesAtNextSync
    ? `${fieldLabel(entry.field as string)}: at the next sync`
    : `${fieldLabel(entry.field as string)}: "${heritageValueText(entry.field as string, entry.applied) ?? logValue(entry.applied)}"`));
  lines.push(...reconciledLines(d).map(({ field, sentence }) => `${fieldLabel(field)}: ${sentence}`));
  if (d.releasedCredit) lines.push('Picture credit dropped with it');
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * A source value refused, per field, with the value that was refused.
 *
 * The stored value already wins every time — `curated_fields` decides that — so what this
 * records is that somebody stood by it, and against what. Without the proposal the entry
 * says only that a field was discussed.
 */
function formatDeclinedSource(d: Record<string, unknown>): string | null {
  const lines = fieldEntries(d.fields).map(entry =>
    `${fieldLabel(entry.field as string)}: source proposed "${heritageValueText(entry.field as string, entry.declined) ?? logValue(entry.declined)}"`);
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * What a curator refused of a gated run's proposal, and what it left standing (#722).
 *
 * The value goes in, as it does for the refusal one card over: the decision row is the
 * standing answer and is overwritten by the next one, so this is where "what did we
 * refuse in August" survives. A part's fields are named with the part, because
 * "attribution" on a museum of two hundred works names nothing.
 *
 * What is still open is said, since it is the difference between "that was the last of
 * it" and "the card is still standing" — and nothing else in the history records it.
 */
function formatDeclinedHeld(d: Record<string, unknown>): string | null {
  const lines = fieldEntries(d.fields).map(entry =>
    `${fieldLabel(entry.field as string)}: run proposed "${heritageValueText(entry.field as string, entry.declined) ?? logValue(entry.declined)}"`);
  for (const part of Array.isArray(d.parts) ? d.parts : []) {
    const named = part as { name?: unknown; field?: unknown; declined?: unknown };
    if (named.field === undefined) continue;
    lines.push(`${String(named.name ?? 'a part')} — ${fieldLabel(String(named.field))}: `
      + `run proposed "${logValue(named.declined)}"`);
  }
  if (typeof d.heldLeftOpen === 'number' && d.heldLeftOpen > 0) {
    lines.push(`${d.heldLeftOpen} still waiting on this card`);
  }
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * A verdict on a rule's refusal: what the rule objected to, and what the curator made of it.
 *
 * The reason is the whole point of the card this answers, and it stays the point
 * afterwards — a run of near-identical objections in a kind's history is how a bad
 * rule is found. It reads correctly under either chip: the rule said this, and it was
 * either upheld or overruled.
 *
 * An override is also a publication (ADR-0025 § 4.5) — the object becomes visible in the
 * same transaction — and that is not something to leave a reader to infer from a kind
 * of act. It is said, with the contents it released beside it.
 */
function formatAdmission(d: Record<string, unknown>): string | null {
  const lines: string[] = [];
  // The rule's code in words (#2650); an act logged before the codes holds its sentence.
  const why = recordedWhy(d.why);
  if (why) lines.push(`The rule said: ${admissionLine(why).text}`);
  else if (d.reason) lines.push(`The rule said: ${d.reason}`);
  if (d.note) lines.push(`“${d.note}”`);
  // A script's words about how the answer came about (the unread batch's pins,
  // read as a list, ADR-0096): the system's, so never in the curator's quotes (#2195).
  if (typeof d.systemNote === 'string' && d.systemNote !== '') lines.push(`Recorded by the system: ${d.systemNote}`);
  // Whether later runs keep the answer (#1368): a card's answer chooses, a
  // batch's never pins (ADR-0067). An answer logged before the choice says nothing.
  if (d.pinned === true) lines.push('Remembered on later runs');
  if (d.pinned === false) lines.push('For now: the next run applies the rule again');
  if (d.published) lines.push('Published');
  lines.push(...releasedContents(d));
  return lines.length > 0 ? lines.join('\n') : null;
}

/** The verdicts on a refusal, a person's own two refusals, and the way back from one of them: one formatter door, four shapes. */
const KEEP_OUT_ACTIONS = new Set([
  ...ADMISSION_ACTIONS, 'arrival_refused', 'contents_refused', 'contents_unrefused',
]);

function formatKeepOut(action: string, d: Record<string, unknown>): string | null {
  if (action === 'contents_refused') return formatContentsRefused(d);
  // The same counts read the other way (#859). One formatter rather than two,
  // because the take-back records the shape the refusal records — with the ids
  // always named, which the refusal does only when its caller named them.
  if (action === 'contents_unrefused') return formatContentsRefused(d, 'asked about again');
  if (action === 'arrival_refused') return formatArrivalRefused(d);
  return formatAdmission(d);
}

/**
 * A curator's no to an arrival: the note, and where the place went instead
 * when the no was an answer that it belongs in another kind (#2213).
 */
function formatArrivalRefused(d: Record<string, unknown>): string | null {
  const moved = d.movedTo as { kind?: unknown } | undefined;
  return [
    moved && typeof moved.kind === 'string' ? `It belongs in ${moved.kind} instead` : null,
    d.note ? `“${d.note}”` : null,
  ].filter(Boolean).join(' — ') || null;
}

/** What a no to unread contents reached: the counts the writer recorded, and the note. */
function formatContentsRefused(
  d: Record<string, unknown>, verb = 'turned down',
): string | null {
  const lines: string[] = [];
  const points = typeof d.locations === 'number' ? d.locations : 0;
  const works = typeof d.treasureLinks === 'number' ? d.treasureLinks : 0;
  if (points > 0) lines.push(`${plural(points, 'unread point')} ${verb}`);
  if (works > 0) lines.push(`${plural(works, 'unread work')} ${verb}`);
  if (d.note) lines.push(`“${d.note}”`);
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * A correction to one part of an object, as against a verdict about its standing.
 *
 * A correction has values to show, and `details` carries only the keys the edit actually
 * changed — which is what lets the shared formatter run over it without inventing a
 * coordinate move out of a rename, or an attribution out of one.
 *
 * The part is a bare id said to be one, for the reason `formatVerdict` gives: the audit
 * row hangs off the experience and names the part in `details`, which is what stops a
 * serial site's seven components recording seven indistinguishable rows. One function for
 * a place and a work because the two differ in the key and the noun and in nothing else.
 */
function formatPartEdit(
  d: Record<string, unknown>, idKey: string, noun: string,
): string | null {
  const id = d[idKey];
  return [
    id === undefined || id === null ? null : `${noun} #${id}`,
    formatEditedChanges(d),
  ].filter(Boolean).join(' — ') || null;
}

/**
 * The acts about the place as a whole across sources — a merge, its undo, a
 * choice between two sources' views — and the one about its components' items.
 */
const PLACE_ACT_DETAILS: Record<string, (d: Record<string, unknown>, entry: CurationLogEntry) => string | null> = {
  merged: d => formatMerge('merged', d),
  merge_undone: d => formatMerge('merge_undone', d),
  separated: d => formatSeparation(d),
  views_chosen: d => formatViewsChosen(d),
  component_items_answered: d => formatComponentItemsAnswered(d),
  component_item_taken_back: d => formatComponentItemTakenBack(d),
  merge_proposal_answered: d => formatMergeProposalAnswered(d),
  merge_proposal_taken_back: d => formatMergeProposalTakenBack(d),
  visit_question_answered: d => formatVisitQuestionAnswered(d),
  held_period_answered: d => formatHeldPeriodAnswered(d),
  time_proposal_answered: d => formatTimeProposalAnswered(d),
  series_question_answered: d => formatSeriesAnswered(d),
  series_question_taken_back: d => formatSeriesTakenBack(d),
  border_answered: d => formatBorderAnswered(d),
  closure_changed: d => formatClosureChanged(d),
  season_changed: d => formatSeasonChanged(d),
  past_position_changed: d => formatPastPositionChanged(d),
  ruin_changed: d => formatConditionChanged('Ruin', d),
  worship_changed: d => formatConditionChanged('Span not in worship', d),
  portrait_changed: d => formatPortraitChanged(d),
  work_placed: d => (typeof d.name === 'string' ? `${d.name} is shown here` : null),
  work_taken_off: d => (typeof d.name === 'string' ? `${d.name} is no longer said to be shown here` : null),
  kept_out: d => formatKeptOut(d),
  kind_added: (d, entry) => formatKindAdded(d, entry.kind_id ?? null),
  find_site_answered: d => formatFindSiteAnswered(d),
  crowding_answered: d => formatCrowdingAnswered(d),
  identifier_settled: d => formatIdentifierSettled(d),
  part_added: d => formatPartWord(d),
  part_taken_out: d => formatPartWord(d),
  part_put_back: d => formatPartWord(d),
  part_replaced: d => formatLineMoved(d),
  outline_replaced: d => formatOutline(d),
  outline_removed: d => formatOutline(d),
  outline_handed_back: d => formatOutline(d),
  successor_stated: d => formatSuccessor(d, 'stands'),
  successor_removed: d => formatSuccessor(d, d.proposed === true ? 'does not stand' : 'is no longer said to stand'),
};

/**
 * A curator's word on a place in a whole (#2118), the same line on both
 * places' histories: which place, in which whole, what it did to the whole and
 * the curator's own words.
 */
function formatPartWord(d: Record<string, unknown>): string | null {
  if (typeof d.partName !== 'string' || typeof d.wholeName !== 'string') return null;
  const parts = [`${placeInSentence(d.partName, 'start')} in ${placeInSentence(d.wholeName)}`];
  if (d.keptOut === true) parts.push('kept out while a source still names it');
  if (d.becameWhole === true) parts.push(`${placeInSentence(d.wholeName, 'start')} became a place made of parts`);
  if (typeof d.note === 'string' && d.note.trim()) parts.push(`"${d.note.trim()}"`);
  return parts.join(' · ');
}

/** "Spire of Dublin stands where Nelson's Pillar stood", the same line on both places' histories (#3022). */
function formatSuccessor(d: Record<string, unknown>, stands: string): string | null {
  if (typeof d.goneName !== 'string' || typeof d.successorName !== 'string') return null;
  return `${placeInSentence(d.successorName, 'start')} ${stands} where ${placeInSentence(d.goneName)} stood`;
}

/** The objects an outline was read from, as an act kept them: "Ruins of Al-Hirah Kingdom, way/1155256213", or none. An act from before #3883 kept no names. */
function outlineObjects(value: unknown, called: unknown): string {
  if (!Array.isArray(value) || value.length === 0) return 'none';
  const named = value.slice(0, 3).map((object, at) => [Array.isArray(called) && called[at], object].filter(Boolean).join(', '));
  return named.join('; ') + (value.length > 3 ? ` and ${value.length - 3} more` : '');
}

/**
 * A curator's word on a place's outline (ADR-0354): "way/1155256213 → Al-Hirah, relation/94710001",
 * "way/1155256213 → none", and of a site's part the part first. An outline from Commons names its licence.
 */
function formatOutline(d: Record<string, unknown>): string {
  const named = typeof d.object === 'string'
    ? [d.name, d.object, d.licence].filter(word => typeof word === 'string' && word !== '').join(', ')
    : outlineObjects(d.shows, d.showsCalled);
  const of = typeof d.placeName === 'string' ? `${placeInSentence(d.placeName, 'start')}: ` : '';
  return `${of}${outlineObjects(d.was, d.wasCalled)} → ${named}`;
}

/** "Rotunda (456-011) in Paleochristian … · from Arch of Galerius and Rotunda to Rotunda". */
function formatLineMoved(d: Record<string, unknown>): string | null {
  if (typeof d.fromName !== 'string' || typeof d.toName !== 'string' || typeof d.wholeName !== 'string') return null;
  const line = typeof d.lineName === 'string' && d.lineName ? `${d.lineName} (${d.reference})` : String(d.reference);
  const parts = [`${line} in ${placeInSentence(d.wholeName)}`, `from ${placeInSentence(d.fromName)} to ${placeInSentence(d.toName)}`];
  if (d.keptOut === true) parts.push(`${placeInSentence(d.fromName, 'start')} kept out while a source still names it`);
  if (typeof d.note === 'string' && d.note.trim()) parts.push(`"${d.note.trim()}"`);
  return parts.join(' · ');
}

export function formatLogDetails(entry: CurationLogEntry): string | null {
  if (!entry.details) return null;
  const d = entry.details as Record<string, unknown>;

  if (entry.action === 'edited') return formatEditedChanges(d);
  if (entry.action === 'created' && d.name) return `Name: ${d.name}`;
  if (POINT_VERDICTS.has(entry.action) || OBJECT_VERDICT_ACTIONS.has(entry.action)) {
    return formatVerdict(d);
  }
  if (entry.action === 'location_edited') return formatPartEdit(d, 'placeId', 'Place');
  if (entry.action === 'work_edited') return formatPartEdit(d, 'treasureId', 'Work');
  if (entry.action === 'published') return formatPublished(d);
  if (entry.action === 'accepted_source') return formatAcceptedSource(d);
  if (entry.action === 'declined_source') return formatDeclinedSource(d);
  if (entry.action === 'declined_held') return formatDeclinedHeld(d);
  if (KEEP_OUT_ACTIONS.has(entry.action)) return formatKeepOut(entry.action, d);
  const ofPlaces = PLACE_ACT_DETAILS[entry.action];
  if (ofPlaces) return ofPlaces(d, entry);
  // `unrejected`, `added_to_region` and `removed_from_region` never reach this line:
  // their writers insert no `details` at all, and the region their act was about is
  // already rendered beside the curator's name from the entry's own `region_name`.
  return null;
}

const VIEW_FIELD_LABEL: Record<string, string> = {
  name: 'Name', subtitle: 'Subtitle', imageUrl: 'Picture', location: 'Where it is',
};

/**
 * A curator's choice between two sources' views of a place (#1246), a line per
 * field: "Name: Monastery of Saint John of Rila, from Places of worship", or
 * "Picture: kept what readers saw".
 */
function formatViewsChosen(d: Record<string, unknown>): string | null {
  const choices = Array.isArray(d.choices) ? d.choices as Record<string, unknown>[] : [];
  const lines = choices.map(choice => {
    const label = VIEW_FIELD_LABEL[String(choice.field)] ?? String(choice.field);
    if (choice.membershipId == null || choice.changed === false) return `${label}: kept what readers saw`;
    const value = typeof choice.value === 'string' ? `${choice.value}, ` : '';
    return `${label}: ${value}from ${String(choice.kind)}`;
  });
  return lines.length > 0 ? lines.join('\n') : null;
}

/** One candidate a component-items answer names: the component, then the item by its label and id. */
function candidateLine(entry: Record<string, unknown>, verb: string): string {
  let point: string | null = null;
  if (typeof entry.point === 'string' && entry.point !== '') point = entry.point;
  else if (typeof entry.recordId === 'number') point = `Component #${entry.recordId}`;
  const label = typeof entry.label === 'string' && entry.label !== '' ? `${entry.label} (${entry.item})` : String(entry.item);
  return point === null ? `${label} ${verb}` : `${point}: ${label} ${verb}`;
}

/**
 * A curator's answer to the candidate Wikidata items of a site's components
 * (#1272), a line per candidate: "Bologa: Castra of Bologa (Q12345) confirmed",
 * "Buciumi: Buciumi (Q67890) not it"; with how sure Jev was, where the
 * catalogue took an item off a component on its reading (ADR-0301).
 */
function formatComponentItemsAnswered(d: Record<string, unknown>): string | null {
  const accepted = Array.isArray(d.accepted) ? d.accepted as Record<string, unknown>[] : [];
  const refused = Array.isArray(d.refused) ? d.refused as Record<string, unknown>[] : [];
  const lines = [
    ...accepted.map(entry => candidateLine(entry, 'confirmed')),
    ...refused.map(entry => candidateLine(
      entry, typeof entry.confidence === 'number' ? `not it, Jev sure at ${entry.confidence.toFixed(2)}` : 'not it',
    )),
  ];
  return lines.length > 0 ? lines.join('\n') : null;
}

/**
 * A confirmed item taken back off a component (#1317): "Bologa: Castra of
 * Bologa (Q12345) taken back; picture and description came off with it", or,
 * where another site's curator chose the part's item (#1944), "…; picture now
 * from the item another site's curator chose". The catalogue's refusal taken
 * back (#3139): "Pöchlarn: Burgerturm (Q38119485) no longer refused; asked
 * again".
 */
function formatComponentItemTakenBack(d: Record<string, unknown>): string | null {
  if (typeof d.item !== 'string') return null;
  if (d.refusal === true) return `${candidateLine(d, 'no longer refused')}; asked again`;
  const words = (value: unknown) => (Array.isArray(value) ? value.filter((f): f is string => typeof f === 'string') : [])
    .map(f => CLEARED_WORDS[f] ?? f).join(' and ');
  const cleared = words(d.cleared);
  const followed = words(d.followed);
  const after = [
    cleared === '' ? '' : `${cleared} came off with it`,
    followed === '' ? '' : `${followed} now from the item another site's curator chose`,
  ].filter(Boolean);
  return [candidateLine(d, 'taken back'), ...after].join('; ');
}

/** What a take-back can clear beside the item, in the history's words. */
const CLEARED_WORDS: Record<string, string> = {
  image_url: 'the picture', description: 'the description', 'metadata.wikipediaUrl': 'the Wikipedia article',
  'metadata.website': 'the official website',
};

/**
 * The word a history row of the World Heritage list's answer carries: to the
 * series question (ADR-0260), and *two places* to two of a site's components
 * a near pair joins (ADR-0272).
 */
const WORLD_HERITAGE_LIST = 'world-heritage-list';

/**
 * The word a history row of the catalogue's answer on a reading Jev was sure of
 * carries: to a component's candidates (ADR-0264, ADR-0271), and *two places*
 * to a near pair (ADR-0291).
 */
const ON_JEVS_READING = 'reading';

/**
 * A near place with a name alike answered (#1249): "Dzordzor Chapel and The
 * main chapel (Dzordzor) (#41532): one place", "Durham Cathedral (#13341): two
 * places", "…: part of this place" or "…: this place is part of it". The
 * catalogue's answer adds what it rests on: Wikidata's statement, or the World
 * Heritage list's two components.
 */
function formatMergeProposalAnswered(d: Record<string, unknown>): string | null {
  const answer = pairAnswerLine(d);
  if (answer === null) return null;
  const basis = catalogueBasisLine(d);
  return basis === null ? answer : `${answer}\n${basis}`;
}

/** What the catalogue's answer to a pair rests on: Wikidata's statement, or the World Heritage list's two lines. */
function catalogueBasisLine(d: Record<string, unknown>): string | null {
  if (d.catalogue === 'wikidata') return wikidataStatementLine(d);
  if (d.catalogue === WORLD_HERITAGE_LIST) return componentsBasisLine(d.basis);
  return null;
}

/**
 * What the World Heritage list's *two places* rests on (ADR-0272), this
 * place's reference first: "The World Heritage list: two components of Rock
 * Art of the Mediterranean Basin, 874-190 and 874-197".
 */
function componentsBasisLine(value: unknown): string | null {
  const basis = value as { siteName?: unknown; ref?: unknown; otherRef?: unknown } | null | undefined;
  if (typeof basis?.siteName !== 'string' || typeof basis.ref !== 'string' || typeof basis.otherRef !== 'string') return null;
  return `The World Heritage list: two components of ${basis.siteName}, ${basis.ref} and ${basis.otherRef}`;
}

/** The pair and what it was answered, in the history's words. */
function pairAnswerLine(d: Record<string, unknown>): string | null {
  if (typeof d.answer !== 'string') return null;
  const other = mergedPlace(d.otherName, d.otherId, 'start');
  if (d.foundBy === 'shared_item') return sharedItemAnswerLine(d, other);
  // Asked as a group (#2829), the pair's two places are named: the merge may have kept a third place's id.
  if (d.answer === 'one') {
    return typeof d.placeName === 'string' ? `${placeInSentence(d.placeName, 'start')} and ${mergedPlace(d.otherName, d.otherId)}: one place` : `${other}: one place with this one`;
  }
  // A curator's no to one place lying within the other (#2125), on either place's history.
  if (d.answer === 'two' && d.foundBy === 'within') {
    return d.outerId === d.otherId ? `${other}: this place is not within it` : `${other}: not within this place`;
  }
  if (d.answer === 'two') return `${other}: two places`;
  return d.partId === d.otherId ? `${other}: part of this place` : `${other}: this place is part of it`;
}

/**
 * A pair one Wikidata item proposed (#2126), on the kind's place's history:
 * "Khajuraho Group of Monuments (#170): the same group, this place folded
 * into it". Its merges are undone from their own rows.
 */
function sharedItemAnswerLine(d: Record<string, unknown>, other: string): string {
  if (d.answer === 'one') return `${other}: the same group, this place folded into it`;
  if (d.answer === 'one_with_part') return `${other}: the same place as its part ${mergedPlace(d.withPartName, d.withPartId)}`;
  if (d.answer === 'part_of') return `${other}: this place is part of it`;
  return `${other}: unrelated`;
}

/** The two properties a *part of* is read from (ADR-0150), named in words beside their ids. */
const PART_PROPERTIES: Record<string, string> = { P361: 'part of', P527: 'has part' };

/**
 * The Wikidata statement the pass answered a pair from (#1991), each item
 * named by the place it is the item of: "Wikidata: its item Q55739617 states
 * “part of” (P361) this place's item Q2350404". P361 is stated by the part's
 * item, P527 by the whole's.
 */
function wikidataStatementLine(d: Record<string, unknown>): string | null {
  const statement = d.statement as { property?: unknown; subject?: unknown; value?: unknown } | null | undefined;
  const property = typeof statement?.property === 'string' ? PART_PROPERTIES[statement.property] : undefined;
  if (!property || typeof statement?.subject !== 'string' || typeof statement.value !== 'string') return null;
  const otherIsPart = d.partId === d.otherId;
  const subjectIsOther = statement.property === 'P361' ? otherIsPart : !otherIsPart;
  const [subject, value] = subjectIsOther ? ['its item', "this place's item"] : ["this place's item", 'its item'];
  return `Wikidata: ${subject} ${statement.subject} states “${property}” (${statement.property}) ${value} ${statement.value}`;
}

/** Whose answer a take-back names, beside a curator's: Wikidata's, the World Heritage list's, or the catalogue's on Jev's reading (ADR-0291). */
const TAKEN_BACK_FROM: Record<string, string> = {
  wikidata: ' from Wikidata', [WORLD_HERITAGE_LIST]: ' from the World Heritage list', [ON_JEVS_READING]: " from Jev's reading",
};

/**
 * A pair's answer taken back (#1991): "Sassi di Matera (#202): part of this
 * place — taken back from Wikidata, asked again", "…: two places — taken back
 * from the World Heritage list, asked again" (ADR-0272).
 */
function formatMergeProposalTakenBack(d: Record<string, unknown>): string | null {
  const answer = pairAnswerLine(d);
  if (answer === null) return null;
  // A no to lying within, taken back, asks nothing: the place lies within the other again (#2125).
  if (d.foundBy === 'within') return `${answer} — taken back`;
  const from = typeof d.catalogue === 'string' ? TAKEN_BACK_FROM[d.catalogue] ?? '' : '';
  return `${answer} — taken back${from}, asked again`;
}

/** The names a series act lists, in its order: a group's members, or the parts its take-back withdrew. */
function namesIn(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((place: { name?: unknown } | null) => (typeof place?.name === 'string' ? [place.name] : []));
}

/**
 * What the World Heritage list's answer rests on (ADR-0260): "The World
 * Heritage list: 19 of the 20 places Wikidata names as its parts are
 * components of Mozu-Furuichi Kofun Group".
 */
function listBasisLine(value: unknown): string | null {
  const basis = value as { components?: unknown; offered?: unknown; siteName?: unknown } | null | undefined;
  if (typeof basis?.components !== 'number' || typeof basis.offered !== 'number' || typeof basis.siteName !== 'string') return null;
  const are = basis.components === 1 ? 'is a component' : 'are components';
  return `The World Heritage list: ${basis.components} of the ${basis.offered} places Wikidata names as its parts ${are} of ${basis.siteName}`;
}

/**
 * "A group of places: Catacombs of Domitilla, Catacombs of Priscilla"; "A group of places, no part yet"; "One place";
 * "The same place as Mortuary Temple of Ramesses III". The World Heritage list's answer adds what it rests on
 * (`listBasisLine`).
 */
function formatSeriesAnswered(d: Record<string, unknown>): string | null {
  if (d.answer === 'not_series') return 'One place';
  if (d.answer === 'same_place') {
    const [same] = namesIn([d.sameAs]);
    return same ? `The same place as ${placeInSentence(same)}` : 'The same place as another place';
  }
  if (d.answer !== 'series') return null;
  const members = namesIn(d.members);
  const answer = members.length > 0 ? `A group of places: ${members.map(name => placeInSentence(name)).join(', ')}` : 'A group of places, no part yet';
  const basis = d.catalogue === WORLD_HERITAGE_LIST ? listBasisLine(d.basis) : null;
  return basis === null ? answer : `${answer}\n${basis}`;
}

/**
 * "In Borski, where its point is"; "The point was off: moved to 44.6250°N,
 * 22.6667°E"; "The border is drawn off: it is in West Azarbaijan, not
 * Nakhchivan" (#2999).
 */
function formatBorderAnswered(d: Record<string, unknown>): string | null {
  const region = typeof d.regionName === 'string' ? d.regionName : null;
  if (d.answer === 'stands') return region ? `In ${region}, where its point is` : 'Where its point is';
  if (d.answer === 'line') {
    const side = typeof d.sideRegionName === 'string' ? d.sideRegionName : null;
    if (!side) return 'The border is drawn off';
    return region ? `The border is drawn off: it is in ${side}, not ${region}` : `The border is drawn off: it is in ${side}`;
  }
  if (d.answer !== 'moved') return null;
  const to = (d.location as { new?: { lat?: unknown; lon?: unknown } } | undefined)?.new;
  return to && typeof to.lat === 'number' && typeof to.lon === 'number'
    ? `The point was off: moved to ${formatCoordinates(to.lat, to.lon)}`
    : 'The point was off: moved';
}

const SERIES_ANSWER_WORDS: Record<string, string> = { series: 'A group of places', not_series: 'One place' };

/**
 * "A group of places, taken back: 4 parts left it, asked again"; "One place, taken back: asked
 * again"; "One place, taken back" where a part or a pinned shape left standing answers it; "A group of
 * places from the World Heritage list, taken back: 182 parts left it, asked again".
 */
function formatSeriesTakenBack(d: Record<string, unknown>): string | null {
  const words = SERIES_ANSWER_WORDS[String(d.answer)];
  if (words === undefined) return null;
  const answer = d.catalogue === WORLD_HERITAGE_LIST ? `${words} from the World Heritage list` : words;
  const left = namesIn(d.withdrawn).length;
  const noun = left === 1 ? 'part' : 'parts';
  const said = [left === 0 ? null : `${left} ${noun} left it`, d.askedAgain === true ? 'asked again' : null]
    .filter((part): part is string => part !== null);
  return said.length === 0 ? `${answer}, taken back` : `${answer}, taken back: ${said.join(', ')}`;
}

/** What each word a curator may say of an identifier reads as in the history (#1896). */
const IDENTIFIER_PHRASES: Record<string, string> = {
  identifies: 'names this place',
  refers: 'only refers to this place',
  removed: 'is not this place’s',
  derived: 'is left to the sources again',
};

/**
 * A part's item named on its own card (#1944), which the word carries with
 * its record (`part`): the item it is now and the one it replaced, taken off,
 * or handed back to the run.
 */
function formatPartItem(d: Record<string, unknown>, part: Record<string, unknown>): string | null {
  const value = typeof d.value === 'string' ? d.value : null;
  const replaced = typeof part.replaced === 'string' ? part.replaced : null;
  if (d.verdict === 'identifies' && value) {
    if (replaced === value) return `This part is ${value}, kept as a curator’s choice`;
    return replaced ? `This part is ${value}, not ${replaced}` : `This part is ${value}`;
  }
  if (d.verdict === 'removed') return value ? `${value} taken off this part` : 'This part has no item, kept as a curator’s choice';
  if (d.verdict === 'derived') return value ? `${value} left to the run again` : 'This part’s item left to the run again';
  return null;
}

function formatIdentifierSettled(d: Record<string, unknown>): string | null {
  if (typeof d.part === 'object' && d.part !== null) return formatPartItem(d, d.part as Record<string, unknown>);
  const word = typeof d.verdict === 'string' ? IDENTIFIER_PHRASES[d.verdict] : undefined;
  if (!word || typeof d.value !== 'string') return null;
  return [
    `${d.value} ${word}`,
    typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null,
  ].filter(Boolean).join(' — ');
}

/** An answer to a run's question about a place with nothing to see (#1770): which kind, and what was done. */
const VISIT_ANSWER_WORDS: Record<string, (kind: string) => string> = {
  refused: (kind) => `Refused from ${kind}: nothing to see`,
  kept: (kind) => `Kept in ${kind}`,
  // A place read as gone (#3085): its end is the marked_lost entry beside this one.
  gone: () => 'Answered that it is gone',
  stands: () => 'Answered that it is still there',
};

function formatVisitQuestionAnswered(d: Record<string, unknown>): string | null {
  const words = typeof d.answer === 'string' ? VISIT_ANSWER_WORDS[d.answer] : undefined;
  if (!words) return null;
  const kind = typeof d.kind === 'string' ? d.kind : 'its kind';
  return [
    words(kind),
    typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null,
  ].filter(Boolean).join(' — ');
}


/** "Took the source's dates" or "Kept the dates readers see", for a held list of a place's periods (#2649). */
/**
 * A curator's answer to a source's held dates; a no that also says the place
 * stood in ruins (#3135) names the ruin, and says where it was not written
 * because the place's own dates did not take it.
 */
function formatHeldPeriodAnswered(d: Record<string, unknown>): string | null {
  if (d.answer !== 'yes' && d.answer !== 'no') return null;
  const whose = d.ofMembership === true ? 'its kind' : 'the place';
  return [
    d.answer === 'yes' ? `Took the source's dates for ${whose}` : `Kept the dates readers see for ${whose}`,
    heldRuinWords(d),
    typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null,
  ].filter(Boolean).join(' — ');
}

/** The ruin a held answer wrote: over the source's gap, or since its end; or why it was not written. */
function heldRuinWords(d: Record<string, unknown>): string | null {
  let ruin: string;
  if (d.inRuinsSince === true) ruin = 'in ruins since the source\'s end';
  else if (d.ruinStood === true) ruin = 'its ruin stood in the source\'s gap';
  else return null;
  return d.ruinWritten === false ? `${ruin}, not written: it does not fit the place's dates` : ruin;
}
function formatKeptOut(d: Record<string, unknown>): string | null {
  const kind = typeof d.kind === 'string' ? d.kind : 'its kind';
  return [`Out of ${kind}`, typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null]
    .filter(Boolean).join(' — ');
}

/** "Dendera zodiac comes from here", or "… does not come from here": the find and the answer (#2242). */
function formatFindSiteAnswered(d: Record<string, unknown>): string | null {
  const find = typeof d.find === 'string' ? d.find : 'A find';
  if (d.answer === 'confirmed') return `${find} comes from here`;
  if (d.answer === 'refused') return d.wasConfirmed === true ? `${find} unlinked from here` : `${find} does not come from here`;
  return null;
}

function formatKindAdded(d: Record<string, unknown>, kindId: number | null): string | null {
  const kind = typeof d.kind === 'string' ? d.kind : 'a kind';
  const type = typeof d.type === 'string' && kindId !== null
    ? typeLabelFor(kindId, d.type).toLowerCase() : null;
  // An arrival answered with this kind instead (#2213): where it came from, and what was asked of it
  // there. A stay is the curator's request, not its outcome: the arrival's publish follows the
  // commit and can be refused, and its own entry says whether it was published.
  const from = d.fromArrival as { kind?: unknown; stays?: unknown } | undefined;
  let arrived: string | null = null;
  if (from && typeof from.kind === 'string') {
    arrived = `from its arrival in ${from.kind}, ${from.stays === true ? 'asked to be published there too' : 'kept out there'}`;
  }
  return [
    [`Into ${kind}`, type].filter(Boolean).join(' · '),
    arrived,
    typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null,
  ].filter(Boolean).join(' — ');
}

/** Where a curator put a place in a crowded city, beside where the rule put it (#2282). */
function formatCrowdingAnswered(d: Record<string, unknown>): string | null {
  const kind = typeof d.kind === 'string' ? d.kind : 'its kind';
  const pins: Record<string, string> = { list: `Kept in ${kind}'s list`, shadow: `Kept in ${kind}'s shadow` };
  const cleared = d.answer === 'refuse' ? `Kept out of ${kind}, its crowding pin cleared` : `Handed back to ${kind}'s rule`;
  const pin = typeof d.pin === 'string' && d.pin in pins ? pins[d.pin] : cleared;
  const ruled = d.ruleCrowded ? 'in the shadow' : 'in the list';
  const rule = typeof d.ruleCrowded === 'boolean' ? `the rule had it ${ruled}` : null;
  return [pin, rule, typeof d.note === 'string' && d.note !== '' ? `“${d.note}”` : null]
    .filter(Boolean).join(' — ');
}

/** A place a merge row names in its sentence: by the name it had at the act, and its id, which tells two of one name apart. */
function mergedPlace(name: unknown, id: unknown, at?: 'start'): string {
  return typeof name === 'string' && name !== '' ? `${placeInSentence(name, at)} (#${id})` : `Place #${id}`;
}

/**
 * A merge and its undo (ADR-0086): which place went into which, and the kinds
 * that moved with it — the Pantheon as an archaeological site folded into the
 * Pantheon as a place of worship reads "Pantheon (#14749) merged into Pantheon
 * (#13198), bringing Archaeology".
 */
function formatMerge(action: 'merged' | 'merge_undone', d: Record<string, unknown>): string {
  const folded = mergedPlace(d.foldedName, d.foldedId, 'start');
  const kinds = Array.isArray(d.kinds) && d.kinds.length > 0 ? d.kinds.join(', ') : null;
  if (action === 'merge_undone') return [`${folded} is its own place again`, kinds && `with ${kinds}`].filter(Boolean).join(', ');
  const into = `${folded} merged into ${mergedPlace(d.survivorName, d.survivorId)}`;
  return [into, kinds && `bringing ${kinds}`].filter(Boolean).join(', ');
}

/**
 * A separation (ADR-0144): which kind left which place for a place of its own —
 * "Places of worship separated from Ajanta Caves (#158) into Ajanta Caves
 * (#30411)".
 */
function formatSeparation(d: Record<string, unknown>): string {
  const kind = typeof d.kind === 'string' ? d.kind : 'A kind';
  return `${kind} separated from ${mergedPlace(d.originalName, d.originalId)} into ${mergedPlace(d.separatedName, d.separatedId)}`;
}

/**
 * The merge a history row can still undo: a `merged` row of the place that
 * stayed, with no `merge_undone` row for the same merge after it. Whether the
 * undo may run now — merges into one place are undone last first — is the
 * server's answer, given when it is asked. So is one case the history cannot
 * see: an undo is logged in the region its curator's authority came from, so a
 * curator scoped to another region is not shown it and is offered the undo
 * again, which the server answers as already done.
 */
export function undoableMerge(
  entry: { action: string; details?: unknown },
  log: readonly { action: string; details?: unknown }[],
  placeId: number,
): number | null {
  const details = entry.details as { mergeId?: unknown; survivorId?: unknown } | null | undefined;
  if (entry.action !== 'merged' || typeof details?.mergeId !== 'number' || details.survivorId !== placeId) return null;
  const mergeId = details.mergeId;
  const undone = log.some(other => other.action === 'merge_undone'
    && (other.details as { mergeId?: unknown } | null | undefined)?.mergeId === mergeId);
  return undone ? null : mergeId;
}

/**
 * The separation a `separated` row offers to undo (ADR-0144 decision 5): the
 * row on the original place, while no later merge names the separation as
 * what it put back together — the undo is a merge of the two, recorded as
 * `merged` with the separation's id.
 */
export function undoableSeparation(
  entry: { action: string; details?: unknown },
  log: readonly { action: string; details?: unknown }[],
  placeId: number,
): number | null {
  const details = entry.details as { separationId?: unknown; originalId?: unknown } | null | undefined;
  if (entry.action !== 'separated' || typeof details?.separationId !== 'number' || details.originalId !== placeId) return null;
  const separationId = details.separationId;
  const undone = log.some(other => other.action === 'merged'
    && (other.details as { separationId?: unknown } | null | undefined)?.separationId === separationId);
  return undone ? null : separationId;
}

/** One component candidate's answer a history row can still take back: a confirmed item (#1317), or the catalogue's refusal (#3139). */
export interface TakeableItem {
  /** The component's record the item was confirmed on (#2652). */
  recordId: number;
  item: string;
  point: string | null;
  label: string | null;
  /** The catalogue's refusal of the candidate on Jev's reading (ADR-0271), rather than a confirmed item. */
  refusal: boolean;
}

/** The candidates a row's list names, keyed on the component's record; a candidate of a row written before that names a point and is left out. */
function keyedCandidates(list: unknown): { recordId: number; item: string; point?: unknown; label?: unknown }[] {
  return (Array.isArray(list) ? list : [])
    .filter((c): c is { recordId: number; item: string; point?: unknown; label?: unknown } =>
      typeof c === 'object' && c !== null && typeof (c as { recordId?: unknown }).recordId === 'number'
      && typeof (c as { item?: unknown }).item === 'string');
}

/**
 * The answers a `component_items_answered` row can still take back: each
 * candidate it confirmed, and each the catalogue refused on Jev's reading
 * (ADR-0271) — a curator's refusal stays — with no later
 * `component_item_taken_back` row for the same component's record and item,
 * later by the log's id, since two rows can carry one timestamp. Whether the
 * take-back may run now — the record still holding that item as a curator's
 * choice, the candidate still refused — is the server's answer, as it is for
 * a merge's undo. A row written before the items were keyed on the record
 * names a point and is not offered.
 */
export function takeableItems(
  entry: { id: number; action: string; details?: unknown },
  log: readonly { id: number; action: string; details?: unknown }[],
): TakeableItem[] {
  if (entry.action !== 'component_items_answered') return [];
  const details = entry.details as { accepted?: unknown; refused?: unknown; catalogue?: unknown } | null | undefined;
  const takenBack = (recordId: number, item: string) => log.some(other => {
    if (other.action !== 'component_item_taken_back') return false;
    const d = other.details as { recordId?: unknown; item?: unknown } | null | undefined;
    return d?.recordId === recordId && d?.item === item && other.id > entry.id;
  });
  const refusals = details?.catalogue === undefined ? [] : keyedCandidates(details.refused);
  return [
    ...keyedCandidates(details?.accepted).map(c => ({ c, refusal: false })),
    ...refusals.map(c => ({ c, refusal: true })),
  ]
    .filter(({ c }) => !takenBack(c.recordId, c.item))
    .map(({ c, refusal }) => ({
      recordId: c.recordId, item: c.item,
      point: typeof c.point === 'string' ? c.point : null, label: typeof c.label === 'string' ? c.label : null,
      refusal,
    }));
}

/**
 * Whether a pair's answer is one its take-back gives an earlier answer back
 * for: a curator's no to lying within, whose row names the answer it replaced
 * (#2125); one that replaced none, or was logged before the row named it, is
 * deleted.
 */
function givesBackWhenTakenBack(answer: { details?: unknown } | undefined): boolean {
  const replaced = (answer?.details as { replaced?: unknown } | null | undefined)?.replaced;
  return typeof replaced === 'object' && replaced !== null;
}

/**
 * The pair a `merge_proposal_answered` row can still take back (#1991), or
 * null: a *part of* or *two places* the pair's later rows leave standing, in
 * the log's order by id, since two rows can carry one timestamp. Another
 * answer is then the one to take back, and a take-back opens the pair, save
 * the take-back of a no to lying within that replaced an answer: it gives
 * that answer back, a curator's or the World Heritage list's, which is then
 * the one to take back (#3206). *One place* is undone with its merge instead.
 * Whether the take-back may run now is the server's answer, as it is for a
 * merge's undo.
 */
export function takeablePair(
  entry: { id: number; action: string; details?: unknown },
  log: readonly { id: number; action: string; details?: unknown }[],
): number | null {
  if (entry.action !== 'merge_proposal_answered') return null;
  const details = entry.details as { proposalId?: unknown; answer?: unknown } | null | undefined;
  if (typeof details?.proposalId !== 'number' || (details.answer !== 'part_of' && details.answer !== 'two')) return null;
  const proposalId = details.proposalId;
  // The pair's answers from this one on, as its later rows leave them, the standing one last.
  const standing: { id: number; action: string; details?: unknown }[] = [entry];
  const later = log.filter(row => row.id > entry.id
    && (row.details as { proposalId?: unknown } | null | undefined)?.proposalId === proposalId);
  for (const row of later.sort((a, b) => a.id - b.id)) {
    if (row.action === 'merge_proposal_answered') standing.push(row);
    else if (row.action === 'merge_proposal_taken_back' && !givesBackWhenTakenBack(standing.pop())) standing.length = 0;
  }
  return standing.at(-1) === entry ? proposalId : null;
}

/**
 * Whether a `series_question_answered` row can still be taken back (#2126):
 * no later answer or take-back of the place's question, which is then the one
 * to read. *The same place as …* is undone with its merge instead, from the
 * history of the place that stayed. Whether it may run now is the server's
 * answer.
 */
export function takeableSeriesAnswer(
  entry: { id: number; action: string; folded_id: number | null; details?: unknown },
  log: readonly { id: number; action: string; folded_id: number | null }[],
): boolean {
  if (entry.action !== 'series_question_answered') return false;
  if ((entry.details as { answer?: unknown } | null | undefined)?.answer === 'same_place') return false;
  // A place folded into this one has a question of its own: its acts say nothing of this one's.
  return !log.some(other => other.id > entry.id && other.folded_id === entry.folded_id
    && (other.action === 'series_question_answered' || other.action === 'series_question_taken_back'));
}

const idsOf = (value: unknown): number[] => (Array.isArray(value) ? value.filter((id): id is number => typeof id === 'number') : []);

/**
 * The points and works an act turned down (`contents_refused`) or asked about
 * again (`contents_unrefused`), by id (#958). Null for any other act, and for a
 * refusal of works logged before the log named them, which only the review
 * page's turned-down list can take back.
 */
export function turnedDownContents(
  { action, details }: { action: string; details?: unknown },
): { recordIds: number[]; treasureIds: number[] } | null {
  const d = (details ?? {}) as Record<string, unknown>;
  if (action === 'contents_unrefused') return { recordIds: idsOf(d.recordIds), treasureIds: idsOf(d.treasureIds) };
  if (action !== 'contents_refused') return null;
  const recordIds = idsOf(d.refusedRecordIds ?? d.recordIds);
  const treasureIds = idsOf(d.refusedTreasureIds ?? d.treasureIds);
  const named = (count: unknown, ids: number[]) => ids.length > 0 || !count;
  return named(d.locations, recordIds) && named(d.treasureLinks, treasureIds) ? { recordIds, treasureIds } : null;
}

/**
 * The membership a History row's keep-out can still be taken back on (#3084),
 * or null: a place a curator kept out of a kind, from its card, a crowded
 * city's window or the review page (#958), while no answer about that membership's admission came after
 * it. The server says so of each row (`takeable`), asked of the whole log,
 * since a later answer may lie outside the caller's scope and the read leaves
 * it out; the take-back asks again under the place's lock.
 */
export function takeableKeepOut(entry: { takeable: boolean; membership_id: number | null }): number | null {
  return entry.takeable ? entry.membership_id : null;
}

/** Whether a history row is the catalogue's own merge of two places sharing a Wikidata item (ADR-0086). */
export function catalogueMerge(entry: { action: string; details?: unknown }): boolean {
  const details = entry.details as { reason?: unknown } | null | undefined;
  return entry.action === 'merged' && details?.reason === 'equal_wikidata_item';
}

/**
 * Who a history row names when the catalogue made it rather than a curator,
 * or null for a curator's row: its own merge of two places on one Wikidata
 * item (ADR-0086), its own acceptance of component candidates of the
 * point's own name at the point (ADR-0141) or that Jev read as the same place
 * and was sure of (ADR-0264), its refusal of one Jev was sure is another place
 * (ADR-0271), its *two places* to a near pair Jev was sure of (ADR-0291), its own *part of* read off
 * Wikidata's statement (ADR-0150), a run that refused a place it had let in
 * (#2650), a run that let in a place gone at a date its source gives
 * (ADR-0228), a kind's record taken off a part it joined by an item that is
 * another place (ADR-0301), and a group of places (ADR-0260) or two places (ADR-0272) the
 * World Heritage list answered.
 */
export function catalogueActor(entry: { action: string; details?: unknown }): string | null {
  if (catalogueMerge(entry)) return 'The catalogue — one Wikidata item';
  if (entry.action === 'admission_changed') return 'A run';
  const details = entry.details as { catalogue?: unknown } | null | undefined;
  if (entry.action === 'published' && details?.catalogue === 'dated-end') return 'A run';
  if (entry.action === 'component_items_answered' && details?.catalogue === 'exact') {
    return 'The catalogue — the same name at the point';
  }
  if ((entry.action === 'component_items_answered' || entry.action === 'merge_proposal_answered')
    && details?.catalogue === ON_JEVS_READING) {
    return "The catalogue, on Jev's reading";
  }
  if (entry.action === 'separated' && details?.catalogue === 'other-place') return 'The catalogue, as the item is another place';
  if (entry.action === 'merge_proposal_answered' && details?.catalogue === 'wikidata') return 'The catalogue — Wikidata';
  if ((entry.action === 'series_question_answered' || entry.action === 'merge_proposal_answered')
    && details?.catalogue === WORLD_HERITAGE_LIST) {
    return 'The catalogue, from the World Heritage list';
  }
  return null;
}
