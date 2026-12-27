import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines, writeLineItems } from '../../services/sync/componentLineWriter.js';
import { writeComponentContents } from '../../services/sync/componentContentWriter.js';
import { getExperienceLocations } from './experienceLocationController.js';
import { correctPlace } from './placeCorrectionController.js';
import { editExperience } from './curationEditController.js';
import { claimRecordItem, releaseRecordItem } from './componentItemAnswers.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writeHeldLineFields, writePartPlaceFields } from '../../db/partFieldsWriter.js';
import { editExperienceBodySchema, experienceLocationsQuerySchema } from '../../types/index.js';

/**
 * A curator's correction of a serial site's part writes the part's own fields
 * (ADR-0156 decision 3), against PostgreSQL: the line under the Luxor
 * Temple's name is its part's subtitle, claimed there, so the next run keeps
 * it, and the site's read serves it as the part's description.
 */

const THEBES = 9985;
const KARNAK = { name: 'Temple of Karnak', ref: '87-001', lon: 32.6573, lat: 25.7188 };
const LUXOR = { name: 'Luxor Temple', ref: '87-002', lon: 32.6390, lat: 25.6995 };
const ADMIN = '00000000-0000-4000-8000-000000009970';

let run: { sourceId: number; syncLogId: number | null };
let adminId = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [THEBES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [THEBES]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [THEBES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN]);
}

const luxor = async () => (await pool.query<{ part_id: number; subtitle: string | null; claims: string[] }>(
  `SELECT p.part_id, e.subtitle, e.curated_fields AS claims
     FROM experience_parts p JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
    WHERE p.whole_id = $1 AND pr.external_id = $2`, [THEBES, LUXOR.ref],
)).rows[0];

/** The part's name and coordinate beside its record's view of the list's line. */
const named = async (partId: number) => (await pool.query<{ part: string; line: string; lon: number; part_lon: number }>(
  `SELECT e.name AS part, rec.reported_name AS line, ST_X(rec.reported_location) AS lon, ST_X(e.location) AS part_lon
     FROM experiences e JOIN source_records rec ON rec.experience_id = e.id AND rec.source_id = 10 AND rec.whole_id = $2
    WHERE e.id = $1`,
  [partId, THEBES],
)).rows[0];

