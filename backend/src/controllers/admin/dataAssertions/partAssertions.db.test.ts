import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../../db/index.js';
import { partAssertions } from './partAssertions.js';

/**
 * The part rules (#2119), against PostgreSQL.
 *
 * The fixture is the Rainforests of the Atsinanana as the World Heritage run
 * leaves them: Masoala's parcels, each a part carrying the national park's
 * Wikidata item, two of them 5 km apart, and a copy of one parcel's line
 * standing on the parcel itself. Ids are the fixture's own, deleted before and
 * after.
 */

const SITE = 9680;
const NORTH = 9681;
const SOUTH = 9682;
const COPY = 9683;
const UNREAD = 9684;
const LOWER = 9685;
const LOWEST = 9686;
const PLACES = [SITE, NORTH, SOUTH, COPY, UNREAD, LOWER, LOWEST];
const PARK = 'Q9680001';
const COMPONENTS_SOURCE = 10;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [PLACES]);
}

/**
 * A parcel at a latitude off Masoala's, its record in the site under `reference` carrying the park's
 * item: read unless `pending`, and still given by the list unless `withdrawn`.
 */
async function parcel(
  id: number, reference: string, lat: number, line: { state?: 'auto' | 'pending'; withdrawn?: boolean } = {},
): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(50.0, $3), 4326))`,
    [id, `Parc National de Masoala (${id})`, lat],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, reported_name,
                                 reported_location, curation_state, missing_since)
     VALUES ($1, $2, $3, $4, ARRAY[$5], 'Parc National de Masoala', ST_SetSRID(ST_MakePoint(50.0, $6), 4326), $7,
             CASE WHEN $8 THEN NOW() END)`,
    [id, SITE, COMPONENTS_SOURCE, reference, PARK, lat, line.state ?? 'auto', line.withdrawn ?? false],
  );
}

async function rowsOf(id: string): Promise<Array<Record<string, unknown>>> {
  const rule = partAssertions.find(assertion => assertion.id === id)!;
  return (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => Number(row.whole_id) === SITE);
}

beforeEach(async () => {
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Rainforests of the Atsinanana (parts fixture)', ST_SetSRID(ST_MakePoint(49.5, -15.5), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, '9680', 'auto', NOW() FROM experience_sources s WHERE s.name = 'UNESCO World Heritage Sites'`,
    [SITE],
  );
  // About 5.5 km apart.
  await parcel(NORTH, '9680-001', -15.45);
  await parcel(SOUTH, '9680-002', -15.50);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('one Wikidata item on parts of one site far apart', () => {
  it('lists the item with the parts a reader is shown, and the distance', async () => {
    // A third parcel whose line nobody has read is not asked about.
    await parcel(UNREAD, '9680-003', -15.60, { state: 'pending' });

    const rows = await rowsOf('item-on-far-parts');

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ item: PARK, parts: [`Parc National de Masoala (${NORTH}) (#${NORTH})`, `Parc National de Masoala (${SOUTH}) (#${SOUTH})`] });
    expect(Number(rows[0].metres)).toBeGreaterThan(5000);
    expect(partAssertions.find(a => a.id === 'item-on-far-parts')!.describe(rows[0])).toMatch(/ up to 5\.\d km apart, /);
  });

  it("keeps listing the item while a curator has said only which part it names, and drops it once the other part is answered", async () => {
    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'identifies')`,
      [NORTH, PARK],
    );
    expect(await rowsOf('item-on-far-parts')).toHaveLength(1);

    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'removed')`,
      [SOUTH, PARK],
    );
    expect(await rowsOf('item-on-far-parts')).toEqual([]);
  });
});

