/**
 * The openings a run reads to say what a place commemorates, answered from what
 * was read before (`openingsOfRun`, ADR-0303), against PostgreSQL. Wikipedia and
 * its robots.txt are the stand-ins here; the store is real. The two revisions
 * are those of 2026-12-23.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./warNarrowing.js', async (actual) => ({ ...(await actual<typeof import('./warNarrowing.js')>()), fetchLeads: vi.fn() }));
vi.mock('../plainLeads.js', async (actual) => ({ ...(await actual<typeof import('../plainLeads.js')>()), fetchPlainLeads: vi.fn() }));
vi.mock('../../robots/robotsSignals.js', async (actual) => ({
  ...(await actual<typeof import('../../robots/robotsSignals.js')>()), assertRobotsAllow: vi.fn(),
}));

import { pool } from '../../../db/index.js';
import { assertRobotsAllow, RobotsRefusal } from '../../robots/robotsSignals.js';
import { fetchPlainLeads, PlainLeads, type PlainLead } from '../plainLeads.js';
import { OPENING_KEPT_DAYS, OPENINGS_RENEWED_PER_RUN, openingsOfRun, plainOpeningsOfRun } from './articleOpenings.js';
import { fetchLeads, LeadsRead, type Lead } from './warNarrowing.js';

const SHAHEED = 'Shaheed Minar, Dhaka';
const DEMOCRACY = 'Democracy Monument';
const shaheed: Lead = { wikitext: 'It commemorates the [[Bengali language movement]].', revid: 1356230814 };
const democracy: Lead = { wikitext: 'It commemorates the [[Siamese revolution of 1932]].', revid: 1391551229 };
const options = { userAgent: 'the-run' };

const door = vi.mocked(fetchLeads);
const robots = vi.mocked(assertRobotsAllow);
/** Wikipedia answers these: a lead, or null for no such article; it does not get to the rest. */
const wikipediaSays = (answers: Record<string, Lead | null>) => door.mockImplementation(async (titles) => {
  const read = new LeadsRead();
  for (const title of titles) {
    const lead = answers[title];
    if (lead) read.set(title, lead);
    else (lead === null ? read.absent : read.failed).add(title);
  }
  return read;
});
const asked = () => door.mock.calls.map(([titles]) => titles);
const ageAll = (days: number) => pool.query('UPDATE workbench.article_openings SET read_at = now() - make_interval(days => $1)', [days]);
const clear = async () => {
  await pool.query('DELETE FROM workbench.article_openings');
  await pool.query('DELETE FROM workbench.article_plain_openings');
};

