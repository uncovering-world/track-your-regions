import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { upsertExperienceRecord, type ExperienceUpsertParams } from './experienceUpsert.js';
import { why } from '@tyr/shared/admission';
import { markNotAdmitted } from './admission.js';
import { countSeenAmongActive, flagMissingExperiences } from './missingDetection.js';
import { lockSourcedExperience } from '../../db/experienceWriter.js';
import { PAIRING_LOCK } from '../../db/locks.js';

/**
 * A run finds its place through its own membership (#1244, ADR-0084), executed
 * against PostgreSQL: the upsert's conflict target, the admission sweep and
 * missing detection all decide which row they touch in SQL, and only the real
 * statements can say which row that was.
 *
 * The fixture is the Louvre as Epic #755 will leave it: one place, written
 * first by Art Museums, carrying a second membership the Archaeology source
 * brought under the same Wikidata item. A place belongs to no source: each run
 * knows it only by its own membership. Ids are the fixture's own, deleted
 * before and after.
 */

const LOUVRE = 9440;
const LOUVRE_QID = 'Q9440001';
const NEW_SITE_QID = 'Q9441001';

let artMuseums = 0;
let archaeology = 0;

const params = (sourceId: number, externalId: string, name: string): ExperienceUpsertParams => ({
  sourceId,
  externalId,
  name,
  nameLocal: { en: name },
  subtitle: null,
  description: null,
  type: null,
  tags: [],
  lon: 2.3376,
  lat: 48.8606,
  imageUrl: null,
  metadata: { wikidataQid: externalId },
});

const ACROPOLIS = 9442;
const ACROPOLIS_QID = 'Q9442001';
const ACROPOLIS_WHC = '9442';

async function clear(): Promise<void> {
  await pool.query(
    `DELETE FROM experiences WHERE id = ANY($1::int[])
        OR id IN (SELECT experience_id FROM source_records WHERE external_id = ANY($2::text[]))`,
    [[LOUVRE, ACROPOLIS], [LOUVRE_QID, NEW_SITE_QID, ACROPOLIS_WHC]],
  );
}

async function sourceNamed(name: string): Promise<{ id: number; kind_id: number }> {
  const result = await pool.query<{ id: number; kind_id: number }>(
    'SELECT id, kind_id FROM experience_sources WHERE name = $1', [name],
  );
  expect(result.rowCount).toBe(1);
  return result.rows[0];
}

