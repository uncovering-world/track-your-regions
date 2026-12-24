/**
 * The World Heritage run's dating of an extended site's parts (#3562,
 * ADR-0322), against PostgreSQL. Wikipedia, its robots.txt and Jev are the
 * stand-ins; the articles' and the readings' stores are real. The sites are
 * the catalogue's own cases, under numbers of the fixture's.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../places/warNarrowing.js', async (actual) => ({ ...(await actual<typeof import('../places/warNarrowing.js')>()), fetchWholeArticles: vi.fn() }));
vi.mock('../../robots/robotsSignals.js', async (actual) => ({
  ...(await actual<typeof import('../../robots/robotsSignals.js')>()), assertRobotsAllow: vi.fn(),
}));
vi.mock('../../jev/jevClient.js', async (actual) => ({
  ...(await actual<typeof import('../../jev/jevClient.js')>()), jevConfigured: vi.fn(), askJevChoices: vi.fn(),
}));
vi.mock('../componentListingStarts.js', async (actual) => {
  const real = await actual<typeof import('../componentListingStarts.js')>();
  return { ...real, writeStarts: vi.fn(real.writeStarts) };
});

import { inTransaction, pool } from '../../../db/index.js';
import { lockExperience } from '../../../db/experienceWriter.js';
import { listingsOf, writeListings } from '../../../db/listingWriter.js';
import { CURATOR_SOURCE_ID, WORLD_HERITAGE_SOURCE_ID } from '../../../db/membership.js';
import { AISpendingLimitReached } from '../../ai/spendingLimit.js';
import { askJevChoices, jevConfigured, JEV_MODEL } from '../../jev/jevClient.js';
import { writeComponentLines } from '../componentLineWriter.js';
import { writeStarts } from '../componentListingStarts.js';
import { fetchWholeArticles, LeadsRead } from '../places/warNarrowing.js';
import { datePartsOfExtendedSites } from './pass.js';

const SITE = 935620;
/** A second site, after it in the pass. */
const NEXT = 935621;
const ARTICLE = 'Extended site (part years fixture)';
const CURATOR = '00000000-0000-4000-8000-000000935620';
const YEARS = { inscribed: 1984, later: [2005] };
const jev = vi.mocked(askJevChoices);
const wikipedia = vi.mocked(fetchWholeArticles);

/** What Jev says of each part, by its own number: the shares, `not-said` whole where it is not named. */
let says: Record<string, Record<string, number>> = {};
/** The site's article; null where Wikipedia does not answer. */
let article: string | null = '';

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1) OR id IN (SELECT experience_id FROM source_records WHERE whole_id = ANY($1))', [[SITE, NEXT]]);
  await pool.query('DELETE FROM workbench.part_year_readings WHERE site = ANY($1)', [[String(SITE), String(NEXT)]]);
  await pool.query('DELETE FROM workbench.article_texts WHERE title = $1', [ARTICLE]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

/** A run's list of the site: a part a number, named by it. A first run meets the site as it stands, extended. */
const listOf = (site: number, refs: string[]) => writeComponentLines(
  site, refs.map((ref) => ({ name: `Part ${ref.split('-')[1]}`, ref: `${site}${ref}`, lon: 2 + Number(ref.split('-')[1]) / 100, lat: 41 })),
  { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null }, { extension: { year: 2005, recent: false } },
);
const list = (...refs: string[]) => listOf(SITE, refs);
const date = (years: { inscribed: number; later: number[] } = YEARS, isCancelled?: () => boolean) =>
  datePartsOfExtendedSites(new Map([[String(SITE), years]]), { userAgent: 'spec', isCancelled });

/** Each part's start as its record holds it: the year and what it is known by, or that it is not known. */
async function starts(site = SITE): Promise<Record<string, string>> {
  const { rows } = await pool.query<{ ref: string; year: number | null; basis: string | null }>(
    `SELECT split_part(rec.external_id, '-', 2) AS ref, l.from_year AS year, l.from_basis AS basis
       FROM source_records rec JOIN record_listings l ON l.record_id = rec.id WHERE rec.whole_id = $1 AND rec.missing_since IS NULL ORDER BY 1`, [site]);
  return Object.fromEntries(rows.map(({ ref, year, basis }) => [ref, year === null ? 'not known' : `${year} ${basis}`]));
}

async function site(id: number): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location, metadata)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint(2, 41), 4326), $3::jsonb)`,
    [id, ARTICLE, { wikipediaUrl: `https://en.wikipedia.org/wiki/${ARTICLE.replaceAll(' ', '_')}` }]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, $3, 'auto', NOW() FROM experience_sources WHERE id = $2`, [id, WORLD_HERITAGE_SOURCE_ID, String(id)]);
}

