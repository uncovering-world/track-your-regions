import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The newest dump the host lists (#1583), learnt by the dump worker at most
 * once a day and kept for the backend to read, which never asks the host
 * itself (#2353). The catalog and the database are mocked.
 */

const resolve = vi.hoisted(() => vi.fn());
const writing = vi.hoisted(() => vi.fn());
const fetchText = vi.hoisted(() => vi.fn());
const rows = vi.hoisted(() => new Map<string, { dump: string; newest_date: string | null; writing_date: string | null; asked_at: Date; answered: boolean }>());
vi.mock('./catalog.js', () => ({
  DUMPS: [{ key: 'wikidata-entities' }, { key: 'enwiki-page' }, { key: 'gadm', checksumRecorded: true }],
  // Only a host that states a run's jobs says a run is being written: English Wikipedia's, not Wikidata's.
  dumpNamed: (key: string) => (key === 'enwiki-page' ? { key, resolve, writing } : { key, resolve }),
}));
vi.mock('./fetch.js', () => ({ fetchText, sizeOf: vi.fn() }));
vi.mock('../../db/index.js', () => ({
  pool: {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.startsWith('INSERT')) {
        const [dump, date, writingDate, askedAt, answered] = params as [string, string | null, string | null, Date, boolean];
        rows.set(dump, { dump, newest_date: date, writing_date: writingDate, asked_at: askedAt, answered });
        return { rows: [] };
      }
      return { rows: [...rows.values()] };
    }),
  },
}));

const { askDueDumps, newestDump, newestDumps } = await import('./newestOnHost.js');

const DAY = 24 * 60 * 60 * 1000;
const stop = () => new AbortController().signal;

beforeEach(() => {
  resolve.mockReset();
  writing.mockReset().mockResolvedValue(null);
  fetchText.mockReset();
  rows.clear();
});

describe('the newest dump the host lists', () => {
  it('is asked of the host by the worker once a day per dump, and read by the backend from what it kept', async () => {
    resolve.mockResolvedValue({ date: '2026-10-19' });
    expect(await newestDump('wikidata-entities')).toEqual({ date: null, writing: null, askedAt: null, answered: false });

    await askDueDumps(stop(), () => 0);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(await newestDump('wikidata-entities')).toEqual({ date: '2026-10-19', writing: null, askedAt: new Date(0), answered: true });

    await askDueDumps(stop(), () => DAY - 1);
    expect(resolve).toHaveBeenCalledTimes(2);
    resolve.mockResolvedValue({ date: '2026-11-02' });
    await askDueDumps(stop(), () => DAY);
    expect(resolve).toHaveBeenCalledTimes(4);
    expect((await newestDumps()).get('enwiki-page')).toMatchObject({ date: '2026-11-02', askedAt: new Date(DAY) });
  });

  it("never asks for a newer file of a dump whose sha256 is recorded on its first fetch: GADM's one version, UNESCO's export (#2075)", async () => {
    resolve.mockResolvedValue({ date: '2026-10-19' });
    await askDueDumps(stop(), () => 0);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(await newestDump('gadm')).toEqual({ date: null, writing: null, askedAt: null, answered: false });
  });

  it('keeps the date it knew when the host does not answer, and waits a day before asking again', async () => {
    resolve.mockResolvedValue({ date: '2026-10-19' });
    await askDueDumps(stop(), () => 0);
    resolve.mockRejectedValue(new Error('dumps.wikimedia.org answered 503'));
    await askDueDumps(stop(), () => DAY);
    expect(await newestDump('wikidata-entities')).toEqual({ date: '2026-10-19', writing: null, askedAt: new Date(DAY), answered: false });
    await askDueDumps(stop(), () => DAY + 1);
    expect(resolve).toHaveBeenCalledTimes(4);
  });

  it('keeps a newer run the host is still writing beside the newest finished dump: English Wikipedia on 1 December (#2716)', async () => {
    resolve.mockResolvedValue({ date: '2026-11-01' });
    writing.mockResolvedValue('2026-12-01');
    await askDueDumps(stop(), () => 0);
    expect(await newestDump('enwiki-page')).toEqual({ date: '2026-11-01', writing: '2026-12-01', askedAt: new Date(0), answered: true });
    // Once that run is written it is the newest dump, and nothing is being written.
    resolve.mockResolvedValue({ date: '2026-12-01' });
    writing.mockResolvedValue('2026-12-01');
    await askDueDumps(stop(), () => DAY);
    expect(await newestDump('enwiki-page')).toMatchObject({ date: '2026-12-01', writing: null });
    // A host that does not answer keeps what it said before.
    resolve.mockResolvedValue({ date: '2026-11-01' });
    writing.mockResolvedValue('2026-12-01');
    await askDueDumps(stop(), () => 2 * DAY);
    resolve.mockRejectedValue(new Error('dumps.wikimedia.org answered 503'));
    await askDueDumps(stop(), () => 3 * DAY);
    expect(await newestDump('enwiki-page')).toMatchObject({ date: '2026-11-01', writing: '2026-12-01', answered: false });
  });

  it('reads a listing once in one asking, though both the finished file and the run being written are found through it', async () => {
    fetchText.mockResolvedValue('<a href="20261201/">');
    resolve.mockImplementation(async (read: (url: string) => Promise<string>) => (await read('https://dumps.wikimedia.org/enwiki/'), { date: '2026-11-01' }));
    writing.mockImplementation(async (read: (url: string) => Promise<string>) => (await read('https://dumps.wikimedia.org/enwiki/'), '2026-12-01'));
    await askDueDumps(stop(), () => 0);
    const enwiki = fetchText.mock.calls.filter(([url]) => url === 'https://dumps.wikimedia.org/enwiki/');
    // Wikidata's asking reads it once, English Wikipedia's once for both.
    expect(enwiki).toHaveLength(2);
  });

  it('records each dump as asked when its own asking starts, not when the pass did', async () => {
    let at = 0;
    resolve.mockImplementation(async () => {
      at += 1000;
      return { date: '2026-10-19' };
    });
    await askDueDumps(stop(), () => at);
    expect((await newestDumps()).get('wikidata-entities')?.askedAt).toEqual(new Date(0));
    expect((await newestDumps()).get('enwiki-page')?.askedAt).toEqual(new Date(1000));
  });

  it('records nothing for an asking the worker was stopped in', async () => {
    const stopping = new AbortController();
    resolve.mockImplementation(async () => {
      stopping.abort();
      throw new Error('aborted');
    });
    await askDueDumps(stopping.signal, () => 0);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(await newestDumps()).toEqual(new Map());
  });
});
