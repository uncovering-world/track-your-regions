/**
 * How an outside service's answer is taken in (#3389): no more of it than its
 * reader said, and nothing of it where it does not fit. A refusal names the
 * service and the first path that did not fit, and never quotes the answer.
 */

import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod/v4';
import { OutsideAnswerError, readBytesAnswer, readJsonAnswer, readRefusalText, readTextAnswer } from './outsideAnswer.js';

const MB = 1024 * 1024;
const schema = z.object({ query: z.object({ pages: z.array(z.object({ title: z.string() })) }) });
const asked = { service: 'Wikidata', schema, megabytes: 1 };

const json = (value: unknown) => new Response(JSON.stringify(value), { status: 200 });

/** A body sent in pieces of a megabyte, with how many were read and whether the rest was cancelled. */
function streamed(megabytes: number, headers: Record<string, string> = {}) {
  const seen = { sent: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (seen.sent === megabytes) return controller.close();
      seen.sent += 1;
      controller.enqueue(new Uint8Array(MB).fill(0x20));
    },
    cancel() { seen.cancelled = true; },
  }, { highWaterMark: 0 });
  return { response: new Response(body, { headers }), seen };
}

async function refusal(reading: Promise<unknown>): Promise<OutsideAnswerError> {
  const error = await reading.then(() => null, (thrown: unknown) => thrown);
  expect(error).toBeInstanceOf(OutsideAnswerError);
  return error as OutsideAnswerError;
}

describe('an answer that fits', () => {
  it('is given with the fields its reader named and no others', async () => {
    const answer = json({ batchcomplete: true, query: { pages: [{ title: 'Louvre', ns: 0 }] } });
    expect(await readJsonAnswer(answer, asked)).toEqual({ query: { pages: [{ title: 'Louvre' }] } });
  });

  it('is read as text and as bytes the way it was sent, across the pieces it came in', async () => {
    const bytes = new TextEncoder().encode('\uFEFFŁódź — 東京');
    const pieces = () => new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    }));
    expect(await readTextAnswer(pieces(), asked)).toBe(await pieces().text());
    expect([...await readBytesAnswer(pieces(), asked)]).toEqual([...bytes]);
  });

  it('may fill its size exactly, and may have no body at all', async () => {
    expect(await readBytesAnswer(streamed(1).response, asked)).toHaveLength(MB);
    expect(await readTextAnswer(new Response(null, { status: 204 }), asked)).toBe('');
  });
});

describe('an answer that does not fit', () => {
  it('is refused by the service and the first path, without the value found there', async () => {
    const error = await refusal(readJsonAnswer(json({ query: { pages: [{ title: 'a' }, { title: { secret: 'value' } }] } }), asked));
    expect(error).toMatchObject({ service: 'Wikidata', kind: 'shape' });
    expect(error.message).toBe('Wikidata answered with a shape its reader does not know: query.pages[1].title is not of the type string');
  });

  it('names no key that is not a plain one, since a key is the answer\'s own text too', async () => {
    const keyed = { service: 'Wikidata', schema: z.record(z.string(), z.object({ value: z.string() })), megabytes: 1 };
    const error = await refusal(readJsonAnswer(json({ 'a\nforged log line': { value: 1 } }), keyed));
    expect(error.message).toBe('Wikidata answered with a shape its reader does not know: (a key).value is not of the type string');
  });

  it('is told from one that is not JSON, whose text is not quoted either', async () => {
    const error = await refusal(readJsonAnswer(new Response('<html>Our servers are down</html>'), asked));
    expect(error.kind).toBe('not-json');
    expect(error.message).toBe('Wikidata answered with something that is not JSON');
    expect(error.cause).toBeUndefined();
  });
});

describe('an answer past its size', () => {
  it('is refused where its bytes pass the size, and the rest is cancelled unread', async () => {
    const { response, seen } = streamed(50);
    const error = await refusal(readJsonAnswer(response, { ...asked, megabytes: 3 }));
    expect(error.kind).toBe('too-large');
    expect(error.message).toBe('Wikidata answered with more than 3 MB');
    expect(seen).toEqual({ sent: 4, cancelled: true });
  });

  it('is refused by its own length before a byte is read', async () => {
    const { response, seen } = streamed(50, { 'content-length': String(50 * MB) });
    expect((await refusal(readBytesAnswer(response, { ...asked, megabytes: 3 }))).kind).toBe('too-large');
    expect(seen).toEqual({ sent: 0, cancelled: true });
  });

  it('is counted by what arrives, whatever smaller length it named', async () => {
    const { response } = streamed(5, { 'content-length': '10' });
    expect((await refusal(readTextAnswer(response, { ...asked, megabytes: 3 }))).kind).toBe('too-large');
  });
});

describe('a body cut on the way', () => {
  it('leaves as the network failed, so a client that asks again on that still does', async () => {
    const cut = new TypeError('terminated');
    const body = new ReadableStream({ pull(controller) { controller.error(cut); } });
    await expect(readJsonAnswer(new Response(body), asked)).rejects.toBe(cut);
  });

  it('does not wait on a cancel that never settles', async () => {
    // It ends by itself: under a reader that counts nothing, a body without an end fills the memory instead of failing here.
    let pieces = 3;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (pieces === 0) return controller.close();
        pieces -= 1;
        controller.enqueue(new Uint8Array(2 * MB));
      },
      cancel: vi.fn(() => new Promise<void>(() => undefined)),
    });
    expect((await refusal(readTextAnswer(new Response(body), asked))).kind).toBe('too-large');
  });
});

describe('a refusal\'s own text', () => {
  it('is its start, however long the page is, and never a refusal of its size', async () => {
    const { response, seen } = streamed(50);
    expect(await readRefusalText(response)).toHaveLength(64 * 1024);
    expect(seen).toEqual({ sent: 1, cancelled: true });
  });
});
