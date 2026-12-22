/**
 * The image proxy answers a Commons picture unchanged, and refuses anything
 * else by its headers, before its body is downloaded.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/pictureFetch.js', () => ({ fetchPicture: vi.fn() }));

import { fetchPicture } from '../../services/pictureFetch.js';
import { proxyImage } from './imageProxyController.js';

const URL_ = 'https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg';

/** Commons' answer, its body a stream, so a spec can say whether any of it was read. */
function upstream(status: number, contentType: string, headers: Record<string, string> = {}) {
  const read = vi.fn((controller: ReadableStreamDefaultController<Uint8Array>) => {
    controller.enqueue(new TextEncoder().encode('jpeg'));
    controller.close();
  });
  const body = new ReadableStream({ pull: read }, { highWaterMark: 0 });
  return { response: new Response(body, { status, headers: { 'content-type': contentType, ...headers } }), read };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('the image proxy', () => {
  it('answers the picture under its own type', async () => {
    vi.mocked(fetchPicture).mockResolvedValue(upstream(200, 'image/jpeg').response);
    const image = await proxyImage({ query: { url: URL_ } });
    expect(image.contentType).toBe('image/jpeg');
    expect(image.bytes.toString()).toBe('jpeg');
  });

  it('refuses a page that is not a picture without downloading it', async () => {
    const page = upstream(200, 'text/html');
    vi.mocked(fetchPicture).mockResolvedValue(page.response);
    await expect(proxyImage({ query: { url: URL_ } }))
      .rejects.toMatchObject({ statusCode: 400, message: 'URL did not return an image' });
    expect(page.read).not.toHaveBeenCalled();
  });

  it('passes an upstream failure on under its status', async () => {
    vi.mocked(fetchPicture).mockResolvedValue(upstream(404, 'text/html').response);
    await expect(proxyImage({ query: { url: URL_ } }))
      .rejects.toMatchObject({ statusCode: 404, message: 'Upstream image fetch failed' });
  });

  it('is a 502 where the picture is past the size one may have, or its body stops coming', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const huge = upstream(200, 'image/png', { 'content-length': String(61 * 1024 * 1024) });
    const cut = new Response(new ReadableStream({
      pull(controller) { controller.error(new DOMException('The operation timed out', 'TimeoutError')); },
    }), { headers: { 'content-type': 'image/png' } });
    for (const response of [huge.response, cut]) {
      vi.mocked(fetchPicture).mockResolvedValue(response);
      await expect(proxyImage({ query: { url: URL_ } }))
        .rejects.toMatchObject({ statusCode: 502, message: 'Failed to fetch image' });
    }
    expect(huge.read).not.toHaveBeenCalled();
  });

  it('is a 502 where the upstream redirected off Commons', async () => {
    vi.mocked(fetchPicture).mockResolvedValue(null);
    await expect(proxyImage({ query: { url: URL_ } }))
      .rejects.toMatchObject({ statusCode: 502, message: 'Upstream redirected off Wikimedia Commons' });
  });
});
