/**
 * The queue as one list of questions, which is how a curator works it.
 *
 * The response still arrives as one array per kind because each is its own query, but the
 * order a curator meets them in is no longer this file's to decide: `data.order` is the
 * page in the one order the server's keys phase chose — date or class-first, either a
 * complete order across every kind (ADR-0051 decision 2). This file only walks it, picking
 * each entry's hydrated row out of the array (or, for `waiting`, out of the grouped gated
 * kinds — `groupGated` from `WaitingToPublish.tsx`) by kind and id. An entry the keys phase
 * named but the hydrating `WHERE` then rejected — a row answered between the two reads — is
 * skipped rather than thrown on, and logged once so a real gap is not silent.
 */

import type { QueueOrderEntry, ReviewQueue, ReviewQueueItem, UnplacedWorkCard as UnplacedWork } from '../../api/reviewQueue';
import { groupGated } from './WaitingToPublish';
import { sectionsKinds, type GatedGroup } from './gatedGroup';
import type { RowKind } from './queueRowTypes';
import {
  KIND_COLOR, KIND_SHORT, rowSpecific, rowQuestionWord,
} from './feed/rowSpecific';

export type { RowKind } from './queueRowTypes';
export { KIND_COLOR, KIND_SHORT, rowSpecific, rowQuestionWord };

export interface QueueRow {
  /** Stable across refetches: the same object under the same question keeps its place. */
  key: string;
  kind: RowKind;
  id: number;
  name: string;
  /** The kind the card's chip names, without its type — never the row's own `kind`, the question. */
  placeKind: string;
  /** What is being asked, in the words the section heading uses. */
  question: string;
  /** When the run that raised this question completed; `null` for one still in flight. */
  askedAt: string | null;
  runId: number | null;
  /** The text after the row's question word — `rowSpecific`'s own output, carried on the row so it is computed once. */
  specific: string;
  /** The gated sub-kinds a `waiting` row groups (ADR-0025); `[]` for every other kind. */
  subs: string[];
  item?: ReviewQueueItem;
  /**
   * A `refused` row's refusals, one per kind whose rule refused the place, a `missing`
   * row's kinds whose source stopped listing a place another still lists (#1264), or a
   * `pin-question` row's pins a run asked about again (#1367), or a `visit-question` row's
   * kinds a run asked about as offering a place with nothing to see (#1770); `item` is the first.
   */
  items?: ReviewQueueItem[];
  /** An `unplaced-works` row's work, which is no place (#1751): the row's `id` is below zero, so no place's. */
  work?: UnplacedWork;
  /** A `waiting` row's questions, a section per kind that asks about the place (#1264). */
  sections?: GatedGroup[];
}

const QUESTION: Record<RowKind, string> = {
  missing: 'gone from the source',
  refused: 'our rule turned it down',
  conflicts: 'the source disagrees with an edit',
  sources: 'two sources disagree',
  waiting: 'waiting to be published',
  withdrawn: 'lost places it is made of',
  'component-items': 'candidate items for its components',
  'merge-proposals': 'a near place with a name alike',
  'pin-question': 'a run asks again about a pin',
  'visit-question': 'offered, with nothing to see or gone',
  'approximate-points': 'placed only roughly',
  'approximate-unhinted': 'placed only roughly, no hint',
  'find-sites': 'finds that may come from here',
  successors: 'another place may stand there now',
  'held-periods': 'dates a source reads otherwise',
  'time-proposals': 'closed or seasonal, says OpenStreetMap',
  'hand-placements': 'its region was changed by an admin',
  'series-questions': 'one place, or a group of places',
  'border-asks': 'its point lies near a border',
  'unplaced-works': 'no museum is known to show it',
};

