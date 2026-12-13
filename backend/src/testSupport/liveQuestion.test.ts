import type { TestContext } from 'vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askLive, needs } from './liveQuestion.js';

/** A test context whose skip throws as vitest's does, recording the note. */
function context() {
  const skipped: string[] = [];
  const ctx = {
    skip: (note?: string) => {
      skipped.push(note ?? '');
      throw new Error('skipped');
    },
  } as unknown as TestContext;
  return { ctx, skipped };
}

const QUESTION = { service: 'example.org', question: 'the one question' };

/** The service, answering each request in turn with the next status, or failing it with no answer. */
function service(...answers: Array<number | 'no answer'>) {
  let next = 0;
  // A plain function, not a vi.fn: spying on a mock answers the mock itself,
  // and the harness's recorder would then call its own wrapper.
  vi.stubGlobal('fetch', async () => {
    const answer = answers[Math.min(next++, answers.length - 1)];
    if (answer === 'no answer') throw new TypeError('fetch failed');
    return new Response('{}', { status: answer });
  });
}

/** A reader that asks once per answer and refuses anything but a 200, as a retry loop's last error does. */
async function reader(times: number): Promise<number> {
  let status = 0;
  for (let i = 0; i < times; i++) {
    try {
      status = (await fetch('https://example.org/api')).status;
    } catch {
      status = 0;
    }
  }
  if (status !== 200) throw new Error(`example.org answered ${status}`);
  return status;
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('askLive', () => {
  it('hands the answer to the reader and returns it', async () => {
    service(200);
    const { ctx, skipped } = context();
    const read = vi.fn();
    await expect(askLive(ctx, QUESTION, () => reader(1), read)).resolves.toBe(200);
    expect(read).toHaveBeenCalledWith(200);
    expect(skipped).toEqual([]);
  });

  it.each([429, 503])('skips the case when the last request was turned away with %i, whatever the reader said', async (status) => {
    service(status);
    const { ctx, skipped } = context();
    await expect(askLive(ctx, QUESTION, () => reader(3), () => undefined)).rejects.toThrow('skipped');
    expect(skipped[0]).toContain(`could not ask example.org: last request: example.org answered ${status}`);
  });

  it('skips the case when the last request got no answer at all', async () => {
    service('no answer');
    const { ctx, skipped } = context();
    await expect(askLive(ctx, QUESTION, () => reader(2), () => undefined)).rejects.toThrow('skipped');
    expect(skipped[0]).toMatch(/gave no answer \(fetch failed\)/);
  });

  it('skips the case when a 200\'s body was cut off before the reader had it', async () => {
    let pulled = 0;
    vi.stubGlobal('fetch', async () => new Response(new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pulled++ === 0) controller.enqueue(new TextEncoder().encode('[{"id_no":'));
        else controller.error(new Error('terminated'));
      },
    }), { status: 200 }));
    const { ctx, skipped } = context();
    const readsTheBody = async () => (await fetch('https://example.org/export')).text();
    await expect(askLive(ctx, QUESTION, readsTheBody, () => undefined)).rejects.toThrow('skipped');
    expect(skipped[0]).toContain('the body was cut off after 200: terminated');
  });

  it('hands the reader the whole body, its url and its status as the service sent them', async () => {
    const sent = new Response('{"query":{}}', { status: 200 });
    Object.defineProperty(sent, 'url', { value: 'https://example.org/api?x=1' });
    vi.stubGlobal('fetch', async () => sent);
    const { ctx } = context();
    const read = async () => {
      const response = await fetch('https://example.org/api');
      return { url: response.url, status: response.status, body: await response.json() };
    };
    await expect(askLive(ctx, QUESTION, read, () => undefined))
      .resolves.toEqual({ url: 'https://example.org/api?x=1', status: 200, body: { query: {} } });
  });

  it('reads a reader that swallowed a turned-away request and answered nothing as could not ask', async () => {
    service(503);
    const { ctx, skipped } = context();
    const swallowing = async () => reader(1).catch(() => null);
    const read = (answer: number | null) => { expect(answer).not.toBeNull(); };
    await expect(askLive(ctx, QUESTION, swallowing, read)).rejects.toThrow('skipped');
    expect(skipped).toHaveLength(1);
  });

  it('fails the case when the service answered and the reader refused it, even after retrying a 503', async () => {
    service(503, 200);
    const { ctx, skipped } = context();
    const refuses = async () => { await reader(2); throw new Error('the answer is not the list\'s array'); };
    await expect(askLive(ctx, QUESTION, refuses, () => undefined))
      .rejects.toThrow('example.org, the one question: last request: example.org answered 200 | the answer is not the list\'s array');
    expect(skipped).toEqual([]);
  });

  it('fails the case on a refusal the service meant, such as a 400 for a missing parameter', async () => {
    service(400);
    const { ctx, skipped } = context();
    await expect(askLive(ctx, QUESTION, () => reader(1), () => undefined)).rejects.toThrow(/answered 400/);
    expect(skipped).toEqual([]);
  });

  it('fails the case when the reader\'s check refuses what was read', async () => {
    service(200);
    const { ctx } = context();
    const read = (answer: number) => { expect(answer).toBe(1); };
    await expect(askLive(ctx, QUESTION, () => reader(1), read)).rejects.toThrow(/example\.org, the one question/);
  });

  it('puts the global fetch back after the case', async () => {
    service(200);
    const stubbed = globalThis.fetch;
    const { ctx } = context();
    await askLive(ctx, QUESTION, () => reader(1), () => undefined);
    expect(globalThis.fetch).toBe(stubbed);
  });
});

describe('needs', () => {
  it('passes the value on, and skips the case as not asked where an earlier case left none', () => {
    const { ctx, skipped } = context();
    expect(needs(ctx, QUESTION, 'Q1', 'the first case')).toBe('Q1');
    expect(() => needs(ctx, QUESTION, undefined, 'the first case')).toThrow('skipped');
    expect(skipped).toEqual(['not asked: needs the first case']);
  });
});