beforeEach(async () => {
  await clear();
  const art = await sourceNamed('Art Museums');
  const arch = await sourceNamed('Archaeology');
  artMuseums = art.id;
  archaeology = arch.id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Louvre Museum', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326))`,
    [LOUVRE],
  );
  await pool.query(
    `INSERT INTO source_records
       (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, $4, 'auto', NOW()), ($1, $5, $6, $4, 'auto', NOW())`,
    [LOUVRE, art.kind_id, artMuseums, LOUVRE_QID, arch.kind_id, archaeology],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a run reaches its places through its own membership (ADR-0084)', () => {
  it('creates a place and its membership under the id the source knows it by', async () => {
    const outcome = await upsertExperienceRecord(params(archaeology, NEW_SITE_QID, 'A new site'));

    const membership = await pool.query(
      `SELECT m.experience_id, m.source_id, m.external_id FROM source_records m
        WHERE m.source_id = $1 AND m.external_id = $2`,
      [archaeology, NEW_SITE_QID],
    );
    expect(membership.rows).toEqual([{
      experience_id: outcome.experienceId, source_id: archaeology, external_id: NEW_SITE_QID,
    }]);
  });

  it('waits for a pairing batch that holds the pairing key, so the run never deadlocks with it (#2842)', async () => {
    // A drain's batch holds the key exclusive (PAIRING_LOCK); the run's upsert
    // takes it shared before the place's lock, so it waits for the batch to
    // commit rather than meeting it in a cycle over marks and region keys.
    const batch = await pool.connect();
    let upsert: ReturnType<typeof upsertExperienceRecord> | undefined;
    let unusable: Error | undefined;
    try {
      await batch.query('BEGIN');
      await batch.query('SELECT pg_advisory_xact_lock($1, 0)', [PAIRING_LOCK]);

      let settled = false;
      upsert = upsertExperienceRecord(params(artMuseums, LOUVRE_QID, 'Louvre Museum'));
      void upsert.finally(() => { settled = true; }).catch(() => undefined);
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(settled).toBe(false);

      await batch.query('COMMIT');
      expect((await upsert).experienceId).toBe(LOUVRE);
    } finally {
      // A failed expectation leaves the key held: let it go, so the upsert and the next specs go on.
      unusable = await batch.query('ROLLBACK').then(() => undefined, (error: Error) => error);
      batch.release(unusable);
      await upsert?.catch(() => undefined);
    }
  });

  it('makes a second writer of the same new object wait for the first, then find its place', async () => {
    // Two processes the in-memory guard cannot see. The first has looked the
    // object up and found nothing, and has not written it yet; the second
    // must wait on the source's name for the object rather than find nothing
    // too and insert a place of its own.
    const first = await pool.connect();
    try {
      await first.query('BEGIN');
      expect(await lockSourcedExperience(first, archaeology, NEW_SITE_QID)).toBeNull();

      let settled = false;
      const second = upsertExperienceRecord(params(archaeology, NEW_SITE_QID, 'A new site'))
        .finally(() => { settled = true; });
      await new Promise(resolve => setTimeout(resolve, 300));
      expect(settled).toBe(false);

      const made = await first.query<{ id: number }>(
        `INSERT INTO experiences (name, location)
         VALUES ('A new site', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326)) RETURNING id`,
      );
      await first.query(
        `INSERT INTO source_records (experience_id, kind_id, source_id, external_id)
         SELECT $1, kind_id, id, $2 FROM experience_sources WHERE id = $3`,
        [made.rows[0].id, NEW_SITE_QID, archaeology],
      );
      await first.query('COMMIT');

      expect((await second).experienceId).toBe(made.rows[0].id);
    } finally {
      first.release();
    }
    const places = await pool.query('SELECT DISTINCT experience_id FROM source_records WHERE external_id = $1', [NEW_SITE_QID]);
    expect(places.rowCount).toBe(1);
  });

  it('finds a place another source wrote first, and creates no second one', async () => {
    const outcome = await upsertExperienceRecord(params(archaeology, LOUVRE_QID, 'Louvre Museum'));

    expect(outcome.experienceId).toBe(LOUVRE);
    // A run that missed the membership would have inserted a second place
    // under (Archaeology, the item) beside it.
    const places = await pool.query('SELECT DISTINCT experience_id FROM source_records WHERE external_id = $1', [LOUVRE_QID]);
    expect(places.rows).toEqual([{ experience_id: LOUVRE }]);
  });

  it('holds and claims each source\'s type on its own membership', async () => {
    // The Pantheon's shape: a type in one kind is no answer for another
    // (ADR-0084). Archaeology is gated and the place is visible, so its
    // proposal is held on its own membership; Art Museums' is untouched.
    const types = async () => (await pool.query(
      `SELECT source_id, type FROM source_records WHERE experience_id = $1 ORDER BY source_id`,
      [LOUVRE],
    )).rows;
    const held = await upsertExperienceRecord({ ...params(archaeology, LOUVRE_QID, 'Louvre Museum'), type: 'museum' });
    expect(held.changeSet.heldFields.map(field => field.field)).toContain('type');
    expect(await types()).toEqual([
      { source_id: artMuseums, type: null },
      { source_id: archaeology, type: null },
    ]);

    // A curator's claim on that membership's type meets the next proposal as a
    // conflict, and leaves the other membership alone.
    await pool.query(
      `UPDATE source_records SET type = 'site', curated_fields = '{type}'
        WHERE experience_id = $1 AND source_id = $2`,
      [LOUVRE, archaeology],
    );
    const claimed = await upsertExperienceRecord({ ...params(archaeology, LOUVRE_QID, 'Louvre Museum'), type: 'museum' });
    expect(claimed.changeSet.curatedConflicts.map(field => field.field)).toContain('type');
    expect(await types()).toEqual([
      { source_id: artMuseums, type: null },
      { source_id: archaeology, type: 'site' },
    ]);
  });

  it('keeps admitted the membership the sweep\'s run still names, on that place', async () => {
    await markNotAdmitted(archaeology, [LOUVRE_QID], why('not-in-run'), false, null);

    const memberships = await pool.query(
      `SELECT source_id, admission FROM source_records WHERE experience_id = $1 ORDER BY source_id`,
      [LOUVRE],
    );
    expect(memberships.rows).toEqual([
      { source_id: artMuseums, admission: 'admitted' },
      { source_id: archaeology, admission: 'admitted' },
    ]);
  });

  it('refuses only its own membership when the run stops admitting the place', async () => {
    await markNotAdmitted(archaeology, ['some-other-site'], why('not-in-run'), false, null);

    const memberships = await pool.query(
      `SELECT source_id, admission FROM source_records WHERE experience_id = $1 ORDER BY source_id`,
      [LOUVRE],
    );
    expect(memberships.rows).toEqual([
      { source_id: artMuseums, admission: 'admitted' },
      { source_id: archaeology, admission: 'refused' },
    ]);
  });

  it('counts and names the place by the membership\'s id in missing detection', async () => {
    expect(await countSeenAmongActive(archaeology, [LOUVRE_QID])).toBe(1);

    const named = await flagMissingExperiences(archaeology, 0, true, ['some-other-site']);
    expect(named.filter(change => change.experienceId === LOUVRE)).toEqual([
      expect.objectContaining({ experienceId: LOUVRE, externalId: LOUVRE_QID, changeType: 'missing' }),
    ]);
    const seen = await flagMissingExperiences(archaeology, 0, true, [LOUVRE_QID]);
    expect(seen.some(change => change.experienceId === LOUVRE)).toBe(false);
  });
});

describe('the anchor of a place of several points (ADR-0095)', () => {
  it('is written past the gate on a place readers see and raises no question, where a coordinate of its own is held', async () => {
    const gated = await pool.query<{ requires_curation: boolean }>(
      'SELECT requires_curation FROM experience_sources WHERE id = $1', [archaeology],
    );
    expect(gated.rows[0].requires_curation).toBe(true);
    const created = await upsertExperienceRecord(params(archaeology, NEW_SITE_QID, 'A new site'));
    // Passed by a curator, so a reader sees it and the gate holds what the source changes.
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ lon: number; pointer: number | null }>(
      `SELECT ST_X(e.location) AS lon, m.pending_change_sync_log_id AS pointer
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      // 180 km east: the Danube Limes' anchor moving from Linz to Carnuntum.
      await upsertExperienceRecord(
        { ...params(archaeology, NEW_SITE_QID, 'A new site'), lon: 4.78, locationIsAnchor: true }, { syncLogId: log },
      );
      expect(await state()).toEqual({ lon: 4.78, pointer: null });

      await upsertExperienceRecord(
        { ...params(archaeology, NEW_SITE_QID, 'A new site'), lon: 5.5 }, { syncLogId: log },
      );
      expect(await state()).toEqual({ lon: 4.78, pointer: log });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });
});

describe("a place's name, given its first capital (#2137, ADR-0160)", () => {
  it('is written over a stored lowercase name on a verified place without asking a curator', async () => {
    // Wikidata's English label for Place de la Concorde (Q189503), as the run reads it.
    const created = await upsertExperienceRecord(params(artMuseums, NEW_SITE_QID, 'A new site'));
    // As a run before the rule recorded it: the place shows what is accepted of its record.
    await pool.query(
      `UPDATE source_records SET accepted_name = 'place de la Concorde', curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, artMuseums],
    );
    const gated = (await pool.query<{ r: boolean }>('SELECT requires_curation AS r FROM experience_sources WHERE id = $1', [artMuseums])).rows[0].r;
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [artMuseums],
    )).rows[0].id;
    try {
      await pool.query('UPDATE experience_sources SET requires_curation = TRUE WHERE id = $1', [artMuseums]);
      await upsertExperienceRecord(params(artMuseums, NEW_SITE_QID, 'place de la Concorde'), { syncLogId: log });
      const row = (await pool.query<{ name: string; state: string; pointer: number | null }>(
        `SELECT e.name, m.curation_state AS state, m.pending_change_sync_log_id AS pointer
           FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
          WHERE e.id = $1`,
        [created.experienceId, artMuseums],
      )).rows[0];
      expect(row).toEqual({ name: 'Place de la Concorde', state: 'verified', pointer: null });
    } finally {
      await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [artMuseums, gated]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });
});

