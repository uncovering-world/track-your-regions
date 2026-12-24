/**
 * What the file a traveller downloads holds (#591), against PostgreSQL: one
 * tick of every sort, each once and by its names, and never another
 * traveller's row. Ids and names are the fixture's own, deleted before and
 * after.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import pg from 'pg';
import { MyExport } from '../api/responses/myExport.js';
import { getMyExport, getMyExportCsv } from '../controllers/user/myExport.js';
import { pool } from './index.js';
import { MEMBERSHIPS } from './membership.js';

const [OPERA, ARC, STATION, LOUVRE, FOLDED, HERS] = [9581, 9582, 9583, 9584, 9585, 9586];
const PLACES = [OPERA, ARC, STATION, LOUVRE, FOLDED, HERS];
const WORK = 'Q95810001';
const [OPEN, CLOSED] = ['Export fixture, open', 'Export fixture, hidden'];
const [TRAVELLER, OTHER] = ['00000000-0000-4000-8000-000000009581', '00000000-0000-4000-8000-000000009582'];

let travellerId = 0;
let otherId = 0;

const as = (id: number, role = 'user') => ({ caller: { id, role } as Express.User });
const exchange = () => ({ res: { attachment: vi.fn() } as unknown as Express.Response & never });
/** The file as it is sent: held to its schema, as the registry holds it. */
const exported = async (id: number, role?: string) => MyExport.parse(await getMyExport(as(id, role), exchange()));

async function clear(): Promise<void> {
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[TRAVELLER, OTHER]]);
  await pool.query('DELETE FROM world_views WHERE name = ANY($1)', [[OPEN, CLOSED]]);
  await pool.query('DELETE FROM treasures WHERE external_id = $1', [WORK]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [PLACES]);
}

const one = async (sql: string, values: unknown[]): Promise<number> => (await pool.query<{ id: number }>(sql, values)).rows[0].id;

const place = (id: number, name: string, lon: number, lat: number) => pool.query(
  'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint($3, $4), 4326))', [id, name, lon, lat],
);

const listed = (id: number, source: string, externalId: string) => pool.query(
  `INSERT INTO ${MEMBERSHIPS} (experience_id, kind_id, source_id, external_id, curation_state, published_at)
   SELECT $1, s.kind_id, s.id, $2, 'auto', NOW() FROM experience_sources s WHERE s.name = $3`, [id, externalId, source],
);

const region = (view: number, name: string, parent: number | null) => one(
  `INSERT INTO regions (world_view_id, name, parent_region_id, geom)
   VALUES ($1, $2, $3, ST_Multi(ST_MakeEnvelope(9.69, 42.24, 12.37, 44.47, 4326))) RETURNING id`, [view, name, parent],
);

/** A visit of `user` on what `column` names, marked `day` November 2026, with its trips. */
async function visit(
  user: number, column: 'experience_id' | 'treasure_id' | 'region_id', on: number, day: number,
  { notes = null, rating = null, trips = [], former = null }: {
    notes?: string | null; rating?: number | null; former?: string | null;
    trips?: [year: number | null, month: number | null, day: number | null, link?: number][];
  } = {},
): Promise<void> {
  const id = await one(
    `INSERT INTO user_visits (user_id, ${column}, marked_at, notes, rating, former_region_name, offered_region_ids)
     VALUES ($1, $2, make_timestamptz(2026, 11, $3, 9, 0, 0, 'UTC'), $4, $5, $6::varchar, CASE WHEN $6::varchar IS NULL THEN NULL ELSE '{}'::int[] END)
     RETURNING id`, [user, on, day, notes, rating, former],
  );
  for (const [y, m, d, link = null] of trips) {
    await pool.query(
      `INSERT INTO user_visit_trips (visit_id, year, month, day, first_day, last_day, at_link_id)
       VALUES ($1, $2::int, $3::smallint, $4::smallint, date_first($2::int, $3::smallint, $4::smallint, NULL), date_last($2::int, $3::smallint, $4::smallint, NULL), $5)`,
      [id, y, m, d, link],
    );
  }
}