beforeEach(async () => {
  await clear();
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN],
  )).rows[0].id;
  const heritage = (await pool.query<{ id: number; kind_id: number }>(
    `SELECT id, kind_id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  run = { syncLogId: null, sourceId: heritage.id };
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Ancient Thebes (part fields fixture)', ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326))`,
    [THEBES],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, $3, '9985', 'auto', NOW())`,
    [THEBES, heritage.kind_id, heritage.id],
  );
  await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a curator's correction of a part (ADR-0156)", () => {
  it('writes the line under its name as the part\'s subtitle, claimed there, which the next run keeps', async () => {
    const before = await luxor();
    await correctPlace({
      params: { id: before.part_id },
      body: { description: 'Temple of Amun, Mut and Khonsu' },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);

    const after = await luxor();
    expect(after).toMatchObject({ subtitle: 'Temple of Amun, Mut and Khonsu' });
    expect(after.claims).toContain('subtitle');

    const changed = await writeComponentContents(THEBES, [
      { ref: LUXOR.ref, imageUrl: null, imageCredit: null, subtitle: 'ancient Egyptian temple', articleUrl: null, websiteUrl: null },
    ], run);
    expect((await luxor()).subtitle).toBe('Temple of Amun, Mut and Khonsu');
    expect(changed[0].fields).toMatchObject([{ field: 'subtitle', curatedConflict: true, held: false }]);

    // The site's read serves it as the description of the part's pin, the part's claim with it.
    const read = await getExperienceLocations({
      params: { id: THEBES }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(read.locations.find(pin => pin.id === before.part_id)).toMatchObject({
      description: 'Temple of Amun, Mut and Khonsu', curated_fields: expect.arrayContaining(['subtitle']),
    });
  });

  it("names and places the part, claimed there, the record keeping the list's, and the next run keeps the part's", async () => {
    const before = await luxor();
    await correctPlace({
      params: { id: before.part_id },
      body: { name: 'Temple of Luxor', latitude: 25.6996, longitude: 32.6391 },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);

    expect(await named(before.part_id)).toEqual({ part: 'Temple of Luxor', line: LUXOR.name, lon: LUXOR.lon, part_lon: 32.6391 });
    expect((await luxor()).claims).toEqual(expect.arrayContaining(['name', 'location']));

    // The list renames the component and writes its coordinate more precisely:
    // the record takes the list's name and coordinate, the part keeps the
    // curator's.
    await writeComponentLines(THEBES, [KARNAK, { ...LUXOR, name: 'Luxor Temple (Ipet-resyt)', lon: 32.63895 }], run);
    expect(await named(before.part_id))
      .toEqual({ part: 'Temple of Luxor', line: 'Luxor Temple (Ipet-resyt)', lon: 32.63895, part_lon: 32.6391 });

    const read = await getExperienceLocations({
      params: { id: THEBES }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(read.locations.find(pin => pin.id === before.part_id)).toMatchObject({
      name: 'Temple of Luxor', curated_fields: expect.arrayContaining(['name']),
    });
  });

  it('names the part whose only kind waits for a curator, where the read looks (#2283)', async () => {
    // Mount Fuji's shape: the part's Places of worship membership is still
    // unread, so a reader is shown no kind of its own and its pin is called
    // by the part's name. A rename lands there, not on the record's view.
    const before = await luxor();
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state)
       SELECT $1, s.kind_id, s.id, 'Q9985901', 'pending' FROM experience_sources s WHERE s.id = 4`,
      [before.part_id],
    );
    await correctPlace({
      params: { id: before.part_id },
      body: { name: 'Temple of Luxor' },
      caller: { id: adminId, role: 'admin' } as Express.User,
    } as never);

    expect(await named(before.part_id)).toMatchObject({ part: 'Temple of Luxor', line: LUXOR.name });
    const read = await getExperienceLocations({
      params: { id: THEBES }, query: experienceLocationsQuerySchema.parse({}), caller: undefined,
    });
    expect(read.locations.find(pin => pin.id === before.part_id)?.name).toBe('Temple of Luxor');
  });

  it("renames a part named for its site as soon as a curator renames the site", async () => {
    // A section the list names nothing, as it names two of Via Appia's.
    const nameless = { name: null, ref: '87-005', lon: 32.6125, lat: 25.7208 };
    await writeComponentLines(THEBES, [KARNAK, LUXOR, nameless], run);
    await editExperience({
      params: { id: THEBES },
      body: editExperienceBodySchema.parse({ name: 'Thebes and its Necropolis (part fields fixture)' }),
      caller: { id: adminId, role: 'admin' } as Express.User,
    });
    const part = await pool.query<{ name: string }>(
      `SELECT e.name FROM experience_parts p JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
        WHERE p.whole_id = $1 AND pr.external_id = $2`, [THEBES, nameless.ref],
    );
    expect(part.rows[0].name).toBe('Thebes and its Necropolis (part fields fixture) (87-005)');
  });

  it('renames a part the curator did not name when the list renames its component', async () => {
    const before = await luxor();
    await writeComponentLines(THEBES, [KARNAK, { ...LUXOR, name: 'Luxor Temple (Ipet-resyt)' }], run);
    const part = await pool.query<{ name: string }>('SELECT name FROM experiences WHERE id = $1', [before.part_id]);
    expect(part.rows[0].name).toBe('Luxor Temple (Ipet-resyt)');
  });
});

/** A part's record in Ancient Thebes, which a confirmation and its take-back name. */
const thebesRecordOf = async (partId: number) => (await pool.query<{ id: number }>(
  'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = 10 AND whole_id = $2', [partId, THEBES],
)).rows[0].id;

/** The Luxor Temple as Places of worship brings it: a picture of its own, no subtitle. */
const worshipped = (partId: number, picture: string) => pool.query(
  `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                               reported_name, accepted_name, reported_image_url, accepted_image_url)
   VALUES ($1, 4, 4, 'Q9985002', 'verified', NOW(), 'Luxor Temple', 'Luxor Temple', $2, $2)`, [partId, picture],
);

