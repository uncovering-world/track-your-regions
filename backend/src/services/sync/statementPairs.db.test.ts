import type { PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pool } from '../../db/index.js';
import { STATEMENT_SOURCE_ID } from '../../db/membership.js';
import { leafCountSql } from '../../db/visits.js';
import { drainPairing } from './mergeProposalFinder.js';
import { STATEMENT_ANSWER_REACH_M } from './statementPairs.js';

/**
 * A Wikidata part statement toward a place that has parts, read at any
 * distance and answered within 10 km (#3073, ADR-0259), against PostgreSQL,
 * with what it leaves a whole's count (ADR-0246 decision 3).
 *
 * Modelled on the Frontiers of the Roman Empire of the development catalogue
 * on 2026-12-16, on an island nobody surveys (0.5 S, 172 W): a serial site of
 * four listed stretches, 5 km apart, with no pin of its own; a wall 200 m from
 * its first stretch whose item states P361 "part of" the site's, as Hadrian's
 * Wall's Q57357 states of Q4147903; a second wall a curator made a group of
 * two of the site's stretches before its statement was read; a wall 25 km
 * from the nearest stretch, as the Antonine Wall stands 125 km off; a
 * stretch's twin 10 m from it under its name; and a place with no parts
 * whose item another's states P361 toward. Ids and items are the fixture's
 * own, deleted before and after.
 */

const ISLAND = { lat: -0.5, lon: -172.0 };
const P = {
  site: 930730, stretch1: 930731, stretch2: 930732, stretch3: 930733, stretch4: 930734,
  wall: 930740, groupWall: 930741, farWall: 930742, twin: 930743, lone: 930744, loneStretch: 930745,
  laterWall: 930746, takenBack: 930747, unpaired: 930748, heldWall: 930749,
  island: 930750, oldTown: 930751, church: 930752, oldTownTwo: 930753, chapel: 930754, oldTownGate: 930755,
} as const;
const FIXTURE_DUMP = 'statement-pairs-fixture-3073';
const CURATOR = 'statement-pairs-fixture-curator';
let curatorId: number;
const ALL = Object.values(P);
const item = (id: number) => `Q${id}001`;
const ITEMS = ALL.map(item);

/** Metres east of the island's centre as degrees of longitude, near the equator. */
const east = (metres: number) => ISLAND.lon + metres / 111_320;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_merge_proposals WHERE place_a = ANY($1) OR place_b = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
  await pool.query('DELETE FROM experience_parts WHERE whole_id = ANY($1) OR part_id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM wikidata_claims WHERE subject = ANY($1)', [ITEMS]);
  await pool.query(
    'DELETE FROM wikidata_subset_builds WHERE build_id IN (SELECT id FROM dump_builds WHERE dump = $1)', [FIXTURE_DUMP],
  );
  await pool.query('DELETE FROM dump_builds WHERE dump = $1', [FIXTURE_DUMP]);
}

/** A published place of a kind, known to its source by its item, or a World Heritage site by its number with its item. */
async function place(id: number, name: string, source: string, lon: number | null): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [id, name, lon, ISLAND.lat],
  );
  const site = source === 'UNESCO World Heritage Sites';
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, wikidata_items, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, $3, 'auto', NOW() FROM experience_sources s WHERE s.name = $4`,
    [id, site ? String(id) : item(id), site ? [item(id)] : null, source],
  );
}

/** A stretch the site's list names, standing where its line puts it. */
async function stretch(id: number, name: string, lon: number, n: number): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))',
    [id, name, lon, ISLAND.lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326))`,
    [id, P.site, `${P.site}-00${n}`, name, lon, ISLAND.lat],
  );
}

/** A best-ranked P361 "part of" from the part's item toward the whole's, its id of Wikidata's shape. */
async function partOf(part: number, whole: number): Promise<void> {
  await pool.query(
    `INSERT INTO wikidata_claims (subject, property, statement_id, rank, value_item)
     VALUES ($1, 'P361', $1 || '$' || md5($1 || $2), 0, $2)`,
    [item(part), item(whole)],
  );
}

