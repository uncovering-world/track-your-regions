/** What one run asks outside services (ADR-0303): counted by host, kept apart by run, held to its share. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  countingLiveRequests, countLiveRequest, leavingLiveRequests, LIVE_REQUESTS_PER_RUN, liveRequestsOfRun, logLiveRequests, mayAskLive, spendLiveRequest,
} from './liveRequests.js';

const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query';
const QUERY_SERVICE = 'https://query.wikidata.org/sparql';

afterEach(() => { vi.restoreAllMocks(); });

describe('a run\'s live requests', () => {
  it('counts nothing outside a run, and refuses nothing', () => {
    countLiveRequest(COMMONS);
    expect(liveRequestsOfRun()).toBeUndefined();
    expect(mayAskLive()).toBe(true);
  });

  it('keeps two runs under way at once apart', async () => {
    const run = (times: number) => countingLiveRequests(async () => {
      for (let n = 0; n < times; n += 1) {
        await Promise.resolve();
        spendLiveRequest(COMMONS);
      }
      return liveRequestsOfRun()?.total;
    });
    expect(await Promise.all([run(3), run(5)])).toEqual([3, 5]);
  });

  it('spends no share on the services a run reads only without a local copy', async () => {
    await countingLiveRequests(async () => {
      for (let n = 0; n < LIVE_REQUESTS_PER_RUN * 2; n += 1) countLiveRequest(QUERY_SERVICE);
      expect(mayAskLive()).toBe(true);
      expect(liveRequestsOfRun()).toEqual({ share: 50, total: 100, byHost: { 'query.wikidata.org': 100 }, stopped: false });
    });
  });

  it('lets a source that states a larger share ask that much', async () => {
    await countingLiveRequests(async () => {
      for (let n = 0; n < LIVE_REQUESTS_PER_RUN + 1; n += 1) spendLiveRequest(COMMONS);
      expect(mayAskLive()).toBe(false);
    }, LIVE_REQUESTS_PER_RUN + 1);
  });

  it('does not say its share is spent where a reading only left the rest to a later one', async () => {
    await countingLiveRequests(async () => {
      for (let n = 0; n < 5; n += 1) spendLiveRequest(COMMONS);
      expect(await leavingLiveRequests(() => 5, async () => mayAskLive())).toBe(false);
      expect(liveRequestsOfRun()).toMatchObject({ total: 5, stopped: false });
    }, 10);
  });

  it('says its share is spent where a reading was refused and a later one sent the rest', async () => {
    await countingLiveRequests(async () => {
      for (let n = 0; n < 5; n += 1) spendLiveRequest(COMMONS);
      expect(await leavingLiveRequests(() => 5, async () => mayAskLive())).toBe(false);
      for (let n = 0; n < 5; n += 1) spendLiveRequest(COMMONS);
      expect(liveRequestsOfRun()).toMatchObject({ total: 10, stopped: true });
    }, 10);
  });

  it('says what a run asked, by host, and that it stopped', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await countingLiveRequests(async () => { logLiveRequests('[Quiet]'); });
    await countingLiveRequests(async () => {
      countLiveRequest(QUERY_SERVICE);
      for (let n = 0; n < LIVE_REQUESTS_PER_RUN; n += 1) spendLiveRequest(COMMONS);
      mayAskLive();
      logLiveRequests('[Busy]');
    });
    logLiveRequests('[No run]');
    expect(log.mock.calls).toEqual([
      ['[Quiet] Asked no outside service'],
      ['[Busy] Asked outside services 51 times: commons.wikimedia.org 50, query.wikidata.org 1; its share of 50 is spent, the rest is left for the next run'],
    ]);
  });
});
