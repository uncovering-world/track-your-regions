import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { writeComponentLines } from '../../services/sync/componentLineWriter.js';
import { correctPlaceBodySchema, editExperienceBodySchema } from '../../types/index.js';
import { editWorkBodySchema } from '../../types/workSchemas.js';
import { editExperience } from './curationEditController.js';
import { takeBackEdit } from './editTakeBackController.js';
import { correctPlace } from './placeCorrectionController.js';
import { editWork } from './workEditController.js';

/**
 * A curator's edit taken back from its row of the log (#958), against
 * PostgreSQL: the old value and the pin as they were before it (ADR-0250), and
 * nothing at all where a field has changed since. The temple is Bulguksa, of
 * Places of worship; the ids are the fixture's own.
 */

vi.mock('../../services/sync/imageCredit.js', async (original) => ({
  ...await original<object>(), creditForOneImage: vi.fn(async () => ({ author: 'Asked of Commons', license: 'CC0', detailsUrl: null })),
}));

const TEMPLE = 95801;
const OTHER = 95802;
const THEBES = 95803;
const PLACES = [TEMPLE, OTHER, THEBES];
const WORK = 'Q9580100';
const REGION = 'Take-back fixture region';
const UUID = (n: number) => `00000000-0000-4000-8000-00000009580${n}`;
const FILE = (name: string) => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`;
const CREDIT = { author: 'The source’s', license: 'CC0', detailsUrl: null };
const POINT = 'ST_SetSRID(ST_MakePoint(129.3320, 35.7900), 4326)';

let admin: Express.User;
let ana: Express.User;
let outsider: Express.User;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [THEBES]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1)', [[UUID(1), UUID(2), UUID(3)]]);
  await pool.query('DELETE FROM regions WHERE name = $1', [REGION]);
}

async function user(n: number, name: string, role: string, scope?: string): Promise<Express.User> {
  const { rows: [{ id }] } = await pool.query<{ id: number }>(
    'INSERT INTO users (uuid, display_name, role) VALUES ($1, $2, $3) RETURNING id', [UUID(n), name, role],
  );
  if (scope) {
    await pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, region_id, assigned_by)
       SELECT $1, $2::text, CASE WHEN $2::text = 'region' THEN (SELECT id FROM regions WHERE name = $3) END, $4`, [id, scope, REGION, admin.id],
    );
  }
  return { id, role } as Express.User;
}