describe('a rewrite a visitor would not notice passes the gate (#1353)', () => {
  // Wood Buffalo National Park's picture credit as Commons now reads it: on a
  // place readers see, under a gated source. A site's area re-measured is its
  // inscription's (heritageWrites.ts, #2648).
  const PICTURE = 'https://commons.wikimedia.org/wiki/Special:FilePath/Wood_Buffalo_fixture.jpg';
  const OLD_CREDIT = { author: 'No machine-readable author provided. Ansgar Walk', license: 'CC BY-SA 2.5' };
  const NEW_CREDIT = { author: 'Ansgar Walk', license: 'CC BY-SA 2.5' };
  const site = (metadata: Record<string, unknown>, imageUrl = PICTURE) => ({
    ...params(archaeology, NEW_SITE_QID, 'A new site'), imageUrl, metadata: { wikidataQid: NEW_SITE_QID, ...metadata },
  });

  it('writes a credit re-read for the same file, and asks about one under another licence', async () => {
    const created = await upsertExperienceRecord(site({ imageCredit: OLD_CREDIT }));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ metadata: Record<string, unknown>; pointer: number | null; state: string }>(
      `SELECT e.metadata, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      const passed = await upsertExperienceRecord(site({ imageCredit: NEW_CREDIT }), { syncLogId: log });

      expect(passed.changeSet.heldFields).toEqual([]);
      expect(passed.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['metadata.imageCredit', 'same-file-credit']]);
      // Written, no question raised, and the curator's pass still stands.
      expect(await state()).toMatchObject({
        metadata: expect.objectContaining({ imageCredit: NEW_CREDIT }), pointer: null, state: 'verified',
      });

      // A credit under another licence is asked.
      const relicensed = { ...NEW_CREDIT, license: 'CC BY-SA 4.0' };
      const held = await upsertExperienceRecord(site({ imageCredit: relicensed }), { syncLogId: log });
      expect(held.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.imageCredit']);
      expect(await state()).toMatchObject({ metadata: expect.objectContaining({ imageCredit: NEW_CREDIT }), pointer: log });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes the credit of the picture a place shows where it holds none (#1966)', async () => {
    // Stonehenge: `Stonehenge Total.jpg` shown with no credit, and Stefan Kühn's
    // credit for that file brought by Archaeology.
    const created = await upsertExperienceRecord(site({}));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ credit: unknown; pointer: number | null; state: string }>(
      `SELECT e.metadata -> 'imageCredit' AS credit, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    const kuhn = { author: 'Stefan Kühn', license: 'CC BY-SA 3.0' };
    try {
      const credited = await upsertExperienceRecord(site({ imageCredit: kuhn }), { syncLogId: log });
      expect(credited.changeSet.heldFields).toEqual([]);
      expect(credited.changeSet.changedFields.map(f => [f.field, f.passedTheGate]))
        .toEqual([['metadata.imageCredit', 'same-file-credit']]);
      expect(await state()).toEqual({ credit: kuhn, pointer: null, state: 'verified' });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes the Wikidata item a place holds none of, and asks about another item (#1794)', async () => {
    // Ajanta Caves: made by the UNESCO run, which writes no item, and known to
    // Archaeology by its membership's id.
    const created = await upsertExperienceRecord(site({ wikidataQid: undefined }));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ qid: string | null; pointer: number | null; state: string }>(
      `SELECT e.metadata ->> 'wikidataQid' AS qid, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      expect((await state()).qid).toBeNull();
      const arrived = await upsertExperienceRecord(site({ wikidataQid: 'Q9441' }), { syncLogId: log });
      expect(arrived.changeSet.heldFields).toEqual([]);
      expect(arrived.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['metadata.wikidataQid', 'own-item']]);
      expect(await state()).toEqual({ qid: 'Q9441', pointer: null, state: 'verified' });

      const replaced = await upsertExperienceRecord(site({ wikidataQid: 'Q184427' }), { syncLogId: log });
      expect(replaced.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.wikidataQid']);
      expect(await state()).toEqual({ qid: 'Q9441', pointer: log, state: 'verified' });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes a subtitle where the place holds none, and asks about another subtitle (#1795)', async () => {
    // Ajanta Caves again: the UNESCO run writes its paragraph and no subtitle,
    // and Archaeology brings Wikidata's line.
    const line = '2nd century BCE to 1st century CE Buddhist cave monuments located in Maharashtra, India';
    const created = await upsertExperienceRecord(site({}));
    // The record as the place holds it but for the subtitle: the tests above
    // leave their own item and credit on this fixture.
    const held = (await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    )).rows[0].metadata;
    const record = (subtitle: string) => ({ ...site(held), subtitle });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ subtitle: string | null; pointer: number | null; state: string }>(
      `SELECT e.subtitle, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      expect((await state()).subtitle).toBeNull();
      const arrived = await upsertExperienceRecord(record(line), { syncLogId: log });
      expect(arrived.changeSet.heldFields).toEqual([]);
      expect(arrived.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['subtitle', 'first-subtitle']]);
      expect(await state()).toEqual({ subtitle: line, pointer: null, state: 'verified' });

      const replaced = await upsertExperienceRecord(record('cave monuments'), { syncLogId: log });
      expect(replaced.changeSet.heldFields.map(f => f.field)).toEqual(['subtitle']);
      expect(await state()).toEqual({ subtitle: line, pointer: log, state: 'verified' });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('UPDATE experiences SET subtitle = NULL WHERE id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes an article where the place shows none, and asks about another one (#1964)', async () => {
    // Waltherplatz in Bolzano has no English article, so its first is the German one.
    const GERMAN = 'https://de.wikipedia.org/wiki/Waltherplatz';
    const ITALIAN = 'https://it.wikipedia.org/wiki/Piazza_Walther';
    const created = await upsertExperienceRecord(site({}));
    const stored = (await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    )).rows[0].metadata;
    const record = (wikipediaUrl: string | null) => site({ ...stored, wikipediaUrl });
    await upsertExperienceRecord(record(null));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ article: string | null; pointer: number | null; state: string }>(
      `SELECT e.metadata->>'wikipediaUrl' AS article, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      // The question an earlier run left open closes with the write.
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = $2 WHERE experience_id = $1', [created.experienceId, log]);
      expect((await state()).article).toBeNull();
      const arrived = await upsertExperienceRecord(record(GERMAN), { syncLogId: log });
      expect(arrived.changeSet.heldFields).toEqual([]);
      expect(arrived.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['metadata.wikipediaUrl', 'first-article']]);
      expect(await state()).toEqual({ article: GERMAN, pointer: null, state: 'verified' });

      const replaced = await upsertExperienceRecord(record(ITALIAN), { syncLogId: log });
      expect(replaced.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.wikipediaUrl']);
      expect(await state()).toEqual({ article: GERMAN, pointer: log, state: 'verified' });

      // A curator who said no to the German article is not overruled, and another one is still written.
      await pool.query(`UPDATE experiences SET metadata = metadata || '{"wikipediaUrl": null}' WHERE id = $1`, [created.experienceId]);
      await pool.query(
        `INSERT INTO experience_held_decisions (experience_id, field, answer, value) VALUES ($1, 'metadata.wikipediaUrl', 'refused', to_jsonb($2::text))`,
        [created.experienceId, GERMAN],
      );
      const refused = await upsertExperienceRecord(record(GERMAN), { syncLogId: log });
      expect(refused.changeSet.heldFields.map(f => [f.field, f.new])).toEqual([['metadata.wikipediaUrl', GERMAN]]);
      expect((await state()).article).toBeNull();
      const preview = await upsertExperienceRecord(record(GERMAN), { syncLogId: log, dryRun: true });
      expect(preview.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.wikipediaUrl']);
      await upsertExperienceRecord(record(ITALIAN), { syncLogId: log });
      expect((await state()).article).toBe(ITALIAN);
    } finally {
      await pool.query('DELETE FROM experience_held_decisions WHERE experience_id = $1', [created.experienceId]);
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('UPDATE experiences SET metadata = $2 WHERE id = $1', [created.experienceId, stored]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('takes off a website on a domain a stranger has taken, and asks about the loss of another (#3542)', async () => {
    // The African Renaissance Monument's, which Wikidata still states and which opens a gambling site.
    const TAKEN = 'https://monuraf.net';
    const OWN = 'https://example.org/monument';
    const created = await upsertExperienceRecord(site({}));
    const stored = (await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    )).rows[0].metadata;
    const holds = (website: string) =>
      pool.query('UPDATE experiences SET metadata = $2 WHERE id = $1', [created.experienceId, { ...stored, website }]);
    const website = async () => (await pool.query<{ website: string | null }>(
      `SELECT metadata->>'website' AS website FROM experiences WHERE id = $1`, [created.experienceId],
    )).rows[0].website;
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    try {
      await holds(TAKEN);
      const gone = await upsertExperienceRecord(site({ ...stored, website: TAKEN }), { syncLogId: log });
      expect(gone.changeSet.heldFields).toEqual([]);
      expect(gone.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['metadata.website', 'taken-over-website']]);
      expect(await website()).toBeNull();
      const { rows } = await pool.query(
        `SELECT f.field, f.passed_as FROM experience_sync_change_fields f JOIN experience_sync_changes c ON c.id = f.change_id
          WHERE c.sync_log_id = $1`, [log],
      );
      expect(rows).toEqual([{ field: 'metadata.website', passed_as: 'taken-over-website' }]);

      await holds(OWN);
      const asked = await upsertExperienceRecord(site(stored), { syncLogId: log });
      expect(asked.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.website']);
      expect(await website()).toBe(OWN);
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('UPDATE experiences SET metadata = $2 WHERE id = $1', [created.experienceId, stored]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes a field no reader is shown and a typographic rewrite, and asks about the rest (#1834)', async () => {
    // Gondwana Rainforests of Australia's description, one apostrophe apart, beside
    // a local name no reader is shown.
    const text = 'situated along the Great Escarpment on Australia\u2019s east coast';
    const created = await upsertExperienceRecord(site({}));
    const stored = (await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    )).rows[0].metadata;
    const record = (description: string, nameLocal: Record<string, string>) => ({
      ...site({ ...stored }), description, nameLocal,
    });
    await upsertExperienceRecord(record(text, { ar: 'old' }));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{
      description: string; ar: string; pointer: number | null; state: string;
    }>(
      `SELECT e.description, e.name_local ->> 'ar' AS ar,
              m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2
        WHERE e.id = $1`,
      [created.experienceId, archaeology],
    )).rows[0];
    const straight = text.replace('\u2019', "'");
    try {
      const passed = await upsertExperienceRecord(record(straight, { ar: 'new' }), { syncLogId: log });
      expect(passed.changeSet.heldFields).toEqual([]);
      expect(passed.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([
        ['description', 'typography'], ['nameLocal.ar', 'unseen'],
      ]);
      expect(await state()).toEqual({ description: straight, ar: 'new', pointer: null, state: 'verified' });

      // Another paragraph is asked; the local name beside it is still written.
      const held = await upsertExperienceRecord(record('Another paragraph.', { ar: 'newer' }), { syncLogId: log });
      expect(held.changeSet.heldFields.map(f => f.field)).toEqual(['description']);
      expect(await state()).toEqual({ description: straight, ar: 'newer', pointer: log, state: 'verified' });

      // A curator's claim keeps the local names.
      await pool.query(
        `UPDATE experiences SET curated_fields = '{name_local}' WHERE id = $1`, [created.experienceId],
      );
      const claimed = await upsertExperienceRecord(record(straight, { ar: 'newest' }), { syncLogId: log });
      expect(claimed.changeSet.curatedConflicts.map(f => f.field)).toEqual(['nameLocal.ar']);
      expect((await state()).ar).toBe('newer');
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query(`UPDATE experiences SET curated_fields = '{}', name_local = NULL WHERE id = $1`, [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('writes a type the kind has a word for over any stored type, and asks about a record that proposes none (#1807, ADR-0193)', async () => {
    // A monument the split of Public Art & Monuments left typed `sculpture`:
    // the vocabulary here is Archaeology's, and the stored type is outside it.
    const created = await upsertExperienceRecord(site({}));
    const held = (await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    )).rows[0].metadata;
    const record = (type: string | null) => ({ ...site(held), type, typeVocabulary: ['site', 'museum'] });
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW(), type = 'sculpture'
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode)
       VALUES ($1, 'running', NOW(), 'live') RETURNING id`, [archaeology],
    )).rows[0].id;
    const state = async () => (await pool.query<{ type: string | null; pointer: number | null; state: string }>(
      `SELECT m.type, m.pending_change_sync_log_id AS pointer, m.curation_state AS state
         FROM source_records m WHERE m.experience_id = $1 AND m.source_id = $2`,
      [created.experienceId, archaeology],
    )).rows[0];
    try {
      // A record that proposes no type replaces none, whatever is stored.
      const erased = await upsertExperienceRecord(record(null), { syncLogId: log });
      expect(erased.changeSet.heldFields.map(f => f.field)).toEqual(['type']);
      expect((await state()).type).toBe('sculpture');

      const filed = await upsertExperienceRecord(record('site'), { syncLogId: log });
      expect(filed.changeSet.heldFields).toEqual([]);
      expect(filed.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['type', 'type-outside-vocabulary']]);
      expect(await state()).toEqual({ type: 'site', pointer: null, state: 'verified' });

      // A type moved to another word of the vocabulary is the same place under another filter.
      const retyped = await upsertExperienceRecord(record('museum'), { syncLogId: log });
      expect(retyped.changeSet.heldFields).toEqual([]);
      expect(retyped.changeSet.changedFields.map(f => [f.field, f.passedTheGate])).toEqual([['type', 'type-within-vocabulary']]);
      expect(await state()).toEqual({ type: 'museum', pointer: null, state: 'verified' });
    } finally {
      await pool.query('UPDATE source_records SET pending_change_sync_log_id = NULL WHERE experience_id = $1', [created.experienceId]);
      await pool.query('DELETE FROM experience_sync_changes WHERE sync_log_id = $1', [log]);
      await pool.query('DELETE FROM experience_sync_logs WHERE id = $1', [log]);
    }
  });

  it('asks about a credit that changed its licence, and one beside another picture', async () => {
    const created = await upsertExperienceRecord(site({ imageCredit: OLD_CREDIT }));
    await pool.query(
      `UPDATE source_records SET curation_state = 'verified', published_at = NOW()
        WHERE experience_id = $1 AND source_id = $2`,
      [created.experienceId, archaeology],
    );
    const relicensed = await upsertExperienceRecord(site({ imageCredit: { ...NEW_CREDIT, license: 'CC BY-SA 4.0' } }));
    expect(relicensed.changeSet.heldFields.map(f => f.field)).toEqual(['metadata.imageCredit']);
    const another = await upsertExperienceRecord(site({ imageCredit: NEW_CREDIT }, `${PICTURE.replace('fixture', 'other')}`));
    expect(another.changeSet.heldFields.map(f => f.field)).toEqual(['imageUrl', 'metadata.imageCredit']);
  });
});

