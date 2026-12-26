import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PoolClient } from 'pg';
import { LIFE_HOMES_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../db/index.js';
import { PAIRING_LOCK } from '../../db/locks.js';
import { setListed } from '../../testSupport/listings.js';
import type { RecordPeriods, SourcedDate } from '../../db/placePeriodsWriter.js';
import { upsertExperienceRecord, type ExperienceUpsertParams, type UpsertOptions } from './experienceUpsert.js';
import { writeHeldHistory } from './heldHistory.js';
import type { HeritageReading } from './heritageWrites.js';
import { worshipSource } from './worshipSyncService.js';
import { getSyncStatus, orchestrateSync } from './syncOrchestrator.js';
import type { SyncServiceConfig } from './syncContract.js';

// The steps after the changeset that read outside services: none of them writes a place.
vi.mock('./visit/visitQuestions.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./visit/visitQuestions.js')>(),
  askVisitQuestions: vi.fn().mockResolvedValue(undefined),
}));

/**
 * A trial run writes a place as the run does and takes it back (#3659,
 * ADR-0020 decision 4), against PostgreSQL, which alone knows what it refuses
 * and what a rollback leaves.
 *
 * The fixture is what a run of Places of worship, a gated source, meets: a
 * place it holds and no reader sees, one a reader sees, one another source
 * holds under the same item, and none. Ids are the fixture's own, deleted
 * before and after.
 */

const [UNREAD, SEEN, JOINED, FORMER] = [365901, 365902, 365903, 365904];
const itemOf = (place: number) => `Q${place}001`;
const NEW_ITEM = 'Q365900001';
const HOUSE = 'Q365905001';
const ITEMS = [UNREAD, SEEN, JOINED].map(itemOf).concat(NEW_ITEM, HOUSE);

let worship = 0;
let archaeology = 0;
let lifeHomes = 0;
let log = 0;

const at = (year: number, rest: Partial<SourcedDate> = {}): SourcedDate =>
  ({ year, month: null, day: null, span: null, circa: false, property: 'P571', statement: null, ...rest });

/** What the run brings of the item: another name, subtitle and coordinate than the fixture holds. */
const params = (externalId: string, overrides: Partial<ExperienceUpsertParams> = {}): ExperienceUpsertParams => ({
  sourceId: worship,
  externalId,
  name: 'Church of Saint Sava',
  nameLocal: { en: 'Church of Saint Sava' },
  subtitle: 'Serbian Orthodox church in Belgrade',
  description: null,
  type: 'church',
  tags: ['church'],
  lon: 20.4689,
  lat: 44.7981,
  imageUrl: null,
  metadata: { wikidataQid: externalId, sitelinksCount: 60 },
  tier: 'world',
  makers: [{ item: 'Q365900901', label: 'Aleksandar Deroko', role: 'architect' }],
  ruleReads: { wikidataClasses: ['Q16970'], artworkCount: 0, totalArtworkSitelinks: 0 },
  ...overrides,
});

const BUILT: RecordPeriods = { stood: [{ from: at(1935), ended: false, until: null, ending: null, what: null }], used: [] };
const optionsFor = (externalId: string, dryRun: boolean): UpsertOptions =>
  ({ dryRun, syncLogId: log, lifetimes: new Map([[externalId, { place: BUILT }]]) });

/**
 * Every table of the schema with its row count and a hash of its rows' text,
 * so a row left behind in any of them, a trigger's included, is seen.
 */
async function contents(): Promise<Record<string, string>> {
  const tables = (await pool.query<{ name: string }>(
    `SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1`,
  )).rows;
  const held: Record<string, string> = {};
  for (const { name } of tables) {
    const { rows: [row] } = await pool.query<{ n: string; hash: string | null }>(
      `SELECT count(*) AS n, md5(string_agg(md5(t::text), '' ORDER BY md5(t::text))) AS hash FROM public.${name} t`,
    );
    held[name] = `${row.n} ${row.hash}`;
  }
  return held;
}

