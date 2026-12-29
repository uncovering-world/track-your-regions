/**
 * What each answer does for each kind of row, in the words the row's own card
 * uses (#852).
 *
 * Every row in the review feed is a change the source proposes, and a
 * proposal has two answers — accept it or reject it — whatever the kind. The
 * cards keep the verbs they had, because each names the *consequence* ("The
 * rule was wrong — put it back"), and a batch offering two bare words over
 * every kind would be asking a curator to translate. So the bar and the
 * summary quote these, per kind. The single-row cards mostly say the same,
 * with two exceptions. The refusal card answers "Keep out" and "Put back",
 * its put-back asking why (#863): a batch, whose put-back gives no reason,
 * says instead which way it judges the rule, and adds "until the next run",
 * since the card's answer is kept by every later run and a batch's is not
 * (ADR-0067). The gated card since #524 answers each held fact and each
 * arrived row on its own and keeps one "Publish everything on this card": a
 * batch has no rows to answer one by one, so its held and contents words stay
 * the card-wide ones.
 *
 * The keys are the row's own kind, with `waiting` split by the sub-kind the
 * row carries, since an arrival, a held change and unread contents are three
 * different proposals under one row (ADR-0025).
 */

import type { ReviewQueueItem } from '../../../api/reviewQueue';
import type { RowKind } from '../queueRowTypes';
import { asksOfKinds } from '../kindQuestions';

/**
 * What this module reads off a row: its kind and, for `waiting`, the
 * sub-kinds it holds. A `QueueRow` satisfies it; the type is narrower so the
 * cards can import these words without a cycle through `queueRows.ts`.
 */
export interface AnswerableRow {
  kind: RowKind;
  subs: string[];
  /** A `missing` row's items, which say whether it asks of a kind (#1264). */
  items?: readonly Pick<ReviewQueueItem, 'membership_id'>[];
}

export type AnswerableKind =
  | 'arrival' | 'held' | 'contents' | 'conflicts' | 'sources' | 'refused' | 'missing' | 'withdrawn' | 'component-items'
  | 'merge-proposals' | 'pin-question' | 'visit-question' | 'approximate-points' | 'approximate-unhinted' | 'find-sites'
  | 'successors'
  | 'held-periods'
  | 'time-proposals'
  | 'hand-placements'
  | 'series-questions'
  | 'border-asks'
  | 'unplaced-works';

export interface AnswerWords {
  /** What the row proposes, as the bar's expansion states it. */
  proposes: string;
  accept: string;
  reject: string;
  /** Only the two kinds that have a third answer carry it. */
  lost?: string;
}

