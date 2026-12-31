import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { lockExperience, lockTwoExperiences } from '../../db/experienceWriter.js';
import { partsBehindSql, writePartPlaceFields } from '../../db/partFieldsWriter.js';
import { pinNameSql } from '../../db/placePins.js';
import { COMPONENT_SOURCE_ID, CURATOR_SOURCE_ID } from '../../db/membership.js';
import { writeComponentLines, type ComponentLine } from './componentLineWriter.js';
import { upsertExperienceRecord } from './experienceUpsert.js';

/**
 * A serial site's list lines become its parts, as the World Heritage run
 * writes them (ADR-0100, ADR-0198, ADR-0210), against PostgreSQL: Ancient
 * Thebes listing the Temple of Karnak and the Luxor Temple, and the Pyramids
 * of Giza, a site of one line. Each line is the site's record in World
 * Heritage components (`componentLineWriter.ts`): a part's record in the site,
 * or the site's record of itself on a site of one line.
 */

const THEBES = 9950;
const GIZA = 9951;
const ALTA = 9952;
const GETBOL = 9954;
const HILDESHEIM = 9955;
const SITES = [THEBES, GIZA, ALTA, GETBOL, HILDESHEIM];
/** Where the lower-id case numbers its parts from: under Ancient Thebes and the E2E fixture's 9001–9005, where no spec pins an id. */
const LOWER_PARTS_FROM = 8900;
const KARNAK: ComponentLine = { name: 'Temple of Karnak', ref: '87-001', lon: 32.6573, lat: 25.7188 };
const LUXOR: ComponentLine = { name: 'Luxor Temple', ref: '87-002', lon: 32.6390, lat: 25.6995 };
const NECROPOLIS: ComponentLine = { name: 'Theban Necropolis', ref: '87-003', lon: 32.6060, lat: 25.7330 };

const TRAVELLER = '00000000-0000-4000-8000-000000009950';
/** The Temple of Karnak's two halves, when a curator makes it a whole: parts of a part, which clear() reaches by id. */
const KARNAK_HALVES = [99960, 99961];

let run: { sourceId: number; syncLogId: number | null };

interface PartRow {
  part_id: number;
  record_id: number;
  external_ref: string;
  name: string;
}

/** The site's parts by their records in it, in the order of their references. */
async function parts(site: number): Promise<PartRow[]> {
  return (await pool.query<PartRow>(
    `SELECT p.part_id, rec.id AS record_id, rec.external_id AS external_ref, e.name
       FROM experience_parts p
       JOIN source_records rec ON rec.experience_id = p.part_id AND rec.whole_id = p.whole_id AND rec.source_id = $2
       JOIN experiences e ON e.id = p.part_id
      WHERE p.whole_id = $1 AND p.reason = 'component'
      ORDER BY rec.external_id`, [site, COMPONENT_SOURCE_ID],
  )).rows;
}

/** The site's record of its own list line, which claims no part. */
async function ownLine(site: number) {
  return (await pool.query<{ id: number; external_id: string; lon: number; missing: boolean }>(
    `SELECT id, external_id, ST_X(reported_location) AS lon, missing_since IS NOT NULL AS missing
       FROM source_records WHERE source_id = $2 AND whole_id = $1 AND experience_id = $1`,
    [site, COMPONENT_SOURCE_ID],
  )).rows;
}

/** What a part's record holds of its line, and whether the part still stands. */
async function lineOf(recordId: number) {
  return (await pool.query<{
    external_id: string; reported_name: string | null; lon: number | null; ordinal: number | null;
    missing: boolean; stands: boolean;
  }>(
    `SELECT rec.external_id, rec.reported_name, ST_X(rec.reported_location) AS lon, rec.listing_ordinal AS ordinal,
            rec.missing_since IS NOT NULL AS missing, part.stands_today AS stands
       FROM source_records rec JOIN experiences part ON part.id = rec.experience_id
      WHERE rec.id = $1`, [recordId],
  )).rows[0];
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [KARNAK_HALVES]);
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = ANY($1::int[])) OR merged_into_id = ANY($1::int[])',
    [SITES],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [SITES]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [TRAVELLER]);
}