describe("a part whose item holds another part of its site (#1944)", () => {
  const CITY = 'Q9680101';
  const PRAETORIUM = 'Q9680102';
  const NUMBERED = 'Q9680103';
  const ITEMS = [CITY, PRAETORIUM, NUMBERED];

  async function clearClaims(): Promise<void> {
    await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
  }
  async function claim(subject: string, property: string, valueItem: string | null, value?: string): Promise<void> {
    await pool.query(
      `INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value_item, value)
       VALUES ($1, $2, $1 || '-' || $2 || '-' || COALESCE($3, $4), 0, $3, to_jsonb($4::text))`,
      [subject, property, valueItem, value ?? null],
    );
  }
  async function itemOf(id: number, item: string | null): Promise<void> {
    await pool.query('UPDATE source_records SET wikidata_items = $2::text[] WHERE experience_id = $1 AND whole_id = $3',
      [id, item === null ? [] : [item], SITE]);
  }

  beforeEach(async () => {
    await clearClaims();
    // NORTH holds the whole city; SOUTH is the Praetorium, its own item held by the city.
    await itemOf(NORTH, CITY);
    await itemOf(SOUTH, PRAETORIUM);
  });
  afterAll(clearClaims);

  it("lists a part whose item has another part's item as its part, or is named by it as its whole", async () => {
    expect(await rowsOf('item-holding-another-part')).toEqual([]);

    await claim(CITY, 'P527', PRAETORIUM);
    const rows = await rowsOf('item-holding-another-part');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ part_id: NORTH, reference: '9680-001', item: CITY, holds: [{ ref: '9680-002', name: `Parc National de Masoala (${SOUTH})` }] });

    await clearClaims();
    await claim(PRAETORIUM, 'P361', CITY);
    expect((await rowsOf('item-holding-another-part')).map(row => row.part_id)).toEqual([NORTH]);
  });

  it("finds the other part by an item carrying its number, where the part holds none", async () => {
    await itemOf(SOUTH, null);
    await claim(NUMBERED, 'P757', null, '9680-002');
    await claim(CITY, 'P527', NUMBERED);

    expect((await rowsOf('item-holding-another-part')).map(row => row.holds)).toEqual([[{ ref: '9680-002', name: `Parc National de Masoala (${SOUTH})` }]]);
  });

  it("drops the part once a curator chose its item on its card, or said the item only refers to it", async () => {
    await claim(CITY, 'P527', PRAETORIUM);
    await pool.query(
      `UPDATE source_records SET curated_fields = array_append(curated_fields, 'wikidata_items') WHERE experience_id = $1 AND whole_id = $2`,
      [NORTH, SITE],
    );
    expect(await rowsOf('item-holding-another-part')).toEqual([]);

    await pool.query(
      `UPDATE source_records SET curated_fields = array_remove(curated_fields, 'wikidata_items') WHERE experience_id = $1 AND whole_id = $2`,
      [NORTH, SITE],
    );
    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'refers')`,
      [NORTH, CITY],
    );
    expect(await rowsOf('item-holding-another-part')).toEqual([]);
  });
});

describe("a component candidate the catalogue refused on Jev's reading (#3139)", () => {
  /** A candidate for the North parcel's record, refused by `by`: the catalogue, a curator, or nobody yet. */
  async function candidate(item: string, by: 'catalogue' | 'curator' | 'open'): Promise<void> {
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_at, answered_by_catalogue)
       SELECT rec.id, $2, 'Maroantsetra lighthouse', 4200, 0.1, 'near',
              CASE WHEN $3 <> 'open' THEN 'refused' END, CASE WHEN $3 <> 'open' THEN NOW() END, $3 = 'catalogue'
         FROM source_records rec WHERE rec.experience_id = $1 AND rec.whole_id = $4`,
      [NORTH, item, by, SITE],
    );
  }

  it("lists the catalogue's refusals with the component, the item and the distance, and no curator's or open candidate", async () => {
    await candidate('Q9680101', 'catalogue');
    await candidate('Q9680102', 'curator');
    await candidate('Q9680103', 'open');

    const rows = await rowsOf('component-candidate-refused-on-reading');
    expect(rows.map(row => [row.reference, row.item, row.metres])).toEqual([['9680-001', 'Q9680101', 4200]]);
    const rule = partAssertions.find(assertion => assertion.id === 'component-candidate-refused-on-reading')!;
    expect(rule.describe({ ...rows[0], confidence: '0.97' })).toBe(
      `Rainforests of the Atsinanana (parts fixture) (#${SITE}), 9680-001 Parc National de Masoala (${NORTH}): `
      + 'Maroantsetra lighthouse (Q9680101), 4200 m away, Jev sure at 0.97',
    );
  });

  it('says that the component held the item by its number, and where the item states no coordinate (ADR-0301)', () => {
    const rule = partAssertions.find(assertion => assertion.id === 'component-candidate-refused-on-reading')!;
    expect(rule.describe({
      whole_name: 'Dutch Water Defence Lines', whole_id: 5507, reference: '759bis-007', part_name: 'Fort Werk IV', label: 'Werk IV',
      item: 'Q17607874', metres: -1, by_number: true, confidence: '1',
    })).toBe('Dutch Water Defence Lines (#5507), 759bis-007 Fort Werk IV: Werk IV (Q17607874), held by its number, states no coordinate, Jev sure at 1.00');
  });

  it('shows the reading the refusal rested on, though the question has since changed, and none given after it', async () => {
    await candidate('Q9680101', 'catalogue');
    const reading = async (judgement: string, confidence: number, when: string) => pool.query(
      `INSERT INTO experience_component_item_suggestions (record_id, wikidata_item, asked, judgement, confidence, probabilities, model, asked_at)
       SELECT rec.id, 'Q9680101', '{"component": "a name since changed"}', $2, $3, '{}', 'jev-1.16.0', NOW() + $4::interval
         FROM source_records rec WHERE rec.experience_id = $1 AND rec.whole_id = $5`,
      [NORTH, judgement, confidence, when, SITE],
    );
    await reading('other', 0.91, '-2 hours');
    await reading('other', 0.95, '-1 hour');
    await reading('other', 0.99, '1 hour');

    expect((await rowsOf('component-candidate-refused-on-reading')).map(row => Number(row.confidence))).toEqual([0.95]);
  });
});

