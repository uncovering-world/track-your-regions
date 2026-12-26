/**
 * Tests for reading the World Heritage list (#2075).
 *
 * Three things are pinned. The list is UNESCO's `whc001` export, kept as a
 * local copy in `DUMPS_DIR`: a copy in place is read from disk, held to the
 * sha256 recorded when it was fetched, and the portal is asked nothing; one
 * missing or a week old is fetched whole, its sha256 recorded, and the run's
 * row names the list it read. The whole list is one request against
 * `/exports` asking for named fields: the paginated shape it replaced spent
 * thirteen of a 10 000-a-day allowance. And the portal is allowed to have a
 * bad day: one 502 from its front end waits rather than ends the run.
 * Beside them, a record's names and short descriptions are read as plain
 * text once, as the list is read (#1179).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { userAgent } from '../../config/userAgent.js';
import { WaitBudget } from './sourceRetry.js';
import type { SyncProgress } from './types.js';
import { UNESCO_EXPORT_FIELDS } from './unescoFields.js';

/** The ledger's rows of the export, as the first fetch of each file records them. */
const ledger = vi.hoisted(() => ({
  recorded: new Map<string, string>(),
  closed: [] as Array<{ status: string; checksumActual: string | null; error?: string | null; outcome?: string }>,
  copiesRead: [] as Array<[number, string, string]>,
  /** What happens while the fetch's row is opened: another fetch finishing first, in one spec. */
  onOpen: null as (() => void) | null,
}));
/**
 * Whether a read's request timeout runs on the faked clock. Off where a spec
 * reads real files: `runWithTimers` moves the clock while a file read is
 * under way, and a loaded runner's disk is slow enough for the two minutes to
 * pass before the read ends, which aborted the attempt as a timeout on CI.
 */
const clock = vi.hoisted(() => ({ requestTimeout: true }));
vi.mock('./sourceRetry.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sourceRetry.js')>();
  return { ...actual, abortOn: (timeoutMs: number | null, isCancelled?: () => boolean) => actual.abortOn(clock.requestTimeout ? timeoutMs : null, isCancelled) };
});
/** A hook on the run's read of its copy: a build retiring the copy between its verification and its read, in one spec. */
const disk = vi.hoisted(() => ({ onRead: null as ((path: string) => void) | null }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const readFile = ((path: string, ...rest: unknown[]) => {
    disk.onRead?.(String(path));
    return (actual.readFile as (...args: unknown[]) => Promise<unknown>)(path, ...rest);
  }) as typeof actual.readFile;
  return { ...actual, default: { ...actual, readFile }, readFile };
});
vi.mock('../dumps/recordedChecksums.js', () => ({
  withRecordedChecksum: async (file: { fileName: string; checksum: unknown }) => {
    const value = ledger.recorded.get(file.fileName);
    return value ? { ...file, checksum: { kind: 'sha256', value } } : file;
  },
}));
vi.mock('../dumps/ledger.js', () => ({
  BEAT_EVERY_MS: 5000,
  openFetch: async () => { ledger.onOpen?.(); return 41; },
  recordFile: async () => undefined,
  beat: async () => ({ cancelRequested: false }),
  closeBuild: async (_id: number, end: (typeof ledger.closed)[number]) => { ledger.closed.push(end); },
}));
vi.mock('../dumps/runInputs.js', () => ({
  recordCopyRead: async (logId: number, dump: string, date: string) => { ledger.copiesRead.push([logId, dump, date]); },
}));

const { readUnescoRecords, recordAsText } = await import('./unescoApi.js');

/** Every field the run reads, as the portal sends one that is empty. */
const EVERY_FIELD = Object.fromEntries(UNESCO_EXPORT_FIELDS.map((field) => [field, null]));
const RECORDS = JSON.stringify([
  { ...EVERY_FIELD, id_no: '208', name_en: 'Bamiyan Valley', criteria_txt: '(i)(ii)(iii)(iv)' },
]);
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const day = (date: Date) => date.toISOString().slice(0, 10).replaceAll('-', '');
const today = () => day(new Date());
const daysAgo = (days: number) => day(new Date(Date.now() - days * 24 * 60 * 60 * 1000));
/** A `yyyymmdd` as the run's row names it. */
const iso = (date: string) => `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}`;