describe('a claim on a metadata key (#727, ADR-0077 decision 2)', () => {
  it('keeps the curator\'s value and records it as theirs, while an unclaimed key follows the source', async () => {
    const site = (metadata: Record<string, unknown>) => ({
      ...params(archaeology, NEW_SITE_QID, 'A new site'), metadata: { wikidataQid: NEW_SITE_QID, ...metadata },
    });
    // Created by the run, so its membership is still unread and the gate holds
    // nothing: the write takes the arm that re-applies claimed keys.
    const created = await upsertExperienceRecord(site({
      website: 'https://old.example', wikipediaUrl: 'https://en.wikipedia.org/wiki/Old',
    }));
    await pool.query(
      `UPDATE experiences
          SET metadata = metadata || '{"website": "https://curated.example"}'::jsonb,
              curated_fields = '{metadata.website}'
        WHERE id = $1`,
      [created.experienceId],
    );

    const outcome = await upsertExperienceRecord(site({
      website: 'https://old.example', wikipediaUrl: 'https://en.wikipedia.org/wiki/New',
    }));

    const stored = await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    );
    expect(stored.rows[0].metadata).toMatchObject({
      website: 'https://curated.example', wikipediaUrl: 'https://en.wikipedia.org/wiki/New',
    });
    // The record says what the write did: the website is the curator's, the article applied.
    expect(outcome.changeSet.heldFields).toEqual([]);
    expect(outcome.changeSet.curatedConflicts.map(f => f.field)).toEqual(['metadata.website']);
    expect(outcome.changeSet.changedFields.map(f => f.field)).toEqual(['metadata.wikipediaUrl']);

    // The website cleared: a run that names none leaves the cleared key, so a later run's website is still refused.
    await pool.query(`UPDATE experiences SET metadata = metadata || '{"website": null}' WHERE id = $1`, [created.experienceId]);
    await upsertExperienceRecord(site({}));
    const later = await upsertExperienceRecord(site({ website: 'https://old.example' }));
    expect(later.changeSet.curatedConflicts.map(f => f.field)).toEqual(['metadata.website']);
    const cleared = await pool.query<{ metadata: Record<string, unknown> }>(
      'SELECT metadata FROM experiences WHERE id = $1', [created.experienceId],
    );
    expect(cleared.rows[0].metadata).toHaveProperty('website', null);
  });
});