beforeEach(async () => {
  await clear();
  door.mockReset();
  robots.mockReset().mockResolvedValue(undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterAll(clear);

describe('the openings of a run', () => {
  it('asks Wikipedia for an opening once, and answers the next run from what was kept', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    expect(new Map(await openingsOfRun(options)([SHAHEED, SHAHEED]))).toEqual(new Map([[SHAHEED, shaheed]]));
    expect(new Map(await openingsOfRun(options)([SHAHEED]))).toEqual(new Map([[SHAHEED, shaheed]]));
    expect(asked()).toEqual([[SHAHEED]]);
  });

  it('keeps that an edition has no such article, and does not ask again', async () => {
    wikipediaSays({ [SHAHEED]: null });
    await openingsOfRun(options)([SHAHEED]);
    const again = await openingsOfRun(options)([SHAHEED]);
    expect([again.size, again.failed.size]).toEqual([0, 0]);
    expect(asked()).toHaveLength(1);
  });

  it('names an opening it did not get to as failed, and asks for it again', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    expect([...(await openingsOfRun(options)([SHAHEED, DEMOCRACY])).failed]).toEqual([DEMOCRACY]);
    wikipediaSays({ [DEMOCRACY]: democracy });
    expect([...(await openingsOfRun(options)([SHAHEED, DEMOCRACY])).keys()]).toEqual([SHAHEED, DEMOCRACY]);
    expect(asked()).toEqual([[SHAHEED, DEMOCRACY], [DEMOCRACY]]);
  });

  it('keeps one title apart on two editions, each asked on its own API', async () => {
    const thai: Lead = { wikitext: 'th', revid: 5 };
    const openings = openingsOfRun(options);
    wikipediaSays({ [DEMOCRACY]: democracy });
    await openings([DEMOCRACY], true);
    wikipediaSays({ [DEMOCRACY]: thai });
    expect((await openings([DEMOCRACY], true, 'th')).get(DEMOCRACY)).toEqual(thai);
    expect((await openings([DEMOCRACY], true)).get(DEMOCRACY)).toEqual(democracy);
    expect(door.mock.calls.map(([, given]) => given)).toEqual([
      { ...options, modelInput: true }, { ...options, modelInput: true, endpoint: 'https://th.wikipedia.org/w/api.php' },
    ]);
  });

  it('reads an old opening again after the unread ones, and keeps the old one where it was not reached', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    await openingsOfRun(options)([SHAHEED]);
    await ageAll(OPENING_KEPT_DAYS + 1);
    wikipediaSays({});
    const read = await openingsOfRun(options)([SHAHEED, DEMOCRACY]);
    expect(asked()[1]).toEqual([DEMOCRACY, SHAHEED]);
    expect(read.get(SHAHEED)).toEqual(shaheed);
    expect([...read.failed]).toEqual([DEMOCRACY]);
    const edited = { ...shaheed, revid: shaheed.revid + 1 };
    wikipediaSays({ [SHAHEED]: edited });
    expect((await openingsOfRun(options)([SHAHEED])).get(SHAHEED)).toEqual(edited);
  });

  it('drops an opening whose article is gone when it is read again', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    await openingsOfRun(options)([SHAHEED]);
    await ageAll(OPENING_KEPT_DAYS + 1);
    wikipediaSays({ [SHAHEED]: null });
    expect((await openingsOfRun(options)([SHAHEED])).size).toBe(0);
  });

  it('reads a set number of old openings again a run, over all its editions', async () => {
    const titles = Array.from({ length: OPENINGS_RENEWED_PER_RUN }, (_, n) => `Memorial ${n}`);
    wikipediaSays(Object.fromEntries([...titles, SHAHEED].map((title) => [title, shaheed])));
    await openingsOfRun(options)(titles);
    await openingsOfRun(options)([SHAHEED], true, 'bn');
    await ageAll(OPENING_KEPT_DAYS + 1);
    door.mockClear();
    const openings = openingsOfRun(options);
    await openings(titles);
    expect((await openings([SHAHEED], true, 'bn')).get(SHAHEED)).toEqual(shaheed);
    expect(asked().map((batch) => batch.length)).toEqual([OPENINGS_RENEWED_PER_RUN]);
  });

  it('gives no kept opening to a model where the edition now refuses that', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    await openingsOfRun(options)([SHAHEED]);
    robots.mockRejectedValue(new RobotsRefusal('en.wikipedia.org', 'ai-input=no'));
    const refused = await openingsOfRun(options)([SHAHEED], true);
    expect([refused.size, refused.failed.size]).toEqual([0, 0]);
    expect((await openingsOfRun(options)([SHAHEED])).get(SHAHEED)).toEqual(shaheed);
  });
});

describe('the openings of a run in plain words (#3365)', () => {
  const plainly: PlainLead = { text: 'Shaheed Minar commemorates the Bengali language movement.', revid: 1356230814 };
  const plainDoor = vi.mocked(fetchPlainLeads);
  /** Wikipedia answers these: an opening, or null for none; it does not get to the rest. */
  const wikipediaTells = (answers: Record<string, PlainLead | null>) => plainDoor.mockImplementation(async (titles) => {
    const read = new PlainLeads();
    for (const title of titles) {
      if (title in answers) read.set(title, answers[title]);
      else read.failed.add(title);
    }
    return read;
  });
  beforeEach(() => { plainDoor.mockReset(); });

  it('asks for each once, always for a model, and answers the next run from what was kept, "there is none" too', async () => {
    wikipediaTells({ [SHAHEED]: plainly, [DEMOCRACY]: null });
    const first = await plainOpeningsOfRun(options)([SHAHEED, DEMOCRACY, 'Lincoln Memorial']);
    expect([new Map(first), [...first.failed]]).toEqual([new Map([[SHAHEED, plainly], [DEMOCRACY, null]]), ['Lincoln Memorial']]);
    const again = await plainOpeningsOfRun(options)([SHAHEED, DEMOCRACY]);
    expect([new Map(again), again.failed.size]).toEqual([new Map([[SHAHEED, plainly], [DEMOCRACY, null]]), 0]);
    expect(plainDoor.mock.calls).toEqual([[[SHAHEED, DEMOCRACY, 'Lincoln Memorial'], { ...options, modelInput: true }]]);
  });

  it('is kept apart from the wikitext of the same opening', async () => {
    wikipediaSays({ [SHAHEED]: shaheed });
    await openingsOfRun(options)([SHAHEED]);
    wikipediaTells({ [SHAHEED]: plainly });
    expect((await plainOpeningsOfRun(options)([SHAHEED])).get(SHAHEED)).toEqual(plainly);
    expect((await openingsOfRun(options)([SHAHEED])).get(SHAHEED)).toEqual(shaheed);
  });

  it('keeps no opening whose revision the answer does not name', async () => {
    wikipediaTells({ [SHAHEED]: { ...plainly, revid: null } });
    const read = await plainOpeningsOfRun(options)([SHAHEED]);
    expect([read.size, [...read.failed]]).toEqual([0, [SHAHEED]]);
    await plainOpeningsOfRun(options)([SHAHEED]);
    expect(plainDoor).toHaveBeenCalledTimes(2);
  });
});