beforeEach(async () => {
  await clear();
  const source = (await pool.query<{ id: number; kind_id: number }>(
    `SELECT id, kind_id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites'`,
  )).rows[0];
  run = { syncLogId: null, sourceId: source.id };
  for (const [id, name] of [
    [THEBES, 'Ancient Thebes (parts fixture)'], [GIZA, 'Pyramids of Giza (parts fixture)'],
    [ALTA, 'Rock Art of Alta (parts fixture)'], [GETBOL, 'Getbol, Korean Tidal Flats (parts fixture)'],
    [HILDESHEIM, "St Mary's Cathedral and St Michael's Church at Hildesheim (parts fixture)"],
  ] as const) {
    await pool.query(
      `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326))`,
      [id, name],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'auto', NOW())`,
      [id, source.kind_id, source.id, `${id}`],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a serial site's lines become its parts (ADR-0100, ADR-0198)", () => {
  it('parts every line of a site of several, each a place with its record in the site holding the line', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);

    const parted = await parts(THEBES);
    expect(parted.map(p => [p.external_ref, p.name])).toEqual([['87-001', 'Temple of Karnak'], ['87-002', 'Luxor Temple']]);
    expect(await lineOf(parted[0].record_id)).toMatchObject({
      reported_name: 'Temple of Karnak', lon: KARNAK.lon, ordinal: 1, missing: false, stands: true,
    });
    // A serial site holds no record of a line of its own.
    expect(await ownLine(THEBES)).toEqual([]);
  });

  it('leaves a site of one line one place, holding the line as its record of itself (ADR-0088, ADR-0200)', async () => {
    await writeComponentLines(GIZA, [{ ...KARNAK, name: 'Pyramids of Giza', ref: '86-001' }], run);
    expect(await parts(GIZA)).toEqual([]);
    expect((await ownLine(GIZA)).map(line => line.external_id)).toEqual(['86-001']);
  });

  it('moves a part to where its longitude, counted from an old meridian, puts it, and keeps what the list gave (ADR-0360)', async () => {
    const asGiven: ComponentLine = { name: 'Poyo Inf. de la Cimbarra', ref: '87-004', lon: -0.3192, lat: 38.3883 };
    const read: ComponentLine = { ...asGiven, lon: -3.3687, oldMeridian: { meridian: 'Madrid', publishedLon: -0.3192 } };
    const held = async () => (await pool.query(
      `SELECT ST_X(rec.reported_location) AS lon, ST_X(e.location) AS pin, rec.reported_meridian AS meridian,
              rec.published_longitude AS published
         FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
        WHERE rec.source_id = $2 AND rec.whole_id = $1 AND rec.external_id = '87-004'`, [THEBES, COMPONENT_SOURCE_ID],
    )).rows[0];

    await writeComponentLines(THEBES, [KARNAK, asGiven], run);
    expect(await held()).toEqual({ lon: -0.3192, pin: -0.3192, meridian: null, published: null });

    const converted = { lon: -3.3687, pin: -3.3687, meridian: 'Madrid', published: -0.3192 };
    const written = await writeComponentLines(THEBES, [KARNAK, read], run);
    expect(written.placesMoved).toHaveLength(1);
    expect(await held()).toEqual(converted);
    // The next run finds nothing to write.
    expect((await writeComponentLines(THEBES, [KARNAK, read], run)).placesMoved).toEqual([]);
    expect(await held()).toEqual(converted);

    // UNESCO mends its number: nothing is said of a meridian any more.
    await writeComponentLines(THEBES, [KARNAK, { ...asGiven, lon: -3.3687 }], run);
    expect(await held()).toEqual({ ...converted, meridian: null, published: null });
  });

  it('writes a part that arrives already read from an old meridian with what the list gave', async () => {
    await writeComponentLines(THEBES, [KARNAK, { ...LUXOR, oldMeridian: { meridian: 'Madrid', publishedLon: 1.5 } }], run);
    const luxor = (await parts(THEBES))[1];
    const { rows } = await pool.query('SELECT reported_meridian, published_longitude FROM source_records WHERE id = $1', [luxor.record_id]);
    expect(rows).toEqual([{ reported_meridian: 'Madrid', published_longitude: 1.5 }]);
  });

  it('writes the same list again without a new part or a new record', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const first = await parts(THEBES);
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    expect(await parts(THEBES)).toEqual(first);
  });

  it('parts a line that arrives later, and marks the record of one the list dropped, its part still standing (ADR-0216)', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const [karnak, luxor] = await parts(THEBES);

    await writeComponentLines(THEBES, [KARNAK, NECROPOLIS], run);

    const now = await parts(THEBES);
    expect(now.map(p => p.external_ref)).toEqual(['87-001', '87-002', '87-003']);
    expect(now[0].record_id).toBe(karnak.record_id);
    // The list says nothing of the temple any more: its record keeps no view, and the part stays until a curator answers.
    expect(await lineOf(luxor.record_id)).toMatchObject({
      external_id: '87-002', reported_name: null, lon: null, ordinal: null, missing: true, stands: true,
    });
  });

  it('clears the record of a one-line site whose line the list renumbers into parts once, and writes nothing after', async () => {
    // The site's own line 86, given again as two components under 86bis:
    // neither reference nor name pairs with the site's record of itself.
    await writeComponentLines(GIZA, [{ ...KARNAK, name: 'Pyramids of Giza', ref: '86' }], run);
    const [own] = await ownLine(GIZA);
    const renumbered: ComponentLine[] = [
      { name: 'Giza pyramid field', ref: '86bis-001', lon: 31.1342, lat: 29.9792 },
      { name: 'Saqqara', ref: '86bis-002', lon: 31.2165, lat: 29.8713 },
    ];

    await writeComponentLines(GIZA, renumbered, run);
    // The list stopped giving the site's own line: its record keeps no view, and is not marked missing.
    expect(await ownLine(GIZA)).toEqual([{ id: own.id, external_id: '86', lon: null, missing: false }]);
    const stamped = async () => (await pool.query<{ at: Date }>(
      'SELECT updated_at AS at FROM source_records WHERE id = $1', [own.id],
    )).rows[0].at;
    const cleared = await stamped();

    const again = await writeComponentLines(GIZA, renumbered, run);
    expect(again).toMatchObject({ delta: { added: [], withdrawn: [], returned: [], changed: [] }, partsCreated: [] });
    expect(await stamped()).toEqual(cleared);
  });

  it('reports no move for a line whose record held no position, and places its part on the first one', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const karnak = (await parts(THEBES)).find(p => p.external_ref === '87-001')!;
    // A record that holds the line's name and no position.
    await pool.query('UPDATE source_records SET reported_location = NULL WHERE id = $1', [karnak.record_id]);

    const written = await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Karnak Temple Complex' }, LUXOR], run);

    const change = written.delta.changed.find(entry => entry.item.ref === '87-001')!;
    expect(change.fields.map(field => field.field)).toEqual(['name']);
    expect(written.placesMoved).toEqual([karnak.part_id]);
    expect(await lineOf(karnak.record_id)).toMatchObject({ lon: KARNAK.lon, missing: false });
  });

  it('keeps a site of one line one place when its line moves (#1431)', async () => {
    const wies: ComponentLine = { name: 'Pilgrimage Church of Wies', ref: '271-001', lon: 10.9006, lat: 47.6811 };
    await writeComponentLines(GIZA, [wies], run);
    const [before] = await ownLine(GIZA);
    // Moved 2 km: the same line, and the same record.
    await writeComponentLines(GIZA, [{ ...wies, lon: 10.93 }], run);
    expect(await parts(GIZA)).toEqual([]);
    expect(await ownLine(GIZA)).toEqual([{ ...before, lon: 10.93 }]);
  });

  it('has a part follow its record when the run renames or renumbers its line (#1431)', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const before = (await parts(THEBES)).find(p => p.external_ref === '87-001')!;
    await writeComponentLines(THEBES, [{ ...KARNAK, name: 'Karnak Temple Complex', ref: '87bis-001' }, LUXOR], run);
    const karnak = (await parts(THEBES)).find(p => p.record_id === before.record_id);
    expect(karnak).toMatchObject({ part_id: before.part_id, external_ref: '87bis-001', name: 'Karnak Temple Complex' });
  });

  it("keeps a traveller's visit on the site when its one line becomes a part (#2120)", async () => {
    // While Karnak was the site's one line, a tick on the site was the
    // site's visit. Parting the line writes nothing for the traveller, and
    // the site keeps the visit.
    await writeComponentLines(THEBES, [KARNAK], run);
    const [own] = await ownLine(THEBES);
    const userId = (await pool.query<{ id: number }>(
      `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A traveller', 'user') RETURNING id`, [TRAVELLER],
    )).rows[0].id;
    await pool.query(
      `INSERT INTO user_visits (user_id, experience_id, notes) VALUES ($1, $2, 'the hypostyle hall at dawn')`,
      [userId, THEBES],
    );

    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);

    // The line's record went with it to a part of its own.
    const karnak = (await parts(THEBES)).find(p => p.external_ref === '87-001')!;
    expect(karnak.record_id).toBe(own.id);
    expect(await ownLine(THEBES)).toEqual([]);
    const visits = await pool.query(
      'SELECT experience_id, notes FROM user_visits WHERE user_id = $1', [userId],
    );
    expect(visits.rows).toEqual([{ experience_id: THEBES, notes: 'the hypostyle hall at dawn' }]);
  });
});