describe('a field another family of sources brings (ADR-0109, #1534)', () => {
  // The inscription, on the World Heritage membership (#2648), and UNESCO's page, on the place.
  const CRITERIA = ['(i)', '(ii)', '(iii)', '(iv)', '(vi)'];
  const UNESCO_PAGE = 'https://whc.unesco.org/en/list/404';
  const UNESCO_NAMES = { en: 'Acropolis, Athens', fr: "Acropole d'Athènes", ru: 'Афинский Акрополь' };
  const UNESCO_TEXT = 'The Acropolis of Athens and its monuments are universal symbols of the classical spirit.';

  beforeEach(async () => {
    const unesco = await sourceNamed('UNESCO World Heritage Sites');
    const arch = await sourceNamed('Archaeology');
    await pool.query(
      `INSERT INTO experiences (id, name, name_local, description, metadata, location)
       VALUES ($1, 'Acropolis, Athens', $2, $3, $4, ST_SetSRID(ST_MakePoint(23.7262, 37.9715), 4326))`,
      [ACROPOLIS, JSON.stringify(UNESCO_NAMES), UNESCO_TEXT,
        JSON.stringify({ unescoUrl: UNESCO_PAGE, wikidataQid: ACROPOLIS_QID })],
    );
    await pool.query(
      `INSERT INTO source_records
         (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW()), ($1, $5, $6, $7, 'auto', NOW())`,
      [ACROPOLIS, unesco.kind_id, unesco.id, ACROPOLIS_WHC, arch.kind_id, arch.id, ACROPOLIS_QID],
    );
    await pool.query(`INSERT INTO record_rule_reads (record_id, wikidata_classes)
       SELECT id, '{Q570116}' FROM source_records WHERE experience_id = $1 AND external_id = $2`, [ACROPOLIS, ACROPOLIS_QID]);
    await pool.query(
      `INSERT INTO record_heritage_inscriptions (record_id, criteria, area_ha)
       SELECT id, $3, 3.04 FROM source_records WHERE experience_id = $1 AND external_id = $2`,
      [ACROPOLIS, ACROPOLIS_WHC, CRITERIA],
    );
  });

  // The classes are what Archaeology's rule read, kept with its membership (#2650).
  const archaeologyClasses = async () => (await pool.query<{ classes: string[] | null }>(
    `SELECT r.wikidata_classes AS classes FROM source_records m JOIN record_rule_reads r ON r.record_id = m.id
      WHERE m.experience_id = $1 AND m.external_id = $2`, [ACROPOLIS, ACROPOLIS_QID],
  )).rows[0]?.classes;

  const inscription = async () => (await pool.query<{ criteria: string[] | null }>(
    `SELECT i.criteria FROM source_records m JOIN record_heritage_inscriptions i ON i.record_id = m.id
      WHERE m.experience_id = $1 AND m.external_id = $2`,
    [ACROPOLIS, ACROPOLIS_WHC],
  )).rows[0]?.criteria;

  const stored = async () => (await pool.query<{
    name_local: Record<string, string>; description: string | null; metadata: Record<string, unknown>;
  }>('SELECT name_local, description, metadata FROM experiences WHERE id = $1', [ACROPOLIS])).rows[0];
  const proposed = (outcome: Awaited<ReturnType<typeof upsertExperienceRecord>>) =>
    [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].map(f => f.field);

  it('is neither written nor proposed by an Archaeology run on a World Heritage site', async () => {
    const outcome = await upsertExperienceRecord({
      ...params(archaeology, ACROPOLIS_QID, 'Acropolis, Athens'),
      nameLocal: { en: 'Acropolis of Athens' },
      lon: 23.7262,
      lat: 37.9715,
      metadata: { wikidataQid: ACROPOLIS_QID },
      ruleReads: { wikidataClasses: ['Q570116', 'Q839954'] },
    });

    expect(await stored()).toMatchObject({
      name_local: UNESCO_NAMES, description: UNESCO_TEXT, metadata: { unescoUrl: UNESCO_PAGE },
    });
    expect(await inscription()).toEqual(CRITERIA);
    expect(await archaeologyClasses()).toEqual(['Q570116', 'Q839954']);
    expect(proposed(outcome)).not.toEqual(expect.arrayContaining(['nameLocal.fr']));
    for (const field of ['description', 'metadata.unescoUrl', 'heritage.criteria', 'heritage.listing']) {
      expect(proposed(outcome)).not.toContain(field);
    }
  });

  it('is neither written nor proposed by a UNESCO run, the other way round', async () => {
    const unesco = await sourceNamed('UNESCO World Heritage Sites');
    await upsertExperienceRecord({
      ...params(unesco.id, ACROPOLIS_WHC, 'Acropolis, Athens'),
      nameLocal: UNESCO_NAMES,
      description: UNESCO_TEXT,
      lon: 23.7262,
      lat: 37.9715,
      metadata: { unescoUrl: UNESCO_PAGE },
    });

    expect((await stored()).metadata).toMatchObject({ wikidataQid: ACROPOLIS_QID, unescoUrl: UNESCO_PAGE });
    // A run that read no inscription leaves the one held as it stands.
    expect(await inscription()).toEqual(CRITERIA);
    expect(await archaeologyClasses()).toEqual(['Q570116']);
  });

  it('follows the run again, through the gate, once the other family no longer lists the place', async () => {
    await pool.query(
      `UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1 AND external_id = $2`,
      [ACROPOLIS, ACROPOLIS_WHC],
    );
    const outcome = await upsertExperienceRecord({
      ...params(archaeology, ACROPOLIS_QID, 'Acropolis, Athens'),
      lon: 23.7262,
      lat: 37.9715,
      metadata: { wikidataQid: ACROPOLIS_QID },
    });

    // The place readers see is behind Archaeology's gate: the run's view is a
    // proposal again. The inscription is no field of the place, so no run of
    // another kind proposes it away (#2648).
    expect(proposed(outcome)).toEqual(expect.arrayContaining(['nameLocal.fr']));
    expect(proposed(outcome)).not.toContain('heritage.listing');
  });
});

