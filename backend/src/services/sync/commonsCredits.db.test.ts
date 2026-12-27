/**
 * Whose a run's pictures are, answered from what was read before
 * (`creditsForRun`, ADR-0303), against PostgreSQL: Commons is asked about a
 * picture once, a file it does not have included, and then about a few of the
 * oldest answers. The door to Commons is the stand-in here; the store is real.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./imageCredit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./imageCredit.js')>()), askCommonsCredits: vi.fn(), creditForOneImage: vi.fn(),
}));

import { pool } from '../../db/index.js';
import { countingLiveRequests, LIVE_REQUESTS_PER_RUN, mayAskLive, spendLiveRequest } from '../liveRequests.js';
import { creditForSave, creditsForRun, CREDITS_RENEWED_PER_RUN, CREDIT_KEPT_DAYS, SHAPES_READ_PER_RUN } from './commonsCredits.js';
import { askCommonsCredits, creditForOneImage, creditOnFilePage, type ImageCredit, type PictureShape } from './imageCredit.js';
import { makeProgress } from './syncOrchestrator.fixtures.js';

const at = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const FINCA = at('Finca%20Vig%C3%ADa.jpg');
const AMBOS_MUNDOS = at('Hotel%20Ambos%20Mundos.jpg');
const GONE = at('Deleted%20long%20ago.jpg');

const by = (author: string): ImageCredit => ({
  author, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', detailsUrl: 'https://commons.wikimedia.org/wiki/File:X.jpg',
  attributionRequired: true,
});

const door = vi.mocked(askCommonsCredits);
/** Commons answers these, and leaves out what is not among them. It says how large each is, unless `size` is null. */
const commonsSays = (answers: Record<string, ImageCredit | null>, size: PictureShape | null = { width: 1500, height: 1000 }) =>
  door.mockImplementation(async (urls, { onShape }) => new Map(
    urls.flatMap((url): Array<[string, ImageCredit | null]> => {
      if (!url || !(url in answers)) return [];
      if (answers[url] && size) onShape?.(url, size);
      return [[url, answers[url]]];
    }),
  ));
const asked = () => door.mock.calls.map(([urls]) => urls);
const ageBy = (url: string, days: number) => pool.query(
  'UPDATE workbench.commons_credits SET read_at = now() - make_interval(days => $2) WHERE image_url = $1', [url, days],
);

const forget = async () => {
  await pool.query('DELETE FROM workbench.commons_credits');
  await pool.query('DELETE FROM picture_shapes');
  await pool.query("DELETE FROM workbench.commons_files WHERE title = 'Finca Vigía.jpg'");
};

