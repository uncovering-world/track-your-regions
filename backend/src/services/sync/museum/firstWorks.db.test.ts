import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import type { ProcessedContent } from '../types.js';

/**
 * A source's first works at a museum pass the gate (#2720, ADR-0230; #2733,
 * ADR-0231), executed against
 * PostgreSQL through the run's own upsert: whether a work and its link arrive
 * held is decided in SQL, from an answer read once before the first work.
 *
 * The museum is the Louvre as the refill of 2026-12-01 left it: verified in Art
 * Museums, a gated source, and showing no work. The works are the Louvre's own,
 * under the fixture's references; the ids are the fixture's, deleted before and
 * after.
 */

const LOUVRE = 9610;
const LOUVRE_QID = 'Q9610901';

const painting = (ref: string, name: string): ProcessedContent => ({
  externalId: `Q9611-${ref}-fixture`, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 30,
});

const FIRST_FIVE = [
  painting('liberty', 'Liberty Leading the People'),
  painting('medusa', 'The Raft of the Medusa'),
  painting('coronation', 'The Coronation of Napoleon'),
  painting('cana', 'The Wedding at Cana'),
  painting('oath', 'Oath of the Horatii'),
];
const SIXTH = painting('lacemaker', 'The Lacemaker');
const REFUSED = painting('copy', 'A copy filed at the wrong museum');
/** What Archaeology places at the Louvre, minutes before Art Museums runs in the grouped order (#2733). */
const ANTIQUITIES = [
  { ...painting('samothrace', 'Winged Victory of Samothrace'), treasureType: 'sculpture' },
  { ...painting('milo', 'Venus de Milo'), treasureType: 'sculpture' },
];
const ALL = [...FIRST_FIVE, SIXTH, REFUSED, ...ANTIQUITIES];

