import { beforeEach, describe, expect, it, vi } from 'vitest';
import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { adminDeclaredRoutes } from '../../routes/adminDeclaredRoutes.js';
import { findPendingQuestion, startExtraction } from '../../services/wikivoyageExtract/index.js';
import { addRule } from '../../services/ai/learnedRulesService.js';
import { takeRule, waitingRules } from '../../services/wikivoyageExtract/proposedRules.js';
import { applyRuleReviewBodySchema } from '../../types/index.js';
import { startWikivoyageExtraction } from './wikivoyageExtractController.js';

/** The declared routes these specs answer through (ADR-0071). */
const getWikivoyageExtractionStatusRoute = routeAt(adminDeclaredRoutes, '/wv-extract/status', 'get');
const answerQuestionRoute = routeAt(adminDeclaredRoutes, '/wv-extract/answer', 'post');

const latest = vi.fn();
const pages = vi.hoisted(() => vi.fn());
vi.mock('../../db/index.js', () => ({
  pool: { query: async () => ({ rows: [{ id: 2, name: 'Wikivoyage Regions', source_type: 'wikivoyage_done' }] }) },
}));
vi.mock('../../services/wikivoyageExtract/index.js', () => ({
  startExtraction: vi.fn(),
  getLatestExtractionStatus: () => latest(),
  cancelExtraction: vi.fn(),
  findPendingQuestion: vi.fn(),
}));
vi.mock('../../services/dumps/wikivoyage/pageTables.js', () => ({ latestPages: pages }));
vi.mock('../../services/ai/learnedRulesService.js', () => ({ addRule: vi.fn(), deleteRule: vi.fn() }));


describe('starting an extraction (#2089)', () => {
  it('is refused while no copy of English Wikivoyage is kept, since it reads nothing else', async () => {
    latest.mockReturnValue(null);
    pages.mockResolvedValue(null);
    await expect(startWikivoyageExtraction({ body: { name: 'Wikivoyage Regions' } }))
      .rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('Public Dumps') });
    expect(startExtraction).not.toHaveBeenCalled();
  });
});

describe('the extraction status', () => {
  it('names the copy the next extraction reads, and null while none is kept', async () => {
    latest.mockReturnValue(null);
    for (const [kept, copy] of [[{ dumpDate: '2026-10-01', swappedAt: new Date(), needs: 'nothing' }, { dumpDate: '2026-10-01' }], [null, null]] as const) {
      pages.mockResolvedValue(kept);
      const json = vi.fn();
      await answerRoute(getWikivoyageExtractionStatusRoute, {} as never, { json, status: vi.fn().mockReturnThis() } as never);
      expect(json.mock.calls[0][0]).toMatchObject({ running: false, copy });
    }
  });

  it('sends a pending question and its regions by their declared keys only', async () => {
    latest.mockReturnValue({
      opId: 'op-7',
      progress: {
        status: 'extracting', statusMessage: 'Reading Russia', regionsFetched: 120, estimatedTotal: 900,
        currentPage: 'Russia', createdRegions: 0, totalRegions: 0,
        countriesMatched: 0, totalCountries: 0, subdivisionsDrilled: 0, noCandidates: 0, worldViewId: null,
        startedAt: 1790000000000, aiApiCalls: 3, aiPromptTokens: 9000, aiCompletionTokens: 700, aiTotalCost: 0.02,
        pendingQuestions: [{
          id: 1, pageTitle: 'Saint Petersburg', sourceUrl: 'https://en.wikivoyage.org/wiki/Saint_Petersburg',
          resolved: false, rawQuestions: ['Are the districts regions?'],
          // What the service holds beside the answer's keys: a model's own key, and the callbacks.
          currentQuestion: {
            text: 'Split Saint Petersburg into its districts?',
            options: [{ label: 'Keep it a leaf', value: 'leaf', hint: 'cities are leaves' }],
            recommended: 0, confidence: 'high',
          },
          extractedRegions: [{ name: 'Central Saint Petersburg', isLink: true, children: [], score: 3 }],
          reExtract: vi.fn(), formulateNextQuestion: vi.fn(), processAnswer: vi.fn(),
        }],
      },
    });
    pages.mockResolvedValue(null);
    const json = vi.fn();

    await answerRoute(getWikivoyageExtractionStatusRoute, {} as never, { json, status: vi.fn().mockReturnThis() } as never);

    const [body] = json.mock.calls[0];
    expect(body.pendingQuestions).toEqual([{
      id: 1, pageTitle: 'Saint Petersburg', sourceUrl: 'https://en.wikivoyage.org/wiki/Saint_Petersburg',
      currentQuestion: {
        text: 'Split Saint Petersburg into its districts?',
        options: [{ label: 'Keep it a leaf', value: 'leaf' }],
        recommended: 0,
      },
      extractedRegions: [{ name: 'Central Saint Petersburg', isLink: true, children: [] }],
    }]);
    expect(body.importedWorldViews).toEqual([{ id: 2, name: 'Wikivoyage Regions', sourceType: 'wikivoyage_done', reviewComplete: true }]);
  });
});