beforeEach(async () => {
  await forget();
  door.mockReset();
  vi.mocked(creditForOneImage).mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterAll(forget);

describe('who took a run\'s pictures', () => {
  it('asks Commons about a picture once, and answers the next run from what was kept', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') });
    expect(await creditsForRun([FINCA, null, 'https://whc.unesco.org/document/1.jpg', FINCA], makeProgress({}))).toEqual(new Map([[FINCA, by('Lisa Brown')]]));
    expect(await creditsForRun([FINCA], makeProgress({}))).toEqual(new Map([[FINCA, by('Lisa Brown')]]));
    expect(asked()).toEqual([[FINCA], []]);
  });

  it('keeps that Commons has no such file, and does not ask again', async () => {
    commonsSays({ [GONE]: null });
    expect(await creditsForRun([GONE], makeProgress({}))).toEqual(new Map());
    expect(await creditsForRun([GONE], makeProgress({}))).toEqual(new Map());
    expect(asked()).toEqual([[GONE], []]);
  });

  it('asks again about a picture Commons did not answer about', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') });
    expect([...(await creditsForRun([FINCA, AMBOS_MUNDOS], makeProgress({}))).keys()]).toEqual([FINCA]);
    commonsSays({ [AMBOS_MUNDOS]: by('Jorge Royan') });
    expect((await creditsForRun([FINCA, AMBOS_MUNDOS], makeProgress({}))).get(AMBOS_MUNDOS)).toEqual(by('Jorge Royan'));
    expect(asked()[1]).toEqual([AMBOS_MUNDOS]);
  });

  it('asks about the new pictures first, then the old answers, and takes what Commons says now', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown'), [GONE]: null });
    await creditsForRun([FINCA, GONE], makeProgress({}));
    await ageBy(FINCA, CREDIT_KEPT_DAYS + 1);
    await ageBy(GONE, CREDIT_KEPT_DAYS - 1);
    commonsSays({ [FINCA]: by('Lisa M. Brown'), [AMBOS_MUNDOS]: by('Jorge Royan') });
    expect((await creditsForRun([GONE, FINCA, AMBOS_MUNDOS], makeProgress({}))).get(FINCA)).toEqual(by('Lisa M. Brown'));
    await creditsForRun([FINCA], makeProgress({}));
    expect(asked().slice(1)).toEqual([[AMBOS_MUNDOS, FINCA], []]);
  });

  it('keeps an old answer that was not renewed', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') });
    await creditsForRun([FINCA], makeProgress({}));
    await ageBy(FINCA, 400);
    commonsSays({});
    expect((await creditsForRun([FINCA], makeProgress({}))).get(FINCA)).toEqual(by('Lisa Brown'));
  });

  it('renews no more than a run may, the oldest first', async () => {
    const files = Array.from({ length: CREDITS_RENEWED_PER_RUN + 1 }, (_, n) => at(`${n}.jpg`));
    await pool.query(
      `INSERT INTO workbench.commons_credits (image_url, credit, read_at)
       SELECT url, NULL, now() - make_interval(days => 100 + n::int) FROM unnest($1::text[]) WITH ORDINALITY AS u(url, n)`,
      [files],
    );
    commonsSays({});
    await creditsForRun(files, makeProgress({}));
    expect(asked()[0]).toEqual([...files].reverse().slice(0, CREDITS_RENEWED_PER_RUN));
  });

  it('renews no more than that in a run that asks twice, for its places and then for its people', async () => {
    const files = Array.from({ length: CREDITS_RENEWED_PER_RUN + 2 }, (_, n) => at(`${n}.jpg`));
    await pool.query("INSERT INTO workbench.commons_credits (image_url, credit, read_at) SELECT url, NULL, now() - interval '400 days' FROM unnest($1::text[]) AS u(url)", [files]);
    commonsSays({});
    const run = makeProgress({});
    await creditsForRun(files.slice(0, 1), run);
    await creditsForRun(files.slice(1), run);
    expect(asked().map(urls => urls.length)).toEqual([1, CREDITS_RENEWED_PER_RUN - 1]);
  });
});

