/**
 * Sending a take-back of the curation log's, from a place's History and from
 * the admin's trail alike (#958): which endpoint each act goes to and what is
 * read afresh after it. Which acts are left to take back is `takeBacks.ts`'s.
 *
 * Every take-back is an answer of the curate dialog's (#2718): it re-reads the
 * place, its list and the queue, where a pair or a candidate is asked about
 * again, and each names what else it touched. Every history and every trail is
 * read afresh after each, since the take-back wrote a row of its own.
 */

import { useQueryClient } from '@tanstack/react-query';
import {
  setExperienceState, takeBackCatalogueRefusal, takeBackEdit, takeBackKeepOut, takeBackMergeProposal, takeBackPointItem, takeBackSeriesAnswer, undoPlaceMerge,
  undoSeparation, unrefuseContents, unrejectExperience,
  type EditTakenBack,
} from '../../api/curation';
import { ApiError } from '../../api/fetchUtils';
import { queryKeys } from '../../api/queryKeys';
import { useReviewAnswer, type ReviewAnswer } from '../../hooks/useReviewAnswer';
import { formatLongDay } from '../../utils/dateFormat';
import { displayNameOf } from '../../utils/displayName';
import { invalidateExperiences } from '../../utils/queryInvalidation';
import type { TakeBack } from './takeBacks';

/**
 * What a take-back answers beyond its yes: the other place a merge or a
 * separation gave back or folded in, or the part whose correction it was, and the fields of an edit whose sources
 * give another value now than the old one.
 */
interface Sent { otherId?: number; stands?: EditTakenBack['stands'] }

/** An edit's take-back refused over a later act, said in the reader's words: "Anna changed the name on 12 November, after this edit." */
function movedOn(error: unknown): unknown {
  const later = error instanceof ApiError ? error.answer.laterAct as { field: string; by: string | null; at: string } | undefined : undefined;
  return later
    ? new Error(`${displayNameOf(later.by) ?? 'A curator'} changed the ${later.field} on ${formatLongDay(later.at)}, after this edit.`)
    : error;
}

/** The endpoint of each act, on the place its row is about. */
async function sendTakeBack(placeId: number, act: TakeBack): Promise<Sent> {
  switch (act.of) {
    case 'merge': return { otherId: (await undoPlaceMerge(act.mergeId)).foldedId };
    case 'separation': return { otherId: (await undoSeparation(act.separationId)).separatedId };
    case 'pair': await takeBackMergeProposal(placeId, act.proposalId); return {};
    case 'series': await takeBackSeriesAnswer(placeId, act.answerLogId); return {};
    case 'rejection': await unrejectExperience(placeId, act.regionId); return {};
    case 'contents':
      // The ids of a kind it holds none of go unsaid: named, even empty, or left out, each narrows the answer.
      await unrefuseContents(placeId, {
        ...(act.recordIds.length > 0 ? { recordIds: act.recordIds } : {}),
        ...(act.treasureIds.length > 0 ? { treasureIds: act.treasureIds } : {}),
        ...(act.membershipId !== null ? { membershipId: act.membershipId } : {}),
      });
      return {};
    case 'listing':
      // The place as the verdict left it, its flag cleared: one that has moved since is refused.
      await setExperienceState(placeId, { membership: 'present', expected: { membership: 'former', flagged: false } });
      return {};
    case 'work': await takeBackEdit(placeId, act.logId); return {};
    case 'edit':
      try {
        return { otherId: act.partId, stands: (await takeBackEdit(placeId, act.logId)).stands };
      } catch (error) {
        throw movedOn(error);
      }
    case 'keep-out': await takeBackKeepOut(placeId, act.membershipId, act.keptOutLogId); return {};
    case 'item': {
      // The item the row showed goes with the component's record: a history read before another
      // curator changed it is refused rather than taking the newer item off. A refusal the
      // catalogue made on Jev's reading opens its candidate again the same way (#3139).
      const { recordId, item, refusal } = act.item;
      await (refusal ? takeBackCatalogueRefusal(placeId, recordId, item) : takeBackPointItem(placeId, recordId, item));
      return {};
    }
  }
}

/** The acts whose take-back moves the place on a reader's lists and map. */
const REACHES_LISTS = new Set<TakeBack['of']>(['series', 'keep-out', 'rejection', 'listing', 'edit', 'work']);

export interface TakeBackSender extends Pick<ReviewAnswer, 'busy' | 'refusal'> {
  /**
   * Take one act back on a place. `find` answers which: the act as the row
   * offered it, or a check made first, whose error is shown as a refusal.
   */
  take: (placeId: number, find: TakeBack | (() => Promise<TakeBack>), onSaved?: (sent: Sent) => void) => void;
}

/**
 * `placeId` is the one place whose rows the screen shows, a History's; the
 * trail shows many places' and leaves it out.
 */
export function useTakeBack({ placeId: shown, regionId = null }: { placeId?: number; regionId?: number | null } = {}): TakeBackSender {
  const queryClient = useQueryClient();
  const answer = useReviewAnswer({ placeId: shown, regionId, scope: 'history', waitsForQueue: false });

  const reread = (placeId: number, act: TakeBack, otherId: number | undefined) => {
    queryClient.invalidateQueries({ queryKey: queryKeys.experience.curationLogAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.curatorActivityAll });
    queryClient.invalidateQueries({ queryKey: queryKeys.admin.curationActivityAll });
    // The folded place is a place again, back in every list and on the map with the kinds it
    // brought; this one holds less. Its own card, and any address that was led from it to this
    // place, are read afresh. Undoing a separation folds the place it made back into this one,
    // which holds its kind again; the other's card and address answer with this.
    if (otherId !== undefined) {
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.one(otherId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.experience.survivor(otherId) });
    }
    // A work's take-back shows at every museum that holds the work, as its correction does.
    if (act.of === 'edit' || act.of === 'work') queryClient.invalidateQueries({ queryKey: queryKeys.experience.contentsAll });
    if (act.of === 'work') queryClient.invalidateQueries({ queryKey: queryKeys.experience.workToAddAll(placeId) });
    // A series answer's parts are gone from the place, and a place kept out, rejected or dropped is
    // back on its lists and its map. A place the answer above does not know of is read for every act.
    if (REACHES_LISTS.has(act.of) || shown === undefined) {
      invalidateExperiences(queryClient, { experienceId: placeId, regionId: act.of === 'rejection' ? act.regionId : null });
    }
  };

  const take: TakeBackSender['take'] = (placeId, find, onSaved) => {
    answer.press({
      send: async () => {
        const act = typeof find === 'function' ? await find() : find;
        return { act, ...await sendTakeBack(placeId, act) };
      },
      onSaved: ({ act, ...sent }) => { reread(placeId, act, sent.otherId); onSaved?.(sent); },
    });
  };
  return { take, busy: answer.busy, refusal: answer.refusal };
}
