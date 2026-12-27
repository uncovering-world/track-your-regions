/**
 * What a row of the curation log can still take back, asked the same way by a
 * place's History and by the admin's trail (#958).
 *
 * The rules of each family are `curationLog.ts`'s (`undoableMerge`,
 * `takeablePair` and the rest), which read the place's whole log. Here they
 * are one question, with the button's words and, where nothing is left to take
 * back, which later act settled it. The sending is `useTakeBack`'s.
 */

import { ADMISSION_ANSWER_ACTIONS, type CurationLogAction } from '@tyr/shared/curationLog';
import type { CurationLogEntry } from '../../api/curation';
import { formatLongDay } from '../../utils/dateFormat';
import { displayNameOf } from '../../utils/displayName';
import {
  actionLabel, catalogueActor, takeableItems, takeableKeepOut, takeablePair, takeableSeriesAnswer, undoableMerge,
  turnedDownContents, undoableSeparation, type TakeableItem,
} from './curationLog';

/** One thing a history row can take back, with what its endpoint is sent. */
export type TakeBack =
  | { of: 'merge'; mergeId: number }
  | { of: 'separation'; separationId: number }
  | { of: 'item'; item: TakeableItem }
  | { of: 'pair'; proposalId: number }
  | { of: 'series'; answerLogId: number }
  | { of: 'keep-out'; membershipId: number; keptOutLogId: number; arrival: boolean }
  | { of: 'rejection'; regionId: number }
  | { of: 'contents'; membershipId: number | null; recordIds: number[]; treasureIds: number[] }
  | { of: 'listing' };

/** What the rules read of a row of the place's log. */
type LogRow = Pick<CurationLogEntry, 'id' | 'action' | 'details' | 'folded_id' | 'takeable' | 'membership_id' | 'region_id'>;

/**
 * Everything `entry` can still take back, read against the place's whole log:
 * one act for every family but a component's items, which are taken back one by
 * one. A row about an entry since merged into the place offers nothing: the
 * merge's own row is where that is changed (#1366).
 */
export function takeBacksOf(entry: LogRow, log: readonly LogRow[], placeId: number): TakeBack[] {
  if (entry.folded_id !== null) return [];
  const mergeId = undoableMerge(entry, log, placeId);
  if (mergeId !== null) return [{ of: 'merge', mergeId }];
  const separationId = undoableSeparation(entry, log, placeId);
  if (separationId !== null) return [{ of: 'separation', separationId }];
  const proposalId = takeablePair(entry, log);
  if (proposalId !== null) return [{ of: 'pair', proposalId }];
  if (takeableSeriesAnswer(entry, log)) return [{ of: 'series', answerLogId: entry.id }];
  const membershipId = takeableKeepOut(entry);
  if (membershipId !== null) {
    return [{ of: 'keep-out', membershipId, keptOutLogId: entry.id, arrival: entry.action === 'arrival_refused' }];
  }
  const answer = plainAnswer(entry, log, placeId);
  if (answer) return [answer];
  return takeableItems(entry, log).map(item => ({ of: 'item', item }));
}

/**
 * The three families whose act stands until a later one on the same thing: a
 * place rejected from a region, points and works turned down, and a place
 * recorded as dropped by its source. Of the points and works, those a later act
 * has not asked about again are left.
 */
function plainAnswer(entry: LogRow, log: readonly LogRow[], placeId: number): TakeBack | null {
  if (entry.action === 'contents_refused') {
    const left = contentsLeft(entry, log);
    return left && { of: 'contents', membershipId: entry.membership_id, ...left };
  }
  if (log.some(row => row.id > entry.id && settles(entry, row, placeId))) return null;
  // A region deleted since took the rejection with it.
  if (entry.action === 'rejected' && entry.region_id !== null) return { of: 'rejection', regionId: entry.region_id };
  return placeListingEnded(entry) ? { of: 'listing' } : null;
}

/** Whether the act recorded the whole place as dropped by its sources; one kind's listing ended names the kind instead. */
const placeListingEnded = (entry: Pick<LogRow, 'action' | 'details'>): boolean =>
  entry.action === 'marked_former' && detail(entry, 'membership') !== undefined;

/** The points and works a refusal turned down that no later act has answered; null for none, or where the log kept no ids. */
function contentsLeft(entry: LogRow, log: readonly LogRow[]): { recordIds: number[]; treasureIds: number[] } | null {
  const refused = turnedDownContents(entry);
  if (!refused) return null;
  const since = log.filter(row => row.id > entry.id && row.folded_id === null).map(turnedDownContents).filter(row => row !== null);
  const recordIds = refused.recordIds.filter(id => !since.some(row => row.recordIds.includes(id)));
  const treasureIds = refused.treasureIds.filter(id => !since.some(row => row.treasureIds.includes(id)));
  return recordIds.length + treasureIds.length > 0 ? { recordIds, treasureIds } : null;
}

/** The words of its button: the component and the item it was confirmed as, or the catalogue said it is not. */
export function takeBackLabel(act: TakeBack): string {
  if (act.of === 'merge') return 'Undo this merge';
  if (act.of === 'separation') return 'Undo this separation';
  // An arrival nobody had passed is shown to readers by the same press.
  if (act.of === 'keep-out') return act.arrival ? 'Put it back and publish' : 'Put it back';
  if (act.of === 'rejection') return 'Unreject';
  if (act.of === 'contents') return 'Ask again';
  if (act.of === 'listing') return 'Take the verdict back';
  if (act.of !== 'item') return 'Take back this answer';
  const point = act.item.point ?? `component #${act.item.recordId}`;
  const label = act.item.label ?? act.item.item;
  return act.item.refusal ? `Take back: ${point} is not ${label}` : `Take back: ${point} ← ${label}`;
}

