/**
 * A map always gets a style (ADR-0343): the basemap's where its server answers,
 * and the plain ground where it does not, since MapLibre without a style draws
 * no pin and no shape either.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddProtocolAction, StyleSpecification } from 'maplibre-gl';

const { addProtocol } = vi.hoisted(() => ({ addProtocol: vi.fn<(scheme: string, load: AddProtocolAction) => void>() }));
vi.mock('maplibre-gl', () => ({ addProtocol }));

import { BASEMAP_STYLE_URL, OPENFREEMAP_ATTRIBUTION, PLAIN_MAP_STYLE } from '../constants/mapStyles';

const POSITRON = {
  version: 8,
  sources: {
    openmaptiles: { type: 'vector', url: 'https://tiles.example/planet' },
    pictures: { type: 'image', url: 'https://tiles.example/p.png', coordinates: [[0, 1], [1, 1], [1, 0], [0, 0]] },
  },
  layers: [{ id: 'background', type: 'background' }],
} as StyleSpecification;

const answer = (body: unknown, status = 200) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const fetched = vi.fn<typeof fetch>();

/** A fresh page: the module as it is before any map has asked, and what MapLibre gets from it. */
async function page() {
  vi.resetModules();
  addProtocol.mockClear();
  const module = await import('./basemap');
  const [scheme, load] = addProtocol.mock.calls[0];
  const open = async (abort = new AbortController(), url = module.BASEMAP_STYLE) => (await load({ url }, abort)).data as StyleSpecification;
  const openNamed = () => open(undefined, module.BASEMAP_NAMING_BUILDINGS);
  return { ...module, scheme, open, openNamed };
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetched.mockReset());
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the basemap\'s style', () => {
  it('answers the address every map names', async () => {
    const { scheme, BASEMAP_STYLE } = await page();
    expect(BASEMAP_STYLE.startsWith(`${scheme}://`)).toBe(true);
  });

  it('is fetched once for all maps, and a map cannot change another\'s', async () => {
    fetched.mockResolvedValue(answer(POSITRON));
    const { open } = await page();
    const first = await open();
    first.layers.length = 0;
    expect((await open()).layers).toEqual(POSITRON.layers);
    expect(fetched.mock.calls.map(([url]) => url)).toEqual([BASEMAP_STYLE_URL]);
  });

  it('carries the setting\'s credit on each source that may carry one, so the corner shows it once', async () => {
    fetched.mockResolvedValue(answer(POSITRON));
    const { sources } = await (await page()).open();
    expect(sources.openmaptiles).toEqual({ ...POSITRON.sources.openmaptiles, attribution: OPENFREEMAP_ATTRIBUTION });
    expect(sources.pictures).toEqual(POSITRON.sources.pictures);
  });

  it.each([
    ['cannot be reached', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['answers with an error', () => Promise.resolve(answer('Bad gateway', 502))],
    ['answers with a page', () => Promise.resolve(answer('<!DOCTYPE html>'))],
    ['answers with something that is no style', () => Promise.resolve(answer({ error: 'no key' }))],
  ])('is the plain ground where the server %s', async (_how, respond) => {
    fetched.mockImplementation(respond);
    expect(await (await page()).open()).toEqual(PLAIN_MAP_STYLE);
  });

  it('is the plain ground where the server says nothing in time', async () => {
    const given = vi.spyOn(AbortSignal, 'timeout');
    const { open, ANSWER_WITHIN_MS } = await page();
    const silence = new AbortController();
    given.mockReturnValue(silence.signal);
    fetched.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error));
    }));
    const opened = open();
    silence.abort();
    expect(await opened).toEqual(PLAIN_MAP_STYLE);
    expect(given).toHaveBeenCalledWith(ANSWER_WITHIN_MS);
  });

  it('is asked for again a while after a failure, not by each map that opens', async () => {
    vi.useFakeTimers();
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(answer(POSITRON));
    const { open, ASK_AGAIN_AFTER_MS } = await page();
    await open();
    expect(await open()).toEqual(PLAIN_MAP_STYLE);
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(ASK_AGAIN_AFTER_MS);
    expect((await open()).layers).toEqual(POSITRON.layers);
  });

  it('is not put on a map that no longer wants it', async () => {
    fetched.mockResolvedValue(answer(POSITRON));
    const { open } = await page();
    const abort = new AbortController();
    const opened = open(abort);
    abort.abort();
    await expect(opened).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('the basemap on which a point is judged', () => {
  const streets = { id: 'streets', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name' };
  const withLayers = (...layers: unknown[]) => ({ ...POSITRON, layers: [...POSITRON.layers, ...layers] });
  const ids = (style: StyleSpecification) => style.layers.map(l => l.id);

  it('names the buildings under the streets\' names, and leaves the other maps without them', async () => {
    fetched.mockResolvedValue(answer(withLayers(streets)));
    const { open, openNamed } = await page();
    const named = await openNamed();
    expect(ids(named)).toEqual(['background', 'building-names', 'streets']);
    expect(named.layers[1]).toMatchObject({ source: 'openmaptiles', 'source-layer': 'poi' });
    expect(ids(await open())).toEqual(['background', 'streets']);
  });

  it.each([
    ['names them itself', withLayers(streets, { id: 'own', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' })],
    ['is of tiles that may not hold them', POSITRON],
  ])('stays as it came where the style %s', async (_why, style) => {
    fetched.mockResolvedValue(answer(style));
    expect(ids(await (await page()).openNamed())).toEqual(ids(style as StyleSpecification));
  });

  it('is the plain ground where the server does not answer', async () => {
    fetched.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await (await page()).openNamed()).toEqual(PLAIN_MAP_STYLE);
  });
});
