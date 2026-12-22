import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LifeAct } from '@tyr/shared/commemorates';
import { experiencesByRegionQuerySchema, worldPointsQuerySchema } from '../types/index.js';
import { getExperience, getExperiencesByRegion } from '../controllers/experience/experienceQueryController.js';
import { getWorldPoints } from '../controllers/experience/worldPointsController.js';
import { pool } from './index.js';

/**
 * What a place is called in Famous people's places (ADR-0281), read from
 * PostgreSQL by the region's list, the place's own read and the map: a house
 * museum another kind holds too, a marker, a marker a curator named, a place a
 * curator added to the kind, and a monument whose commemorated person's life
 * nobody has read.
 */

const P = { manor: 9760, marker: 9761, renamed: 9762, added: 9763, monument: 9764 } as const;
const ALL = Object.values(P);
const AT = { lon: -170.4, lat: -1.2 };
let regionId = 0;

async function place(id: number, name: string, more: {
  records: [source: number, externalId: string][]; claimed?: boolean; lives: [label: string, acts: LifeAct[] | null][];
}): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location, curated_fields)
     VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326), $5::varchar[])`,
    [id, name, AT.lon + (id - P.manor) / 100, AT.lat, more.claimed ? ['name'] : []],
  );
  for (const [source, externalId] of more.records) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2`, [id, source, externalId],
    );
  }
  await pool.query("INSERT INTO experience_subject_lines (experience_id, line, via) VALUES ($1, 'commemorates', 'curator')", [id]);
  for (const [ordinal, [label, acts]] of more.lives.entries()) {
    await pool.query(
      `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, source_id, read_from, acts, near)
       VALUES ($1, 'commemorates', $2, $3, $4, 11, 'curator', $5::varchar[], $6)`,
      [id, ordinal + 1, `Q${id}${ordinal}`, label, acts, acts ? false : null],
    );
  }
  await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [id, regionId]);
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query("DELETE FROM regions WHERE name = 'Names of lives (fixture)'");
}

beforeAll(async () => {
  await clear();
  regionId = (await pool.query<{ id: number }>(
    "INSERT INTO regions (world_view_id, name) SELECT MIN(id), 'Names of lives (fixture)' FROM world_views RETURNING id",
  )).rows[0].id;
  // A curator corrected the house's name, which is still its own.
  await place(P.manor, 'Woolsthorpe Manor', { records: [[6, 'Q9760'], [14, 'node/9760']], claimed: true, lives: [['Isaac Newton', ['born', 'lived']]] });
  // Stored in the form before ADR-0289: the kind shows the new one at once.
  await place(P.marker, 'Where Franz Kafka lived', { records: [[14, 'node/9761']], lives: [['Franz Kafka', ['lived']]] });
  await place(P.renamed, 'The house at the Minute', { records: [[14, 'node/9762']], claimed: true, lives: [['Franz Kafka', ['lived']]] });
  await place(P.added, 'Mozart Residence', {
    records: [[14, 'curator-1-1']], claimed: true, lives: [['Wolfgang Amadeus Mozart', ['lived']], ['Leopold Mozart', ['died']], ['Nannerl Mozart', null]],
  });
  await place(P.monument, 'Kafka Memorial', { records: [[6, 'Q9764'], [14, 'node/9764']], lives: [['Franz Kafka', null]] });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

/** What Famous people's places calls each fixture place. */
const EXPECTED = {
  [P.manor]: 'Isaac Newton: born and lived here (Woolsthorpe Manor)',
  [P.marker]: 'Franz Kafka: lived here',
  [P.renamed]: 'The house at the Minute',
  [P.added]: 'Wolfgang Amadeus Mozart: lived here; Leopold Mozart: died here (Mozart Residence)',
  [P.monument]: 'Kafka Memorial',
};

type Named = { id: number; name: string; kinds: { kind_id: number; place_name?: string }[] };
const inKind = (row: Named, kindId: number) => row.kinds.find(kind => kind.kind_id === kindId)?.place_name ?? row.name;

describe("the name of a place in Famous people's places", () => {
  it("is on the kind's entry of a region's list and of the place's own read, and the place keeps its name", async () => {
    const { experiences } = await getExperiencesByRegion({
      params: { regionId }, query: experiencesByRegionQuerySchema.parse({ includeChildren: 'false' }), caller: undefined,
    });
    expect(Object.fromEntries(experiences.map(row => [row.id, inKind(row, 11)]))).toEqual(EXPECTED);
    const manor = experiences.find(row => row.id === P.manor)!;
    expect([manor.name, inKind(manor, 6)]).toEqual(['Woolsthorpe Manor', 'Woolsthorpe Manor']);
    for (const id of ALL) {
      expect(inKind(await getExperience({ params: { id }, caller: undefined }), 11)).toBe(EXPECTED[id]);
    }
  });

  it("is the pin's on the kind's own map, and the place's name on the map of every kind", async () => {
    const pins = async (query: Record<string, unknown>) => {
      const { experienceId = [], experienceName = [] } = await getWorldPoints({
        query: worldPointsQuerySchema.parse({ detail: 'markers', bbox: '-170.5,-1.3,-170.3,-1.1', ...query }),
      });
      return Object.fromEntries(experienceId.map((id, index) => [id, experienceName[index]]));
    };
    expect(await pins({ kindId: '11' })).toEqual(EXPECTED);
    expect(await pins({})).toMatchObject({ [P.manor]: 'Woolsthorpe Manor', [P.marker]: 'Where Franz Kafka lived', [P.added]: 'Mozart Residence' });
  });
});
