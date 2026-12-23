/**
 * Tests for the World Heritage picture repair — the half of ADR-0043 that
 * writes now rather than proposing.
 *
 * What is pinned is what the repair refuses to do: empty every row because
 * Wikidata did not answer, and write a file the product may not show.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const client = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../../db/index.js', () => ({
  pool: client,
  inTransaction: (work: (c: typeof client) => Promise<unknown>) => work(client),
}));
vi.mock('./unescoWikidata.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./unescoWikidata.js')>()),
  fetchWorldHeritageFacts: vi.fn(),
}));
vi.mock('./commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));
vi.mock('./imageCredit.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./imageCredit.js')>()),
  readStoredCredits: vi.fn(async () => new Map()),
}));

import { pool } from '../../db/index.js';
import { fetchWorldHeritageFacts, indexWorldHeritageFacts } from './unescoWikidata.js';
import { creditOnFilePage } from './imageCredit.js';
import { runningSyncs } from './types.js';
import { fixUnescoImages, sitesNeedingAPicture } from './unescoImageRepair.js';

const mockedQuery = pool.query as unknown as ReturnType<typeof vi.fn>;
const mockedFacts = fetchWorldHeritageFacts as unknown as ReturnType<typeof vi.fn>;

const PORTAL = 'https://whc.unesco.org/document/141884';
const ROWS = [
  { id: 311, external_id: '1501', name: 'Antequera Dolmens Site', image_url: PORTAL },
  { id: 126, external_id: '292', name: 'Cologne Cathedral', image_url: PORTAL },
];

/** Every site is there to lock, every write lands, and a curator declined a photo only where `declined` says so. */
function answering(declined = false): void {
  mockedQuery.mockImplementation(async (sql: string) => (
    sql.includes('experience_held_decisions')
      ? { rows: declined ? [{}] : [] }
      : { rows: [{ id: 1 }], rowCount: 1 }
  ));
}

/** The statements sent, after the read of the sites. */
const writes = () => mockedQuery.mock.calls.slice(1).map(([sql]) => String(sql));

describe('fixUnescoImages', () => {
  beforeEach(() => {
    mockedQuery.mockReset();
    mockedFacts.mockReset();
    runningSyncs.clear();
    mockedQuery.mockResolvedValueOnce({ rows: ROWS });
    answering();
  });

  it('stops, with the rows as they were, when Wikidata did not answer', async () => {
    // No answer is not "no pictures": read alike, a bad afternoon at the query
    // service would empty every selected row and report the work complete.
    mockedFacts.mockResolvedValueOnce(null);

    await expect(fixUnescoImages(null)).rejects.toThrow(/Wikidata did not answer/);

    expect(writes()).toEqual([]);
    expect(runningSyncs.get(1)?.status).toBe('failed');
    // The repair writes no sync log, so this sentence is the admin's only
    // word that nothing changed and a retry will help: it is reader-facing,
    // and passes through where a library's text would not (#1021).
    expect(runningSyncs.get(1)?.statusMessage).toBe('Wikidata did not answer, so nothing was changed — try again later');
  });

  it('says only where the cause is when something else stops it', async () => {
    mockedFacts.mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:443'));

    await expect(fixUnescoImages(null)).rejects.toThrow('ECONNREFUSED');

    expect(runningSyncs.get(1)?.statusMessage).toBe('the server log has the cause.');
  });

  it('takes a portal picture off a site Wikidata states none for', async () => {
    mockedFacts.mockResolvedValueOnce(indexWorldHeritageFacts([
      { whc: { value: '292' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Dom.jpg' } },
    ]));

    await fixUnescoImages(null);

    const sent = writes();
    expect(sent.filter(sql => sql.includes('image_url = $1'))).toHaveLength(1);
    expect(sent.filter(sql => sql.includes('image_url = NULL'))).toHaveLength(1);
    expect(runningSyncs.get(1)?.statusMessage).toMatch(/1 given a Commons picture, 1 left without one/);
  });

  it('takes a portal picture off a site whose Commons photo a curator declined, and puts none there', async () => {
    answering(true);
    mockedFacts.mockResolvedValueOnce(indexWorldHeritageFacts([
      { whc: { value: '292' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Dom.jpg' } },
    ]));

    await fixUnescoImages(null);

    expect(writes().filter(sql => sql.includes('image_url = $1'))).toHaveLength(0);
    expect(writes().filter(sql => sql.includes('image_url = NULL'))).toHaveLength(2);
  });

  it('credits a picture by its file page where Commons did not say who took it (ADR-0303)', async () => {
    const dom = 'http://commons.wikimedia.org/wiki/Special:FilePath/Dom.jpg';
    mockedFacts.mockResolvedValueOnce(indexWorldHeritageFacts([{ whc: { value: '292' }, image: { value: dom } }]));

    await fixUnescoImages(null);

    const [, params] = mockedQuery.mock.calls.find(([sql]) => String(sql).includes('image_url = $1')) ?? [];
    expect((params as unknown[]).map(String)).toContain(JSON.stringify({ imageCredit: creditOnFilePage(dom) }));
  });

  it('treats a file the product may not show as no picture, not as one', async () => {
    // Wikidata's P18 can carry a PDF; written, the row would be re-selected
    // and re-written on every run.
    mockedFacts.mockResolvedValueOnce(indexWorldHeritageFacts([
      { whc: { value: '292' }, image: { value: 'http://commons.wikimedia.org/wiki/Special:FilePath/Nomination.pdf' } },
    ]));

    await fixUnescoImages(null);

    expect(writes().filter(sql => sql.includes('image_url = $1'))).toHaveLength(0);
    expect(writes().filter(sql => sql.includes('image_url = NULL'))).toHaveLength(2);
  });
});

describe('sitesNeedingAPicture', () => {
  it('selects a row with no picture, or with one the product may not show', () => {
    const rows = [
      { id: 1, external_id: '1', name: 'a', image_url: null },
      { id: 2, external_id: '2', name: 'b', image_url: PORTAL },
      { id: 3, external_id: '3', name: 'c', image_url: 'http://commons.wikimedia.org/wiki/Special:FilePath/C.jpg' },
      { id: 4, external_id: '4', name: 'd', image_url: '/images/experiences/unesco/4.jpg' },
    ];

    expect(sitesNeedingAPicture(rows).map(r => r.id)).toEqual([1, 2]);
  });
});