describe('a renumbered list keeps each record and its part (#2182)', () => {
  // Rock Art of Alta's list moved from 352 to 352bis when the property was
  // extended (ADR-0090); two of its rock-art areas stand for its lines.
  const HJEMMELUFT: ComponentLine = { name: 'Hjemmeluft', ref: '352-001', lon: 23.1872, lat: 69.9497 };
  const KAFJORD: ComponentLine = { name: 'Kåfjord', ref: '352-002', lon: 22.9520, lat: 69.9420 };

  it("keeps Alta's records and parts when 352 becomes 352bis, under the new references", async () => {
    await writeComponentLines(ALTA, [HJEMMELUFT, KAFJORD], run);
    const before = await parts(ALTA);

    await writeComponentLines(ALTA, [{ ...HJEMMELUFT, ref: '352bis-001' }, { ...KAFJORD, ref: '352bis-002' }], run);

    const after = await parts(ALTA);
    expect(after.map(p => [p.part_id, p.record_id, p.external_ref])).toEqual([
      [before[0].part_id, before[0].record_id, '352bis-001'],
      [before[1].part_id, before[1].record_id, '352bis-002'],
    ]);
  });

  // Getbol's tidal flats, a component renumbered across an extension and
  // given a new spot 4 km off, the old number taken by no other line.
  const SEOCHEON: ComponentLine = { name: 'Seocheon Getbol', ref: '1591-001', lon: 126.5600, lat: 36.0300 };
  const GOCHANG: ComponentLine = { name: 'Gochang Getbol', ref: '1591-002', lon: 126.5300, lat: 35.5300 };
  const SHINAN: ComponentLine = { name: 'Shinan Getbol', ref: '1591-003', lon: 126.0000, lat: 34.8500 };

  it("pairs Getbol's renumbered and moved line with its record by its name, and moves the part", async () => {
    await writeComponentLines(GETBOL, [SEOCHEON, GOCHANG, SHINAN], run);
    const before = (await parts(GETBOL)).find(p => p.name === SHINAN.name)!;

    await writeComponentLines(GETBOL, [
      { ...SEOCHEON, ref: '1591bis-001' }, { ...GOCHANG, ref: '1591bis-002' },
      { ...SHINAN, ref: '1591bis-006', lon: 126.0440 },
    ], run);

    const after = await parts(GETBOL);
    expect(after).toHaveLength(3);
    const shinan = after.find(p => p.name === SHINAN.name)!;
    expect(shinan).toMatchObject({ part_id: before.part_id, record_id: before.record_id, external_ref: '1591bis-006' });
    expect(await lineOf(shinan.record_id)).toMatchObject({ lon: 126.0440, missing: false });
    const at = await pool.query<{ lon: number }>('SELECT ST_X(location) AS lon FROM experiences WHERE id = $1', [shinan.part_id]);
    expect(at.rows[0].lon).toBeCloseTo(126.0440, 6);
  });
});