beforeAll(async () => {
  await clear();
  [travellerId, otherId] = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, email, role, password_hash, maps_app, reading_languages)
     VALUES ($1, 'A traveller', 'export-a@example.org', 'user', 'not-a-hash', 'osm', '{ru,de}'),
            ($2, 'Another', 'export-b@example.org', 'user', NULL, NULL, NULL) RETURNING id`, [TRAVELLER, OTHER],
  )).rows.map(row => row.id);

  await place(OPERA, 'Opera House (export fixture)', 151.2151, -33.8567);
  await listed(OPERA, 'UNESCO World Heritage Sites', '9581');
  await place(LOUVRE, 'Louvre (export fixture)', 2.3376, 48.8606);
  await listed(LOUVRE, 'Art Museums', 'Q95840001');
  await place(HERS, 'Hers alone (export fixture)', 5, 50);
  await listed(HERS, 'Art Museums', 'Q95860001');
  await place(FOLDED, 'Louvre, folded (export fixture)', 2.3377, 48.8606);
  await pool.query('UPDATE experiences SET merged_into_id = $2 WHERE id = $1', [FOLDED, LOUVRE]);
  await place(ARC, 'Struve Arc (export fixture)', 26, 60);
  await listed(ARC, 'UNESCO World Heritage Sites', '9582');
  await place(STATION, 'Mustaviiri (export fixture)', 26.5, 60.2);
  await pool.query(
    `INSERT INTO ${MEMBERSHIPS} (experience_id, whole_id, source_id, external_id, curation_state, published_at)
     VALUES ($1, $2, 10, '9582-001', 'auto', NOW())`, [STATION, ARC],
  );

  const work = await one(
    `INSERT INTO treasures (external_id, name, treasure_type, artists, curation_state)
     VALUES ($1, 'Mona Lisa (export fixture)', 'painting', '{Leonardo da Vinci}', 'verified') RETURNING id`, [WORK],
  );
  const link = await one(
    `INSERT INTO experience_treasures (experience_id, treasure_id, curation_state) VALUES ($1, $2, 'verified') RETURNING id`, [LOUVRE, work],
  );
  const open = await one(
    `INSERT INTO world_views (name, is_public, source_credit, source_licence, source_adapted)
     VALUES ($1, true, 'Wikivoyage contributors', 'CC BY-SA 4.0', true) RETURNING id`, [OPEN],
  );
  const hidden = await one('INSERT INTO world_views (name, is_public) VALUES ($1, false) RETURNING id', [CLOSED]);
  const europe = await region(open, 'Europe', null);
  const italy = await region(open, 'Italy', europe);
  const toscana = await region(open, 'Toscana', italy);
  const behind = await region(hidden, 'Maremma', null);

  await visit(travellerId, 'experience_id', OPERA, 9, {
    notes: '=2+2, she said', rating: 5, trips: [[2015, null, null], [2022, 8, 14], [null, null, null], [2019, 3, null]],
  });
  await visit(travellerId, 'experience_id', STATION, 8);
  await visit(travellerId, 'treasure_id', work, 7, { trips: [[2015, null, null, link]] });
  await visit(travellerId, 'region_id', toscana, 6, { notes: 'Chianti', trips: [[2016, 5, null]] });
  await visit(travellerId, 'region_id', italy, 5, { former: 'Lombardy-Venetia' });
  await visit(travellerId, 'region_id', behind, 4);
  await visit(travellerId, 'experience_id', LOUVRE, 3);
  await visit(travellerId, 'experience_id', FOLDED, 2);
  await visit(otherId, 'experience_id', HERS, 9, { notes: 'Hers' });
  await visit(otherId, 'experience_id', OPERA, 9, { notes: 'Hers too', trips: [[1999, null, null]] });
});

afterAll(async () => {
  await clear();
  await pool.end();
});

const common = (day: number) => ({ markedAt: `2026-11-0${day}T09:00:00.000Z`, notes: null, rating: null, trips: [] as unknown[] });
const adapted = 'Adapted from Wikivoyage contributors · CC BY-SA 4.0';

describe('the file a traveller downloads', () => {
  it('holds each tick once, newest first, by the names of what it is on', async () => {
    expect((await exported(travellerId)).visits).toEqual([
      {
        on: 'place', ...common(9), name: 'Opera House (export fixture)', partOf: null, kinds: [expect.any(String)],
        latitude: -33.8567, longitude: 151.2151, wikidata: null, worldHeritage: '9581', credit: null,
        notes: '=2+2, she said', rating: 5,
        trips: [{ date: '2022-08-14' }, { date: '2019-03' }, { date: '2015' }, { date: null }],
      },
      {
        on: 'place', ...common(8), name: 'Mustaviiri (export fixture)', partOf: 'Struve Arc (export fixture)', kinds: [],
        latitude: 60.2, longitude: 26.5, wikidata: null, worldHeritage: '9582-001', credit: null,
      },
      {
        on: 'work', ...common(7), name: 'Mona Lisa (export fixture)', makers: ['Leonardo da Vinci'], makersByAttribution: [], wikidata: WORK,
        trips: [{ date: '2015', seenAt: 'Louvre (export fixture)' }],
      },
      {
        on: 'region', ...common(6), name: 'Toscana', within: ['Europe', 'Italy'], worldView: OPEN, how: 'counted', movedFrom: null,
        credit: adapted, notes: 'Chianti', trips: [{ date: '2016-05' }],
      },
      {
        on: 'region', ...common(5), name: 'Italy', within: ['Europe'], worldView: OPEN, how: 'somewhere', movedFrom: 'Lombardy-Venetia',
        credit: adapted,
      },
      // A tick in a view hidden since stays the traveller's own.
      { on: 'region', ...common(4), name: 'Maremma', within: [], worldView: CLOSED, how: 'counted', movedFrom: null, credit: null },
      // The place a merge folded is read as the one that stands for both.
      {
        on: 'place', ...common(3), name: 'Louvre (export fixture)', partOf: null, kinds: [expect.any(String)],
        latitude: 48.8606, longitude: 2.3376, wikidata: 'Q95840001', worldHeritage: null, credit: null,
      },
    ]);
  });

  it("names the regions the visits paint in each world view the traveller may open, a hidden one's to an admin only", async () => {
    const painted = [
      { name: 'Europe', within: [], how: 'counted' },
      { name: 'Italy', within: ['Europe'], how: 'counted' },
      { name: 'Toscana', within: ['Europe', 'Italy'], how: 'counted' },
    ];
    const mine = (await exported(travellerId)).regionsVisited;
    expect(mine.filter(view => [OPEN, CLOSED].includes(view.worldView))).toEqual([{ worldView: OPEN, credit: adapted, regions: painted }]);
    const admins = (await exported(travellerId, 'admin')).regionsVisited;
    expect(admins.find(view => view.worldView === CLOSED)?.regions).toEqual([{ name: 'Maremma', within: [], how: 'counted' }]);
  });

  it('holds the account and its settings, and no hash, token or id', async () => {
    const file = await exported(travellerId);
    expect(file.account).toEqual({
      name: 'A traveller', email: 'export-a@example.org', signsInWith: ['Email and password'], memberSince: expect.any(String),
      settings: { mapsApp: 'osm', readingLanguages: ['ru', 'de'] },
    });
    expect(JSON.stringify(file)).not.toContain('not-a-hash');
    expect(JSON.stringify(file)).not.toContain(TRAVELLER);
  });

  it("never holds another traveller's row, in either file and either way round", async () => {
    const mine = JSON.stringify(await exported(travellerId)) + await getMyExportCsv(as(travellerId), exchange());
    expect(mine).not.toMatch(/Hers|1999|export-b@example/);
    const hers = await exported(otherId);
    expect(hers.visits.map(entry => entry.notes).sort()).toEqual(['Hers', 'Hers too']);
    expect(JSON.stringify(hers)).not.toMatch(/Chianti|she said|export-a@example/);
  });

  it('puts the same visits in the table, a note that begins like a formula made text', async () => {
    const lines = (await getMyExportCsv(as(travellerId), exchange())).split('\r\n');
    expect(lines).toHaveLength(9);
    expect(lines[1]).toContain(`,-33.8567,151.2151,,2026-11-09,visited,2022-08-14; 2019-03; 2015; no date,5,"'=2+2, she said",`);
  });

  it('asks the database as often for seven visits as for two', async () => {
    const sent = vi.spyOn(pg.Client.prototype, 'query');
    await exported(travellerId);
    const forSeven = sent.mock.calls.length;
    sent.mockClear();
    await exported(otherId);
    expect(forSeven).toBeGreaterThan(0);
    expect(sent).toHaveBeenCalledTimes(forSeven);
    sent.mockRestore();
  });
});