/** A curator's word on the year of the part `own`. */
async function curatorSays(own: string, year: number): Promise<void> {
  const { rows: [{ id: curator }] } = await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR]);
  const { rows: [{ id }] } = await pool.query<{ id: number }>(
    'SELECT id FROM source_records WHERE whole_id = $1 AND external_id LIKE $2', [SITE, `%-${own}`]);
  await inTransaction(async (client) => {
    const locked = await lockExperience(client, SITE);
    const [held] = await listingsOf(client, id);
    await writeListings(client, locked!.lock, id, [{
      ...held, from: { year, month: null, day: null, span: null, circa: false, property: null, statement: null },
      basis: null, sourceId: CURATOR_SOURCE_ID, decidedBy: curator,
    }]);
  });
}

beforeEach(async () => {
  await clear();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await site(SITE);
  says = {};
  article = 'The site was inscribed in 1984 and extended in 2005.';
  vi.mocked(jevConfigured).mockReset().mockReturnValue(true);
  wikipedia.mockReset().mockImplementation(async (titles) => {
    const read = new LeadsRead();
    for (const title of titles) {
      if (article === null) read.failed.add(title);
      else read.set(title, { wikitext: article, revid: article.length });
    }
    return read;
  });
  jev.mockReset().mockImplementation(async (state, questions) => ({
    model: JEV_MODEL, inputTokens: 1000,
    answers: Object.fromEntries(Object.keys(questions).map((key) => {
      const { number } = (state.parts as Record<string, { number: string }>)[key];
      return [key, { choice: 'not-said', confidence: 1, probabilities: says[number] ?? { 'not-said': 1 } }];
    })),
  }));
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the parts of an extended site', () => {
  it('are dated by their numbers alone where those differ, as the Churches of Moldavia\'s do, with nothing asked', async () => {
    await list('-007', 'bis-008', 'bis-009');
    expect(await starts()).toEqual({ '007': 'not known', '008': 'not known', '009': 'not known' });
    expect(await date()).toEqual({ parts: 3, known: 3, unread: 0, why: null, unwritten: 0 });
    expect(await starts()).toEqual({ '007': '1984 number', '008': '2005 number', '009': '2005 number' });
    expect([jev.mock.calls.length, wikipedia.mock.calls.length]).toEqual([0, 0]);
  });

  it('are read in the article where one number stands for all, as Gaudí\'s works do, and once', async () => {
    await list('-001', '-002', '-003', '-004');
    says = { '001': { y1984: 0.97 }, '002': { y1984: 0.95 }, '003': { y2005: 0.9 }, '004': { y2005: 0.98 } };
    expect(await date()).toMatchObject({ known: 4, unread: 0, why: null });
    const read = { '001': '1984 article', '002': '1984 article', '003': '2005 article', '004': '2005 article' };
    expect(await starts()).toEqual(read);
    // The article's text goes as the question's state, and what it says is held to the options offered.
    const [state, questions] = jev.mock.calls[0];
    expect(JSON.stringify(state)).toContain('extended in 2005');
    expect(JSON.stringify(questions)).not.toContain('extended in 2005');
    expect(Object.keys(questions.p0.criteria)).toEqual(['y1984', 'y2005', 'not-said']);

    const { rows: [first] } = await pool.query('SELECT max(l.updated_at) AS at FROM record_listings l JOIN source_records r ON r.id = l.record_id WHERE r.whole_id = $1', [SITE]);
    await date();
    const { rows: [second] } = await pool.query('SELECT max(l.updated_at) AS at FROM record_listings l JOIN source_records r ON r.id = l.record_id WHERE r.whole_id = $1', [SITE]);
    expect([jev.mock.calls.length, wikipedia.mock.calls.length, second.at]).toEqual([1, 1, first.at]);
    expect(await starts()).toEqual(read);
  });

  it('are not known where the article is not sure', async () => {
    await list('-001', '-002');
    says = { '001': { y1984: 0.99 }, '002': { y1984: 0.45, y2005: 0.4 } };
    expect(await date()).toEqual({ parts: 2, known: 1, unread: 0, why: null, unwritten: 0 });
    expect(await starts()).toEqual({ '001': '1984 article', '002': 'not known' });
  });

  it('are not guessed from an order the numbers do not keep, as Andrefana\'s do not', async () => {
    await list('bis-001', 'bis-002', 'bis-003', 'bis-004', 'bis-005');
    says = { '004': { y1984: 0.99 } };
    await date();
    expect(await starts()).toEqual({ '001': 'not known', '002': 'not known', '003': 'not known', '004': '1984 article', '005': 'not known' });
  });

  it('are not known where UNESCO names no year for the decision that brought them, as in Lima', async () => {
    await list('ter-001', 'ter-002', 'ter-003');
    says = { '001': { y1984: 0.06, y2005: 0.93 }, '002': { other: 1 }, '003': { other: 1 } };
    await date();
    expect(jev.mock.calls[0][1].p0.criteria).toHaveProperty('other');
    // Nor is the first, which the article says came in 2005: that the others came later still does not make it the inscription's.
    expect(await starts()).toEqual({ '001': 'not known', '002': 'not known', '003': 'not known' });
  });

  it('keep the year a curator gave, which tells of its neighbours', async () => {
    await list('-001', '-002', '-003');
    says = { '001': { y1984: 0.99 }, '002': { y1984: 0.99 }, '003': { y2005: 0.99 } };
    await curatorSays('002', 2005);
    expect(await date()).toMatchObject({ known: 3 });
    expect(await starts()).toEqual({ '001': '1984 article', '002': '2005 null', '003': '2005 article' });
  });
});