describe('a part a kind offers is found by its record in the site, and no second place is made (#2652)', () => {
  // Hildesheim Cathedral, offered by Places of worship and holding the line
  // 187bis-002 of its site as its record in it, and no stored point: run 1194
  // read that line again and made a second place beside the cathedral, one of
  // 174 such in 85 sites, since its pairing looked for the part's point.
  const LINE: ComponentLine = { name: "St Mary's Cathedral", ref: '187bis-002', lon: 9.9472, lat: 52.1489 };

  async function cathedral(): Promise<{ part: number; record: number }> {
    const part = (await pool.query<{ id: number }>(
      `INSERT INTO experiences (name, location) VALUES ('Hildesheim Cathedral', ST_SetSRID(ST_MakePoint(9.9470, 52.1487), 4326))
       RETURNING id`,
    )).rows[0].id;
    // A fixture item: the case is the place's two records, not its identity.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, 4, 4, 'Q99955001', 'auto', NOW())`,
      [part],
    );
    const record = (await pool.query<{ id: number }>(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at,
                                   reported_name, reported_location, listing_ordinal)
       VALUES ($1, $2, $3, '187bis-002', 'auto', NOW(), 'Hildesheim Cathedral', ST_SetSRID(ST_MakePoint(9.9470, 52.1487), 4326), 2)
       RETURNING id`,
      [part, HILDESHEIM, COMPONENT_SOURCE_ID],
    )).rows[0].id;
    return { part, record };
  }

  const places = async () => Number((await pool.query<{ n: string }>(
    `SELECT count(*) AS n FROM experiences e
      WHERE EXISTS (SELECT 1 FROM source_records r WHERE r.experience_id = e.id AND r.whole_id = $1)`, [HILDESHEIM],
  )).rows[0].n);

  it('pairs the line under its reference with the part, though its name and spot differ, and creates nothing', async () => {
    const { part, record } = await cathedral();
    // The list names the cathedral otherwise and puts it 600 m off.
    const written = await writeComponentLines(HILDESHEIM, [{ ...LINE, lat: LINE.lat + 0.0054 }], run);

    expect(written.partsCreated).toEqual([]);
    expect(written.delta.added).toEqual([]);
    expect(await places()).toBe(1);
    expect((await parts(HILDESHEIM)).map(p => [p.part_id, p.record_id, p.external_ref])).toEqual([[part, record, '187bis-002']]);
    expect(await lineOf(record)).toMatchObject({ reported_name: "St Mary's Cathedral", missing: false, stands: true });
  });

  it('names the parts it does create, which a run counts as created', async () => {
    await cathedral();
    const written = await writeComponentLines(HILDESHEIM, [LINE, { name: "St Michael's Church", ref: '187bis-001', lon: 9.9434, lat: 52.1528 }], run);

    const michael = (await parts(HILDESHEIM)).find(p => p.external_ref === '187bis-001')!;
    expect(written.partsCreated).toEqual([michael.part_id]);
    expect(await places()).toBe(2);
  });
});

describe('every line of a serial site is a part, the one named like the site too (ADR-0210)', () => {
  const readsAsWholeSite = async (point: string | null, ref: string | null, site: string, siteRef: string, standing: number) =>
    (await pool.query<{ whole: boolean }>(
      'SELECT stands_for_whole_site($1, $2, $3, $4, $5) AS whole', [point, ref, site, siteRef, standing],
    )).rows[0].whole;

  it('reads a line named like its site, carrying its reference, or alone, as the site', async () => {
    expect(await readsAsWholeSite('Historic Centre of Siena', '717-001', 'Historic Centre of Siena', '717', 3)).toBe(true);
    expect(await readsAsWholeSite('Pilgrimage Church of Wies', '271', 'Pilgrimage Church of Wies', '271', 1)).toBe(true);
    expect(await readsAsWholeSite('Via Appia. Regina Viarum', '1708-001', 'Via Appia. <em>Regina Viarum</em>', '1708', 22)).toBe(true);
    expect(await readsAsWholeSite('Château de Chambord', '933-001', 'chateau de chambord', '933', 2)).toBe(true);
    // Baalbek's own line, which the list gives the site's reference.
    expect(await readsAsWholeSite(null, '294', 'Baalbek', '294', 2)).toBe(true);
    expect(await readsAsWholeSite('Bologa - Grădiște', '1718-027', 'Frontiers of the Roman Empire – Dacia', '1718', 277)).toBe(false);
    // Named after its site and similar to it, and still a part of it.
    expect(await readsAsWholeSite('Historic Centre of Siena (Cathedral)', '717-002', 'Historic Centre of Siena', '717', 3)).toBe(false);
  });

  it('parts a line named like the site', async () => {
    // Prague's 616bis-001 is the part "Historic Centre of Prague" beside Průhonice Park.
    const own: ComponentLine = { name: 'Ancient Thebes (parts fixture)', ref: '87-000', lon: 32.65, lat: 25.71 };
    await writeComponentLines(THEBES, [own, KARNAK], run);

    const made = await parts(THEBES);
    expect(made.map(p => p.external_ref)).toEqual(['87-000', '87-001']);
    // No division holds the fixture, so nothing tells it apart: it keeps the site's name (#2122).
    expect(made[0].name).toBe('Ancient Thebes (parts fixture)');
    expect(await ownLine(THEBES)).toEqual([]);
  });
});

describe("a whole's shape and point follow its parts (ADR-0210)", () => {
  const shapeOf = async (id: number) => (await pool.query<{ shape: string; lon: number | null }>(
    'SELECT shape, ST_X(location) AS lon FROM experiences WHERE id = $1', [id],
  )).rows[0];

  it('makes a new serial site dispersed with no point, in the write that parts it', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    expect(await shapeOf(THEBES)).toEqual({ shape: 'none', lon: null });
    // A site of one line stays a place, at its point.
    await writeComponentLines(GIZA, [{ name: 'Great Pyramid', ref: '86-001', lon: 31.1342, lat: 29.9792 }], run);
    expect(await shapeOf(GIZA)).toEqual({ shape: 'point', lon: 32.65 });
  });

  it("writes the run's anchor to its record alone, and no point to the site or move of one", async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const sent = {
      sourceId: run.sourceId, externalId: `${THEBES}`, name: 'Ancient Thebes (parts fixture)', nameLocal: {},
      subtitle: null, description: null, type: null, tags: [], lon: 32.6573, lat: 25.7188, locationIsAnchor: true,
      imageUrl: null, metadata: {},
    };
    const written = await upsertExperienceRecord(sent);

    expect([...written.changeSet.changedFields, ...written.changeSet.heldFields].map(f => f.field)).not.toContain('location');
    expect((await pool.query(
      `SELECT ST_X(e.location) AS lon, ST_X(m.reported_location) AS reported
         FROM experiences e JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2 WHERE e.id = $1`,
      [THEBES, run.sourceId],
    )).rows[0]).toEqual({ lon: null, reported: 32.6573 });
  });

  it('empties a point written on a dispersed whole, and settles a shape written past its default', async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    await pool.query('UPDATE experiences SET location = ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326) WHERE id = $1', [THEBES]);
    expect(await shapeOf(THEBES)).toEqual({ shape: 'none', lon: null });
    // place_ground() settles the shape on every write: only a curator's pin states one (ADR-0218 decision 3).
    await pool.query("UPDATE experiences SET shape = 'none' WHERE id = $1", [GIZA]);
    expect(await shapeOf(GIZA)).toEqual({ shape: 'point', lon: 32.65 });
  });

  it("puts a whole that loses its last part back at its record's point", async () => {
    await pool.query(
      'UPDATE source_records SET reported_location = ST_SetSRID(ST_MakePoint(32.6511, 25.7111), 4326) WHERE experience_id = $1',
      [THEBES],
    );
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const made = (await parts(THEBES)).map(p => p.part_id);
    await pool.query('DELETE FROM source_records WHERE whole_id = $1 AND experience_id <> $1', [THEBES]);

    expect(await shapeOf(THEBES)).toEqual({ shape: 'point', lon: 32.6511 });
    // No longer parts, so clear() would not find them.
    await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [made]);
  });

  it("leaves the site's run its fast path when a part of it is a dispersed whole, which holds no point", async () => {
    // The Temple of Karnak made, by a curator, a whole of two places 2 km apart.
    const [north, south] = KARNAK_HALVES;
    try {
      await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
      const karnak = (await parts(THEBES)).find(p => p.external_ref === '87-001')!;
      await pool.query(
        `INSERT INTO experiences (id, name, location)
         VALUES ($1, 'Karnak north (parts fixture)', ST_SetSRID(ST_MakePoint(32.6573, 25.7300), 4326)),
                ($2, 'Karnak south (parts fixture)', ST_SetSRID(ST_MakePoint(32.6573, 25.7120), 4326))`,
        [north, south],
      );
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission)
         VALUES ($1, $3, ${CURATOR_SOURCE_ID}, 'curator-1-99962', 'admitted'),
                ($2, $3, ${CURATOR_SOURCE_ID}, 'curator-1-99963', 'admitted')`,
        [north, south, karnak.part_id],
      );
      // None, as its parts 2 km apart make it (ADR-0255), whatever shape it held before they came.
      await pool.query(`UPDATE experiences SET shape = 'none', location = NULL WHERE id = $1`, [karnak.part_id]);

      await writeComponentLines(THEBES, [KARNAK, LUXOR], run);

      expect(await shapeOf(karnak.part_id)).toEqual({ shape: 'none', lon: null });
      expect((await pool.query(partsBehindSql(), [THEBES])).rowCount).toBe(0);
    } finally {
      await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[north, south]]);
    }
  });

  it('keeps the point of a container, a whole of no World Heritage record whose parts lie within a walk', async () => {
    // A curator makes one place a part of another that holds no World Heritage record.
    await pool.query('DELETE FROM source_records WHERE experience_id = $1', [GIZA]);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission)
       VALUES ($1, $2, ${CURATOR_SOURCE_ID}, $3, 'admitted')`, [THEBES, GIZA, `curator-1-${THEBES}`],
    );
    expect(await shapeOf(GIZA)).toEqual({ shape: 'area', lon: 32.65 });
  });
});

describe('a line the list names nothing is named for what it is (#2065)', () => {
  // The World Heritage list calls two components of Tarraco "The " and gives two
  // sections of Via Appia no name at all.
  const unnamed: ComponentLine = { name: 'The ', ref: '87-004', lon: 32.6061, lat: 25.7275 };
  const nameless: ComponentLine = { name: '', ref: '87-005', lon: 32.6125, lat: 25.7208 };

  /** What a reader calls the part's pin beside its site's other places (`pinNameSql`). */
  const readerName = async (part: number) =>
    (await pool.query<{ name: string | null }>(
      `SELECT ${pinNameSql('pin', 'site')} AS name FROM experiences pin, experiences site
        WHERE pin.id = $1 AND site.id = $2`, [part, THEBES],
    )).rows[0].name;

  it("names the part by its site and reference, and leaves the reader's pin to its reference", async () => {
    await writeComponentLines(THEBES, [KARNAK, unnamed, nameless], run);

    const parted = await parts(THEBES);
    expect(parted.map(p => [p.external_ref, p.name])).toEqual([
      ['87-001', 'Temple of Karnak'],
      ['87-004', 'Ancient Thebes (parts fixture) (87-004)'],
      ['87-005', 'Ancient Thebes (parts fixture) (87-005)'],
    ]);
    // Beside the site's other places the web calls it "87-004"; the site's name would repeat the card's.
    expect(await readerName(parted[1].part_id)).toBeNull();
  });

  it("renames a part named by its site at the run after the site's rename, and leaves a named part alone", async () => {
    await writeComponentLines(THEBES, [KARNAK, nameless], run);

    await pool.query(`UPDATE experiences SET name = 'Thebes and its Necropolis (parts fixture)' WHERE id = $1`, [THEBES]);
    // The list is the same, so only the part being behind its site sends the run past its fast path.
    await writeComponentLines(THEBES, [KARNAK, nameless], run);

    expect((await parts(THEBES)).map(p => [p.external_ref, p.name])).toEqual([
      ['87-001', 'Temple of Karnak'],
      ['87-005', 'Thebes and its Necropolis (parts fixture) (87-005)'],
    ]);
  });

  it("renames the part by its own article once the run records one, the record keeping the list's name", async () => {
    await writeComponentLines(THEBES, [KARNAK, unnamed], run);
    const part = (await parts(THEBES)).find(p => p.external_ref === '87-004')!;

    // The article is the part row's own (ADR-0156), written as the content writer writes it.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const locked = await lockExperience(client, THEBES);
      await writePartPlaceFields(client, locked!.lock, [{
        partId: part.part_id,
        fields: { 'metadata.wikipediaUrl': 'https://en.wikipedia.org/wiki/Mortuary_Temple_of_Hatshepsut' },
      }]);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    expect((await parts(THEBES)).find(p => p.external_ref === '87-004')?.name).toBe('Mortuary Temple of Hatshepsut');
    expect(await readerName(part.part_id)).toBe('Mortuary Temple of Hatshepsut');
    expect((await lineOf(part.record_id)).reported_name).toBe('The');
  });

  it('reads an article title as a reader does, and refuses an address that is not one', async () => {
    const title = async (url: string) =>
      (await pool.query<{ title: string | null }>('SELECT wikipedia_article_title($1) AS title', [url])).rows[0].title;
    expect(await title('https://en.wikipedia.org/wiki/Roman_quarry_of_El_M%C3%A8dol')).toBe('Roman quarry of El Mèdol');
    expect(await title('https://en.wikipedia.org/wiki/Ta%27_%C4%A6a%C4%A1rat')).toBe("Ta' Ħaġrat");
    expect(await title('https://en.wikipedia.org/wiki/Broken_%FF')).toBeNull();
    expect(await title('https://example.org/wiki/Karnak')).toBeNull();
  });

  it('counts nothing or a lone "The" as no name, and any real name as a name', async () => {
    const namesNothing = async (name: string | null) =>
      (await pool.query<{ nothing: boolean }>('SELECT names_nothing($1) AS nothing', [name])).rows[0].nothing;
    for (const name of [null, '', '  ', 'The ', 'THE']) expect(await namesNothing(name)).toBe(true);
    // Die in the Drôme and Å in Lofoten are places.
    for (const name of ['The Hague', 'Port', 'Ular', 'Die', 'Å']) expect(await namesNothing(name)).toBe(false);
  });
});

describe("a part named like its site never reads with the site's name (#2122)", () => {
  // Białowieża Forest's two lines, which the list spells without the Polish
  // letters, one either side of the border; the divisions are the fixture's own.
  const [EUROPE, POLAND, PODLASKIE, BELARUS, BREST] = [99950, 99951, 99952, 99953, 99954];
  const SITE_NAME = 'Białowieża Forest (parts fixture)';
  const box = (west: number) => `POLYGON((${west} 52.6, ${west + 0.2} 52.6, ${west + 0.2} 52.8, ${west} 52.8, ${west} 52.6))`;
  const polish: ComponentLine = { name: 'Bialowieza Forest (parts fixture)', ref: '87-010', lon: 23.80, lat: 52.70 };
  const belarusian: ComponentLine = { name: 'Bialowieza Forest (parts fixture)', ref: '87-011', lon: 24.10, lat: 52.70 };

  const divisions = async () => {
    await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [[BREST, BELARUS, PODLASKIE, POLAND, EUROPE]]);
    await pool.query(
      `INSERT INTO administrative_divisions (id, name, parent_id, has_children, geom) VALUES
         ($1, 'Europe', NULL, true, NULL), ($2, 'Poland', $1, true, NULL),
         ($3, 'Podlaskie', $2, false, ST_Multi(ST_GeomFromText($6, 4326))),
         ($4, 'Belarus', $1, true, NULL), ($5, 'Brest', $4, false, ST_Multi(ST_GeomFromText($7, 4326)))`,
      [EUROPE, POLAND, PODLASKIE, BELARUS, BREST, box(23.7), box(24.0)],
    );
  };

  beforeEach(async () => {
    await divisions();
    await pool.query('UPDATE experiences SET name = $2 WHERE id = $1', [THEBES, SITE_NAME]);
  });

  afterAll(async () => {
    await pool.query('DELETE FROM administrative_divisions WHERE id = ANY($1::int[])', [[BREST, BELARUS, PODLASKIE, POLAND, EUROPE]]);
  });

  it("names two lines named like their site by their countries, in the site's spelling", async () => {
    await writeComponentLines(THEBES, [polish, belarusian], run);

    expect((await parts(THEBES)).map(p => [p.external_ref, p.name])).toEqual([
      ['87-010', `${SITE_NAME} (Poland)`],
      ['87-011', `${SITE_NAME} (Belarus)`],
    ]);
  });

  it("keeps the site's name, in its spelling, where no division tells two lines named like it apart", async () => {
    await writeComponentLines(THEBES, [polish, { ...belarusian, lon: 23.85 }], run);

    expect((await parts(THEBES)).map(p => p.name)).toEqual([SITE_NAME, SITE_NAME]);
  });

  it('leaves two siblings of one name, and every part not named like its site, as their lines name them', async () => {
    const caravanserai = { name: 'Mansaf Caravanserai', lon: 23.81, lat: 52.71 };
    await writeComponentLines(THEBES, [
      { ...caravanserai, ref: '87-012' }, { ...caravanserai, ref: '87-013', lon: 24.11 }, KARNAK,
    ], run);

    expect((await parts(THEBES)).map(p => [p.external_ref, p.name])).toEqual([
      ['87-001', 'Temple of Karnak'],
      ['87-012', 'Mansaf Caravanserai'],
      ['87-013', 'Mansaf Caravanserai'],
    ]);
  });

  it('names the one line named like its site by the most general division its other parts lie outside', async () => {
    await writeComponentLines(THEBES, [polish, { name: 'Kamieniuki', ref: '87-015', lon: 24.10, lat: 52.70 }], run);
    expect((await parts(THEBES)).map(p => p.name)).toEqual([`${SITE_NAME} (Poland)`, 'Kamieniuki']);
  });

  it('names the one line named like its site by its most local division where none lies outside its other parts', async () => {
    // Kakadu's line beside its two islands; Karnak stands in no division of the fixture.
    await writeComponentLines(THEBES, [polish, KARNAK], run);
    expect((await parts(THEBES)).map(p => p.name)).toEqual(['Temple of Karnak', `${SITE_NAME} (Podlaskie)`]);
  });
});

/** Until `count` transactions wait for one of the backends `pids`. */
async function untilWaiting(pids: number[], count: number): Promise<void> {
  for (let tries = 0; ; tries++) {
    const waiting = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_blocking_pids(pid) && $1::int[]', [pids],
    );
    if (waiting.rows[0].n >= count) return;
    expect(tries, `${count} transactions wait`).toBeLessThan(200);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
}

async function backendPid(client: PoolClient): Promise<number> {
  return (await client.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0].pid;
}

describe("the site's run locks its parts before it takes the region keys (db/locks.ts)", () => {
  it("writes a new line while a curator holding a part takes its region keys and the site's, neither aborted", async () => {
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    const [karnak] = await parts(THEBES);
    // The run names Karnak for its record again once it writes the site: a write of the part's row.
    await pool.query("UPDATE experiences SET name = 'Karnak (renamed since)' WHERE id = $1", [karnak.part_id]);

    // A curator holds Karnak, as every curator write on a place does.
    const curator = await pool.connect();
    try {
      await curator.query('BEGIN');
      expect(await lockExperience(curator, karnak.part_id)).not.toBeNull();
      const curatorPid = await backendPid(curator);

      // The run holds the site and waits for Karnak, before any region key.
      const written = writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run)
        .then(() => null, (error: unknown) => error);
      await untilWaiting([curatorPid], 1);

      // A curator's write on Karnak asks for Karnak's region keys and the site's.
      await curator.query('SELECT lock_place_regions(ARRAY[$1::int, $2::int])', [THEBES, karnak.part_id]);
      await curator.query('COMMIT');
      expect(await written).toBeNull();
    } finally {
      await curator.query('ROLLBACK').catch(() => undefined);
      curator.release();
    }

    const now = await parts(THEBES);
    expect(now.map(p => p.external_ref)).toEqual(['87-001', '87-002', '87-003']);
    expect(now[0].name).toBe('Temple of Karnak');
  });

  it("locks a site before its part of a lower id, as a curator's word on the pair does", async () => {
    // Karnak is made a place after Ancient Thebes and still holds a lower id, as a
    // place adopted as a component or nested by a curator does. The lane's sequences
    // start above every pinned id (#2602), so the parts are numbered from a range
    // below the site on purpose, and the sequence goes back to where it stood.
    const { rows: [{ stood }] } = await pool.query<{ stood: string }>(
      `SELECT last_value AS stood FROM pg_sequences WHERE sequencename = 'experiences_id_seq'`,
    );
    await pool.query(`SELECT setval('experiences_id_seq', $1)`, [LOWER_PARTS_FROM]);
    try {
      await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    } finally {
      await pool.query(`SELECT setval('experiences_id_seq', $1)`, [stood]);
    }
    const [karnak] = await parts(THEBES);
    expect(karnak.part_id).toBeLessThan(THEBES);

    // Someone holds Karnak; a curator's word on the pair queues behind them,
    // and then the site's run that adds the Theban Necropolis.
    const holder = await pool.connect();
    const curator = await pool.connect();
    try {
      // Both pids first: a query on the curator's client queues behind its blocked lock.
      const pids = [await backendPid(holder), await backendPid(curator)];
      await holder.query('BEGIN');
      expect(await lockExperience(holder, karnak.part_id)).not.toBeNull();
      await curator.query('BEGIN');
      const word = lockTwoExperiences(curator, THEBES, karnak.part_id).then(locked => ({ locked }), (error: unknown) => ({ error }));
      await untilWaiting(pids, 1);
      const written = writeComponentLines(THEBES, [KARNAK, LUXOR, NECROPOLIS], run)
        .then(() => null, (error: unknown) => error);
      await untilWaiting(pids, 2);
      await holder.query('COMMIT');

      // Both hold the site before the part: the word goes first, then the run.
      const answer = await word;
      expect('error' in answer ? answer.error : null).toBeNull();
      await curator.query('SELECT lock_place_regions(ARRAY[$1::int, $2::int])', [THEBES, karnak.part_id]);
      await curator.query('COMMIT');
      expect(await written).toBeNull();
    } finally {
      for (const client of [holder, curator]) {
        await client.query('ROLLBACK').catch(() => undefined);
        client.release();
      }
    }
    expect((await parts(THEBES)).map(p => p.external_ref)).toEqual(['87-001', '87-002', '87-003']);
  });
});