/** One act told from another of the same row. */
export function takeBackKey(act: TakeBack): string {
  return act.of === 'item' ? `item:${act.item.recordId}:${act.item.item}` : act.of;
}

/**
 * The buttons a row's own act may offer where the place's log is not at hand,
 * by their words: the trail's. An act that nothing could take back whatever
 * came after it, a merge read on the place folded away or a pair answered *one
 * place*, offers none. Whether one still may is asked when it is pressed.
 */
export function offeredLabels(entry: Pick<LogRow, 'id' | 'action' | 'details' | 'region_id'>, placeId: number): string[] {
  // Whether a keep-out still stands, and of which membership, is said by the log's read alone: here each one may, of none named.
  const alone = { ...entry, folded_id: null, takeable: keptOutOfKind(entry), membership_id: NOT_NAMED };
  return takeBacksOf(alone, [alone], placeId).map(takeBackLabel);
}

/** The membership of an act read without its history, whose button's words name none. */
const NOT_NAMED = 0;

/** The acts that keep a place out of a kind, which the server's `takeable` is asked of (`keepOutStandsSql`). */
const keptOutOfKind = (entry: Pick<LogRow, 'action' | 'details'>): boolean =>
  entry.action === 'kept_out' || entry.action === 'arrival_refused'
  || (entry.action === 'marked_former' && detail(entry, 'takenOutOfKind') === true);

/** What the later act did, where that says more than the act's own name. A separation is undone by a merge (ADR-0144 decision 5). */
const SETTLED: Partial<Record<CurationLogAction, string>> = {
  merge_undone: 'Undone',
  merged: 'Merged into another place',
  component_item_taken_back: 'Taken back',
  merge_proposal_taken_back: 'Taken back',
  series_question_taken_back: 'Taken back',
  merge_proposal_answered: 'Answered again',
  series_question_answered: 'Answered again',
  admission_changed: 'Turned down again',
  rejected: 'Rejected again',
  contents_refused: 'Turned down again',
  marked_former: 'Recorded again',
};

const detail = (row: Pick<LogRow, 'details'>, key: string): unknown => (row.details as Record<string, unknown> | null)?.[key];

/** Whether the later row `other` settles what `entry` answered about the place `placeId`. */
function settles(entry: LogRow, other: LogRow, placeId: number): boolean {
  if (keptOutOfKind(entry)) return answersKeepOut(entry, other, placeId);
  const same = (key: string) => detail(entry, key) !== undefined && detail(entry, key) === detail(other, key);
  switch (entry.action) {
    case 'merged': return other.action === 'merge_undone' && same('mergeId');
    case 'separated': return other.action === 'merged' && same('separationId');
    case 'merge_proposal_answered':
      return (other.action === 'merge_proposal_answered' || other.action === 'merge_proposal_taken_back') && same('proposalId');
    case 'series_question_answered':
      return other.folded_id === null && (other.action === 'series_question_answered' || other.action === 'series_question_taken_back');
    case 'component_items_answered': {
      const answered = takeableItems(entry, []);
      return other.action === 'component_item_taken_back'
        && answered.some(({ recordId, item }) => recordId === detail(other, 'recordId') && item === detail(other, 'item'));
    }
    case 'rejected':
      return other.folded_id === null && other.region_id === entry.region_id
        && (['rejected', 'unrejected', 'added_to_region', 'removed_from_region'] as CurationLogAction[]).includes(other.action);
    case 'contents_refused': {
      const mine = turnedDownContents(entry);
      const answered = other.folded_id === null ? turnedDownContents(other) : null;
      return mine !== null && answered !== null
        && (mine.recordIds.some(id => answered.recordIds.includes(id)) || mine.treasureIds.some(id => answered.treasureIds.includes(id)));
    }
    case 'marked_former':
      return other.folded_id === null && detail(other, 'membership') !== undefined
        && (other.action === 'state_restored' || other.action === 'marked_former');
    default: return false;
  }
}

/** Whether the later row `other` answers for the kind the act `entry` kept the place out of. */
function answersKeepOut(entry: LogRow, other: LogRow, placeId: number): boolean {
  // A merge took the kind along to the place that stayed, where it is put back from.
  if (other.action === 'merged') return detail(other, 'foldedId') === placeId;
  return entry.membership_id !== null && other.membership_id === entry.membership_id
    && (other.action === 'admission_changed' || other.action === 'separated'
      || (ADMISSION_ANSWER_ACTIONS as readonly string[]).includes(other.action));
}

/** Who took the later act, inside its sentence. */
function actorOf(row: Pick<CurationLogEntry, 'action' | 'details' | 'curator_name'>): string {
  if (row.action === 'admission_changed') return 'a run';
  if (catalogueActor(row) !== null) return 'the catalogue';
  return displayNameOf(row.curator_name) ?? 'a curator';
}

/**
 * Why `entry` has nothing left to take back: the newest later act on the same
 * thing, with who and the day, "Answered again by Anna on 12 November". Where
 * the log holds none, as for a keep-out whose membership the place no longer
 * has, nobody took it back, and it says only that it cannot be.
 */
export function whySettled(entry: CurationLogEntry, log: readonly CurationLogEntry[], placeId: number): string {
  const later = log.filter(row => row.id > entry.id && settles(entry, row, placeId)).sort((a, b) => b.id - a.id)[0];
  if (!later) return 'It can no longer be taken back here.';
  const did = entry.action === 'separated' ? 'Undone' : SETTLED[later.action] ?? actionLabel(later.action)?.label ?? 'Answered again';
  const day = later.created_at ? ` on ${formatLongDay(later.created_at)}` : '';
  return `${did} by ${actorOf(later)}${day}.`;
}