/**
 * A place's own website is never UNESCO's page about it (#1851), and UNESCO's
 * page is UNESCO's run's alone. Wikidata gives Gelati Monastery's item the
 * World Heritage Centre's page as its official website; migration 107 had
 * moved such addresses into `unescoUrl`, on places no UNESCO membership holds
 * (Khajuraho's place of worship). The Louvre fixture stands in, with no UNESCO
 * membership and the page in `unescoUrl`.
 */
describe("a World Heritage Centre page offered as a place's website (#1851)", () => {
  const PAGE = 'https://whc.unesco.org/en/list/600';

  it('is not written, and the page UNESCO\'s run wrote is neither removed nor asked about', async () => {
    await pool.query(
      `UPDATE experiences SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('unescoUrl', $2::text) WHERE id = $1`, [LOUVRE, PAGE],
    );
    const outcome = await upsertExperienceRecord({
      ...params(archaeology, LOUVRE_QID, 'Louvre Museum'),
      metadata: { wikidataQid: LOUVRE_QID, website: 'http://whc.unesco.org/en/list/600' },
    });

    const fields = [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].map(f => f.field);
    expect(fields).not.toContain('metadata.website');
    expect(fields).not.toContain('metadata.unescoUrl');
    const stored = await pool.query<{ metadata: Record<string, unknown> }>('SELECT metadata FROM experiences WHERE id = $1', [LOUVRE]);
    expect(stored.rows[0].metadata).toMatchObject({ unescoUrl: PAGE });
    expect(stored.rows[0].metadata).not.toHaveProperty('website');
  });

  it("writes a website of the place's own", async () => {
    const outcome = await upsertExperienceRecord({
      ...params(archaeology, LOUVRE_QID, 'Louvre Museum'),
      metadata: { wikidataQid: LOUVRE_QID, website: 'https://www.louvre.fr/' },
    });

    const fields = [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].map(f => f.field);
    expect(fields).toContain('metadata.website');
  });
});