describe('how wide and how high the pictures are (#3700)', () => {
  const shapes = async () => Object.fromEntries((await pool.query<{ image_url: string; shape: string }>(
    "SELECT image_url, width || 'x' || height AS shape FROM picture_shapes ORDER BY image_url",
  )).rows.map(({ image_url, shape }) => [image_url, shape]));
  const commonsMeasures = (width: number, height: number) => commonsSays({ [FINCA]: by('Lisa Brown'), [GONE]: null }, { width, height });

  it('is kept with the credit, and written anew when the credit is renewed', async () => {
    commonsMeasures(3000, 2000);
    await creditsForRun([FINCA], makeProgress({}));
    expect(await shapes()).toEqual({ [FINCA]: '3000x2000' });
    await ageBy(FINCA, CREDIT_KEPT_DAYS + 1);
    commonsMeasures(2000, 3000);
    await creditsForRun([FINCA], makeProgress({}));
    expect(await shapes()).toEqual({ [FINCA]: '2000x3000' });
  });

  it('is taken from our copy of the Commons files, by the title an address spells, with Commons not asked for it', async () => {
    const lower = at('finca_Vig%C3%ADa.jpg');
    await pool.query(
      `INSERT INTO workbench.commons_files (title, categories, depicts, mime, width, height, bytes, licences, kept_for)
       VALUES ('Finca Vigía.jpg', '{}', '{}', 'image/jpeg', 1600, 1200, 1, '{}', '{depicts}')`,
    );
    commonsSays({ [lower]: by('Lisa Brown') }, null);
    await creditsForRun([lower], makeProgress({}));
    await creditsForRun([lower], makeProgress({}));
    expect(await shapes()).toEqual({ [lower]: '1600x1200' });
    expect(asked()).toEqual([[lower], []]);
  });

  it('is asked for once more where a credit was kept without it, and never for a file Commons does not have', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown'), [GONE]: null }, null);
    await creditsForRun([FINCA, GONE], makeProgress({}));
    commonsMeasures(3000, 2000);
    await creditsForRun([FINCA, GONE], makeProgress({}));
    await creditsForRun([FINCA, GONE], makeProgress({}));
    expect(asked()).toEqual([[FINCA, GONE], [], [FINCA], []]);
  });

  it('is asked for about so many pictures a run and no more', async () => {
    const files = Array.from({ length: SHAPES_READ_PER_RUN + 1 }, (_, n) => at(`${n}.jpg`));
    await pool.query("INSERT INTO workbench.commons_credits (image_url, credit) SELECT url, '{}' FROM unnest($1::text[]) AS u(url)", [files]);
    commonsSays({});
    const run = makeProgress({});
    await creditsForRun(files, run);
    await creditsForRun(files, run);
    expect(asked().map(urls => urls.length)).toEqual([0, SHAPES_READ_PER_RUN, 0]);
  });

  it('is asked for only out of the requests the run has over', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') }, null);
    await creditsForRun([FINCA], makeProgress({}));
    const left: boolean[] = [];
    door.mockImplementation(async () => { left.push(mayAskLive()); return new Map(); });
    await countingLiveRequests(async () => {
      for (let sent = 0; sent < LIVE_REQUESTS_PER_RUN / 2; sent++) spendLiveRequest(FINCA);
      await creditsForRun([FINCA], makeProgress({}));
      expect(mayAskLive()).toBe(true);
    });
    // Asked who took new pictures it still may; asked for a shape it no longer does.
    expect(left).toEqual([true, false]);
  });

  it('is kept for a picture a curator saves', async () => {
    vi.mocked(creditForOneImage).mockImplementation(async (url, _agent, { onShape } = {}) => {
      onShape?.(String(url), { width: 800, height: 1200 });
      return by('Lisa Brown');
    });
    await creditForSave(FINCA);
    expect(await shapes()).toEqual({ [FINCA]: '800x1200' });
  });
});

describe('whose the picture is that a curator saves (ADR-0316)', () => {
  const one = vi.mocked(creditForOneImage);

  it('is what was read before, with Commons not asked', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') });
    await creditsForRun([FINCA], makeProgress({}));
    expect(await creditForSave(FINCA)).toEqual(by('Lisa Brown'));
    expect(one).not.toHaveBeenCalled();
  });

  it('is asked of Commons once and kept for the next run and the next save', async () => {
    one.mockImplementation(async (url, _agent, { onShape } = {}) => {
      onShape?.(String(url), { width: 1500, height: 1000 });
      return by('Lisa Brown');
    });
    expect(await creditForSave(FINCA)).toEqual(by('Lisa Brown'));
    expect(await creditForSave(FINCA)).toEqual(by('Lisa Brown'));
    expect(one).toHaveBeenCalledTimes(1);
    commonsSays({});
    await creditsForRun([FINCA], makeProgress({}));
    expect(asked()).toEqual([[]]);
  });

  it('is the file\'s own page while Commons is silent, which is not kept as an answer', async () => {
    one.mockResolvedValue(null);
    expect(await creditForSave(FINCA)).toEqual(creditOnFilePage(FINCA));
    one.mockResolvedValue(by('Lisa Brown'));
    expect(await creditForSave(FINCA)).toEqual(by('Lisa Brown'));
  });

  it('is the file\'s own page where Commons states neither an author nor a licence', async () => {
    one.mockResolvedValue({ author: null, license: null, licenseUrl: null, detailsUrl: null });
    expect(await creditForSave(FINCA)).toEqual(creditOnFilePage(FINCA));
  });
});
