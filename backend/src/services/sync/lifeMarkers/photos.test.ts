import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTOS_STAND_DAYS, photosBeside, type PhotoOptions } from './photos.js';
import type { AskedAt, KeptPhotos, MarkerPhoto, PhotoStore } from './photoStore.js';

const EINSTEIN: AskedAt = { ref: 'node/671785382', lon: 13.3448, lat: 52.4921 };
const KAFKA: AskedAt = { ref: 'node/4607878108', lon: 13.3226, lat: 52.4569 };
const HELD: MarkerPhoto[] = [{ file: 'Schild Einstein.JPG', distanceM: 0.4, categories: ['Here-lived plaques in Berlin'] }];
const DAY = 24 * 60 * 60 * 1000;

const memory = (...kept: KeptPhotos[]): PhotoStore & { keep: ReturnType<typeof vi.fn> } =>
  ({ kept: async refs => kept.filter(({ ref }) => refs.includes(ref)), keep: vi.fn(async () => {}) });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
const page = (title: string, dist: number, ...categories: string[]) =>
  ({ title: `File:${title}`, coordinates: [{ dist }], categories: categories.map(each => ({ title: `Category:${each}` })) });

/** Commons, answering each ask in turn; robots.txt lets everything through. */
function commons(...answers: (() => Response)[]) {
  const asked: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/robots.txt')) return new Response('', { status: 404 });
    asked.push(`${url} ${String(init?.body ?? '')}`);
    return (answers.shift() ?? (() => json({ query: { pages: [] } })))();
  }) as typeof fetch;
  return { asked, fetchImpl };
}
const pause = vi.fn(async () => {});
const options = (store: PhotoStore, fetchImpl: typeof fetch, over: Partial<PhotoOptions> = {}): PhotoOptions => ({ store, fetchImpl, pause, ...over });

describe('the photos beside a marker without words (ADR-0294)', () => {
  beforeEach(() => { pause.mockClear(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });

  it('asks for the files within 60 m, joins an answer that comes in parts, and keeps it', async () => {
    const { asked, fetchImpl } = commons(
      () => json({ query: { pages: [page('B.jpg', 12.34, 'Berlin'), page('A.jpg', 3, 'Here-lived plaques in Berlin')] }, continue: { clcontinue: '1|x', continue: '||' } }),
      () => json({ query: { pages: [page('B.jpg', 12.34, 'Plaques')] } }),
    );
    const store = memory();
    const beside = await photosBeside([EINSTEIN], options(store, fetchImpl));
    const photos = [
      { file: 'A.jpg', distanceM: 3, categories: ['Here-lived plaques in Berlin'] },
      { file: 'B.jpg', distanceM: 12.3, categories: ['Berlin', 'Plaques'] },
    ];
    expect(beside).toEqual(new Map([[EINSTEIN.ref, photos]]));
    expect(store.keep).toHaveBeenCalledExactlyOnceWith(EINSTEIN, photos);
    expect(decodeURIComponent(asked[0])).toContain('ggscoord=52.4921|13.3448');
    expect(asked[0]).toContain('ggsradius=60');
    expect(asked[1]).toContain('clcontinue');
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it('keeps that a marker has no photo', async () => {
    const store = memory();
    const beside = await photosBeside([EINSTEIN], options(store, commons(() => json({ batchcomplete: true })).fetchImpl));
    expect(beside.get(EINSTEIN.ref)).toEqual([]);
    expect(store.keep).toHaveBeenCalledWith(EINSTEIN, []);
  });

  it('leaves out, and does not keep, a marker the answer about which is a refusal', async () => {
    const store = memory();
    const refusal = () => json({ error: { code: 'badvalue', info: 'no' } });
    const beside = await photosBeside([EINSTEIN, KAFKA], options(store, commons(refusal).fetchImpl));
    expect([...beside.keys()]).toEqual([KAFKA.ref]);
    expect(store.keep).toHaveBeenCalledTimes(1);
  });

  it('asks nothing more after three failures in a row', async () => {
    const refusal = () => json({ error: { code: 'badvalue', info: 'no' } });
    const { asked, fetchImpl } = commons(refusal, refusal, refusal);
    const five = [1, 2, 3, 4, 5].map(id => ({ ...KAFKA, ref: `node/${id}` }));
    expect((await photosBeside(five, options(memory(), fetchImpl))).size).toBe(0);
    expect(asked).toHaveLength(3);
    expect(pause).toHaveBeenCalledTimes(3);
  });

  it('asks again after 90 days or once the marker stands elsewhere, and not before', async () => {
    const at = (askedAt: Date, over: Partial<KeptPhotos> = {}): KeptPhotos => ({ ...EINSTEIN, photos: HELD, askedAt, ...over });
    const asks = async (kept: KeptPhotos) => {
      const { asked, fetchImpl } = commons();
      const beside = await photosBeside([EINSTEIN], options(memory(kept), fetchImpl));
      return { asked: asked.length, photos: beside.get(EINSTEIN.ref) };
    };
    expect(await asks(at(new Date(Date.now() - (PHOTOS_STAND_DAYS - 1) * DAY)))).toEqual({ asked: 0, photos: HELD });
    expect(await asks(at(new Date(Date.now() - (PHOTOS_STAND_DAYS + 1) * DAY)))).toEqual({ asked: 1, photos: [] });
    expect((await asks(at(new Date(), { lon: 13.4 }))).asked).toBe(1);
  });

  it('stops between two markers once the run is cancelled, with what it read kept', async () => {
    const store = memory();
    let cancelled = false;
    pause.mockImplementationOnce(async () => { cancelled = true; });
    const beside = await photosBeside([EINSTEIN, KAFKA], options(store, commons().fetchImpl, { isCancelled: () => cancelled }));
    expect(store.keep).toHaveBeenCalledTimes(1);
    expect([...beside.keys()]).toEqual([EINSTEIN.ref]);
  });
});
