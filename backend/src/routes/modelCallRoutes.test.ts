/**
 * Every route whose request asks a paid language model carries the model-call
 * limiter (#2929), and no other route spends that budget.
 *
 * A model call spends on the deployment's key whoever sends it, so these routes
 * are the named exception to the admin and curator exemption
 * (`docs/tech/rate-limiting.md` § Admin/curator). The list is written out
 * rather than derived: which handler reaches OpenAI is read in the code, and a
 * route that starts to ask a model joins this list in the same change.
 */

import { describe, expect, it } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { extractionAnswerLimiter, modelCallLimiter } from '../middleware/rateLimiter.js';

const MODEL_ROUTES = [
  'POST /api/admin/ai/hierarchy-review/:worldViewId',
  'POST /api/admin/ai/rules/review',
  'POST /api/admin/wv-extract/start',
  'POST /api/admin/wv-import/matches/:worldViewId/ai-match',
  'POST /api/admin/wv-import/matches/:worldViewId/ai-match-one',
  'POST /api/admin/wv-import/matches/:worldViewId/ai-suggest-children',
  'POST /api/admin/wv-import/matches/:worldViewId/ai-suggest-clusters',
  'POST /api/admin/wv-import/matches/:worldViewId/vision-match',
  'POST /api/ai/generate-group-descriptions',
  'POST /api/ai/suggest-group',
  'POST /api/ai/suggest-groups-batch',
  'POST /api/geocode/ai',
];

describe('the routes that ask a paid model', () => {
  // Every route module is imported, which takes longer than the default five seconds.
  it('carry the model-call limiter, and are the only routes that do', async () => {
    const { MOUNTS } = await import('./mounts.js');
    const limited = MOUNTS.flatMap(({ prefix, routes }) => routes
      .filter(route => route.limiter === modelCallLimiter)
      .map(route => `${route.method.toUpperCase()} ${prefix}${route.path}`));
    expect(limited.sort()).toEqual(MODEL_ROUTES);
    const byAction = MOUNTS.flatMap(({ prefix, routes }) => routes
      .filter(route => route.bodyLimiter === extractionAnswerLimiter)
      .map(route => `${route.method.toUpperCase()} ${prefix}${route.path}`));
    expect(byAction).toEqual(['POST /api/admin/wv-extract/answer']);
  }, 30000);

  // The extraction's answer asks the interview model only to answer a question
  // or to delete a rule; the other presses ask none and spend no budget.
  it.each([
    ['answer', true], ['delete_rule', true],
    ['accept', false], ['skip', false], ['save_rule', false], ['discard_rule', false],
  ])('the extraction answer %s spends the model-call budget: %s', (action, spends) => {
    const headers = new Map<string, unknown>();
    const res = {
      setHeader: (name: string, value: unknown) => headers.set(name.toLowerCase(), value),
      getHeader: (name: string) => headers.get(name.toLowerCase()),
      status() { return this; }, send() { return this; }, json() { return this; },
    } as unknown as Response;
    const req = { body: { action }, ip: `10.9.${action.length}.1`, method: 'POST', headers: {}, app: { get: () => false } } as unknown as Request;
    let passed = false;
    const next: NextFunction = () => { passed = true; };
    extractionAnswerLimiter(req, res, next);
    return new Promise<void>(resolve => setTimeout(() => {
      expect(passed).toBe(true);
      expect([...headers.keys()].some(k => k.startsWith('ratelimit'))).toBe(spends);
      resolve();
    }, 50));
  });
});
