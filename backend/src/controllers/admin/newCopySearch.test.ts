/**
 * The component search over a new Wikidata copy (#3138): once a copy, with
 * Jev's readings unless AI Settings turned them off, and never while a
 * source runs or a copy it reads is being built.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const settings = vi.hoisted(() => ({
  stored: new Map<string, string>(),
  on: vi.fn(async () => true),
}));
vi.mock('../../services/ai/aiSettingsService.js', () => ({
  getSetting: vi.fn(async (key: string) => settings.stored.get(key)),
  updateSetting: vi.fn(async (key: string, value: string) => { settings.stored.set(key, value); }),
  jevComponentRunsOn: settings.on,
}));
const builds = vi.hoisted(() => ({ active: new Set<string>() }));
vi.mock('../../services/dumps/ledger.js', () => ({
  activeBuildOf: vi.fn(async (dump: string) => (builds.active.has(dump) ? { id: 1, status: 'running' } : null)),
}));
vi.mock('../../services/dumps/wikidata/subsetTables.js', () => ({ heldSubset: vi.fn(async () => ({ dumpDate: '2026-12-14' })) }));
vi.mock('../../services/sync/componentItemJob.js', () => ({ findUnescoComponentItems: vi.fn(async () => undefined) }));
vi.mock('../experience/exactCandidates.js', () => ({ acceptExactCandidates: vi.fn() }));
vi.mock('../experience/componentItemSuggestionController.js', () => ({ readOpenCandidates: vi.fn() }));
vi.mock('../experience/heldItemStep.js', () => ({ settleHeldItems: vi.fn() }));
vi.mock('../experience/sureReadings.js', () => ({ answerSureReadings: vi.fn() }));

import { heldSubset } from '../../services/dumps/wikidata/subsetTables.js';
import { findUnescoComponentItems } from '../../services/sync/componentItemJob.js';
import { runningSyncs, type SyncProgress } from '../../services/sync/types.js';
import { acceptExactCandidates } from '../experience/exactCandidates.js';
import { readOpenCandidates } from '../experience/componentItemSuggestionController.js';
import { settleHeldItems } from '../experience/heldItemStep.js';
import { answerSureReadings } from '../experience/sureReadings.js';
import { SEARCHED_COPY, searchComponentsOfNewCopy } from './newCopySearch.js';

beforeEach(() => {
  settings.stored.clear();
  runningSyncs.clear();
  builds.active.clear();
  vi.mocked(findUnescoComponentItems).mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('the component search over a new Wikidata copy', () => {
  it('searches a copy once, with Jev, and marks it searched', async () => {
    await searchComponentsOfNewCopy();
    await searchComponentsOfNewCopy();

    expect(findUnescoComponentItems).toHaveBeenCalledTimes(1);
    expect(findUnescoComponentItems).toHaveBeenCalledWith(null, undefined, acceptExactCandidates, readOpenCandidates, answerSureReadings, settleHeldItems);
    expect(settings.stored.get(SEARCHED_COPY)).toBe('2026-12-14');
  });

  it('accepts only the exact candidates where AI Settings turned Jev off', async () => {
    settings.on.mockResolvedValueOnce(false);
    await searchComponentsOfNewCopy();

    expect(findUnescoComponentItems).toHaveBeenCalledWith(null, undefined, acceptExactCandidates, undefined, undefined, settleHeldItems);
  });

  it('waits out a busy World Heritage source and a missing copy, marking nothing', async () => {
    runningSyncs.set(1, { status: 'fetching' } as SyncProgress);
    await searchComponentsOfNewCopy();
    runningSyncs.clear();
    vi.mocked(heldSubset).mockResolvedValueOnce(null);
    await searchComponentsOfNewCopy();

    expect(findUnescoComponentItems).not.toHaveBeenCalled();
    expect(settings.stored.has(SEARCHED_COPY)).toBe(false);
  });

  it('waits out a run of another source, such as a places preview, and a build of a copy it reads', async () => {
    // A preview of the place kinds is read against the catalogue as it stands (#3094).
    runningSyncs.set(4, { status: 'fetching' } as SyncProgress);
    await searchComponentsOfNewCopy();
    runningSyncs.clear();
    for (const dump of ['wikidata-entities', 'osm-planet']) {
      builds.active.add(dump);
      await searchComponentsOfNewCopy();
      builds.active.clear();
    }
    expect(findUnescoComponentItems).not.toHaveBeenCalled();

    runningSyncs.set(4, { status: 'complete' } as SyncProgress);
    await searchComponentsOfNewCopy();
    expect(findUnescoComponentItems).toHaveBeenCalledTimes(1);
  });

  it('marks a copy whose search failed, which the card runs again, and never throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(findUnescoComponentItems).mockRejectedValueOnce(new Error('Wikidata went away'));

    await expect(searchComponentsOfNewCopy()).resolves.toBeUndefined();
    expect(settings.stored.get(SEARCHED_COPY)).toBe('2026-12-14');
  });
});