/** The server's word for a question kind, mapped to this file's own — only `conflict` differs. */
const ROW_KIND: Record<QueueOrderEntry['kind'], RowKind> = {
  conflict: 'conflicts',
  sources: 'sources',
  waiting: 'waiting',
  withdrawn: 'withdrawn',
  refused: 'refused',
  missing: 'missing',
  'component-items': 'component-items',
  'merge-proposals': 'merge-proposals',
  'pin-question': 'pin-question',
  'visit-question': 'visit-question',
  'approximate-points': 'approximate-points',
  'approximate-unhinted': 'approximate-unhinted',
  'find-sites': 'find-sites',
  successors: 'successors',
  'held-periods': 'held-periods',
  'time-proposals': 'time-proposals',
  'hand-placements': 'hand-placements',
  'series-questions': 'series-questions',
  'border-asks': 'border-asks',
  'unplaced-works': 'unplaced-works',
};

/**
 * A row's key (`conflicts:12`, `waiting:126`) in the server's words (`conflict:12`):
 * what the address names, as the queue's `row` parameter reads it (#843). Null for a
 * key no question kind answers to.
 */
export function serverRowOf(key: string | null): string | null {
  if (key === null) return null;
  const [kind, id] = key.split(':');
  const server = (Object.keys(ROW_KIND) as Array<QueueOrderEntry['kind']>).find(k => ROW_KIND[k] === kind);
  return server && /^-?\d+$/.test(id ?? '') ? `${server}:${id}` : null;
}

/**
 * A question in the server's words (`conflict`, the place's id) as the list keys its row,
 * `conflicts:88`: what the address's `row` names, so a question the map holds opens the
 * same card a click on its row does (#2477).
 */
export function rowKeyOf(kind: QueueOrderEntry['kind'], id: number): string {
  return `${ROW_KIND[kind]}:${id}`;
}

const warnedKeys = new Set<string>();

/** A key `order` named that no hydrated row answers to — logged once per key, never thrown on. */
function warnSkipped(entry: QueueOrderEntry): void {
  const key = `${entry.kind}:${entry.id}`;
  if (warnedKeys.has(key)) return;
  warnedKeys.add(key);
  // A real gap between the keys phase and the hydrating `WHERE` (a row answered between
  // the two reads) must not read as silence.
  console.warn(`queueRows: no hydrated row for ${key} — skipped`);
}

function waitingRow(entry: QueueOrderEntry, sections: GatedGroup[]): QueueRow {
  return {
    key: `waiting:${entry.id}`,
    kind: 'waiting',
    id: entry.id,
    name: sections[0].name,
    // Every kind that asks, since the row is one place however many of its kinds do.
    placeKind: sectionsKinds(sections).join(', '),
    question: QUESTION.waiting,
    askedAt: entry.askedAt,
    runId: entry.runId,
    specific: rowSpecific({ kind: 'waiting', sections }),
    subs: entry.subs,
    sections,
  };
}

/** A famous work no place is known to show: its head names the work, and what it is where a place's row has its kind. */
function workRow(entry: QueueOrderEntry, work: UnplacedWork): QueueRow {
  return {
    key: `unplaced-works:${entry.id}`,
    kind: 'unplaced-works',
    id: entry.id,
    name: work.name,
    placeKind: work.type,
    question: QUESTION['unplaced-works'],
    askedAt: entry.askedAt,
    runId: entry.runId,
    specific: '',
    subs: entry.subs,
    work,
  };
}

/** The kinds whose card answers every item of the place at once, so the row carries them all. */
const GROUPED: ReadonlySet<RowKind> = new Set<RowKind>([
  'refused', 'missing', 'pin-question', 'visit-question', 'held-periods', 'time-proposals',
  'hand-placements',
]);

function itemRow(kind: Exclude<RowKind, 'waiting' | 'unplaced-works'>, entry: QueueOrderEntry, items: ReviewQueueItem[]): QueueRow {
  const [item] = items;
  return {
    key: `${kind}:${entry.id}`,
    kind,
    id: entry.id,
    name: item.name,
    // Every kind the row asks for: a refusal is a kind's, and a place two rules
    // refused is one row with both (#1264).
    // A kind named once, though two of its questions ask (a place's hand
    // placements in two world views).
    placeKind: [...new Set(items.map(one => one.kind_name))].join(', '),
    question: QUESTION[kind],
    askedAt: entry.askedAt,
    runId: entry.runId,
    specific: rowSpecific({ kind, item, items }),
    subs: entry.subs,
    item,
    ...(GROUPED.has(kind) ? { items } : {}),
  };
}