describe('two parts of one site under one reference at one spot', () => {
  it('lists a copy of a line, hidden or not, and stops once its line is turned down', async () => {
    expect(await rowsOf('parts-of-one-whole-at-one-spot')).toEqual([]);

    // The copy a run left: pending, withdrawn, on the parcel itself.
    await parcel(COPY, '9680-001', -15.45, { state: 'pending', withdrawn: true });
    const rows = await rowsOf('parts-of-one-whole-at-one-spot');
    expect(rows).toMatchObject([{ reference: '9680-001', first_id: NORTH, second_id: COPY }]);
    expect(partAssertions.find(a => a.id === 'parts-of-one-whole-at-one-spot')!.describe(rows[0]))
      .toBe(`Rainforests of the Atsinanana (parts fixture) (#${SITE}), 9680-001: `
        + `Parc National de Masoala (${NORTH}) (#${NORTH}) and Parc National de Masoala (${COPY}) (#${COPY}), 0 m apart`);

    await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND whole_id = $2", [COPY, SITE]);
    expect(await rowsOf('parts-of-one-whole-at-one-spot')).toEqual([]);
  });
});

describe('a loop of parts, or a chain over four places (#2118)', () => {
  /** A curator's record making `part` a part of `whole`, written as the card's writer writes it. */
  async function curatorPart(whole: number, part: number): Promise<void> {
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, $3, 'admitted', 'verified', NOW())`,
      [part, whole, `curator-1-${whole}${part}`],
    );
  }
  const rule = partAssertions.find(assertion => assertion.id === 'parts-in-a-loop-or-too-deep')!;
  const chainRows = async () => (await pool.query<Record<string, unknown>>(rule.sql)).rows
    .filter(row => PLACES.includes(Number(row.whole_id)));

  it('names a chain seven places deep once, from its top, with its true depth', async () => {
    expect(await chainRows()).toEqual([]);
    await parcel(COPY, '9680-004', -15.70);
    await parcel(UNREAD, '9680-005', -15.80);
    await parcel(LOWER, '9680-006', -15.90);
    await parcel(LOWEST, '9680-007', -16.00);
    // The site over its parcel, and each parcel over the next.
    await curatorPart(NORTH, SOUTH);
    await curatorPart(SOUTH, COPY);
    await curatorPart(COPY, UNREAD);
    await curatorPart(UNREAD, LOWER);
    await curatorPart(LOWER, LOWEST);
    const rows = await chainRows();
    expect(rows).toMatchObject([{ whole_id: SITE, loop: false, places: 7 }]);
    expect(rule.describe(rows[0])).toMatch(/^7 places deep, of 4 at most: Rainforests of the Atsinanana \(parts fixture\) \(#9680\) › /);
  });

  it('names a loop as long as the walk goes, 32 places, once', async () => {
    const ring = Array.from({ length: 32 }, (_, i) => 96801 + i);
    try {
      await pool.query(
        `INSERT INTO experiences (id, name, location)
         SELECT id, 'Ring ' || id, ST_SetSRID(ST_MakePoint(50.0, -15.0), 4326)
           FROM unnest($1::int[]) AS id`,
        [ring],
      );
      // Each place a part of the one before it, the first of the last.
      await pool.query(
        `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
         SELECT part, whole, 11, 'curator-1-' || whole || part, 'admitted', 'verified', NOW()
           FROM unnest($1::int[], $2::int[]) AS pair(whole, part)`,
        [ring, [...ring.slice(1), ring[0]]],
      );
      const rows = (await pool.query<Record<string, unknown>>(rule.sql)).rows
        .filter(row => ring.includes(Number(row.whole_id)));
      expect(rows).toMatchObject([{ whole_id: ring[0], loop: true, places: 32 }]);
    } finally {
      await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [ring]);
    }
  });

  it('names a loop of three places once', async () => {
    await parcel(COPY, '9680-004', -15.70);
    await curatorPart(NORTH, SOUTH);
    await curatorPart(SOUTH, COPY);
    await curatorPart(COPY, NORTH);
    const rows = await chainRows();
    expect(rows).toMatchObject([{ whole_id: NORTH, loop: true, places: 3 }]);
    expect(rule.describe(rows[0])).toBe(
      `A loop of 3 places: Parc National de Masoala (${NORTH}) (#${NORTH}) › Parc National de Masoala (${SOUTH}) (#${SOUTH}) › `
      + `Parc National de Masoala (${COPY}) (#${COPY}) › Parc National de Masoala (${NORTH}) (#${NORTH})`,
    );
  });
});