describe('a site an original part has left', () => {
  /** The site first listed with its original `gone`, and then without it. */
  const without = async (gone: string, ...left: string[]) => {
    await list(gone, ...left);
    await list(...left);
  };

  it('gives none of the parts left the inscription\'s year against the article', async () => {
    says = { '002': { y2005: 0.98 }, '003': { y2005: 0.98 } };
    await without('-001', '-002', '-003');
    await date();
    expect(await starts()).toEqual({ '002': '2005 article', '003': '2005 article' });
  });
});

describe('a year the numbers gave', () => {
  const MOLDAVIA = ['-006', '-007', 'bis-008'];
  const held = { '006': '1984 number', '007': '1984 number', '008': '2005 number' };
  beforeEach(async () => {
    await list(...MOLDAVIA);
    await date();
  });

  it.each([
    ['with the numbers untouched', MOLDAVIA], ['with every part renumbered', ['ter-006', 'ter-007', 'ter-008']],
  ])('stands when UNESCO decides on the site again, %s, and asks nothing', async (_how, refs) => {
    await list(...refs);
    expect(await date({ inscribed: 1984, later: [2005, 2027] })).toMatchObject({ parts: 3, known: 3 });
    expect(await starts()).toEqual(held);
    expect(jev).not.toHaveBeenCalled();
  });

  it('leaves a part seen to arrive known by its arrival', async () => {
    await writeComponentLines(SITE, [...MOLDAVIA, 'ter-009'].map((ref, at) =>
      ({ name: `Part ${ref.split('-')[1]}`, ref: `${SITE}${ref}`, lon: 2 + at / 100, lat: 41 })),
    { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null }, { extension: { year: 2026, recent: true } });
    await date({ inscribed: 1984, later: [2005, 2026] });
    expect(await starts()).toEqual({ ...held, '009': '2026 arrival' });
  });
});