interface PairRow {
  place_a: number;
  place_b: number;
  found_by: string;
  distance_m: number;
  reach_m: number;
  answer: string | null;
  part_id: number | null;
  answered_by_catalogue: boolean;
  found_statement: Record<string, unknown> | null;
}

const pairOf = async (a: number, b: number) => (await pool.query<PairRow>(
  `SELECT place_a, place_b, found_by, distance_m, reach_m, answer, part_id, answered_by_catalogue, found_statement
     FROM experience_merge_proposals WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)`,
  [a, b],
)).rows[0];

const wholesOf = async (part: number) => (await pool.query<{ whole_id: number; reason: string }>(
  'SELECT whole_id, reason FROM experience_parts WHERE part_id = $1 ORDER BY whole_id', [part],
)).rows;

const leafCount = async (id: number) => (await pool.query<{ n: number | null }>(
  `SELECT ${leafCountSql('$1::int')} AS n`, [id],
)).rows[0].n;

beforeAll(async () => {
  await clear();
  buildReadBefore = (await pool.query<{ statements_build_id: number | null }>(
    'SELECT statements_build_id FROM experience_pairing_rule',
  )).rows[0].statements_build_id;
  await place(P.site, 'Fixture Frontiers', 'UNESCO World Heritage Sites', null);
  await stretch(P.stretch1, 'Grindon Camp', east(0), 1);
  await stretch(P.stretch2, 'Fixture Milecastle', east(5000), 2);
  await stretch(P.stretch3, 'Banks Turret', east(10000), 3);
  await stretch(P.stretch4, 'Birdoswald Fort', east(15000), 4);

  // The wall, 200 m from the nearest stretch: no near rule pairs it, its name being nothing like the stretch's.
  await place(P.wall, 'Vallum Barrier', 'Archaeology', east(200));
  await partOf(P.wall, P.site);
  // A wall a curator made a group of two of the site's stretches before its statement was read:
  // a serial object, holding its Archaeology item as referring (ADR-0218 decision 13).
  await place(P.groupWall, 'Upper Barrier', 'Archaeology', east(12500));
  await pool.query(
    `INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator'), ($1, $3, 'curator')`,
    [P.groupWall, P.stretch3, P.stretch4],
  );
  await partOf(P.groupWall, P.site);
  // 25 km from the nearest stretch.
  await place(P.farWall, 'Northern Barrier', 'Archaeology', east(40000));
  await partOf(P.farWall, P.site);
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'admin') RETURNING id`, [CURATOR],
  )).rows[0].id;
  // The second stretch's twin, 10 m off under its name: the near pair asks first whether the two are one place.
  await place(P.twin, 'Fixture Milecastle', 'Places of worship', east(5010));
  await partOf(P.twin, P.site);
  // A place with no parts, toward which another's item states P361.
  await place(P.lone, 'Lone Rampart', 'Archaeology', east(80000));
  await place(P.loneStretch, 'Western Ditch', 'Places of worship', east(80100));
  await partOf(P.loneStretch, P.lone);

  expect(await drainPairing()).not.toBeNull();
});

let buildReadBefore: number | null = null;

afterAll(async () => {
  await clear();
  await pool.query('UPDATE experience_pairing_rule SET statements_build_id = $1', [buildReadBefore]);
  await pool.end();
});

/** Only these places due for pairing, as a writer of theirs would leave them. */
async function onlyDue(...places: number[]): Promise<void> {
  await pool.query('DELETE FROM experience_pairing_due WHERE experience_id = ANY($1)', [ALL]);
  await pool.query('INSERT INTO experience_pairing_due (experience_id) SELECT unnest($1::int[]) ON CONFLICT DO NOTHING', [places]);
}

describe('a part statement toward a place with parts (#3073, ADR-0259)', () => {
  it('is answered part of where the part stands within 10 km of the nearest place of the whole', async () => {
    expect(STATEMENT_ANSWER_REACH_M).toBe(10000);
    expect(await pairOf(P.wall, P.site)).toMatchObject({
      found_by: 'statement', distance_m: 200, reach_m: STATEMENT_ANSWER_REACH_M,
      answer: 'part_of', part_id: P.wall, answered_by_catalogue: true,
      found_statement: { property: 'P361', subject: item(P.wall), value: item(P.site), partId: P.wall },
    });
    expect(await wholesOf(P.wall)).toEqual([{ whole_id: P.site, reason: 'wikidata_part_of' }]);
    const records = await pool.query(
      'SELECT 1 FROM source_records WHERE source_id = $1 AND whole_id = $2 AND experience_id = $3',
      [STATEMENT_SOURCE_ID, P.site, P.wall],
    );
    expect(records.rowCount).toBe(1);
  });

  it('is left open for a curator beyond 10 km, with the statement and the distance', async () => {
    const far = await pairOf(P.farWall, P.site);
    expect(Math.abs(far.distance_m - 25000)).toBeLessThan(50);
    expect(far).toMatchObject({
      found_by: 'statement', answer: null, part_id: null, answered_by_catalogue: false,
      found_statement: { property: 'P361', subject: item(P.farWall), value: item(P.site), partId: P.farWall },
    });
    expect(await wholesOf(P.farWall)).toEqual([]);
  });

  it("is measured again when a place of the whole moves, though neither place of the pair is marked", async () => {
    // The site's fourth stretch is moved to 1 km from the far wall, as a run's new coordinate for its line would.
    await pool.query(
      `UPDATE experiences SET location = ST_SetSRID(ST_MakePoint($2, $3), 4326) WHERE id = $1`,
      [P.stretch4, east(39000), ISLAND.lat],
    );
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.farWall, P.site)).toMatchObject({
      found_by: 'statement', answer: 'part_of', part_id: P.farWall, answered_by_catalogue: true,
    });
    expect(Math.abs((await pairOf(P.farWall, P.site)).distance_m - 1000)).toBeLessThan(50);
  });

  it('reads a serial object by the item its own kind record is keyed by, so a group made first is answered alike', async () => {
    expect(await pairOf(P.groupWall, P.site)).toMatchObject({
      found_by: 'statement', distance_m: 0, answer: 'part_of', part_id: P.groupWall, answered_by_catalogue: true,
    });
    expect(await wholesOf(P.groupWall)).toEqual([{ whole_id: P.site, reason: 'wikidata_part_of' }]);
  });

  it('waits while its part is asked whether it is the same place as one of the whole\'s parts', async () => {
    expect(await pairOf(P.stretch2, P.twin)).toMatchObject({ found_by: 'similar', answer: null });
    expect(await pairOf(P.twin, P.site)).toBeUndefined();
  });

  it('is asked once a curator answers the twin two places, the answer marking both its places', async () => {
    const marked = async () => (await pool.query<{ experience_id: number }>(
      'SELECT experience_id FROM experience_pairing_due WHERE experience_id = ANY($1::int[]) ORDER BY experience_id',
      [[P.stretch2, P.twin]],
    )).rows.map(row => row.experience_id);
    expect(await marked()).toEqual([]);
    await pool.query(
      `UPDATE experience_merge_proposals SET answer = 'two', answered_by = $3, answered_at = NOW()
        WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)`,
      [P.stretch2, P.twin, curatorId],
    );
    expect(await marked()).toEqual([P.stretch2, P.twin].sort((a, b) => a - b));
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.twin, P.site)).toMatchObject({ found_by: 'statement', answer: 'part_of', part_id: P.twin });
  });

  it('proposes nothing toward a place with no parts, which the series check asks instead', async () => {
    expect(await pairOf(P.loneStretch, P.lone)).toBeUndefined();
  });

  it("is never proposed between two places of one whole, as Lokrum Island toward the Old City of Dubrovnik's old town", async () => {
    // Two places the site's list names, 1.5 km apart: an island, and an old town a church stands inside. The
    // island's item states P361 toward the old town's, as Lokrum states it toward the item the Old City of
    // Dubrovnik and its old town both carry; the island is the site's other place, never a part of the old town.
    await place(P.island, 'Fixture Island', 'Archaeology', east(1000));
    await place(P.oldTown, 'Fixture Old Town', 'Archaeology', east(2500));
    await place(P.church, 'Fixture Church', 'Places of worship', east(2600));
    for (const [id, n] of [[P.island, 5], [P.oldTown, 6]] as const) {
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
         VALUES ($1, $2, 10, $3, 'auto', NOW())`,
        [id, P.site, `${P.site}-00${n}`],
      );
    }
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [P.oldTown, P.church]);
    await partOf(P.island, P.oldTown);
    await onlyDue(P.island, P.oldTown);
    expect(await drainPairing()).not.toBeNull();

    expect(await pairOf(P.island, P.oldTown)).toBeUndefined();
    expect(await wholesOf(P.island)).toEqual([{ whole_id: P.site, reason: 'component' }]);
    // The fixture's later counts read the site's four stretches.
    await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[P.island, P.oldTown, P.church]]);
  });

  it("makes a place a part of the old town whose item it states, a component of the site its item also names, whichever pair is written first", async () => {
    // A chapel whose item states P361 toward the site's item and toward its old town's, 3 km from the stretches:
    // both pairs are found in one round, neither record standing yet, and each is answered within 10 km.
    await place(P.oldTownTwo, 'Palisade Quarter', 'Archaeology', east(3000));
    await place(P.oldTownGate, 'Harbour Steps', 'Archaeology', east(3050));
    await place(P.chapel, 'Saint Barbara', 'Places of worship', east(3100));
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, curation_state, published_at)
       VALUES ($1, $2, 10, $3, 'auto', NOW())`,
      [P.oldTownTwo, P.site, `${P.site}-007`],
    );
    await pool.query(`INSERT INTO experience_parts (whole_id, part_id, reason) VALUES ($1, $2, 'curator')`, [P.oldTownTwo, P.oldTownGate]);
    await partOf(P.chapel, P.site);
    await partOf(P.chapel, P.oldTownTwo);
    await onlyDue(P.chapel, P.site, P.oldTownTwo);
    expect(await drainPairing()).not.toBeNull();

    // The chapel is no component, so the old town, a component of the site, may hold it (ADR-0263): it is a part of
    // the old town whichever pair the drain wrote first (the lower proposal), and below the site, by its own record
    // where the site's pair came first, or through the old town, whose pair then leaves the site's one standing
    // below it already, reopened and proposed no more. A second drain leaves it so.
    const wholes = (await wholesOf(P.chapel)).map(row => row.whole_id);
    expect(wholes).toContain(P.oldTownTwo);
    expect(await pairOf(P.chapel, P.oldTownTwo)).toMatchObject({ answer: 'part_of', part_id: P.chapel, answered_by_catalogue: true });
    const above = async () => (await pool.query<{ id: number }>(
      'SELECT place_ancestors(ARRAY[$1::int]) AS id ORDER BY 1', [P.chapel],
    )).rows.map(row => row.id);
    expect(await above()).toEqual([P.site, P.oldTownTwo].sort((a, b) => a - b));
    for (let round = 0; round < 2; round += 1) {
      const records = await pool.query(
        'SELECT 1 FROM source_records WHERE source_id = $1 AND whole_id = $2 AND experience_id = $3',
        [STATEMENT_SOURCE_ID, P.site, P.chapel],
      );
      if (wholes.includes(P.site)) {
        expect(await pairOf(P.chapel, P.site)).toMatchObject({ answer: 'part_of', part_id: P.chapel });
        expect(records.rowCount).toBe(1);
      } else {
        expect(await pairOf(P.chapel, P.site)).toBeUndefined();
        expect(records.rowCount).toBe(0);
      }
      await onlyDue(P.chapel, P.site, P.oldTownTwo);
      expect(await drainPairing()).not.toBeNull();
    }
    expect((await wholesOf(P.chapel)).map(row => row.whole_id)).toEqual(wholes);
    // Neither whole counts the chapel a statement put in it, however many of them hold it (ADR-0259 decision 5).
    const countedChapel = await pool.query('SELECT 1 FROM whole_counted_places WHERE place_id = $1', [P.chapel]);
    expect(countedChapel.rowCount).toBe(0);
    await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [[P.oldTownTwo, P.oldTownGate, P.chapel]]);
  });
});

describe('a part statement read again as its inputs change (#3073)', () => {
  it('is proposed after a subset build adds it, though neither of its places is marked', async () => {
    await place(P.laterWall, 'Southern Ditch', 'Archaeology', east(300));
    expect(await drainPairing()).not.toBeNull();
    // A later dump's statement, read by no round: no writer marks a place for it.
    await partOf(P.laterWall, P.site);
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.laterWall, P.site)).toBeUndefined();

    // The build that brought it is swapped in: the next drain reads every statement again.
    const build = (await pool.query<{ id: number }>(
      `INSERT INTO dump_builds (dump, mode, status) VALUES ($1, 'local', 'success') RETURNING id`, [FIXTURE_DUMP],
    )).rows[0].id;
    await pool.query(
      `INSERT INTO wikidata_subset_builds (build_id, dump_date, counts) VALUES ($1, CURRENT_DATE, '{}')`, [build],
    );
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.laterWall, P.site)).toMatchObject({
      found_by: 'statement', answer: 'part_of', part_id: P.laterWall, answered_by_catalogue: true,
    });
    expect((await pool.query('SELECT statements_build_id FROM experience_pairing_rule')).rows[0])
      .toEqual({ statements_build_id: build });
  });

  it("keeps a curator's take-back while a twin question holds the pair, and never answers it again", async () => {
    await place(P.takenBack, 'Eastern Fosse', 'Archaeology', east(10300));
    await partOf(P.takenBack, P.site);
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.takenBack, P.site)).toMatchObject({ answer: 'part_of', answered_by_catalogue: true });
    // A curator takes the answer back: the pair is open again, marked, and the part is gone.
    await pool.query(
      `UPDATE experience_merge_proposals
          SET answer = NULL, part_id = NULL, answered_at = NULL, answered_by_catalogue = false,
              answer_statement = NULL, taken_back_at = NOW()
        WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)`,
      [P.takenBack, P.site],
    );
    await pool.query('DELETE FROM source_records WHERE source_id = $1 AND whole_id = $2 AND experience_id = $3',
      [STATEMENT_SOURCE_ID, P.site, P.takenBack]);
    // Renamed and moved beside the third stretch, it is asked first whether it is that stretch.
    await pool.query(
      'UPDATE experiences SET name = $2, location = ST_SetSRID(ST_MakePoint($3, $4), 4326) WHERE id = $1',
      [P.takenBack, 'Banks Turret', east(10005), ISLAND.lat],
    );
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.stretch3, P.takenBack)).toMatchObject({ found_by: 'similar', answer: null });
    const waiting = await pool.query<{ taken_back: boolean; answer: string | null }>(
      `SELECT taken_back_at IS NOT NULL AS taken_back, answer FROM experience_merge_proposals
        WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)`,
      [P.takenBack, P.site],
    );
    expect(waiting.rows).toEqual([{ taken_back: true, answer: null }]);
    // Its measures follow the move while it waits, since its card shows them: 5 m from the third stretch, not 300 m.
    expect((await pairOf(P.takenBack, P.site)).distance_m).toBeLessThan(50);

    // The twin is answered two places: the statement's pair is asked again, and still a curator's to answer.
    await pool.query(
      `UPDATE experience_merge_proposals SET answer = 'two', answered_by = $3, answered_at = NOW()
        WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)`,
      [P.stretch3, P.takenBack, curatorId],
    );
    expect(await drainPairing()).not.toBeNull();
    expect(await pairOf(P.takenBack, P.site)).toMatchObject({ found_by: 'statement', answer: null, part_id: null });
    expect(await wholesOf(P.takenBack)).toEqual([]);
  });

  it("waits on its part's twin whichever batch of the round found the twin", async () => {
    // A place stating P361 toward the site, 5 m from the first stretch under its name, and only the site marked:
    // the site's batch, first in id order, reads the statement before the stretch's batch finds the twin.
    await place(P.unpaired, 'Grindon Camp', 'Archaeology', east(5));
    await partOf(P.unpaired, P.site);
    await onlyDue(P.site);
    expect(await drainPairing(1)).not.toBeNull();
    expect(await pairOf(P.stretch1, P.unpaired)).toMatchObject({ found_by: 'similar', answer: null });
    expect(await pairOf(P.unpaired, P.site)).toBeUndefined();
    expect(await wholesOf(P.unpaired)).toEqual([]);
  });
});

/**
 * Drain once while a curator holds the pair `a`/`b`'s key through the step
 * that takes statement pairs back for their twins (`holdForTwins`), and lets
 * it go before the round answers from Wikidata, as an answer the curator's
 * card refused does.
 */
async function drainWhileHeldAtTheHold(a: number, b: number): Promise<void> {
  const curator = await pool.connect();
  const restored: Array<() => void> = [];
  const connect = pool.connect.bind(pool) as () => Promise<PoolClient>;
  const spy = vi.spyOn(pool, 'connect').mockImplementation((async () => {
    const client = await connect();
    const query = client.query.bind(client) as (...args: unknown[]) => Promise<unknown>;
    restored.push(() => { client.query = query as PoolClient['query']; });
    client.query = (async (...args: unknown[]) => {
      if (typeof args[0] !== 'string' || !args[0].includes("p.found_by = 'statement' AND p.taken_back_at IS NULL")) {
        return query(...args);
      }
      const pair = await curator.query<{ id: number }>(
        'SELECT id FROM experience_merge_proposals WHERE place_a = LEAST($1::int, $2::int) AND place_b = GREATEST($1::int, $2::int)',
        [a, b],
      );
      await curator.query('BEGIN');
      await curator.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`merge_proposal:${pair.rows[0]?.id ?? 0}`]);
      try {
        return await query(...args);
      } finally {
        await curator.query('COMMIT');
      }
    }) as PoolClient['query'];
    return client;
  }) as never);
  try {
    expect(await drainPairing(1)).not.toBeNull();
  } finally {
    spy.mockRestore();
    for (const restore of restored) restore();
    curator.release();
  }
}

describe('a part statement whose twin a curator held as the round took such pairs back (#3073)', () => {
  it('is not answered from Wikidata while the twin is open, and the next round takes it back', async () => {
    // 5 m from the first stretch under its name, and only the site marked: the site's batch writes the
    // statement's pair before the stretch's batch finds the twin.
    await place(P.heldWall, 'Grindon Camp', 'Archaeology', east(-5));
    await partOf(P.heldWall, P.site);
    await onlyDue(P.site);
    await drainWhileHeldAtTheHold(P.heldWall, P.site);
    expect(await pairOf(P.stretch1, P.heldWall)).toMatchObject({ found_by: 'similar', answer: null });
    expect((await pairOf(P.heldWall, P.site))?.answer ?? null).toBeNull();
    expect(await wholesOf(P.heldWall)).toEqual([]);

    await onlyDue(P.site);
    expect(await drainPairing(1)).not.toBeNull();
    expect(await pairOf(P.heldWall, P.site)).toBeUndefined();
  });
});

describe("a whole's count after a statement makes it a part (ADR-0246 decision 3)", () => {
  it('counts only the stretches the list names, never a claimed part, and a group of stretches by its listed ones', async () => {
    // The wall is a leaf of the site now, and the group's stretches are the site's own.
    expect(await leafCount(P.site)).toBe(4);
    // The group of two stretches, now below the site whose list names them: "At least 1 of 2 places", as Hadrian's Wall reads "Some of 182 places".
    expect(await leafCount(P.groupWall)).toBe(2);
    // The wall that is only a statement's part counts nothing of its own.
    expect(await leafCount(P.wall)).toBeNull();
  });
});
