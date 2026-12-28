import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, refreshSession, setAccessToken } from './fetchUtils';

/**
 * An answer whose status says enough is still read to its end. The browser
 * ends a request only then, so an unread one keeps a connection to the server
 * open for as long as the page is.
 */

const REFRESH = '/api/auth/refresh';
const refusal = (status: number) => new Response('{"error":"No session"}', { status });

/** A body that `start` leaves open or breaks. */
const answering = (status: number, start: (body: ReadableStreamDefaultController) => void) =>
  new Response(new ReadableStream({ start }), { status });

/** The refresh is answered `refresh`, and any other request the next of `answers`. */
function serve(refresh: Response, ...answers: Response[]) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.endsWith(REFRESH) ? refresh : answers.shift())));
}

afterEach(() => {
  setAccessToken(null);
  vi.unstubAllGlobals();
});

describe('a refused refresh', () => {
  it.each([[401, 'refused'], [429, 'unreachable']])('of %i is read to its end', async (status, failed) => {
    const answer = refusal(status);
    serve(answer);

    expect(await refreshSession()).toEqual({ failed });
    expect(answer.bodyUsed).toBe(true);
  });

  it('is told at once, however long its body takes', async () => {
    serve(answering(401, () => {}));

    expect(await refreshSession()).toEqual({ failed: 'refused' });
  });

  it('stays refused when its body never arrives', async () => {
    serve(answering(401, (body) => body.error(new TypeError('network error'))));

    expect(await refreshSession()).toEqual({ failed: 'refused' });
  });
});

describe('a 401 that a refresh follows', () => {
  it('is read to its end when the call is sent again', async () => {
    const first = refusal(401);
    serve(Response.json({ accessToken: 'renewed' }), first, Response.json({ answered: 1 }));

    await expect(apiFetch('/api/experiences/visits')).resolves.toEqual({ answered: 1 });
    expect(first.bodyUsed).toBe(true);
  });

  it('is read to its end when the session could not be renewed', async () => {
    const first = refusal(401);
    serve(refusal(503), first);

    await expect(apiFetch('/api/experiences/visits')).rejects.toThrow('could not be renewed');
    expect(first.bodyUsed).toBe(true);
  });
});