describe('what goes wrong', () => {
  /** The first site only its article can date, and after it one its numbers date. */
  const both = () => datePartsOfExtendedSites(new Map([[String(SITE), YEARS], [String(NEXT), YEARS]]), { userAgent: 'spec' });
  const byNumber = { '001': '1984 number', '002': '2005 number' };
  beforeEach(async () => {
    says = { '001': { y1984: 0.98 }, '002': { y2005: 0.98 } };
    await list('-001', '-002');
    await site(NEXT);
    await listOf(NEXT, ['-001', 'bis-002']);
  });

  it('in one site\'s write leaves the others written, and is counted', async () => {
    vi.mocked(writeStarts).mockRejectedValueOnce(new Error('deadlock detected'));
    expect(await both()).toEqual({ parts: 4, known: 2, unread: 0, why: null, unwritten: 2 });
    expect(await starts()).toEqual({ '001': 'not known', '002': 'not known' });
    expect(await starts(NEXT)).toEqual(byNumber);
    // The next run writes them, from the answers kept.
    expect(await both()).toMatchObject({ known: 4, unwritten: 0 });
    expect(jev).toHaveBeenCalledTimes(1);
  });

  it('in the reading as a whole leaves the years of the numbers written', async () => {
    wikipedia.mockRejectedValue(new Error('connection terminated'));
    expect(await both()).toEqual({ parts: 4, known: 2, unread: 2, why: 'step', unwritten: 0 });
    expect(await starts(NEXT)).toEqual(byNumber);
  });

  it('before anything is read is said, and never thrown', async () => {
    const query = vi.spyOn(pool, 'query').mockImplementation(() => Promise.reject(new Error('statement timeout')));
    const tally = await both().finally(() => query.mockRestore());
    expect(tally).toMatchObject({ parts: 0, failed: true });
  });

  it.each([['between two requests', false], ['during one', true]])('is no failure where a Cancel stops the reading %s', async (_when, throws) => {
    let cancelled = false;
    wikipedia.mockImplementation(async (titles) => {
      cancelled = true;
      if (throws) throw new Error('cancelled');
      const read = new LeadsRead();
      titles.forEach((title) => read.failed.add(title));
      return read;
    });
    expect(await date(YEARS, () => cancelled)).toMatchObject({ known: 0, unread: 2, why: 'cancelled' });
    expect(jev).not.toHaveBeenCalled();
    // Nothing is kept of the article as one Wikipedia has none of, so the next run reads it.
    wikipedia.mockImplementation(async (titles) => {
      const read = new LeadsRead();
      titles.forEach((title) => read.set(title, { wikitext: article!, revid: 1 }));
      return read;
    });
    expect(await date()).toMatchObject({ known: 2, why: null });
  });

  it('never writes over a word a curator gives while the run reads', async () => {
    const answers = jev.getMockImplementation()!;
    jev.mockImplementation(async (...asked) => {
      await curatorSays('002', 1984);
      return answers(...asked);
    });
    expect(await date()).toMatchObject({ parts: 2, known: 2 });
    expect(await starts()).toEqual({ '001': '1984 article', '002': '1984 null' });
  });

  it('counts no year as known where a curator closes the line without one, before the run or while it reads', async () => {
    const close = async (ref: string) => pool.query(
      `UPDATE record_listings SET ended = true, from_year = NULL, from_basis = NULL WHERE record_id = (SELECT id FROM source_records WHERE external_id = $1)`, [`${SITE}-${ref}`]);
    const answers = jev.getMockImplementation()!;
    jev.mockImplementation(async (...asked) => {
      await close('002');
      return answers(...asked);
    });
    expect(await date()).toEqual({ parts: 2, known: 1, unread: 0, why: null, unwritten: 0 });
    vi.mocked(jevConfigured).mockReturnValue(false);
    expect(await date()).toMatchObject({ known: 1, unread: 0 });
    vi.mocked(jevConfigured).mockReturnValue(true);
  });
});