beforeEach(async () => {
  await clear();
  await pool.query('INSERT INTO regions (world_view_id, name) SELECT id, $1 FROM world_views WHERE is_default', [REGION]);
  admin = await user(1, 'An admin', 'admin');
  ana = await user(2, 'Ana', 'curator', 'global');
  outsider = await user(3, 'Out of scope', 'curator', 'region');
  for (const id of [TEMPLE, OTHER]) {
    await pool.query(`INSERT INTO experiences (id, name, location) VALUES ($1, 'Bulguksa', ${POINT})`, [id]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, accepted_name,
                                   reported_image_url, accepted_image_url, reported_image_credit, accepted_image_credit, reported_location, accepted_location)
       SELECT $1::int, s.kind_id, s.id, 'Q' || $1, 'verified', NOW(), 'Bulguksa', 'Bulguksa', $2, $2, $3::jsonb, $3::jsonb, ${POINT}, ${POINT}
         FROM experience_sources s WHERE s.id = 4`, [id, FILE('Source'), JSON.stringify(CREDIT)],
    );
  }
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const edit = (body: object, caller = ana, id = TEMPLE) =>
  editExperience({ params: { id }, body: editExperienceBodySchema.parse(body), caller });
const correct = (id: number, body: object) => correctPlace({ params: { id }, body: correctPlaceBodySchema.parse(body), caller: ana });
const newest = async (id = TEMPLE) => (await pool.query<{ id: number; details: Record<string, unknown>; curator_id: number }>(
  'SELECT id, details, curator_id FROM experience_curation_log WHERE experience_id = $1 ORDER BY id DESC LIMIT 1', [id],
)).rows[0];
const takeBack = (logId: number, caller = admin, id = TEMPLE) => takeBackEdit({ params: { id, logId }, caller });
const place = async (id = TEMPLE) => (await pool.query<{
  name: string; image_url: string | null; credit: unknown; website: string | null; description: string | null; lon: number; claims: string[];
}>(
  `SELECT name, image_url, metadata->'imageCredit' AS credit, metadata->>'website' AS website, description,
          ST_X(location) AS lon, curated_fields AS claims FROM experiences WHERE id = $1`, [id],
)).rows[0];
/** A later run's accepted reading of the temple's name. */
const sourceSays = (name: string) =>
  pool.query('UPDATE source_records SET reported_name = $2, accepted_name = $2 WHERE experience_id = $1 AND source_id = 4', [TEMPLE, name]);
const refusal = (body: object) => ({ statusCode: 409, body });

describe('a field no curator held before the edit', () => {
  it('goes back to its source, which later runs write again, and the take-back is an act of its own', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const edited = await newest();
    expect(edited.details.name).toEqual({ old: 'Bulguksa', new: 'Bulguksa Temple', pinned: { before: false, after: true } });
    expect(await takeBack(edited.id)).toEqual({ success: true, experienceId: TEMPLE, stands: [] });
    expect(await place()).toMatchObject({ name: 'Bulguksa', claims: [] });
    const own = await newest();
    expect(own).toMatchObject({ curator_id: admin.id, details: {
      name: { old: 'Bulguksa Temple', new: 'Bulguksa', pinned: { before: true, after: false } }, restores: { logId: edited.id },
    } });
    await sourceSays('Bulguk-sa');
    expect((await place()).name).toBe('Bulguk-sa');
  });

  it('shows what its source gives now, and says so', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const { id } = await newest();
    await sourceSays('Bulguk-sa');
    expect((await place()).name).toBe('Bulguksa Temple');
    expect((await takeBack(id)).stands).toEqual([{ field: 'name', value: 'Bulguk-sa' }]);
    expect(await place()).toMatchObject({ name: 'Bulguk-sa', claims: [] });
    expect((await newest()).details).toMatchObject({ name: { new: 'Bulguk-sa' }, restores: { logId: id, sources: true } });
  });

  it('takes the picture back with the photographer the source names, and a website that was none', async () => {
    await edit({ imageUrl: FILE('Mine'), websiteUrl: 'https://bulguksa.or.kr/', description: 'A temple' });
    expect(await place()).toMatchObject({ credit: { author: 'Asked of Commons' }, website: 'https://bulguksa.or.kr/' });
    await takeBack((await newest()).id);
    expect(await place()).toEqual({
      name: 'Bulguksa', image_url: FILE('Source'), credit: CREDIT, website: null, description: null, lon: 129.332, claims: [],
    });
  });

  it('says nothing of the sources where tags go from a place that had none', async () => {
    await edit({ tags: ['temple'] });
    const { id } = await newest();
    expect((await takeBack(id)).stands).toEqual([]);
    expect((await newest()).details.restores).toEqual({ logId: id });
  });

  it('takes a typed address back to the sources', async () => {
    await edit({ address: 'Bulguk-ro 385' });
    await takeBack((await newest()).id);
    expect((await pool.query('SELECT address, curated_fields FROM experiences WHERE id = $1', [TEMPLE])).rows)
      .toEqual([{ address: null, curated_fields: [] }]);
  });

  it('takes a moved point back', async () => {
    await correct(TEMPLE, { longitude: 129.4, latitude: 35.8 });
    expect((await place()).claims).toEqual(['location']);
    await takeBack((await newest()).id);
    expect(await place()).toMatchObject({ lon: 129.332, claims: [] });
  });
});

describe('a field a curator held before the edit', () => {
  it('holds the old value and the pin, and the first edit can then be taken back too', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const first = await newest();
    await edit({ name: 'Temple of Bulguksa' });
    const second = await newest();
    await expect(takeBack(first.id)).rejects.toMatchObject(refusal({
      error: 'Another change to the name came after this edit.', laterAct: { field: 'name', by: 'Ana', at: expect.any(String) },
    }));
    await takeBack(second.id);
    expect(await place()).toMatchObject({ name: 'Bulguksa Temple', claims: ['name'] });
    await sourceSays('Bulguk-sa');
    expect((await place()).name).toBe('Bulguksa Temple');
    await takeBack(first.id);
    expect(await place()).toMatchObject({ name: 'Bulguk-sa', claims: [] });
  });
});

describe('nothing is restored', () => {
  it('where a value changed with no act of the log, of any one field', async () => {
    await edit({ name: 'Bulguksa Temple', description: 'A temple' });
    const { id } = await newest();
    await pool.query("UPDATE experiences SET description = 'By a run' WHERE id = $1", [TEMPLE]);
    await expect(takeBack(id)).rejects.toMatchObject(refusal({ error: 'Another change to the description came after this edit.' }));
    expect(await place()).toMatchObject({ name: 'Bulguksa Temple', description: 'By a run', claims: ['name', 'description'] });
    expect((await newest()).id).toBe(id);
  });

  it('where the edit no longer holds the field, though the value reads the same', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const { id } = await newest();
    await sourceSays('Bulguksa Temple');
    await pool.query("UPDATE experiences SET curated_fields = '{}' WHERE id = $1", [TEMPLE]);
    await expect(takeBack(id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it('by the second of two presses', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const { id } = await newest();
    const answers = await Promise.allSettled([takeBack(id), takeBack(id)]);
    expect(answers.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(answers.find(({ status }) => status === 'rejected')).toMatchObject({ reason: refusal({ laterAct: { by: 'An admin' } }) });
    expect((await pool.query('SELECT 1 FROM experience_curation_log WHERE experience_id = $1', [TEMPLE])).rowCount).toBe(2);
  });

  it('for a curator whose scope does not reach the place, who is not told whether the row is there', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const { id } = await newest();
    await expect(takeBack(id, outsider)).rejects.toMatchObject({ statusCode: 403 });
    await expect(takeBack(id + 1000, outsider)).rejects.toMatchObject({ statusCode: 403 });
    expect((await place()).name).toBe('Bulguksa Temple');
  });

  it('from another place’s row, or one that does not say who held the field', async () => {
    await edit({ name: 'Bulguksa Temple' });
    const { id } = await newest();
    await expect(takeBack(id, admin, OTHER)).rejects.toMatchObject({ statusCode: 404 });
    await pool.query("UPDATE experience_curation_log SET details = details #- '{name,pinned}' WHERE id = $1", [id]);
    await expect(takeBack(id)).rejects.toMatchObject({ statusCode: 409 });
    expect((await place()).name).toBe('Bulguksa Temple');
  });
});

describe('a work two museums hold', () => {
  const work = async () => (await pool.query<{ id: number; name: string; made_year: number | null; claims: string[] }>(
    'SELECT id, name, made_year, curated_fields AS claims FROM treasures WHERE external_id = $1', [WORK],
  )).rows[0];
  const correctWork = async (body: object, museum: number) =>
    editWork({ params: { id: museum, treasureId: (await work()).id }, body: editWorkBodySchema.parse(body), caller: ana });

  beforeEach(async () => {
    await pool.query("INSERT INTO treasures (external_id, name, treasure_type, made_year) VALUES ($1, 'Bell', 'bell', 1754)", [WORK]);
    await pool.query(
      `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) SELECT p, (SELECT id FROM treasures WHERE external_id = $1), 'verified'
         FROM unnest($2::int[]) p`, [WORK, [TEMPLE, OTHER]],
    );
  });

  it('goes back with its claims, exact dates included', async () => {
    await correctWork({ name: 'Bell of Bulguksa', made: { year: 1755, month: null, day: null } }, TEMPLE);
    await takeBack((await newest()).id);
    expect(await work()).toMatchObject({ name: 'Bell', made_year: 1754, claims: [] });
  });

  it('is refused once who made it is held by attribution, though the names are the same', async () => {
    await correctWork({ artists: ['Jan'] }, TEMPLE);
    const { id } = await newest();
    await correctWork({ artists: ['Jan'], attributedArtists: ['Jan'] }, TEMPLE);
    await expect(takeBack(id)).rejects.toMatchObject(refusal({ laterAct: { field: 'attribution', by: 'Ana' } }));
    await takeBack((await newest()).id);
    await takeBack(id);
    expect(await work()).toMatchObject({ claims: [] });
  });

  it('is refused by an edit made at the other, which only an admin is told of', async () => {
    await correctWork({ name: 'Bell of Bulguksa' }, TEMPLE);
    const { id } = await newest();
    await correctWork({ name: 'The great bell' }, OTHER);
    await expect(takeBack(id)).rejects.toMatchObject(refusal({ laterAct: { field: 'name', by: 'Ana' } }));
    const refused = await takeBack(id, ana).catch((error: { body: object }) => error.body);
    expect(refused).toEqual({ error: 'Another change to the name came after this edit.' });
    expect((await work()).name).toBe('The great bell');
  });
});

describe('a part whose correction its site’s log holds', () => {
  const LUXOR = { name: 'Luxor Temple', ref: '87-002', lon: 32.639, lat: 25.6995 };
  const KARNAK = { name: 'Temple of Karnak', ref: '87-001', lon: 32.6573, lat: 25.7188 };
  let run: { sourceId: number; syncLogId: null };
  let luxor = 0;

  beforeEach(async () => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Ancient Thebes (take-back fixture)', ST_SetSRID(ST_MakePoint(32.65, 25.71), 4326))", [THEBES]);
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1::int, kind_id, id, $1::text, 'auto', NOW() FROM experience_sources WHERE id = 1`, [THEBES],
    );
    run = { sourceId: 1, syncLogId: null };
    await writeComponentLines(THEBES, [KARNAK, LUXOR], run);
    luxor = (await pool.query<{ id: number }>(
      'SELECT experience_id AS id FROM source_records WHERE whole_id = $1 AND external_id = $2', [THEBES, LUXOR.ref],
    )).rows[0].id;
  });

  it('is named and placed for its line again, as the list has it now', async () => {
    await correct(luxor, { name: 'Temple of Luxor', longitude: 32.7, latitude: 25.7 });
    const { id } = await newest(THEBES);
    await writeComponentLines(THEBES, [KARNAK, { ...LUXOR, name: 'Luxor Temple (Ipet-resyt)' }], run);
    expect((await place(luxor)).name).toBe('Temple of Luxor');
    expect((await takeBack(id, admin, THEBES)).stands).toEqual([{ field: 'name', value: 'Luxor Temple (Ipet-resyt)' }]);
    expect(await place(luxor)).toMatchObject({ name: 'Luxor Temple (Ipet-resyt)', lon: LUXOR.lon, claims: [] });
  });

  it('is refused by an edit its own log holds', async () => {
    await correct(luxor, { name: 'Temple of Luxor' });
    const { id } = await newest(THEBES);
    await edit({ name: 'Luxor' }, ana, luxor);
    await expect(takeBack(id, admin, THEBES)).rejects.toMatchObject(refusal({ laterAct: { field: 'name', by: 'Ana' } }));
    expect((await place(luxor)).name).toBe('Luxor');
  });
});