describe("the rule a model proposes from the admin's answer (#2926)", () => {
  const PROPOSED = 'When a page describes a city, return empty regions: cities are leaves.';
  const KYOTO_CONTEXT = 'Interview about "Kyoto": Q: "Split Kyoto into its districts?" A: "leaf"';

  /** A page's question #4, as a run's interview holds it, with a model that proposes `rule`. */
  function questionOn(pageTitle: string, rule = PROPOSED) {
    const question = {
      id: 4, pageTitle, sourceUrl: `https://en.wikivoyage.org/wiki/${pageTitle}`,
      resolved: false, rawQuestions: ['Are the districts regions?'],
      currentQuestion: { text: `Split ${pageTitle} into its districts?`, options: [{ label: 'Keep it a leaf', value: 'leaf' }], recommended: 0 },
      extractedRegions: [{ name: `Central ${pageTitle}`, isLink: true, children: [] }],
      reExtract: vi.fn(async () => ({ regions: [], questions: [] })),
      formulateNextQuestion: vi.fn(),
      processAnswer: vi.fn(async () => ({ rule, reExtractGuidance: 'This is a city.' })),
    };
    vi.mocked(findPendingQuestion).mockReturnValue(question as never);
    return question;
  }

  /** What the route answers `body` with. */
  async function answered(body: Record<string, unknown>) {
    const json = vi.fn();
    const status = vi.fn().mockReturnThis();
    await answerRoute(answerQuestionRoute, { body }, { json, status } as never);
    return { body: json.mock.calls[0][0], status: status.mock.calls[0]?.[0] };
  }

  /** The rules the status lists as waiting. */
  async function waiting() {
    const json = vi.fn();
    await answerRoute(getWikivoyageExtractionStatusRoute, {} as never, { json, status: vi.fn().mockReturnThis() } as never);
    return json.mock.calls[0][0].proposedRules as Array<{ id: number; pageTitle: string; text: string }>;
  }

  beforeEach(() => {
    // The store is the process's; a spec starts with nothing waiting in it.
    for (const rule of waitingRules()) takeRule(rule.id);
    vi.mocked(addRule).mockReset().mockResolvedValue({} as never);
    latest.mockReturnValue(null);
    pages.mockResolvedValue(null);
  });

  it('writes no rule on the answer alone, and shows it as proposed on the answer and on the status', async () => {
    const question = questionOn('Kyoto');
    const { body } = await answered({ questionId: 4, action: 'answer', answer: 'leaf' });

    expect(addRule).not.toHaveBeenCalled();
    expect(body).toMatchObject({ pageTitle: 'Kyoto', resolved: true, proposedRule: PROPOSED });
    expect(body).not.toHaveProperty('ruleSaved');
    expect(question.reExtract).toHaveBeenCalledWith('This is a city.');

    // A reload reads it back from the status, its question answered already.
    latest.mockReturnValue({ opId: 'op-9', progress: { status: 'extracting', pendingQuestions: [question] } });
    const json = vi.fn();
    await answerRoute(getWikivoyageExtractionStatusRoute, {} as never, { json, status: vi.fn().mockReturnThis() } as never);
    expect(json.mock.calls[0][0].pendingQuestions).toEqual([]);
    expect(json.mock.calls[0][0].proposedRules).toEqual([{ id: expect.any(Number), pageTitle: 'Kyoto', text: PROPOSED }]);
  });

  it("waits past its run's cleanup and a new run's start, until the admin decides", async () => {
    const question = questionOn('Kyoto');
    latest.mockReturnValue({ opId: 'op-1', progress: { status: 'complete', pendingQuestions: [question] } });
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });

    // The run is dropped from memory five minutes after it ends.
    latest.mockReturnValue(null);
    const [proposal] = await waiting();
    expect(proposal).toMatchObject({ pageTitle: 'Kyoto', text: PROPOSED });

    // A new run is the latest, and asks nothing yet.
    latest.mockReturnValue({ opId: 'op-2', progress: { status: 'extracting', pendingQuestions: [] } });
    expect(await waiting()).toEqual([proposal]);

    await answered({ proposalId: proposal.id, action: 'save_rule', ruleText: PROPOSED });
    expect(addRule).toHaveBeenCalledWith('extraction', PROPOSED, KYOTO_CONTEXT);
    expect(await waiting()).toEqual([]);
  });

  it('settles the rule it names when two runs each asked their question #4', async () => {
    questionOn('Kyoto');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });
    // The next run numbers its questions from 1 again.
    questionOn('Osaka', 'When a page describes a port city, keep its wards as regions.');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });

    const proposals = await waiting();
    expect(proposals.map(p => p.pageTitle)).toEqual(['Kyoto', 'Osaka']);
    const [kyoto, osaka] = proposals;
    expect(kyoto.id).not.toBe(osaka.id);

    const { body } = await answered({ proposalId: kyoto.id, action: 'save_rule', ruleText: PROPOSED });
    expect(body).toEqual({ pageTitle: 'Kyoto', ruleSaved: PROPOSED });
    expect(addRule).toHaveBeenCalledWith('extraction', PROPOSED, KYOTO_CONTEXT);
    expect(await waiting()).toEqual([osaka]);

    expect((await answered({ proposalId: osaka.id, action: 'discard_rule' })).body).toEqual({ pageTitle: 'Osaka', proposedRule: null });
    expect(await waiting()).toEqual([]);
    expect(addRule).toHaveBeenCalledTimes(1);
  });

  it("saves the admin's edited words once, under the answer's context", async () => {
    questionOn('Kyoto');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });
    const [proposal] = await waiting();

    const edited = 'A city page is a leaf: never split it into districts.';
    const { body } = await answered({ proposalId: proposal.id, action: 'save_rule', ruleText: `  ${edited} ` });
    expect(addRule).toHaveBeenCalledTimes(1);
    expect(addRule).toHaveBeenCalledWith('extraction', edited, KYOTO_CONTEXT);
    expect(body).toEqual({ pageTitle: 'Kyoto', ruleSaved: edited });
    expect(await waiting()).toEqual([]);

    // A second click finds nothing waiting and saves nothing.
    const again = await answered({ proposalId: proposal.id, action: 'save_rule', ruleText: edited });
    expect(again.status).toBe(404);
    expect(again.body.error).toBe('This rule is no longer waiting. It was saved or discarded, or the server restarted.');
    expect(addRule).toHaveBeenCalledTimes(1);
  });

  it('keeps the rule waiting when the save fails', async () => {
    questionOn('Kyoto');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });
    const [proposal] = await waiting();
    vi.mocked(addRule).mockRejectedValueOnce(new Error('connection lost'));

    await expect(answered({ proposalId: proposal.id, action: 'save_rule', ruleText: PROPOSED })).rejects.toThrow('connection lost');
    expect(await waiting()).toEqual([proposal]);
  });

  it('keeps the rule listed while its save is written, and refuses a second save meanwhile', async () => {
    questionOn('Kyoto');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });
    const [proposal] = await waiting();
    let land: () => void = () => {};
    vi.mocked(addRule).mockReturnValueOnce(new Promise(resolve => { land = () => resolve({} as never); }));

    const first = answered({ proposalId: proposal.id, action: 'save_rule', ruleText: PROPOSED });
    // A status poll during the write still shows the card, so a failed write keeps its edit on screen.
    expect(await waiting()).toEqual([proposal]);
    const second = await answered({ proposalId: proposal.id, action: 'save_rule', ruleText: PROPOSED });
    expect(second.status).toBe(404);
    expect((await answered({ proposalId: proposal.id, action: 'discard_rule' })).status).toBe(404);

    land();
    expect((await first).body).toEqual({ pageTitle: 'Kyoto', ruleSaved: PROPOSED });
    expect(await waiting()).toEqual([]);
    expect(addRule).toHaveBeenCalledTimes(1);
  });

  it('discards the rule unsaved', async () => {
    questionOn('Kyoto');
    await answered({ questionId: 4, action: 'answer', answer: 'leaf' });
    const [proposal] = await waiting();

    const { body } = await answered({ proposalId: proposal.id, action: 'discard_rule' });
    expect(body).toEqual({ pageTitle: 'Kyoto', proposedRule: null });
    expect(await waiting()).toEqual([]);
    expect(addRule).not.toHaveBeenCalled();
  });

  it("holds a saved rule's words to the bound of a typed rule, and each action to the id it names", async () => {
    questionOn('Kyoto');
    await expect(answered({ proposalId: 1, action: 'save_rule' })).rejects.toThrow('ruleText is required');
    await expect(answered({ proposalId: 1, action: 'save_rule', ruleText: '   ' })).rejects.toThrow();
    await expect(answered({ proposalId: 1, action: 'save_rule', ruleText: 'x'.repeat(2001) })).rejects.toThrow();
    await expect(answered({ questionId: 4, action: 'discard_rule' })).rejects.toThrow('proposalId is required');
    await expect(answered({ proposalId: 1, action: 'answer', answer: 'leaf' })).rejects.toThrow('questionId is required');
    expect(addRule).not.toHaveBeenCalled();
  });
});

describe("a rule review's replacement text (#2926)", () => {
  it('takes the bound of a typed rule', () => {
    const suggestion = { keepId: 2, deleteIds: [3] };
    expect(applyRuleReviewBodySchema.parse({ ...suggestion, replacementText: ` ${'x'.repeat(2000)} ` }).replacementText)
      .toHaveLength(2000);
    expect(() => applyRuleReviewBodySchema.parse({ ...suggestion, replacementText: 'x'.repeat(2001) })).toThrow();
    expect(applyRuleReviewBodySchema.parse({ ...suggestion, replacementText: null }).replacementText).toBeNull();
  });
});