/** The tables whose rows two readings hold differently. */
const changedTables = (before: Record<string, string>, after: Record<string, string>) =>
  Object.keys(after).filter(name => before[name] !== after[name]);

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[]))`,
    [[UNREAD, SEEN, JOINED, FORMER], ITEMS],
  );
  await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
}

async function place(id: number, sourceId: number, externalId: string, state: 'pending' | 'auto'): Promise<number> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, 'Temple of Saint Sava', ST_SetSRID(ST_MakePoint(20.46, 44.79), 4326))`, [id],
  );
  return (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, reported_location)
     SELECT $1, kind_id, id, $3, $4::varchar, CASE WHEN $4::varchar = 'auto' THEN NOW() END, 'Temple of Saint Sava',
            ST_SetSRID(ST_MakePoint(20.46, 44.79), 4326)
       FROM experience_sources WHERE id = $2 RETURNING id`,
    [id, sourceId, externalId, state],
  )).rows[0].id;
}

beforeEach(async () => {
  const sources = (await pool.query<{ id: number; name: string; requires_curation: boolean }>(
    'SELECT id, name, requires_curation FROM experience_sources',
  )).rows;
  const named = (name: string) => sources.find(source => source.name === name)!;
  expect(named('Places of worship').requires_curation).toBe(true);
  worship = named('Places of worship').id;
  archaeology = named('Archaeology').id;
  lifeHomes = LIFE_HOMES_SOURCE_ID;
  await clear();
  log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'preview') RETURNING id`, [worship],
  )).rows[0].id;
  await place(UNREAD, worship, itemOf(UNREAD), 'pending');
  await place(SEEN, worship, itemOf(SEEN), 'auto');
  await place(JOINED, archaeology, itemOf(JOINED), 'auto');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a trial run of one place (#3659)', () => {
  it.each([
    ['a new place', NEW_ITEM, 'created', false],
    ['a changed place no reader sees yet', itemOf(UNREAD), 'updated', false],
    ['a place whose name is held for a curator', itemOf(SEEN), 'updated', true],
    ['a place joined by its item', itemOf(JOINED), 'updated', true],
  ])('leaves %s as it was in every table, and says what the run then does', async (_, item, does, nameHeld) => {
    const before = await contents();
    const trial = await upsertExperienceRecord(params(item), optionsFor(item, true));
    expect(changedTables(before, await contents())).toEqual([]);

    const run = await upsertExperienceRecord(params(item), optionsFor(item, false));
    // The same call with nothing taken back does write: the comparison above sees it.
    expect(changedTables(before, await contents())).toContain('source_records');

    expect(run.changeSet.changeType).toBe(does);
    expect(run.changeSet.heldFields.some(({ field }) => field === 'name')).toBe(nameHeld);
    // A place that is not there yet has no id a caller may keep, and a trial moves no ground.
    expect(trial).toEqual({ ...run, experienceId: does === 'created' ? 0 : run.experienceId, groundMoved: false });
  });

  it('is refused by a CHECK with the reason the run is refused with', async () => {
    // The table holds a person's article only where it is Wikipedia's.
    const house = params(HOUSE, {
      sourceId: lifeHomes, type: null, makers: undefined, tier: undefined, ruleReads: undefined,
      subjects: { commemorates: { via: 'life-house', subjects: [{ item: 'Q9036', label: 'Nikola Tesla', articleUrl: 'https://example.org/Tesla', readFrom: 'statement', statement: 'Q9036$74CD6F98-571E-4795-8495-4B28FE4B2E30' }] }, depicts: null },
    });
    const before = await contents();
    const refusal = async (dryRun: boolean) =>
      upsertExperienceRecord(house, { dryRun, syncLogId: log }).then(() => null, (error: Error) => error.message);

    const trial = await refusal(true);
    expect(trial).toContain('experience_subjects_article_url_check');
    expect(trial).toBe(await refusal(false));
    expect(changedTables(before, await contents())).toEqual([]);
  });

  it('is refused by a trigger that waits for the commit, as the run is', async () => {
    // The schema's own waiting refusals stand behind a writer that asks first, so the fixture brings one.
    await pool.query(`CREATE FUNCTION trial_fixture_refuses() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'refused at the commit: %', NEW.external_id; END $$`);
    await pool.query(`CREATE CONSTRAINT TRIGGER trial_fixture_waits AFTER INSERT ON source_records DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW WHEN (NEW.external_id = '${NEW_ITEM}') EXECUTE FUNCTION trial_fixture_refuses()`);
    try {
      const refusal = `refused at the commit: ${NEW_ITEM}`;
      await expect(upsertExperienceRecord(params(NEW_ITEM), optionsFor(NEW_ITEM, true))).rejects.toThrow(refusal);
      await expect(upsertExperienceRecord(params(NEW_ITEM), optionsFor(NEW_ITEM, false))).rejects.toThrow(refusal);
    } finally {
      await pool.query('DROP TRIGGER trial_fixture_waits ON source_records');
      await pool.query('DROP FUNCTION trial_fixture_refuses()');
    }
  });

  it('leaves the history of a site held as former unwritten, and says what the run writes', async () => {
    const liverpool: HeritageReading = {
      criteria: ['(ii)', '(iii)', '(iv)'], areaHa: 136,
      listing: { from: at(2004), ended: true, until: at(2021, { month: 7, day: 21 }), ending: 'delisted' },
      openStay: null,
      stated: [{ from: at(2012), ended: false, until: null }],
    };
    const recordId = await place(FORMER, 1, String(FORMER), 'auto');
    await setListed([recordId], 'former', 'delisted');
    const site = { recordId, experienceId: FORMER };

    const before = await contents();
    const trial = await writeHeldHistory(site, liverpool, { dryRun: true });
    expect(changedTables(before, await contents())).toEqual([]);
    expect(trial).toEqual(await writeHeldHistory(site, liverpool));
    expect(changedTables(before, await contents())).toContain('record_listings');
  });
});