type Source = { id: number; kind_id: number };
let artMuseums: Source;
let archaeology: Source;
const logs: number[] = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [ALL.map(work => work.externalId)]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [LOUVRE]);
  if (logs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

/**
 * The Louvre in Art Museums, passed by a curator or still unread, and in any
 * other kind `also` names, passed there.
 */
async function louvre(state: 'verified' | 'pending', also: Source[] = []): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Louvre Museum', ST_SetSRID(ST_MakePoint(2.3376, 48.8606), 4326))`,
    [LOUVRE],
  );
  const memberships: [Source, string][] = [[artMuseums, state], ...also.map((other): [Source, string] => [other, 'verified'])];
  for (const [source, curation] of memberships) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, $3, $4, 'admitted', $5, CASE WHEN $6::boolean THEN NOW() END)`,
      [LOUVRE, source.kind_id, source.id, LOUVRE_QID, curation, curation === 'verified'],
    );
  }
}

/** One run of `source` (Art Museums unless named) writing `works` at the Louvre. */
async function run(works: ProcessedContent[], source: Source = artMuseums): Promise<void> {
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [source.id],
  )).rows[0].id;
  logs.push(log);
  await upsertVenueTreasures(LOUVRE, works, { fetched: new Map(), stored: new Map() },
    { syncLogId: log, withdrawalSkippedReason: 'a fixture run', sourceId: source.id }, []);
}

/** Each work at the Louvre: its link's state and its own, and whether a curator turned it down here. */
const links = async () => Object.fromEntries((await pool.query<{ name: string; link: string; work: string; refused: boolean }>(
  `SELECT t.name, et.curation_state AS link, t.curation_state AS work, et.refused_at IS NOT NULL AS refused
     FROM experience_treasures et JOIN treasures t ON t.id = et.treasure_id
    WHERE et.experience_id = $1`, [LOUVRE],
)).rows.map(({ name, ...row }) => [name, row]));

const shown = { link: 'auto', work: 'auto', refused: false };
const held = { link: 'pending', work: 'pending', refused: false };

beforeEach(async () => {
  artMuseums = (await pool.query<Source>(
    "SELECT id, kind_id FROM experience_sources WHERE name = 'Art Museums' AND requires_curation",
  )).rows[0];
  expect(artMuseums, 'the fixture needs Art Museums gated').toBeDefined();
  archaeology = (await pool.query<Source>(
    "SELECT id, kind_id FROM experience_sources WHERE name = 'Archaeology' AND requires_curation",
  )).rows[0];
  expect(archaeology, 'the fixture needs Archaeology gated').toBeDefined();
  await clear();
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a source's first works at a museum (#2720, ADR-0230; #2733, ADR-0231)", () => {
  it('pass the gate on a verified museum showing none: five works, none held', async () => {
    await louvre('verified');

    await run(FIRST_FIVE);

    expect(await links()).toEqual(Object.fromEntries(FIRST_FIVE.map(work => [work.name, shown])));
  });

  it('hold a sixth work arriving where the five are shown', async () => {
    await louvre('verified');
    await run(FIRST_FIVE);

    await run([...FIRST_FIVE, SIXTH]);

    const after = await links();
    expect(after[SIXTH.name]).toEqual(held);
    expect(FIRST_FIVE.map(work => after[work.name])).toEqual(FIRST_FIVE.map(() => shown));
  });

  it('pass where the only work shown is one a curator placed there (#1751)', async () => {
    await louvre('verified');
    await run([SIXTH]);
    await pool.query(`UPDATE experience_treasure_placements p SET evidence = 'curator' FROM experience_treasures et
                       WHERE et.id = p.link_id AND et.experience_id = $1`, [LOUVRE]);

    await run(FIRST_FIVE);

    const after = await links();
    expect(FIRST_FIVE.map(work => after[work.name])).toEqual(FIRST_FIVE.map(() => shown));
  });

  it('keep out a work a curator refused here, while the others pass', async () => {
    await louvre('verified');
    // The link as a curator's refusal leaves it: unread, and turned down here.
    await pool.query(
      `WITH work AS (
         INSERT INTO treasures (external_id, name, treasure_type, curation_state) VALUES ($2, $3, 'painting', 'pending') RETURNING id
       )
       INSERT INTO experience_treasures (experience_id, treasure_id, curation_state, refused_at)
       SELECT $1, work.id, 'pending', NOW() FROM work`,
      [LOUVRE, REFUSED.externalId, REFUSED.name],
    );

    await run([REFUSED, ...FIRST_FIVE]);

    const after = await links();
    expect(after[REFUSED.name]).toEqual({ link: 'pending', work: 'pending', refused: true });
    expect(FIRST_FIVE.map(work => after[work.name])).toEqual(FIRST_FIVE.map(() => shown));
  });

  it('wait with an unread museum, whose arrival a curator answers with its works', async () => {
    await louvre('pending');

    await run(FIRST_FIVE);

    expect(await links()).toEqual(Object.fromEntries(FIRST_FIVE.map(work => [work.name, held])));
  });

  it("wait with the run's own unread arrival, where another kind offers the museum", async () => {
    // Offered as archaeology, unread as an art museum: the gate is per source,
    // so Art Museums' works wait on its own arrival.
    await louvre('pending', [archaeology]);

    await run(FIRST_FIVE);

    expect(await links()).toEqual(Object.fromEntries(FIRST_FIVE.map(work => [work.name, held])));
  });

  it("pass for each source in turn, where the other source's works are already shown", async () => {
    // The grouped order of 2026-12-02: Archaeology fills the Louvre's
    // antiquities, then Art Museums fills its paintings. Each is that
    // source's first fill, whatever the other put on the wall before it.
    await louvre('verified', [archaeology]);

    await run(ANTIQUITIES, archaeology);
    await run(FIRST_FIVE);

    expect(await links()).toEqual(Object.fromEntries([...ANTIQUITIES, ...FIRST_FIVE].map(work => [work.name, shown])));
  });

  it("hold one painting a later run of the same source adds, beside the other source's works", async () => {
    await louvre('verified', [archaeology]);
    await run(ANTIQUITIES, archaeology);
    await run(FIRST_FIVE);

    await run([...FIRST_FIVE, SIXTH]);

    const after = await links();
    expect(after[SIXTH.name]).toEqual(held);
    expect([...ANTIQUITIES, ...FIRST_FIVE].map(work => after[work.name])).toEqual([...ANTIQUITIES, ...FIRST_FIVE].map(() => shown));
  });
});