describe("a record's shape by its parts (ADR-0218)", () => {
  /** A writer that went around place_ground(): the statement run with the triggers off. */
  const aroundTheTrigger = async (sql: string, params: unknown[]) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL session_replication_role = 'replica'");
      await client.query(sql, params);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  };
  const rowsOfSite = async (id: string) => {
    const rule = partAssertions.find(assertion => assertion.id === id)!;
    return (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => Number(row.id) === SITE);
  };

  it('finds the site of shape none with no point as its parts made it, and names a shape a writer forced', async () => {
    expect((await pool.query('SELECT shape, location FROM experiences WHERE id = $1', [SITE])).rows[0])
      .toEqual({ shape: 'none', location: null });
    expect(await rowsOfSite('whole-shape-drift')).toEqual([]);

    // A writer that went around the trigger: a serial site made an area, keeping a point.
    await aroundTheTrigger(
      "UPDATE experiences SET shape = 'area', location = ST_SetSRID(ST_MakePoint(49.5, -15.5), 4326), pin = ST_SetSRID(ST_MakePoint(49.5, -15.5), 4326) WHERE id = $1",
      [SITE],
    );
    const rows = await rowsOfSite('whole-shape-drift');
    expect(rows).toMatchObject([{ shape: 'area', expected: 'none' }]);
    expect(partAssertions.find(a => a.id === 'whole-shape-drift')!.describe(rows[0]))
      .toBe(`Rainforests of the Atsinanana (parts fixture) (#${SITE}) is area, and its parts, kinds and outline make it none`);
  });

  it('names a place made of parts left a point, beside the area its parts make it', async () => {
    // A parcel 55 m south of the northern one, made its part by a curator: an area.
    await parcel(LOWER, '9680-004', -15.4505);
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, 11, $3, 'admitted', 'verified', NOW())`, [LOWER, NORTH, `curator-1-${NORTH}${LOWER}`],
    );
    expect((await pool.query('SELECT shape FROM experiences WHERE id = $1', [NORTH])).rows[0].shape).toBe('area');

    // A writer that made it a point again.
    await aroundTheTrigger("UPDATE experiences SET shape = 'point' WHERE id = $1", [NORTH]);
    const rule = partAssertions.find(assertion => assertion.id === 'whole-shape-drift')!;
    const rows = (await pool.query<Record<string, unknown>>(rule.sql)).rows.filter(row => Number(row.id) === NORTH);
    expect(rows).toMatchObject([{ shape: 'point', expected: 'area' }]);
  });

  it('names a record of shape none left with no part, which nothing gave a point to stand at again', async () => {
    await pool.query('UPDATE source_records SET reported_location = NULL WHERE experience_id = $1', [SITE]);
    await pool.query('DELETE FROM source_records WHERE whole_id = $1 AND experience_id <> $1', [SITE]);

    expect(await rowsOfSite('whole-shape-drift')).toMatchObject([{ shape: 'none', expected: 'point' }]);

    // Refused in every kind, as Clinton Square is, it is on no map and no run writes it again:
    // it reshapes on its next write, and the check reads it no more.
    await pool.query("UPDATE source_records SET admission = 'refused' WHERE experience_id = $1 AND kind_id IS NOT NULL", [SITE]);
    expect(await rowsOfSite('whole-shape-drift')).toEqual([]);
  });
});
