/**
 * Which run an admin's answer reaches. Every run numbers its questions from 1,
 * and a run stays in memory for minutes after it ends, so a question id alone
 * names a question of each run still held; the answer goes to the latest run's,
 * the one the status shows (#2926).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExtractionProgress } from '../types.js';
import { cancelExtraction, findPendingQuestion, getLatestExtractionStatus, startExtraction } from '../index.js';

// A run reads one continent, whose page asks one question, and then waits on
// the admin; nothing here reaches the database, the copy or a model.
vi.mock('../../../db/index.js', () => ({ pool: { query: vi.fn(async () => ({ rows: [] })) } }));
vi.mock('../../ai/openaiService.js', () => ({ isOpenAIAvailable: () => false }));
vi.mock('../pageCopy.js', () => ({
  CopyRefusal: class extends Error {},
  PageCopy: { open: vi.fn(async () => ({ dumpDate: '2026-11-01' })) },
}));
vi.mock('../treeBuilder.js', () => ({
  CONTINENTS: ['Asia'],
  countNodes: () => 1,
  applyUntilSettled: vi.fn(async () => undefined),
  buildTree: vi.fn(async (_wiki: unknown, continent: string, _depth: number, progress: ExtractionProgress) => {
    progress.pendingQuestions.push({
      id: progress.nextQuestionId++, pageTitle: pageOfThisRun, resolved: false,
    } as ExtractionProgress['pendingQuestions'][number]);
    return { name: continent, children: [] };
  }),
}));
vi.mock('../../worldViewImport/importer.js', () => ({ importTree: vi.fn() }));
vi.mock('../../worldViewImport/index.js', () => ({ runMatchingPolicy: vi.fn() }));

/** The page the next run started asks about. */
let pageOfThisRun = '';

/** Start a run whose one question is about `page`, and let it reach the wait. */
async function runAskingAbout(page: string) {
  pageOfThisRun = page;
  startExtraction();
  await vi.advanceTimersByTimeAsync(0);
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(async () => {
  cancelExtraction();
  await vi.advanceTimersByTimeAsync(2_000);
  vi.useRealTimers();
});

describe('an answer to a question id', () => {
  it("reaches the latest run's question, not a cancelled run's under the same id", async () => {
    await runAskingAbout('Kyoto');
    expect(findPendingQuestion(1)?.pageTitle).toBe('Kyoto');

    // The admin cancels the run with Kyoto's question open, and starts another.
    cancelExtraction();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(getLatestExtractionStatus()?.progress.status).toBe('cancelled');
    await runAskingAbout('Osaka');

    expect(getLatestExtractionStatus()?.progress.pendingQuestions.map(q => q.pageTitle)).toEqual(['Osaka']);
    expect(findPendingQuestion(1)?.pageTitle).toBe('Osaka');
  });

  it('finds nothing for a tab that still shows the cancelled run', async () => {
    await runAskingAbout('Kyoto');
    const shown = getLatestExtractionStatus()!.opId;
    cancelExtraction();
    await vi.advanceTimersByTimeAsync(2_000);
    await runAskingAbout('Osaka');

    expect(findPendingQuestion(1, shown)).toBeNull();
    expect(findPendingQuestion(1, getLatestExtractionStatus()!.opId)?.pageTitle).toBe('Osaka');
  });
});