const ok = (body: string) => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
const httpError = (status: number, headers: Record<string, string> = {}) => new Response('portal said no', { status, headers });
/** A 200 whose body the network cuts, as undici reports a socket closed mid-body. */
const cutBody = () => new Response(new ReadableStream({
  start(controller) {
    controller.error(Object.assign(new TypeError('terminated'), { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) }));
  },
}), { status: 200 });
/** A request that answers nothing until its signal aborts it, as a portal that never answers. */
const hangs = (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
  const signal = init.signal!;
  if (signal.aborted) reject(signal.reason);
  signal.addEventListener('abort', () => reject(signal.reason), { once: true });
});

function makeProgress(): SyncProgress {
  return {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0,
    created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0,
    filtered: 0, errors: 0, currentItem: '', logId: 77, dryRun: false,
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  ledger.recorded.clear();
  ledger.closed = [];
  ledger.copiesRead = [];
  ledger.onOpen = null;
  disk.onRead = null;
  clock.requestTimeout = true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/**
 * Runs the read with the clock moved a second at a time until it settles, so a
 * backoff is waited out. The clock moves on while a real file read is under
 * way, as many seconds as the disk takes, so it is bounded by the spec's own
 * timeout rather than by a count of seconds, and a spec that reads real files
 * runs with the request's timeout off (`clock`).
 */
async function runWithTimers<T>(promise: Promise<T>): Promise<T> {
  let done = false;
  const settled = promise.then(
    (value) => ({ value, error: undefined }),
    (error: unknown) => ({ value: undefined, error }),
  ).finally(() => { done = true; });
  while (!done) await vi.advanceTimersByTimeAsync(1000);
  const outcome = await settled;
  if (outcome.error !== undefined) throw outcome.error;
  return outcome.value as T;
}

describe('the World Heritage list read from its local copy (#2075)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'whc001-'));
    vi.stubEnv('DUMPS_DIR', dir);
    clock.requestTimeout = false;
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the copy in place from DUMPS_DIR, asking the portal nothing, and names it on the run\'s row', async () => {
    const name = `unesco-${daysAgo(2)}-whc001.json`;
    writeFileSync(join(dir, name), RECORDS);
    ledger.recorded.set(name, sha256(RECORDS));

    const records = await readUnescoRecords(makeProgress());

    expect(records.map(r => r.name_en)).toEqual(['Bamiyan Valley']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ledger.closed).toEqual([]);
    expect(ledger.copiesRead).toEqual([[77, 'unesco-whc001', iso(daysAgo(2))]]);
  });

  it('takes today\'s list where this database recorded no sha256 of the copy in place, never fetching one under an older day', async () => {
    // A new database (`db:create`) holds no ledger row of a copy the dumps directory still has.
    writeFileSync(join(dir, `unesco-${daysAgo(2)}-whc001.json`), RECORDS);
    fetchMock.mockResolvedValue(ok(RECORDS));

    await readUnescoRecords(makeProgress());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toEqual([`unesco-${today()}-whc001.json`]);
    expect(ledger.copiesRead).toEqual([[77, 'unesco-whc001', iso(today())]]);
  });

  it('reads in place a copy another fetch verified while this one waited for its row, downloading nothing over it', async () => {
    const name = `unesco-${today()}-whc001.json`;
    ledger.onOpen = () => {
      writeFileSync(join(dir, name), RECORDS);
      ledger.recorded.set(name, sha256(RECORDS));
    };

    const records = await readUnescoRecords(makeProgress());

    expect(records.map(r => r.name_en)).toEqual(['Bamiyan Valley']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ledger.closed).toEqual([expect.objectContaining({ status: 'success', outcome: expect.stringContaining('found in place by sync:unesco') })]);
  });

  it('reads the newer copy where a build retired the verified one before the run read it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const older = `unesco-${daysAgo(2)}-whc001.json`;
    const newer = `unesco-${today()}-whc001.json`;
    writeFileSync(join(dir, older), '[]');
    ledger.recorded.set(older, sha256('[]'));
    disk.onRead = (path) => {
      if (path !== join(dir, older)) return;
      writeFileSync(join(dir, newer), RECORDS);
      ledger.recorded.set(newer, sha256(RECORDS));
      rmSync(join(dir, older));
    };

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records.map(r => r.name_en)).toEqual(['Bamiyan Valley']);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(ledger.copiesRead).toEqual([[77, 'unesco-whc001', iso(today())]]);
  });

  it('fetches the copy when there is none, records its sha256 and keeps it under the day it was taken', async () => {
    fetchMock.mockResolvedValue(ok(RECORDS));

    const records = await readUnescoRecords(makeProgress());

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toEqual([`unesco-${today()}-whc001.json`]);
    expect(ledger.closed).toEqual([expect.objectContaining({ status: 'success', checksumActual: sha256(RECORDS) })]);
  });

  it('takes a new copy once the one in place is a week old, and removes the older one', async () => {
    const old = `unesco-${daysAgo(8)}-whc001.json`;
    writeFileSync(join(dir, old), '[]');
    ledger.recorded.set(old, sha256('[]'));
    fetchMock.mockResolvedValue(ok(RECORDS));

    const records = await readUnescoRecords(makeProgress());

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toEqual([`unesco-${today()}-whc001.json`]);
  });

  describe('where the copy was taken before the run read one of its fields', () => {
    // A field set to undefined is left out of the JSON.
    const BEFORE = JSON.stringify([{ ...EVERY_FIELD, secondary_dates: undefined, id_no: '320', name_en: 'Works of Antoni Gaudí' }]);
    const hold = (name: string) => {
      writeFileSync(join(dir, name), BEFORE);
      ledger.recorded.set(name, sha256(BEFORE));
    };
    beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => undefined); });

    it('takes a new one, however young it is, and names that one on the run\'s row', async () => {
      hold(`unesco-${daysAgo(2)}-whc001.json`);
      fetchMock.mockResolvedValue(ok(RECORDS));

      const records = await readUnescoRecords(makeProgress());

      expect(records.map(r => r.name_en)).toEqual(['Bamiyan Valley']);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(readdirSync(dir)).toEqual([`unesco-${today()}-whc001.json`]);
      expect(ledger.copiesRead.at(-1)).toEqual([77, 'unesco-whc001', iso(today())]);
    });

    it('reads it all the same where it was taken today', async () => {
      hold(`unesco-${today()}-whc001.json`);

      const records = await readUnescoRecords(makeProgress());

      expect(records.map(r => r.name_en)).toEqual(['Works of Antoni Gaudí']);
      expect(fetchMock).not.toHaveBeenCalled();
      // No fetch is opened for it, which a build of the same dump under way would refuse.
      expect(ledger.closed).toEqual([]);
    });
  });

  it('refuses a copy whose bytes are not the sha256 recorded when it was fetched, and takes it again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const name = `unesco-${today()}-whc001.json`;
    writeFileSync(join(dir, name), '[{"id_no":"1","name_en":"edited on disk"}]');
    ledger.recorded.set(name, sha256(RECORDS));
    fetchMock.mockImplementation(async () => ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records.map(r => r.name_en)).toEqual(['Bamiyan Valley']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never records an error the portal answered with a 200 as the copy', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    fetchMock.mockResolvedValueOnce(ok('{"error_code":"ODSQLError"}')).mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(ledger.closed.map(end => end.status)).toEqual(['failed', 'success']);
    expect(ledger.closed[0].checksumActual).toBeNull();
    expect(ledger.closed[0].error).toMatch(/is not the file: it holds object, not the list's array of records/);
    expect(existsSync(join(dir, `unesco-${today()}-whc001.json`))).toBe(true);
  });

  it('closes a fetch whose request timed out as failed, since nobody cancelled it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    clock.requestTimeout = true;
    fetchMock
      .mockImplementationOnce((url: string, init: RequestInit) => { clock.requestTimeout = false; return hangs(url, init); })
      .mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(ledger.closed.map(end => end.status)).toEqual(['failed', 'success']);
  });

  it('takes the export again where the network cut its body, rather than ending the run', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    fetchMock.mockResolvedValueOnce(cutBody()).mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('the World Heritage list read from the portal where no copy is kept', () => {
  beforeEach(() => {
    vi.stubEnv('DUMPS_DIR', '');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  it('takes the whole list in one request, naming the fields it reads', async () => {
    fetchMock.mockResolvedValue(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0][0]);
    // `/exports` and not `/records`: the latter is capped at 100 rows and at
    // offset+limit <= 10000, which makes the whole list 13 calls.
    expect(url).toContain('/exports/json');
    expect(url).not.toContain('/records?');
    // Named fields, because all 54 of them are 24 MB and we read 22 of them —
    // and because a field that does not exist is then a 400 that says so,
    // rather than four years of silently absent criteria.
    expect(decodeURIComponent(url)).toContain('criteria_txt');
    expect(decodeURIComponent(url)).not.toMatch(/select=[^&]*\bcriteria\b(?!_txt)/);
    // And the site's type under the portal's own name for it: `select=source`
    // answers "Unknown field: source" (#1231).
    expect(decodeURIComponent(url)).toMatch(/select=[^&]*\bcategory\b/);
    expect(decodeURIComponent(url)).not.toMatch(/select=[^&]*\bsource\b/);
  });

  it('hands every reader the names as plain text, the feed\'s markup read once (#1610)', async () => {
    fetchMock.mockResolvedValue(ok(JSON.stringify([{ id_no: 52, name_en: 'S<U>G</U>ang Gwaay', name_fr: 'S<U>G</U>ang Gwaay' }, { id_no: 1045, name_en: 'Via Appia. <em>Regina Viarum</em>' }])));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records.map(r => r.name_en)).toEqual(['SG̱ang Gwaay', 'Via Appia. Regina Viarum']);
    expect(records[0].name_fr).toBe('SG̱ang Gwaay');
  });

  it('says who is calling', async () => {
    fetchMock.mockResolvedValue(ok(RECORDS));

    await runWithTimers(readUnescoRecords(makeProgress()));

    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    // The header the one place builds, with the bot marker an unattended
    // request owes the portal (#864), as every dump host gets it.
    expect(init.headers['User-Agent']).toBe(userAgent({ bot: true, purpose: 'public dump builds' }));
  });

  it('names today\'s export on the run\'s row as the list it read', async () => {
    fetchMock.mockResolvedValue(ok(RECORDS));

    await runWithTimers(readUnescoRecords(makeProgress()));

    expect(ledger.copiesRead).toEqual([[77, 'unesco-whc001', iso(today())]]);
  });

  it('waits out a 500 as it waits out a 502: both are the portal\'s trouble', async () => {
    fetchMock.mockResolvedValueOnce(httpError(500)).mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits as long as a 429\'s Retry-After asks', async () => {
    fetchMock.mockResolvedValueOnce(httpError(429, { 'Retry-After': '300' })).mockResolvedValueOnce(ok(RECORDS));
    const budget = new WaitBudget(900000);

    await runWithTimers(readUnescoRecords(makeProgress(), budget));

    expect(budget.remainingMs).toBe(600000);
  });

  it('reads the list again where the network cut its body, rather than ending the run', async () => {
    fetchMock.mockResolvedValueOnce(cutBody()).mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits out a 502 instead of ending the run', async () => {
    fetchMock
      .mockResolvedValueOnce(httpError(502))
      .mockResolvedValueOnce(ok(RECORDS));

    const records = await runWithTimers(readUnescoRecords(makeProgress()));

    expect(records).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('waits out a 429, and says what it read once done', async () => {
    fetchMock
      .mockResolvedValueOnce(httpError(429))
      .mockResolvedValueOnce(ok(RECORDS));
    const progress = makeProgress();

    await runWithTimers(readUnescoRecords(progress));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(progress.statusMessage).toContain('1 records');
  });

  it('does not retry a 400, which no amount of waiting will fix', async () => {
    fetchMock.mockResolvedValue(httpError(400));

    await expect(runWithTimers(readUnescoRecords(makeProgress())))
      .rejects.toThrow(/400/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stops when the run is cancelled, without asking again', async () => {
    fetchMock.mockResolvedValue(httpError(503));
    const progress = makeProgress();
    progress.cancel = true;

    await expect(runWithTimers(readUnescoRecords(progress))).rejects.toThrow(/cancelled/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('spends the run patience, so the portal and Wikidata share one', async () => {
    fetchMock.mockImplementation(async () => httpError(503));
    const budget = new WaitBudget(20000);

    await expect(runWithTimers(readUnescoRecords(makeProgress(), budget)))
      .rejects.toThrow(/min of waiting is spent/);
    expect(budget.remainingMs).toBeLessThan(20000);
  });
});

describe('a World Heritage record read as plain text', () => {
  it('reads its names and its short descriptions, and leaves the rest as sent', () => {
    const read = recordAsText({
      id_no: '157',
      category: 'Cultural',
      name_en: 'S<U>G</U>ang Gwaay',
      short_description_en: '<p>The remains of a <em>Haida</em> village.</p><p>Totem poles.</p>',
      short_description_fr: 'Les vestiges d\'un village <em>haïda</em>.',
      components_list: '[{"name": "S<U>G</U>ang Gwaay"}]',
    });
    expect(read).toMatchObject({
      name_en: 'SG̱ang Gwaay',
      short_description_en: 'The remains of a Haida village.\n\nTotem poles.',
      short_description_fr: 'Les vestiges d\'un village haïda.',
      components_list: '[{"name": "S<U>G</U>ang Gwaay"}]',
    });
  });
});

/** Three sites as the export of 2026-12-15 sends them (#1179). */
describe("a World Heritage record's names read with its components' marks", () => {
  it("writes SG̱ang Gwaay's letter in every language that names it as the English does", () => {
    const read = recordAsText({
      id_no: '157',
      category: 'Cultural',
      name_en: 'SGang Gwaay',
      name_fr: 'SGang Gwaay',
      name_es: 'SGang Gwaay',
      name_ru: 'Остров Энтони',
      components_list: '[{"name": "S<U>G</U>ang Gwaay", "ref": "157", "latitude": 52.095, "longitude": -131.2202778}]',
    });
    expect(read).toMatchObject({ name_en: 'SG̱ang Gwaay', name_fr: 'SG̱ang Gwaay', name_es: 'SG̱ang Gwaay', name_ru: 'Остров Энтони' });
  });

  it("writes Uluṟu-Kata Tjuṯa's letters in the English name, and leaves a translation as sent", () => {
    const read = recordAsText({
      id_no: '447',
      category: 'Mixed',
      name_en: 'Uluru-Kata Tjuta National Park',
      name_fr: "Parc national d'Uluru-Kata Tjuta",
      components_list: '[{"name": "Ulu<U>r</U>u-Kata Tju<U>t</U>a National Park", "ref": "447rev", "latitude": -25.33333333, "longitude": 131.0}]',
    });
    expect(read).toMatchObject({ name_en: 'Uluṟu-Kata Tjuṯa National Park', name_fr: "Parc national d'Uluru-Kata Tjuta" });
  });

  it('leaves a Spanish name that translates the word its component keeps in Portuguese', () => {
    const read = recordAsText({
      id_no: '1620',
      category: 'Cultural',
      name_en: 'Sítio Roberto Burle Marx',
      name_es: 'Sitio Roberto Burle Marx',
      components_list: '[{"name": "Sítio Roberto Burle Marx", "ref": "1620", "latitude": -23.0223777778, "longitude": -43.5462222222}]',
    });
    expect(read).toMatchObject({ name_en: 'Sítio Roberto Burle Marx', name_es: 'Sitio Roberto Burle Marx' });
  });

  it('reads a components list that is not the JSON the export writes as no component', () => {
    const read = recordAsText({ id_no: '157', category: 'Cultural', name_en: 'SGang Gwaay', components_list: '{name: S<U>G</U>ang Gwaay, ref: 157}' });
    expect(read.name_en).toBe('SGang Gwaay');
  });
});