export const ANSWER_WORDS: Record<AnswerableKind, AnswerWords> = {
  arrival: {
    proposes: 'add this object',
    accept: 'Publish — readers may see it',
    reject: 'Keep it out',
  },
  held: {
    proposes: 'change fields of an object readers see',
    accept: 'Use all proposed',
    reject: 'Keep all current',
  },
  contents: {
    proposes: 'add points and works under an object readers see',
    accept: 'Publish what has arrived',
    reject: 'Turn them down — they stay unread',
  },
  conflicts: {
    proposes: 'change a field over your edit',
    accept: 'Use all proposed',
    reject: 'Keep all current',
  },
  // Which source to take is a choice per field, made on the card (#1246); a
  // batch can only keep what readers see, and the server refuses a batch take.
  sources: {
    proposes: 'show another source’s name, picture or point',
    accept: 'Choose on each card',
    reject: 'Keep what readers see',
  },
  // A refusal card proposes the refusal, so accepting it keeps the row out
  // (ADR-0067). A batch pins neither answer: a row put back is back for now,
  // and the next run applies the rule to it again.
  refused: {
    proposes: 'keep this object out, as our rule decided',
    accept: 'The rule was right — keep it out',
    reject: 'The rule was wrong — put it back until the next run',
  },
  missing: {
    proposes: 'delist this object, or take it out of the kind whose source dropped it',
    accept: 'Former — delisted, or no longer of the kind whose source dropped it',
    reject: 'Still listed',
    lost: 'Lost — no longer exists',
  },
  withdrawn: {
    proposes: 'remove the places it is made of',
    accept: 'The source dropped them',
    reject: 'False alarm — they stay',
    lost: 'They no longer exist',
  },
  // A batch confirms only the candidates that are the same name at the same
  // spot (#1272), save one a curator took back, one the card warns about
  // (#1944: it holds another part of the site, or Wikidata places it in
  // another site) and one that competes with another (`openCandidates`); the
  // rest is judged on the card, candidate by candidate.
  'component-items': {
    proposes: 'name the Wikidata item each component is',
    accept: 'Confirm the exact matches with no warning — the same name at the same spot',
    reject: 'Not these — turn every candidate down',
  },
  // A batch makes one place only of a group's exact pairs, the same name
  // within fifty metres (#1249, #2829); a pair merely alike, and which is the
  // part, are judged on the card, as is a pair one Wikidata item proposed
  // (#2126), which a batch never answers.
  'merge-proposals': {
    proposes: 'make near places of a name alike one place',
    accept: 'One place — merge the exact pairs, the same name at the same spot',
    reject: 'Two places — keep every near pair apart',
  },
  // A pin is a person's answer to one row: a batch neither keeps nor releases
  // one (#1367), and the server refuses both.
  'pin-question': {
    proposes: 'let the rule decide over an answer a curator pinned',
    accept: 'Answer on each card',
    reject: 'Answer on each card',
  },
  // The suggestion is the refusal (#1770), and a refusal pins the place out of
  // its kind, which a batch never does (ADR-0067): the server refuses accept,
  // and reject keeps every place but one read as gone, whose question is when
  // it went and is answered on its card (#3085), so the server refuses it.
  // The words hold for either question, since a selection may hold both.
  'visit-question': {
    proposes: 'refuse a place few witnesses vouch for and Jev reads as having nothing to see, or say when one it reads as gone went',
    accept: 'Answer on each card',
    reject: 'Keep all but the gone ones',
  },
  // Where a component stands is read off its card's map, one point at a time
  // (#1853): the server refuses both batch answers.
  'approximate-points': {
    proposes: 'place a component the World Heritage list placed only roughly',
    accept: 'Place them on each card',
    reject: 'Place them on each card',
  },
  'approximate-unhinted': {
    proposes: 'keep or place a component placed only roughly that nothing says more about',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // A find's point can be where it comes from, what a painting shows or where a lost
  // original stood, read one find at a time (#2304): the server refuses both.
  'find-sites': {
    proposes: 'say whether a find comes from the place its own point stands on',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // What replaced a place is read off both places (#3022): the server refuses both.
  successors: {
    proposes: 'say that another place stands where this one stood',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // A place's dates are a day and a word read off its card (#2649): the server refuses both.
  'held-periods': {
    proposes: 'take the dates a source reads for a place, or keep the ones readers see',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // A closure's end or a season's months is completed on its card (#2649): the server refuses both.
  'time-proposals': {
    proposes: 'confirm a closure or a season OpenStreetMap reads for a place, or refuse it',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // Where a placement goes is a region picked on its card (#2652): the server refuses both.
  'hand-placements': {
    proposes: 'say where a place placed by hand goes once an admin changed its region',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  // A group's parts are ticked on its card (#2126): the server refuses an accept.
  'series-questions': {
    proposes: 'say whether a place is one place or a group of places',
    accept: 'Make groups on each card',
    reject: 'Keep each as one place',
  },
  // Which side of a border a place is on is answered on its card (#2999): the server refuses both.
  'border-asks': {
    proposes: 'say which side of a border a place near one is on',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
  'unplaced-works': {
    proposes: 'say where a famous work is shown',
    accept: 'Answer them on each card',
    reject: 'Answer them on each card',
  },
};

/** The plural noun the bar counts a kind by. */
export const KIND_NOUN: Record<AnswerableKind, [string, string]> = {
  arrival: ['arrival', 'arrivals'],
  held: ['held change', 'held changes'],
  contents: ['object with unread contents', 'objects with unread contents'],
  conflicts: ['disagreement', 'disagreements'],
  sources: ['place two sources describe differently', 'places two sources describe differently'],
  refused: ['refusal', 'refusals'],
  missing: ['object gone from the source', 'objects gone from the source'],
  withdrawn: ['object with lost places', 'objects with lost places'],
  'component-items': ['site with candidate items', 'sites with candidate items'],
  'merge-proposals': ['group of near places with names alike', 'groups of near places with names alike'],
  'pin-question': ['questioned pin', 'questioned pins'],
  'visit-question': ['place with nothing to see', 'places with nothing to see'],
  'approximate-points': ['site placed only roughly', 'sites placed only roughly'],
  'approximate-unhinted': ['site placed only roughly, with no hint', 'sites placed only roughly, with no hint'],
  successors: ['place another may have replaced', 'places others may have replaced'],
  'find-sites': ['site a run proposed finds for', 'sites a run proposed finds for'],
  'held-periods': ['place whose dates a source reads otherwise', 'places whose dates a source reads otherwise'],
  'time-proposals': ['place OpenStreetMap says is closed or seasonal', 'places OpenStreetMap says are closed or seasonal'],
  'hand-placements': ['place placed by hand in a changed region', 'places placed by hand in a changed region'],
  'series-questions': ['place that may be a group of places', 'places that may be groups of places'],
  'border-asks': ['place near a border', 'places near a border'],
  'unplaced-works': ['famous work', 'famous works'],
};

/**
 * The answerable kinds a row is about — one for every kind but `waiting`,
 * whose row carries up to three.
 */
export function kindsOf(row: AnswerableRow): AnswerableKind[] {
  if (row.kind !== 'waiting') return [row.kind];
  const subs = row.subs.filter((s): s is 'arrival' | 'held' | 'contents' =>
    s === 'arrival' || s === 'held' || s === 'contents');
  return subs.length > 0 ? subs : ['arrival'];
}

/** How many of the selection are about each kind, in the table's order. */
export function countByKind(rows: AnswerableRow[]): Array<{ kind: AnswerableKind; count: number }> {
  const counts = new Map<AnswerableKind, number>();
  for (const row of rows) {
    for (const kind of kindsOf(row)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return (Object.keys(ANSWER_WORDS) as AnswerableKind[])
    .filter(kind => counts.has(kind))
    .map(kind => ({ kind, count: counts.get(kind)! }));
}

/**
 * Whether *Lost* is on offer: only for a selection wholly of one of the two
 * kinds that have it. Lost is the curator's own claim about the world, not an
 * answer to the proposal, so a mixed selection cannot carry it.
 */
export function lostOffered(rows: AnswerableRow[]): boolean {
  if (rows.length === 0) return false;
  // A kind whose source dropped a place others still list is not asked whether
  // the place stands (#1264), so a selection holding one cannot carry *Lost*.
  return rows.every(r => r.kind === 'missing' && !asksOfKinds(r.items)) || rows.every(r => r.kind === 'withdrawn');
}

/**
 * *Lost* for a selection that reaches past the ticks. An all-matching
 * selection is every row the filters match, which the ticks do not show, so
 * the ticks alone cannot say the selection is wholly of one verdict kind —
 * only a kind filter pinning the list to exactly that kind can. Without it,
 * *Lost* would go to every arrival and conflict the walk meets, each refused,
 * and a page of refusals is where the walk stops.
 */
export function lostOfferedFor(
  rows: AnswerableRow[], allMatching: boolean, kinds: readonly string[],
): boolean {
  if (!lostOffered(rows)) return false;
  if (!allMatching) return true;
  // Not for `missing`: the walk would reach rows asking of a kind a source alone
  // dropped (#1264), which the ticks do not show and which do not take *Lost*.
  return kinds.length === 1 && kinds[0] === 'withdrawn';
}

/**
 * How many of the rows the filters match are about each kind, from the
 * queue's own facet counts — what an all-matching confirmation has to name,
 * since the loaded rows are one page of a list that may hold every kind.
 *
 * The kind facet is counted under every filter *but* the kind filter
 * (ADR-0051 decision 3), so where a kind filter is set only its kinds are
 * taken; `waiting` itself is skipped, since its three sub-kinds are listed
 * beside it and are what the answer words are about.
 */
export function matchingKindCounts(
  facets: { kind: Array<{ kind: string; count: number }> } | undefined,
  kinds: readonly string[],
): Array<{ kind: AnswerableKind; count: number }> {
  if (!facets) return [];
  const chosen = new Set(kinds);
  return facets.kind
    .filter(f => f.kind !== 'waiting' && f.count > 0 && (chosen.size === 0 || chosen.has(f.kind)))
    .map(f => ({ kind: f.kind === 'conflict' ? 'conflicts' : f.kind, count: f.count }))
    // Only the kinds the table knows: a facet word a newer server sends must
    // not reach `ANSWER_WORDS[kind]` as a key the table has no row for.
    .filter((f): f is { kind: AnswerableKind; count: number } => f.kind in ANSWER_WORDS);
}

/**
 * The gated sub-kinds an all-matching answer reaches *beyond* what a kind
 * filter names. The queue's kind filter lists a `waiting` row by any sub-kind
 * it holds, and the answer reaches every sub-kind the row holds — so under a
 * *holds a change* filter the rows' unread contents are answered too, and
 * under an *unread* filter their held changes. Not countable from the
 * facets, which are counted without the kind filter; named, not counted. An
 * arrival is always alone (`held` and `contents` fire only on a passed row).
 */
export function gatedKindsAlsoReached(kinds: readonly string[]): AnswerableKind[] {
  const reached: AnswerableKind[] = [];
  if (kinds.includes('held') && !kinds.includes('contents')) reached.push('contents');
  if (kinds.includes('contents') && !kinds.includes('held')) reached.push('held');
  return reached;
}

/** The verb a confirmation is headed and pressed with. */
export function answerVerb(answer: 'accept' | 'reject' | 'lost' | null): string {
  if (answer === 'lost') return 'Record as lost';
  if (answer === 'reject') return 'Reject';
  return 'Accept';
}

/** The count line the bar shows: "40 arrivals, 3 refusals, 12 objects gone from the source". */
export function countLine(rows: AnswerableRow[]): string {
  return countByKind(rows)
    .map(({ kind, count }) => `${count.toLocaleString('en')} ${KIND_NOUN[kind][count === 1 ? 0 : 1]}`)
    .join(', ');
}

/**
 * The two columns of a card that asks "what stands, or what is proposed" — a
 * value a run kept back from readers, or one a curator's edit holds against
 * the source — and the answers that name them (#2222). One pair on every such
 * card, so a curator never has to work out which side "keep this" or "not
 * this" means.
 */
export const CHANGE_COLUMNS = { before: 'Current', after: 'Proposed' } as const;

export const CHANGE_ANSWERS = {
  keep: 'Keep current',
  use: 'Use proposed',
  keepAll: 'Keep all current',
  useAll: 'Use all proposed',
} as const;

/**
 * What a field row's "Keep" does, on the button's tooltip: it writes nothing
 * and settles the question for that value, so a curator need not wonder
 * whether a source that later changes its mind is still heard (#2222).
 */
export const KEEP_SETTLES = 'Keeping settles it until the source proposes something else.';

/**
 * An answer as the quiet line names it once its card has stepped aside (#2718): "Let in ·
 * Statue of Liberty (Seattle)". Past, short, and in the words of the button that gave it.
 */
export const SAID = {
  letIn: 'Let in',
  keptOut: 'Kept out',
  keptCurrent: 'Kept what readers see',
  usedProposed: 'Used what is proposed',
  published: 'Published',
  former: 'Recorded as former',
  lost: 'Recorded as lost',
  stillListed: 'Recorded as still listed',
  putBack: 'Put back',
  keptAnswer: 'Kept your answer',
  saved: 'Saved',
  movedPoint: 'Moved',
  keptListPoint: "Kept the list's point",
  takenOut: 'Taken out',
  leftToRule: 'Left to the rule',
  refused: 'Refused',
  kept: 'Kept',
} as const;

/** The line for a place given a name that is neither the one it had nor the one proposed. */
export function namedSaid(name: string): string {
  return `Named “${name}”`;
}

/** The line for an arrival put into the kind it belongs in: moved there, or added there as well. */
export function movedToKind(kindName: string, stays = false): string {
  return `${stays ? 'Added to' : 'Moved to'} ${kindName}`;
}

/** The line for a listing answered: recorded as former, or as still listed. */
export function listingSaid(membership: string): string {
  return membership === 'former' ? SAID.former : SAID.stillListed;
}
