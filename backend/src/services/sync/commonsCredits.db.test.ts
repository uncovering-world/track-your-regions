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
import { creditForSave, creditsForRun, CREDITS_RENEWED_PER_RUN, CREDIT_KEPT_DAYS } from './commonsCredits.js';
import { askCommonsCredits, creditForOneImage, creditOnFilePage, type ImageCredit } from './imageCredit.js';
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
/** Commons answers these, and leaves out what is not among them. */
const commonsSays = (answers: Record<string, ImageCredit | null>) => door.mockImplementation(async (urls) => new Map(
  urls.flatMap((url): Array<[string, ImageCredit | null]> => (url && url in answers ? [[url, answers[url]]] : [])),
));
const asked = () => door.mock.calls.map(([urls]) => urls);
const ageBy = (url: string, days: number) => pool.query(
  'UPDATE workbench.commons_credits SET read_at = now() - make_interval(days => $2) WHERE image_url = $1', [url, days],
);

beforeEach(async () => {
  await pool.query('DELETE FROM workbench.commons_credits');
  door.mockReset();
  vi.mocked(creditForOneImage).mockReset();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterAll(async () => { await pool.query('DELETE FROM workbench.commons_credits'); });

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

describe('whose the picture is that a curator saves (ADR-0316)', () => {
  const one = vi.mocked(creditForOneImage);

  it('is what was read before, with Commons not asked', async () => {
    commonsSays({ [FINCA]: by('Lisa Brown') });
    await creditsForRun([FINCA], makeProgress({}));
    expect(await creditForSave(FINCA)).toEqual(by('Lisa Brown'));
    expect(one).not.toHaveBeenCalled();
  });

  it('is asked of Commons once and kept for the next run and the next save', async () => {
    one.mockResolvedValue(by('Lisa Brown'));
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