describe("each source's outline is its record's, and the place shows one (ADR-0232 decision 2, ADR-0146)", () => {
  // Two squares around the Louvre: the outline the Archaeology run draws, and
  // another a second extent-reading source might propose.
  const DRAWN = 'POLYGON((2.335 48.859, 2.340 48.859, 2.340 48.862, 2.335 48.862, 2.335 48.859))';
  const OTHER = 'POLYGON((2.333 48.858, 2.342 48.858, 2.342 48.863, 2.333 48.863, 2.333 48.858))';
  const OSM = { verdict: 'ruin', extentFrom: 'way/9440', readAt: '2026-10-30T09:00:00.000Z' };
  /** The outline the place shows, the source whose record gives it, and its area. */
  const outline = async () => (await pool.query<{ drawn: boolean; owner: number | null; area: number | null }>(
    `SELECT e.boundary IS NOT NULL AS drawn, r.source_id AS owner, e.area_km2 AS area
       FROM experiences e
       LEFT JOIN record_geometries g ON g.id = e.boundary_view_id
       LEFT JOIN source_records r ON r.id = g.record_id
      WHERE e.id = $1`, [LOUVRE],
  )).rows[0];
  /** The sources holding an outline of the place, shown or not. */
  const views = async () => (await pool.query<{ source_id: number }>(
    `SELECT r.source_id FROM record_geometries g JOIN source_records r ON r.id = g.record_id
      WHERE g.experience_id = $1 AND g.role = 'outline' ORDER BY r.source_id`, [LOUVRE],
  )).rows.map(row => row.source_id);
  const boundaryChanged = (outcome: Awaited<ReturnType<typeof upsertExperienceRecord>>) =>
    [...outcome.changeSet.changedFields, ...outcome.changeSet.heldFields].some(f => f.field === 'boundary');
  const draw = (wkt: string | null, sourceId = archaeology) => ({
    ...params(sourceId, LOUVRE_QID, 'Louvre Museum'), boundaryWkt: wkt, readsExtents: true,
    metadata: { wikidataQid: LOUVRE_QID, osm: OSM },
  });

  it('is written on the run\'s record with what it was read from, and copied into the place', async () => {
    await upsertExperienceRecord(draw(DRAWN));
    expect(await outline()).toMatchObject({ drawn: true, owner: archaeology });
    const view = (await pool.query(
      `SELECT object_refs, door, read_at FROM record_geometries WHERE experience_id = $1 AND role = 'outline'`, [LOUVRE],
    )).rows[0];
    expect(view).toEqual({ object_refs: ['way/9440'], door: 'local', read_at: new Date(OSM.readAt) });
  });

  it('is kept by a run whose source reads no extents, which reports no change to it', async () => {
    await upsertExperienceRecord(draw(DRAWN));

    // The Art Museums run on the same place: it writes the place and sends no outline.
    const plain = await upsertExperienceRecord(params(artMuseums, LOUVRE_QID, 'Louvre Museum'));
    expect(await outline()).toMatchObject({ drawn: true, owner: archaeology });
    expect(boundaryChanged(plain)).toBe(false);
    // And a preview of that run says the same.
    const preview = await upsertExperienceRecord(params(artMuseums, LOUVRE_QID, 'Louvre Museum'), { dryRun: true });
    expect(boundaryChanged(preview)).toBe(false);
  });

  it("is never another source's to replace or clear: each writes its own, and the place shows the first in display order", async () => {
    await upsertExperienceRecord(draw(DRAWN));
    const area = (await outline()).area;

    // Art Museums comes before Archaeology in display order, so its outline is the one shown.
    const other = await upsertExperienceRecord(draw(OTHER, artMuseums));
    expect(boundaryChanged(other)).toBe(true);
    expect(await views()).toEqual([artMuseums, archaeology].sort((x, y) => x - y));
    expect(await outline()).toMatchObject({ drawn: true, owner: artMuseums });

    // Art Museums no longer reads one: Archaeology's is shown again, as it was.
    await upsertExperienceRecord(draw(null, artMuseums));
    expect(await outline()).toMatchObject({ drawn: true, owner: archaeology, area });

    // OpenStreetMap no longer outlines the site: its own run removes it, and the place shows none.
    const cleared = await upsertExperienceRecord(draw(null));
    expect(await outline()).toEqual({ drawn: false, owner: null, area: null });
    expect(boundaryChanged(cleared)).toBe(true);
  });

  it("writes its own outline past a curator's claim on another source's, and files it as written, not as a conflict", async () => {
    await upsertExperienceRecord(draw(DRAWN));
    await upsertExperienceRecord(draw(OTHER, artMuseums));
    await pool.query(`UPDATE experiences SET curated_fields = '{boundary}' WHERE id = $1`, [LOUVRE]);

    // Archaeology re-traces its own outline while the place shows Art Museums' under the claim.
    const retraced = await upsertExperienceRecord(draw(OTHER));
    expect(await outline()).toMatchObject({ drawn: true, owner: artMuseums });
    expect(retraced.changeSet.changedFields.map(field => field.field)).toContain('boundary');
    expect(retraced.changeSet.curatedConflicts.map(field => field.field)).not.toContain('boundary');
  });

  it('goes with the membership that leaves the place', async () => {
    await upsertExperienceRecord(draw(DRAWN));
    await pool.query('DELETE FROM source_records WHERE experience_id = $1 AND source_id = $2', [LOUVRE, archaeology]);
    expect(await outline()).toEqual({ drawn: false, owner: null, area: null });
  });

  it('keeps what OpenStreetMap said beside the outline the place shows, even once its drawer delisted the place', async () => {
    await upsertExperienceRecord(draw(DRAWN));
    // Archaeology stops listing the place; its membership stays, marked missing.
    await pool.query(
      'UPDATE source_records SET missing_since = NOW() WHERE experience_id = $1 AND source_id = $2', [LOUVRE, archaeology],
    );
    await upsertExperienceRecord(params(artMuseums, LOUVRE_QID, 'Louvre Museum'));
    const kept = (await pool.query<{ osm: unknown; drawn: boolean }>(
      "SELECT metadata -> 'osm' AS osm, boundary IS NOT NULL AS drawn FROM experiences WHERE id = $1", [LOUVRE],
    )).rows[0];
    expect(kept).toEqual({ osm: OSM, drawn: true });
  });

  it("keeps the note under the drawer's own source when that run reads no extents (Archaeology's museum door)", async () => {
    await upsertExperienceRecord(draw(DRAWN));
    await upsertExperienceRecord(params(archaeology, LOUVRE_QID, 'Louvre Museum'));
    const kept = (await pool.query<{ osm: unknown; drawn: boolean }>(
      "SELECT metadata -> 'osm' AS osm, boundary IS NOT NULL AS drawn FROM experiences WHERE id = $1", [LOUVRE],
    )).rows[0];
    expect(kept).toEqual({ osm: OSM, drawn: true });
  });

  it('is shown on a place a run creates with one', async () => {
    const created = await upsertExperienceRecord({ ...draw(DRAWN), externalId: NEW_SITE_QID, name: 'A new site' });
    const row = (await pool.query<{ owner: number | null }>(
      `SELECT r.source_id AS owner FROM experiences e
         JOIN record_geometries g ON g.id = e.boundary_view_id JOIN source_records r ON r.id = g.record_id
        WHERE e.id = $1`, [created.experienceId],
    )).rows[0];
    expect(row.owner).toBe(archaeology);
  });
});
