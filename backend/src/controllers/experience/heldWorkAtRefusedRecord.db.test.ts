import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { reviewQueueQuerySchema } from '../../types/index.js';
import { getReviewQueue } from './reviewQueueController.js';
import { publishUnderLock } from './publishController.js';
import { getExperienceTreasures } from './experienceTreasureController.js';

/**
 * Who is asked about a new work a run placed through a record its kind refused
 * (#3236), executed against PostgreSQL.
 *
 * Art Museums writes the works at every venue it holds a record of, its refused
 * records included, so a new painting it places at the Scrovegni Chapel arrives
 * held under a record readers never see. The question goes to the kind a
 * traveller does see the place under, as it does for a link nothing placed. The
 * fixture's three places are made up after real ones: a chapel Places of worship
 * offers, a museum no kind offers (the Amsterdam Museum's shape), and a museum
 * Archaeology offers whose Art Museums record is an arrival nobody has passed.
 * Ids are the fixture's own, deleted before and after.
 */

const PLACES = { chapel: 9530, museum: 9531, capitoline: 9532 } as const;
type Place = keyof typeof PLACES;
const NAME = '(held work fixture)';
const WORK = 'Q9530-tribute-money-fixture';
const ADMIN_UUID = '00000000-0000-4000-8000-000000009530';

type Source = { id: number; kind_id: number };
let adminId = 0;
let art: Source;
let worship: Source;
let archaeology: Source;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1::int[])', [Object.values(PLACES)]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(PLACES)]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [ADMIN_UUID]);
}

const sourceNamed = async (name: string): Promise<Source> =>
  (await pool.query<Source>('SELECT id, kind_id FROM experience_sources WHERE name = $1', [name])).rows[0];

/** A place and its records, each with its admission and state. */
async function place(at: Place, records: [Source, 'admitted' | 'refused', 'auto' | 'pending' | 'verified'][]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(11.8796, 45.4119), 4326))`,
    [PLACES[at], `${at} ${NAME}`],
  );
  for (const [source, admission, state] of records) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, $3, $4, $5, $6::varchar, CASE WHEN $6::varchar <> 'pending' THEN NOW() END)`,
      [PLACES[at], source.kind_id, source.id, `Q${PLACES[at]}001`, admission, state],
    );
  }
}

/** The new painting an Art Museums run placed at the place, held, as the run writes it. */
async function heldWork(at: Place): Promise<number> {
  const { rows: [{ id: treasure }] } = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($1, 'The Tribute Money', 'painting', 'pending')
     ON CONFLICT (external_id) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [WORK],
  );
  const { rows: [{ id: link }] } = await pool.query<{ id: number }>(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'pending') RETURNING id`,
    [PLACES[at], treasure],
  );
  await pool.query(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence)
     SELECT $1::int, m.id, 'statement' FROM source_records m WHERE m.experience_id = $2 AND m.source_id = $3`,
    [link, PLACES[at], art.id],
  );
  return treasure;
}

const recordOf = async (at: Place, source: Source): Promise<number> =>
  (await pool.query<{ id: number }>(
    'SELECT id FROM source_records WHERE experience_id = $1 AND source_id = $2', [PLACES[at], source.id],
  )).rows[0].id;

const queue = () => getReviewQueue({
  query: reviewQueueQuerySchema.parse({ q: NAME }),
  caller: { id: adminId, role: 'admin' } as Express.User,
});

/** The contents cards at the place: the record each is asked through, and the works it asks about. */
const contentsAt = async (at: Place) => (await queue()).contents
  .filter((card) => card.id === PLACES[at])
  .map((card) => ({ membership: card.membership_id, works: (card.pending_works ?? []).map((work) => work.name) }));

const shownAt = async (at: Place) =>
  (await getExperienceTreasures({ params: { id: PLACES[at] }, caller: undefined })).treasures.map((work) => work.name);

beforeEach(async () => {
  await clear();
  [art, worship, archaeology] = await Promise.all(['Art Museums', 'Places of worship', 'Archaeology'].map(sourceNamed));
  adminId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'An admin', 'admin') RETURNING id`, [ADMIN_UUID],
  )).rows[0].id;
  await place('chapel', [[art, 'refused', 'pending'], [worship, 'admitted', 'verified']]);
  await place('museum', [[art, 'refused', 'auto']]);
  await place('capitoline', [[art, 'admitted', 'pending'], [archaeology, 'admitted', 'verified']]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a held work placed only through a refused record (#3236)', () => {
  it('is asked on the chapel\'s card through the kind a traveller sees it under, and answering it shows the work', async () => {
    await heldWork('chapel');
    const worshipRecord = await recordOf('chapel', worship);

    expect(await contentsAt('chapel')).toEqual([{ membership: worshipRecord, works: ['The Tribute Money'] }]);
    expect(await shownAt('chapel')).toEqual([]);

    const { refusal } = await publishUnderLock(PLACES.chapel, adminId, null, { contentsOnly: true, membershipId: worshipRecord });

    expect(refusal).toBeUndefined();
    expect(await shownAt('chapel')).toEqual(['The Tribute Money']);
    expect(await contentsAt('chapel')).toEqual([]);
  });

  it('is asked of nobody at a place no kind offers, and stays held', async () => {
    await heldWork('museum');

    expect(await contentsAt('museum')).toEqual([]);
    expect(await shownAt('museum')).toEqual([]);
  });

  it('stays the arrival\'s where the record that placed it is admitted and unread, asked of no other kind', async () => {
    await heldWork('capitoline');

    // The Archaeology record offers the place, yet the painting is the Art Museums arrival's to release.
    expect(await contentsAt('capitoline')).toEqual([]);
    expect((await queue()).arrivals.filter((card) => card.id === PLACES.capitoline).map((card) => card.membership_id))
      .toEqual([await recordOf('capitoline', art)]);
  });
});