describe('a component item confirmed or taken back on a part that holds a kind of its own (ADR-0156)', () => {
  it('gives what its kind does not, and takes it off again', async () => {
    const before = await luxor();
    const picture = 'http://commons.wikimedia.org/wiki/Special:FilePath/Luxor%20temple%20fixture.jpg';
    const kinds = 'http://commons.wikimedia.org/wiki/Special:FilePath/Luxor%20worship%20fixture.jpg';
    await worshipped(before.part_id, kinds);
    const row = async () => (await pool.query<{ image_url: string | null; subtitle: string | null }>(
      'SELECT image_url, subtitle FROM experiences WHERE id = $1', [before.part_id],
    )).rows[0];

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, before.part_id);
      const outcome = await claimRecordItem(client, locked!.lock, await thebesRecordOf(before.part_id), 'Q9985001', {
        imageUrl: picture, credit: { author: 'A photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: null },
        description: 'ancient Egyptian temple', articleUrl: null, websiteUrl: null,
      });
      expect(outcome.pictured).toBe(false);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await row()).toEqual({ image_url: kinds, subtitle: 'ancient Egyptian temple' });

    const again = await pool.connect();
    try {
      await again.query('BEGIN');
      const locked = await lockExperience(again, before.part_id);
      expect(await releaseRecordItem(again, locked!.lock, await thebesRecordOf(before.part_id))).toEqual([]);
      await again.query('COMMIT');
    } finally {
      again.release();
    }
    expect(await row()).toEqual({ image_url: kinds, subtitle: null });
  });

  it('takes a claim on the part itself but no value, which its sources give it', async () => {
    const before = await luxor();
    await worshipped(before.part_id, 'http://commons.wikimedia.org/wiki/Special:FilePath/Luxor%20worship%20fixture.jpg');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, before.part_id);
      const write = { partId: before.part_id, fields: { subtitle: 'Written past its sources' }, addClaims: ['image_url'] };
      expect(await writePartPlaceFields(client, locked!.lock, [write])).toEqual([before.part_id]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await luxor()).toMatchObject({ subtitle: null, claims: ['image_url'] });
  });

  it("shows a held subtitle once it is published, and its kind's picture over the held one", async () => {
    const before = await luxor();
    const kinds = 'http://commons.wikimedia.org/wiki/Special:FilePath/Luxor%20worship%20fixture.jpg';
    const held = 'http://commons.wikimedia.org/wiki/Special:FilePath/Luxor%20temple%20fixture.jpg';
    await worshipped(before.part_id, kinds);
    const recordId = await thebesRecordOf(before.part_id);
    await pool.query('UPDATE source_records SET wikidata_items = $2 WHERE id = $1', [recordId, ['Q9985001']]);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, THEBES);
      const { keptOut } = await writeHeldLineFields(client, locked!.lock, recordId, [
        { field: 'image_url', value: held }, { field: 'subtitle', value: 'ancient Egyptian temple' },
      ]);
      expect(keptOut).toEqual([]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    const stored = async () => (await pool.query(
      `SELECT e.image_url, e.subtitle, r.accepted_image_url AS accepted FROM experiences e JOIN source_records r ON r.id = $2 WHERE e.id = $1`,
      [before.part_id, recordId],
    )).rows[0];
    const shown = { image_url: kinds, subtitle: 'ancient Egyptian temple', accepted: held };
    expect(await stored()).toEqual(shown);
    // What the next settle makes of it is what the publish showed.
    await pool.query('SELECT settle_shown_values(ARRAY[$1::int])', [before.part_id]);
    expect(await stored()).toEqual(shown);
  });
});

describe("a part's item, on its record in World Heritage components (ADR-0156 decision 2)", () => {
  const record = async (partId: number) => (await pool.query<{ items: string[] | null; claims: string[] }>(
    `SELECT wikidata_items AS items, curated_fields AS claims FROM source_records
      WHERE experience_id = $1 AND source_id = 10 AND whole_id IS NOT NULL`, [partId],
  )).rows[0];

  it("is recorded by the run there, and the registry reads it as the part's", async () => {
    const before = await luxor();
    expect(await writeLineItems(THEBES, [{ ref: LUXOR.ref, item: 'Q9985001' }])).toBe(1);

    expect((await record(before.part_id)).items).toEqual(['Q9985001']);
    const registry = await pool.query<{ identifies: boolean; basis: string[] }>(
      `SELECT identifies, basis FROM place_identifiers WHERE experience_id = $1 AND scheme = 'wikidata' AND value = 'Q9985001'`,
      [before.part_id],
    );
    expect(registry.rows).toEqual([{ identifies: true, basis: ['component-item'] }]);
  });

  it("keeps a curator's item against the run, and takes it off with the claim", async () => {
    const before = await luxor();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, THEBES);
      await claimRecordItem(client, locked!.lock, await thebesRecordOf(before.part_id), 'Q9985002', {
        imageUrl: null, credit: null, description: null, articleUrl: null, websiteUrl: null,
      });
      await client.query('COMMIT');
    } finally {
      client.release();
    }
    expect(await record(before.part_id)).toMatchObject({ items: ['Q9985002'], claims: expect.arrayContaining(['wikidata_items']) });

    expect(await writeLineItems(THEBES, [{ ref: LUXOR.ref, item: 'Q9985001' }])).toBe(0);
    expect((await record(before.part_id)).items).toEqual(['Q9985002']);

    const again = await pool.connect();
    try {
      await again.query('BEGIN');
      const locked = await lockExperience(again, THEBES);
      await releaseRecordItem(again, locked!.lock, await thebesRecordOf(before.part_id));
      await again.query('COMMIT');
    } finally {
      again.release();
    }
    const after = await record(before.part_id);
    expect(after.items).toBeNull();
    expect(after.claims).not.toContain('wikidata_items');
  });
});
