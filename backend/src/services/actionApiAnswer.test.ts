/**
 * A refusal the Action API sends with HTTP 200 (#3389): told from an answer
 * before the client's schema is asked, waited out where waiting helps, and an
 * error by the wiki's name where it does not.
 */

import { describe, expect, it } from 'vitest';
import { z } from 'zod/v4';
import { readActionApiAnswer, wikitextAnswerSchema } from './actionApiAnswer.js';
import { RetrySignal } from './sync/sourceRetry.js';

// Everything optional, as the API's answers are: a refusal fits it.
const schema = z.object({ query: z.object({ pages: z.array(z.object({ title: z.string() })) }).optional() });
const asked = { service: 'Wikimedia Commons', schema, megabytes: 1 };
const patient = { ...asked, retries: 3, ceilingMs: 60_000 };

const refusal = (error: unknown) => new Response(JSON.stringify({ error, servedby: 'mw1' }));
const thrown = (read: Promise<unknown>) => read.then(() => { throw new Error('it was read as an answer'); }, (error: unknown) => error);

describe('a refusal with attempts left', () => {
  it.each(['maxlag', 'cirrussearch-too-busy-error', 'ratelimited', 'readonly', 'internal_api_error_DBQueryError'])(
    '%s is waited out on the client\'s own backoff', async (code) => {
      const error = await thrown(readActionApiAnswer(refusal({ code, info: 'Try later' }), { ...patient, attempt: 1 }));
      expect(error).toBeInstanceOf(RetrySignal);
      expect(error).toMatchObject({ backoffMs: 10_000, label: `Wikimedia Commons ${code}` });
    });

  it('is final where the code is another one, since the wiki would say it again', async () => {
    expect(await thrown(readActionApiAnswer(refusal({ code: 'toomanyvalues', info: 'Too many' }), { ...patient, attempt: 0 })))
      .toMatchObject({ name: 'OutsideAnswerError', kind: 'refused', message: 'Wikimedia Commons answered with a refusal: toomanyvalues' });
  });
});

describe('a refusal that is final', () => {
  it('is a passing one met on the last attempt, or by a question asked once', async () => {
    const message = 'Wikimedia Commons answered with a refusal: maxlag';
    expect(await thrown(readActionApiAnswer(refusal({ code: 'maxlag' }), { ...patient, attempt: 3 }))).toMatchObject({ kind: 'refused', message });
    expect(await thrown(readActionApiAnswer(refusal({ code: 'maxlag' }), asked))).toMatchObject({ kind: 'refused', message });
  });

  it.each([
    ['a code that is a sentence', { code: 'no\nforged log line', info: 'secret' }],
    ['a code without end', { code: 'x'.repeat(500) }],
    ['no code', { info: 'secret' }],
    ['no object at all', 'secret'],
  ])('repeats nothing of the answer for %s', async (_what, error) => {
    expect(await thrown(readActionApiAnswer(refusal(error), patient)))
      .toMatchObject({ kind: 'refused', message: 'Wikimedia Commons answered with a refusal that names no code' });
  });
});

describe('what is an answer', () => {
  it('is held to the client\'s schema', async () => {
    const answer = () => new Response(JSON.stringify({ batchcomplete: true, query: { pages: [{ title: 'Louvre', ns: 0 }] } }));
    expect(await readActionApiAnswer(answer(), asked)).toEqual({ query: { pages: [{ title: 'Louvre' }] } });
    expect(await thrown(readActionApiAnswer(new Response('{"query":{"pages":"none"}}'), asked))).toMatchObject({ kind: 'shape' });
    expect(await thrown(readActionApiAnswer(new Response('null'), asked))).toMatchObject({ kind: 'shape' });
  });

  it('is a missing page, for a client that asked whether there is one', async () => {
    const missing = () => refusal({ code: 'missingtitle', info: 'The page you specified doesn\'t exist.' });
    const page = { service: 'Wikivoyage', schema: wikitextAnswerSchema, megabytes: 1 };
    expect(await readActionApiAnswer(missing(), { ...page, answered: ['missingtitle'] })).toEqual({});
    expect(await thrown(readActionApiAnswer(missing(), page))).toMatchObject({ kind: 'refused' });
  });
});