/** The items of one kind of question, by place — several where several memberships ask (#1264). */
function byPlace(items: ReviewQueueItem[] | undefined): Map<number, ReviewQueueItem[]> {
  const map = new Map<number, ReviewQueueItem[]>();
  for (const item of items ?? []) map.set(item.id, [...(map.get(item.id) ?? []), item]);
  return map;
}

/**
 * Every open question, in the order the server's keys phase chose (ADR-0051).
 *
 * `keptOut`, `answeredWithdrawals` and `refusedParts` are absent on purpose, and not merely
 * unread here: all three are answered work, kept collapsed at the page's foot where a
 * mis-click can be undone, and none of them is a kind the keys union ever names —
 * `data.order` cannot mention them.
 */
export function queueRows(data: ReviewQueue | undefined): QueueRow[] {
  if (!data) return [];
  const sectionsById = groupGated(data.arrivals ?? [], data.held ?? [], data.contents ?? []);
  const works = new Map((data.unplacedWorks ?? []).map(work => [work.id, work]));
  const itemsByKind: Record<Exclude<RowKind, 'waiting' | 'unplaced-works'>, Map<number, ReviewQueueItem[]>> = {
    conflicts: byPlace(data.conflicts),
    sources: byPlace(data.sources),
    withdrawn: byPlace(data.withdrawn),
    refused: byPlace(data.refused),
    missing: byPlace(data.missing),
    'component-items': byPlace(data.componentItems),
    'merge-proposals': byPlace(data.mergeProposals),
    'pin-question': byPlace(data.pinQuestions),
    'visit-question': byPlace(data.visitQuestions),
    'approximate-points': byPlace(data.approximatePoints),
    'approximate-unhinted': byPlace(data.approximateUnhinted),
    'find-sites': byPlace(data.findSites),
    successors: byPlace(data.successors),
    'held-periods': byPlace(data.heldPeriods),
    'time-proposals': byPlace(data.timeProposals),
    'hand-placements': byPlace(data.handPlacements),
    'series-questions': byPlace(data.seriesQuestions),
    'border-asks': byPlace(data.borderAsks),
  };

  const rows: QueueRow[] = [];
  for (const entry of data.order ?? []) {
    const kind = ROW_KIND[entry.kind];
    if (kind === 'waiting') {
      const sections = sectionsById.get(entry.id);
      if (!sections) { warnSkipped(entry); continue; }
      rows.push(waitingRow(entry, sections));
      continue;
    }
    if (kind === 'unplaced-works') {
      const work = works.get(entry.id);
      if (!work) { warnSkipped(entry); continue; }
      rows.push(workRow(entry, work));
      continue;
    }
    const items = itemsByKind[kind].get(entry.id);
    if (!items) { warnSkipped(entry); continue; }
    rows.push(itemRow(kind, entry, items));
  }
  return rows;
}

/**
 * The list's choice for a card's "Not sure" (#2673): the one after the open one,
 * or the first where it is the last; none where it is the only one, or none is open.
 * On the map, `useMapWalk`'s `notSure` walks to the nearest question first.
 */
export function skipTarget(rows: QueueRow[], openIndex: number): string | undefined {
  if (openIndex < 0 || rows.length < 2) return undefined;
  return rows[(openIndex + 1) % rows.length].key;
}

/**
 * Where the selection goes when the row it was on is answered and disappears.
 *
 * By index and not by key, deliberately: the answered row is gone from the list by the time
 * this is asked, so its key finds nothing and the position is the only thing left to carry.
 * The row that took its place is the next question; the last row when the list just got
 * shorter than the index. Never back to the top — that costs a scroll per card, which is
 * the whole reason a queue stops being worked from the keyboard.
 *
 * Returns undefined only when nothing is left, which is the one time a curator wants to be
 * told rather than moved.
 */
export function nextSelection(rows: QueueRow[], previousIndex: number): string | undefined {
  if (rows.length === 0) return undefined;
  if (previousIndex < 0) return rows[0].key;
  return rows[Math.min(previousIndex, rows.length - 1)].key;
}
