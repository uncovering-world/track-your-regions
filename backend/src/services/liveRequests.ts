/**
 * How many requests one run sends to outside services, by host, and the most it
 * may send (ADR-0303, #3439). ADR-0101 takes a read of more than fifty requests
 * from a dump; this is where a run is held to it.
 *
 * Every door a run asks through counts its requests here, a retry included.
 * The share is of questions to the Action API, which is Wikipedia, Commons and
 * Wikidata's items: its door refuses once the run has asked fifty, or the
 * larger number its source states (`SyncServiceConfig.liveRequestsPerRun`), and
 * what reads through it goes on with what the catalogue holds. A reading of no
 * use in part, as a whole kind's articles where the deployment holds no copy of
 * them, throws instead, and that kind's run ends. The Wikidata Query
 * Service, the two OpenStreetMap services, a file fetched whole and robots.txt
 * are counted for the log and spend no share: a run asks the first three only
 * where the deployment holds no copy to read instead, and without their
 * answers it has nothing to write. So is Jev, which is held by what it costs
 * (`ai/spendingLimit.ts`). The calls to OpenAI and Anthropic are not here: their
 * SDKs send them, and `ai_usage_log` holds each.
 *
 * Outside a run nothing is counted and nothing refused: a curator's click asks
 * one small question.
 */

import { AsyncLocalStorage } from 'node:async_hooks';

/** ADR-0101 decision 1: a read that sends more than this in one run is bulk. A source that needs more states it. */
export const LIVE_REQUESTS_PER_RUN = 50;

interface RunTally {
  /** The most the run may spend. */
  share: number;
  byHost: Map<string, number>;
  /** How many of them the run's share was spent on. */
  spent: number;
  /** How many of the share the reading now under way leaves for a later one (`leavingLiveRequests`). */
  left: () => number;
  /** Whether a question was left unasked: the share was spent, or the rest of it kept for a later reading. */
  refused: boolean;
}

/** What a run asked outside, for its log and its closing line. */
export interface LiveRequests {
  total: number;
  share: number;
  byHost: Record<string, number>;
  /** Whether the run sent its whole share and left something unasked. */
  stopped: boolean;
}

const running = new AsyncLocalStorage<RunTally>();

/** A request the run did not send, its share being spent: never tried again in the same run. */
export class LiveRequestsSpent extends Error {
  constructor(share: number) {
    super(`The run has asked Wikipedia, Commons and Wikidata ${share} times, the most it may`);
    this.name = 'LiveRequestsSpent';
  }
}

/** Run `work` as one run: what it asks outside is counted together, and apart from any other run's. */
export function countingLiveRequests<T>(work: () => Promise<T>, share = LIVE_REQUESTS_PER_RUN): Promise<T> {
  return running.run({ share, byHost: new Map(), spent: 0, left: () => 0, refused: false }, work);
}

/**
 * Do `work` with some of the run's share left for what reads after it: asked
 * anew before each request, since how many are needed may grow as it reads.
 */
export async function leavingLiveRequests<T>(left: () => number, work: () => Promise<T>): Promise<T> {
  const tally = running.getStore();
  if (!tally) return work();
  const before = tally.left;
  tally.left = left;
  try {
    return await work();
  } finally {
    tally.left = before;
  }
}

/**
 * Do `work` with `most` requests of its own beside the run's share, which
 * stays as it was for every other reading (#3477, ADR-0362): a source states
 * its share for what it reads, and this is read by every source.
 */
export async function withLiveRequestsOfItsOwn<T>(most: number, work: () => Promise<T>): Promise<T> {
  const tally = running.getStore();
  if (!tally) return work();
  const { share, left, refused, spent } = tally;
  tally.share = spent + most;
  tally.left = () => 0;
  try {
    return await work();
  } finally {
    // The run's own share is what it was, beside what the work spent of its own.
    tally.share = share + tally.spent - spent;
    tally.left = left;
    tally.refused = refused;
  }
}

/** Count one request that is about to leave. */
export function countLiveRequest(url: string | URL): void {
  const tally = running.getStore();
  if (!tally) return;
  const { host } = new URL(url);
  tally.byHost.set(host, (tally.byHost.get(host) ?? 0) + 1);
}

/** Whether the run has a request of its share left; a no is remembered, for the run may say it stopped. */
export function mayAskLive(): boolean {
  const tally = running.getStore();
  if (!tally || tally.spent < tally.share - tally.left()) return true;
  tally.refused = true;
  return false;
}

/** Refuse where the run has no request of its share left, before it waits its turn to send one. */
export function assertMayAskLive(): void {
  if (!mayAskLive()) throw new LiveRequestsSpent(running.getStore()!.share);
}

/** Spend one request of the run's share on `url`, counted as any other; refuses where none is left. */
export function spendLiveRequest(url: string | URL): void {
  const tally = running.getStore();
  assertMayAskLive();
  if (tally) tally.spent += 1;
  countLiveRequest(url);
}

/** What the current run has asked so far; undefined outside a run. */
export function liveRequestsOfRun(): LiveRequests | undefined {
  const tally = running.getStore();
  return tally && {
    share: tally.share,
    total: [...tally.byHost.values()].reduce((sum, n) => sum + n, 0),
    byHost: Object.fromEntries(tally.byHost),
    // Requests kept for a later reading and never sent are not spent.
    stopped: tally.refused && tally.spent >= tally.share,
  };
}

/** The run's own line of what it asked outside; nothing outside a run. */
export function logLiveRequests(logPrefix: string): void {
  const asked = liveRequestsOfRun();
  if (asked) console.log(`${logPrefix} ${liveRequestsLine(asked)}`);
}

/** "Asked outside services 7 times: commons.wikimedia.org 5, en.wikipedia.org 2". */
function liveRequestsLine({ total, share, byHost, stopped }: LiveRequests): string {
  const hosts = Object.entries(byHost).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([host, n]) => `${host} ${n}`);
  const counted = total === 0 ? 'Asked no outside service' : `Asked outside services ${total} times: ${hosts.join(', ')}`;
  return stopped ? `${counted}; its share of ${share} is spent, the rest is left for the next run` : counted;
}
