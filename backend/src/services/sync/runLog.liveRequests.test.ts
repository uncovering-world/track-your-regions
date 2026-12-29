import { describe, expect, it } from 'vitest';
import { completionMessage } from './runLog.js';
import { makeProgress } from './syncOrchestrator.fixtures.js';

const NO_SKIPS = { withdrawal: null, admissionSweep: null };
const line = (stopped: boolean) => completionMessage(
  makeProgress({ liveRequests: { share: 50, total: 52, byHost: { 'commons.wikimedia.org': 50, 'query.wikidata.org': 2 }, stopped } }), 'success', NO_SKIPS,
);

describe('a run that spent its share of requests (ADR-0303)', () => {
  it('says on its closing line that some answers wait for the next run', () => {
    expect(line(true)).toMatch(/\. Wikipedia, Commons and Wikidata were asked 50 times, the most this run may, so some answers wait for the next run$/);
  });

  it('says nothing of it where nothing was left unasked', () => {
    expect(line(false)).not.toMatch(/most this run may/);
    expect(completionMessage(makeProgress({}), 'success', NO_SKIPS)).not.toMatch(/most this run may/);
  });
});
