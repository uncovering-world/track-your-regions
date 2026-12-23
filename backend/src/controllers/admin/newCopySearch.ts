/**
 * The component search once a new Wikidata copy is in place (#3138): a week
 * of edits can give a component an item, or a candidate a statement, that the
 * previous copy did not hold. Once a copy, the backend runs the card's own
 * *Find component items* over every component still without an item
 * (`findUnescoComponentItems`): the exact candidates nothing contradicts are
 * recorded (ADR-0141) and, unless an admin turned it off in AI Settings
 * (`jevComponentRunsOn`), Jev reads the open candidates and the ones it is
 * sure of are recorded (ADR-0264). It reports on the World Heritage card as
 * the admin's pass does, with the same closing line.
 *
 * It waits while any source has a run or a pass going, not only the World
 * Heritage one: a pass of the place kinds, or its preview, is read against
 * the catalogue as it stands, and component items written under it would
 * blur what it reports. It also waits while a Wikidata copy or the
 * OpenStreetMap layer is being built, both of which it reads.
 *
 * The copy is built and swapped in by the dump worker, a process of its own
 * (ADR-0106), while the search's answers are curation writes the backend
 * makes, so the backend looks for a new copy itself (`startBootWriters`). The
 * copy searched is kept as `SEARCHED_COPY`, written once the search has
 * ended however it ended: a search a restart cut short is run again, and one
 * that failed is the card's to run, as any failed pass.
 */

import { getSetting, jevComponentRunsOn, updateSetting } from '../../services/ai/aiSettingsService.js';
import { activeBuildOf } from '../../services/dumps/ledger.js';
import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { findUnescoComponentItems } from '../../services/sync/componentItemJob.js';
import { isTerminalSyncStatus, runningSyncs } from '../../services/sync/types.js';
import { acceptExactCandidates } from '../experience/exactCandidates.js';
import { readOpenCandidates } from '../experience/componentItemSuggestionController.js';
import { settleHeldItems } from '../experience/heldItemStep.js';
import { answerSureReadings } from '../experience/sureReadings.js';

/** The copies the search reads, whose build it waits out. */
const READ_DUMPS = ['wikidata-entities', 'osm-planet'] as const;

/** How often the backend asks whether a new Wikidata copy is in place. */
export const NEW_COPY_EVERY_MS = 10 * 60 * 1000;

/** The dump date of the last Wikidata copy the search ran over, kept in `ai_settings` beside the switch. */
export const SEARCHED_COPY = 'jev_component_runs.searched_copy';

let looking = false;

/**
 * Search the components once over a Wikidata copy no search has read yet, or
 * do nothing: no copy, the copy searched already, a source busy with a run
 * or a pass, or a copy it reads being built, which the next look waits out.
 * Never throws; a failure is logged.
 */
export async function searchComponentsOfNewCopy(): Promise<void> {
  if (looking) return;
  looking = true;
  try {
    const copy = await heldSubset();
    if (!copy || (await getSetting(SEARCHED_COPY)) === copy.dumpDate) return;
    const asksJev = await jevComponentRunsOn();
    if ((await Promise.all(READ_DUMPS.map(activeBuildOf))).some(Boolean)) return;
    // No await between this look and the search's own, so no start lands between them.
    if ([...runningSyncs.values()].some((run) => !isTerminalSyncStatus(run.status))) return;
    console.log('[Component items] A new Wikidata copy of %s: searching the components without an item', copy.dumpDate);
    try {
      await findUnescoComponentItems(
        null, undefined, acceptExactCandidates,
        asksJev ? readOpenCandidates : undefined, asksJev ? answerSureReadings : undefined, settleHeldItems,
      );
    } finally {
      await updateSetting(SEARCHED_COPY, copy.dumpDate);
    }
  } catch (error) {
    console.error('[Component items] The search over a new Wikidata copy failed:', error);
  } finally {
    looking = false;
  }
}