describe('a trial run beside other writers', () => {
  /** Resolves once `n` connections wait for a lock. */
  async function waiting(n: number): Promise<void> {
    for (let tries = 0; tries < 200; tries += 1) {
      const { rows: [found] } = await pool.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      );
      if (found.n >= n) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw new Error(`${n} connections never waited for a lock`);
  }

  it('makes a curator\'s write and a pairing batch wait, and lets both through', async () => {
    const connections: PoolClient[] = [await pool.connect(), await pool.connect()];
    const [gate, batch] = connections;
    const started: Promise<unknown>[] = [];
    try {
      // The place's region key, which the trial asks for once it holds the place and the pairing key.
      await gate.query('BEGIN');
      await gate.query('SELECT pg_advisory_xact_lock(1197, $1::integer % 1024)', [UNREAD]);
      const trial = upsertExperienceRecord(params(itemOf(UNREAD)), optionsFor(itemOf(UNREAD), true));
      started.push(trial);
      await waiting(1);
      const curator = pool.query('UPDATE experiences SET description = $2 WHERE id = $1 RETURNING name', [UNREAD, 'A curator wrote this.']);
      started.push(curator);
      await batch.query('BEGIN');
      const drain = batch.query('SELECT pg_advisory_xact_lock($1, 0)', [PAIRING_LOCK]);
      started.push(drain);
      await waiting(3);

      await gate.query('COMMIT');
      expect((await trial).changeSet.changeType).toBe('updated');
      await drain;
      await batch.query('COMMIT');
      expect((await curator).rows).toEqual([{ name: 'Temple of Saint Sava' }]);
    } finally {
      await gate.query('ROLLBACK');
      await Promise.allSettled(started);
      await batch.query('ROLLBACK');
      for (const connection of connections) connection.release();
    }
  });
});

describe('a trial run of an import (#3659)', () => {
  it('counts the place the database refuses as an error and names it, and writes neither it nor the place beside it', async () => {
    type Item = Parameters<ReturnType<typeof worshipSource>['processItem']>[0];
    const church = (qid: string, label: string): Item => ({
      qid, label, description: 'church', lat: 44.7981, lon: 20.4689, imageUrl: null, itemPictures: [],
      sitelinks: 60, type: 'church', classes: ['Q16970'], artworks: [], articleUrl: null, website: null, makers: [],
    } as unknown as Item);
    // A name longer than the 500 characters a place's name may have.
    const items = [church(HOUSE, 'Church '.repeat(80)), church(NEW_ITEM, 'Church of Saint Sava')];
    const source: SyncServiceConfig<Item> = {
      ...worshipSource(() => Promise.reject(new Error('the spec hands the run its items')), {}),
      fetchItems: () => Promise.resolve({ items, fetchedCount: items.length }),
      recomputesMembership: false,
      lifetimeItem: undefined,
    };
    const before = await contents();
    await orchestrateSync(source, null, { dryRun: true });
    const status = getSyncStatus(worship)!;
    try {
      expect(status).toMatchObject({ created: 1, errors: 1 });
      const kept = (await pool.query(
        'SELECT mode, total_created, total_errors, error_details FROM experience_sync_logs WHERE id = $1', [status.logId],
      )).rows[0];
      expect(kept).toEqual({
        mode: 'preview', total_created: 1, total_errors: 1,
        error_details: [{ externalId: HOUSE, error: expect.stringContaining('value too long for type character varying(500)') }],
      });
      // What a trial run keeps: its log, its changeset and the mark either leaves on the review queue's kept keys.
      const own = ['experience_sync_changes', 'experience_sync_change_fields', 'experience_sync_logs', 'review_queue_dirty'];
      expect(changedTables(before, await contents()).filter(name => !own.includes(name))).toEqual([]);
      expect((await pool.query('SELECT experience_id, change_type FROM experience_sync_changes WHERE sync_log_id = $1 ORDER BY 2', [status.logId])).rows)
        .toContainEqual({ experience_id: null, change_type: 'created' });
    } finally {
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [status.logId]);
    }
  });
});