describe('a later run', () => {
  beforeEach(async () => {
    says = { '001': { y1984: 0.97 }, '002': { y2005: 0.98 } };
    await list('-001', '-002');
    await date();
  });

  it('asks again of a list that changed, and not of one only renumbered under the next suffix', async () => {
    await list('bis-001', 'bis-002');
    await date();
    expect(jev).toHaveBeenCalledTimes(1);
    says['003'] = { y2005: 0.97 };
    await list('bis-001', 'bis-002', 'bis-003');
    await date();
    expect(jev).toHaveBeenCalledTimes(2);
    expect(await starts()).toEqual({ '001': '1984 article', '002': '2005 article', '003': '2005 article' });
  });

  it('dates a part it saw arrive by the decision it arrived after, without a question', async () => {
    await writeComponentLines(SITE, ['-001', '-002', 'bis-003'].map((ref, at) =>
      ({ name: `Part ${ref.split('-')[1]}`, ref: `${SITE}${ref}`, lon: 2 + at / 100, lat: 41 })),
    { sourceId: WORLD_HERITAGE_SOURCE_ID, syncLogId: null }, { extension: { year: 2026, recent: true } });
    await date({ inscribed: 1984, later: [2005, 2026] });
    expect(await starts()).toEqual({ '001': '1984 article', '002': '2005 article', '003': '2026 arrival' });
    expect(jev).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => void, string]>([
    ['no key is set', () => vi.mocked(jevConfigured).mockReturnValue(false), 'not-configured'],
    ['the AI spending limit is reached', () => jev.mockRejectedValue(new AISpendingLimitReached('day')), 'spending-limit'],
    ['Jev does not answer', () => jev.mockRejectedValue(new Error('Jev answered 500')), 'failed'],
    ['Wikipedia does not answer', () => { article = null; }, 'articles'],
  ])('keeps the years it has and leaves a new part not known where %s', async (_when, stop, why) => {
    await pool.query('DELETE FROM workbench.article_texts WHERE title = $1', [ARTICLE]);
    stop();
    await list('-001', '-002', '-003');
    expect(await date()).toEqual({ parts: 3, known: 2, unread: 1, why, unwritten: 0 });
    expect(await starts()).toEqual({ '001': '1984 article', '002': '2005 article', '003': 'not known' });
  });

  it('fetches no article where no key is set', async () => {
    vi.mocked(jevConfigured).mockReturnValue(false);
    await pool.query('DELETE FROM workbench.article_texts WHERE title = $1', [ARTICLE]);
    wikipedia.mockClear();
    await date();
    expect(wikipedia).not.toHaveBeenCalled();
  });

  it('is asked again of an answer Jev gave outside its options, the year read before standing', async () => {
    await list('-001', '-002', '-003');
    jev.mockImplementation(async (_state, questions) => ({
      model: JEV_MODEL, inputTokens: 1000, answers: Object.fromEntries(Object.keys(questions).map((key) => [key, { refused: true as const }])),
    }));
    await date();
    await date();
    expect(jev).toHaveBeenCalledTimes(3);
    expect(await starts()).toEqual({ '001': '1984 article', '002': '2005 article', '003': 'not known' });
    const { rows } = await pool.query<{ tokens: number }>('SELECT sum(input_tokens)::int AS tokens FROM workbench.part_year_readings WHERE site = $1', [String(SITE)]);
    expect(rows[0].tokens).toBe(3000);
  });
});
