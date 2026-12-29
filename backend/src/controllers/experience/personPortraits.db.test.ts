import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/sync/commonsCredits.js', () => ({ creditsForRun: vi.fn(), creditForSave: vi.fn() }));

import { answer as answerRoute, routeAt } from '../../api/routeTesting.js';
import { pool } from '../../db/index.js';
import type { CompactStatement } from '../../services/dumps/wikidata/compactEntity.js';
import { choosePortrait } from '../../db/personPortraitWriter.js';
import { creditForSave, creditsForRun } from '../../services/sync/commonsCredits.js';
import type { ImageCredit } from '../../services/sync/imageCredit.js';
import { refreshPortraits } from '../../services/sync/places/personPortraits.js';
import { makeProgress } from '../../services/sync/syncOrchestrator.fixtures.js';
import { experiencePeopleRoutes } from '../../routes/experiencePeopleRoutes.js';
import { getExperiencePicture } from './experiencePictureController.js';
import { getExperience, readRegionList } from './experienceQueryController.js';

/**
 * The portraits of famous people (ADR-0313), against PostgreSQL: brought up to
 * date from the copy of Wikidata at the end of a run, and read by the region's
 * list, once a person, and by the place's own card; and a curator's choice of
 * another or of none (ADR-0316), through the endpoint. Commons is the stand-in.
 * That a run of either source brings them up to date is `lifeHomes.db.test.ts`.
 *
 * - SCHUBERT lived in two of the places; the second is KAFKA's too.
 * - MONUMENT commemorates LINCOLN, of whose life it was no part.
 */

const P = { alone: 97601, shared: 97602, monument: 97603 } as const;
const ALL = Object.values(P);
const [SCHUBERT, KAFKA, LINCOLN] = ['Q99009760001', 'Q99009760002', 'Q99009760003'];
const PEOPLE = [SCHUBERT, KAFKA, LINCOLN];
let regionId = 0;

const at = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const page = (file: string) => `https://commons.wikimedia.org/wiki/File:${file}`;
const by = (author: string, file: string): ImageCredit => ({
  author, license: 'CC BY-SA 4.0', licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0', detailsUrl: page(file), attributionRequired: true,
});
const onPage = (file: string): ImageCredit => ({ author: null, license: null, licenseUrl: null, detailsUrl: page(file), attributionRequired: true });

const commons = vi.mocked(creditsForRun);
const commonsSays = (answers: Record<string, ImageCredit>) => commons.mockResolvedValue(new Map(Object.entries(answers).map(([file, credit]) => [at(file), credit])));

/** The copy of Wikidata holds the person, with these images. */
const holds = (item: string, ...files: string[]) => pool.query(
  'INSERT INTO wikidata_entities (id, sitelink_count, entity) VALUES ($1, 1, $2) ON CONFLICT (id) DO UPDATE SET entity = EXCLUDED.entity',
  [item, JSON.stringify({ claims: files.length ? { P18: files.map((value, n): CompactStatement => ({ id: `${item}$${n}`, value })) } : {} })],
);
const refresh = (dryRun = false) => refreshPortraits(makeProgress({}), { dryRun });
const portraits = async () => (await pool.query(
  'SELECT item, image_url, image_credit, statement, xmin::text AS version FROM person_portraits WHERE item = ANY($1) ORDER BY item', [PEOPLE],
)).rows;
const pictures = async () => Object.fromEntries((await portraits()).map(({ item, image_url }) => [item, image_url]));

async function place(id: number, source: number, lives: [item: string, acts: string[] | null][]): Promise<void> {
  await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Portraits (fixture)', ST_SetSRID(ST_MakePoint(-170.4, -1.2), 4326))", [id]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $3, 'auto', NOW() FROM experience_sources s WHERE s.id = $2`, [id, source, source === 14 ? `node/${id}` : `Q${id}`],
  );
  await pool.query("INSERT INTO experience_subject_lines (experience_id, line, via) VALUES ($1, 'commemorates', 'curator')", [id]);
  for (const [n, [item, acts]] of lives.entries()) {
    await pool.query(
      `INSERT INTO experience_subjects (experience_id, line, ordinal, item, label, source_id, read_from, acts, near)
       VALUES ($1, 'commemorates', $2, $3, $3, 11, 'curator', $4::varchar[], $5)`, [id, n + 1, item, acts, acts ? false : null],
    );
  }
  await pool.query("INSERT INTO experience_regions (experience_id, region_id, assignment_type) VALUES ($1, $2, 'manual')", [id, regionId]);
}

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [ALL]);
  await pool.query('DELETE FROM person_portraits WHERE item = ANY($1)', [PEOPLE]);
  await pool.query('DELETE FROM wikidata_entities WHERE id = ANY($1)', [PEOPLE]);
}
const [ADMIN, CURATOR] = ['portraits-admin', 'portraits-curator'];
const clearUsers = async () => {
  await pool.query('DELETE FROM curator_assignments WHERE user_id IN (SELECT id FROM users WHERE uuid = $1)', [CURATOR]);
  await pool.query('DELETE FROM users WHERE uuid = ANY($1::text[])', [[ADMIN, CURATOR]]);
};
let admin: Express.User;
let curator: Express.User;
const clearRegion = () => pool.query("DELETE FROM regions WHERE name = 'Portraits (fixture)'");

beforeAll(async () => {
  await clear();
  await clearRegion();
  await clearUsers();
  const user = async (uuid: string, role: 'admin' | 'curator') => {
    const { rows } = await pool.query<{ id: number }>('INSERT INTO users (uuid, display_name, role) VALUES ($1, $1, $2) RETURNING id', [uuid, role]);
    return { id: rows[0].id, uuid, role } as Express.User;
  };
  admin = await user(ADMIN, 'admin');
  curator = await user(CURATOR, 'curator');
  regionId = (await pool.query<{ id: number }>(
    "INSERT INTO regions (world_view_id, name) SELECT MIN(id), 'Portraits (fixture)' FROM world_views RETURNING id",
  )).rows[0].id;
});

beforeEach(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  commons.mockReset();
  commonsSays({});
  await clear();
  await place(P.alone, 14, [[SCHUBERT, ['lived']]]);
  await place(P.shared, 14, [[SCHUBERT, []], [KAFKA, ['worked']]]);
  await place(P.monument, 6, [[LINCOLN, null]]);
  await holds(SCHUBERT, 'Schubert_grave.jpg', 'Schubert.jpg');
  await holds(KAFKA, 'Kafka.jpg');
  await holds(LINCOLN, 'Lincoln.jpg');
});

afterAll(async () => {
  await clear();
  await clearRegion();
  await clearUsers();
  await pool.end();
});

describe('the portraits a run brings up to date (ADR-0313)', () => {
  it('holds one a person a place names in their life, with its credit and its statement, and none of a person only commemorated', async () => {
    commonsSays({ 'Schubert.jpg': by('W. A. Rieder', 'Schubert.jpg') });
    await refresh();
    expect(await portraits()).toMatchObject([
      { item: SCHUBERT, image_url: at('Schubert.jpg'), image_credit: by('W. A. Rieder', 'Schubert.jpg'), statement: `${SCHUBERT}$1` },
      // Commons said nothing of this one: its own page is the credit.
      { item: KAFKA, image_url: at('Kafka.jpg'), image_credit: onPage('Kafka.jpg'), statement: `${KAFKA}$0` },
    ]);
  });

  it('gives the world map the face of the person a place names first, and none where it is of nobody\'s life', async () => {
    commonsSays({ 'Schubert.jpg': by('W. A. Rieder', 'Schubert.jpg') });
    await refresh();
    const life = async (id: number) => (await getExperiencePicture({ params: { id }, query: {} })).life;
    expect(await life(P.alone)).toMatchObject({ label: SCHUBERT, others: 0, portrait: { image_url: at('Schubert.jpg'), image_credit: { author: 'W. A. Rieder' } } });
    expect(await life(P.shared)).toMatchObject({ label: SCHUBERT, others: 1, portrait: { image_url: at('Schubert.jpg') } });
    expect(await life(P.monument)).toBeNull();
    await pool.query('DELETE FROM person_portraits WHERE item = $1', [SCHUBERT]);
    expect(await life(P.alone)).toBeNull();
  });

  it('writes nothing where all is the same', async () => {
    await refresh();
    const before = await portraits();
    await refresh();
    expect(await portraits()).toEqual(before);
  });

  it('follows a picture that changed, and a credit read since', async () => {
    await refresh();
    await holds(SCHUBERT, 'Young_Schubert.jpg');
    commonsSays({ 'Kafka.jpg': by('Atelier Jacobi', 'Kafka.jpg') });
    await refresh();
    expect(await portraits()).toMatchObject([
      { image_url: at('Young_Schubert.jpg'), image_credit: onPage('Young_Schubert.jpg'), statement: `${SCHUBERT}$0` },
      { image_url: at('Kafka.jpg'), image_credit: by('Atelier Jacobi', 'Kafka.jpg') },
    ]);
  });

  it('keeps the portrait held while the item states it as equally good, with its credit, and follows once it does not (ADR-0341)', async () => {
    commonsSays({ 'Kafka.jpg': by('Atelier Jacobi', 'Kafka.jpg') });
    await refresh();
    commonsSays({});
    await holds(KAFKA, 'Kafka_1906.jpg', 'Kafka.jpg');
    await refresh();
    expect((await portraits())[1]).toMatchObject({ image_url: at('Kafka.jpg'), image_credit: by('Atelier Jacobi', 'Kafka.jpg'), statement: `${KAFKA}$1` });
    expect(commons.mock.lastCall![0]).toContain(at('Kafka.jpg'));
    await holds(KAFKA, 'Kafka_1906.jpg');
    await refresh();
    expect((await pictures())[KAFKA]).toBe(at('Kafka_1906.jpg'));
  });

  it('keeps the credit it holds while Commons is silent', async () => {
    commonsSays({ 'Kafka.jpg': by('Atelier Jacobi', 'Kafka.jpg') });
    await refresh();
    const before = await portraits();
    commonsSays({});
    await refresh();
    expect(await portraits()).toEqual(before);
  });

  it('takes away the portrait of a person whose picture is gone from the copy, and not of one the copy does not hold', async () => {
    await refresh();
    await holds(SCHUBERT);
    await pool.query('DELETE FROM wikidata_entities WHERE id = $1', [KAFKA]);
    await refresh();
    expect(await pictures()).toEqual({ [KAFKA]: at('Kafka.jpg') });
  });

  it('takes away the portrait of a person no place names any more', async () => {
    await refresh();
    await pool.query('DELETE FROM experiences WHERE id = $1', [P.shared]);
    await refresh();
    expect(await pictures()).toEqual({ [SCHUBERT]: at('Schubert.jpg') });
  });

  it('keeps the portrait of a person a curator names while the run waits for Commons', async () => {
    await refresh();
    await pool.query('DELETE FROM experiences WHERE id = $1', [P.shared]);
    commons.mockImplementation(async () => {
      await place(P.shared, 14, [[KAFKA, ['lived']]]);
      return new Map();
    });
    await refresh();
    expect(await pictures()).toEqual({ [SCHUBERT]: at('Schubert.jpg'), [KAFKA]: at('Kafka.jpg') });
  });

  it('writes nothing in a dry run and asks Commons nothing', async () => {
    await refresh(true);
    expect(await portraits()).toEqual([]);
    expect(commons).not.toHaveBeenCalled();
  });

  it.each([
    ['a picture from elsewhere', 'https://example.org/x.jpg', onPage('X.jpg')],
    ['a file page', 'https://commons.wikimedia.org/wiki/File:X.jpg', onPage('X.jpg')],
    ['a credit that leads nowhere', at('X.jpg'), { ...onPage('X.jpg'), detailsUrl: null }],
  ])('refuses %s', async (_what, url, credit) => {
    await expect(pool.query(
      'INSERT INTO person_portraits (item, image_url, image_credit, statement) VALUES ($1, $2, $3, $4)', [KAFKA, url, JSON.stringify(credit), `${KAFKA}$0`],
    )).rejects.toThrow(/person_portraits_image_(url|credit)_check/);
  });

  it.each([
    ['a run\'s picture with no statement', 'statement_is_a_runs', { image_url: at('X.jpg'), image_credit: onPage('X.jpg'), statement: null, chosen: false }],
    ['a curator\'s picture with a statement of Wikidata', 'statement_is_a_runs', { image_url: at('X.jpg'), image_credit: onPage('X.jpg'), statement: `${KAFKA}$0`, chosen: true }],
    ['"no portrait" of a run\'s', 'none_is_a_curators', { image_url: null, image_credit: null, statement: `${KAFKA}$0`, chosen: false }],
    ['a picture with no credit', 'credit_beside_picture', { image_url: at('X.jpg'), image_credit: null, statement: null, chosen: true }],
    ['a credit of no picture', 'credit_beside_picture', { image_url: null, image_credit: onPage('X.jpg'), statement: null, chosen: true }],
    ['a run\'s row with the place a curator was at', 'chosen_at_is_a_curators', { image_url: at('X.jpg'), image_credit: onPage('X.jpg'), statement: `${KAFKA}$0`, chosen: false, place: P.alone }],
  ])('refuses %s', async (_what, constraint, row) => {
    await expect(pool.query(
      `INSERT INTO person_portraits (item, image_url, image_credit, statement, chosen_by_curator, chosen_at_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [KAFKA, row.image_url, row.image_credit && JSON.stringify(row.image_credit), row.statement, row.chosen, 'place' in row ? row.place : null],
    )).rejects.toMatchObject({ constraint: `person_portraits_${constraint}` });
  });
});

describe('the portraits a reader is sent (ADR-0313)', () => {
  const list = async (year?: number) => (await readRegionList({ regionId, limit: 100, offset: 0, caller: undefined, year })).list;
  const card = (id: number) => getExperience({ params: { id }, caller: undefined });

  it('come with the region\'s list once a person, without the file page a reader derives, and on no row', async () => {
    commonsSays({ 'Schubert.jpg': by('W. A. Rieder', 'Schubert.jpg') });
    await refresh();
    const read = await list();
    const credit: Partial<ImageCredit> = by('W. A. Rieder', 'Schubert.jpg');
    delete credit.detailsUrl;
    expect(read.portraits).toEqual({
      [SCHUBERT]: { image_url: at('Schubert.jpg'), image_credit: credit },
      [KAFKA]: { image_url: at('Kafka.jpg'), image_credit: { author: null, license: null, licenseUrl: null, attributionRequired: true } },
    });
    expect(JSON.stringify(read.experiences)).not.toContain('Schubert.jpg');
  });

  it('leave the list without the field where nobody has one', async () => {
    expect(await list()).not.toHaveProperty('portraits');
  });

  it('come with a list as of a past year', async () => {
    await refresh();
    expect(Object.keys((await list(1990)).portraits ?? {}).sort()).toEqual([SCHUBERT, KAFKA]);
  });

  it('come with each person on the place\'s card, and never with one it only commemorates', async () => {
    await refresh();
    await pool.query("INSERT INTO person_portraits (item, image_url, image_credit, statement) VALUES ($1, $2, $3, $4)",
      [LINCOLN, at('Lincoln.jpg'), JSON.stringify(onPage('Lincoln.jpg')), `${LINCOLN}$0`]);
    const shared = await card(P.shared);
    expect(shared.commemorates.map(({ qid, portrait }) => [qid, portrait])).toEqual([
      [SCHUBERT, { image_url: at('Schubert.jpg'), image_credit: onPage('Schubert.jpg') }],
      [KAFKA, { image_url: at('Kafka.jpg'), image_credit: onPage('Kafka.jpg') }],
    ]);
    expect((await card(P.monument)).commemorates[0]).not.toHaveProperty('portrait');
  });
});

describe('a curator\'s choice of a portrait (ADR-0316)', () => {
  const route = routeAt(experiencePeopleRoutes, '/:id/people/:item/portrait', 'put');
  const creditOfSave = vi.mocked(creditForSave);
  const rieder = by('W. A. Rieder', 'Schubert_1825.jpg');
  const CHOSEN = { show: 'picture', imageUrl: 'https://commons.wikimedia.org/wiki/File:Schubert_1825.jpg' };
  const CHOSEN_AT = at('Schubert%201825.jpg');

  /** What the endpoint answers, its status and its body. */
  async function say(body: unknown, { id = P.alone as number, item = SCHUBERT, user = admin } = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const out = { status: 200, body: {} as Record<string, unknown> };
    const res = {
      status(code: number) { out.status = code; return res; },
      json(sent: Record<string, unknown>) { out.body = sent; return res; },
    };
    await answerRoute(route, { params: { id: String(id), item }, body, user }, res);
    return out;
  }
  const row = async (item = SCHUBERT) => (await pool.query(
    'SELECT image_url, image_credit, statement, chosen_by_curator, chosen_at_id FROM person_portraits WHERE item = $1', [item],
  )).rows[0];
  const log = async (id: number = P.alone) => (await pool.query(
    "SELECT curator_id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'portrait_changed' ORDER BY id", [id],
  )).rows;
  const person = async (id: number, item = SCHUBERT, caller = admin) => (
    await getExperience({ params: { id }, caller })).commemorates.find(({ qid }) => qid === item)!;
  const lets = (what: 'region' | 'source', id: number) => pool.query(
    `INSERT INTO curator_assignments (user_id, scope_type, ${what}_id, assigned_by) VALUES ($1, $2, $3, $4)`, [curator.id, what, id, admin.id],
  );

  beforeEach(async () => {
    creditOfSave.mockReset();
    creditOfSave.mockImplementation(async url => (url === CHOSEN_AT ? rieder : onPage(url.slice(url.lastIndexOf('/') + 1))));
    await pool.query('DELETE FROM curator_assignments WHERE user_id = $1', [curator.id]);
    await refresh();
  });

  it('shows another picture at each place of the person, with its credit, and stands through the next run', async () => {
    expect(await say(CHOSEN)).toEqual({
      status: 200, body: { success: true, item: SCHUBERT, portrait: { image_url: CHOSEN_AT, image_credit: rieder } },
    });
    const chosen = { image_url: CHOSEN_AT, image_credit: rieder, statement: null, chosen_by_curator: true, chosen_at_id: P.alone };
    expect(await row()).toEqual(chosen);
    commons.mockClear();
    await holds(SCHUBERT, 'Young_Schubert.jpg');
    await refresh();
    expect(await row()).toEqual(chosen);
    // The run did not ask Commons about a picture it would not write.
    expect([...commons.mock.calls[0][0]]).toEqual([at('Kafka.jpg')]);
    expect((await person(P.shared)).portrait).toEqual({ image_url: CHOSEN_AT, image_credit: rieder });
    // Wikidata states none any more: still the curator's.
    await holds(SCHUBERT);
    await refresh();
    expect(await row()).toEqual(chosen);
  });

  it('shows no portrait on the card nor in the list, and stands through the next run', async () => {
    expect((await say({ show: 'none' })).body).toEqual({ success: true, item: SCHUBERT, portrait: null });
    await refresh();
    expect(await row()).toEqual({ image_url: null, image_credit: null, statement: null, chosen_by_curator: true, chosen_at_id: P.alone });
    expect(await person(P.shared)).not.toHaveProperty('portrait');
    const { list } = await readRegionList({ regionId, limit: 100, offset: 0, caller: undefined });
    expect(Object.keys(list.portraits ?? {})).toEqual([KAFKA]);
  });

  it('gives a person with no portrait one', async () => {
    await holds(KAFKA);
    await refresh();
    expect(await row(KAFKA)).toBeUndefined();
    expect((await say(CHOSEN, { id: P.shared, item: KAFKA })).status).toBe(200);
    expect(await row(KAFKA)).toMatchObject({ image_url: CHOSEN_AT, chosen_by_curator: true });
    expect((await log(P.shared))[0].details.portrait).toEqual({ old: null, new: { imageUrl: CHOSEN_AT, chosen: true } });
  });

  it('is Wikidata\'s again at once, and a run\'s to change from then on', async () => {
    await say(CHOSEN);
    await holds(SCHUBERT, 'Young_Schubert.jpg');
    expect((await say({ show: 'wikidata' })).body).toEqual({
      success: true, item: SCHUBERT, portrait: { image_url: at('Young_Schubert.jpg'), image_credit: onPage('Young_Schubert.jpg') },
    });
    expect(await row()).toEqual({
      image_url: at('Young_Schubert.jpg'), image_credit: onPage('Young_Schubert.jpg'), statement: `${SCHUBERT}$0`, chosen_by_curator: false, chosen_at_id: null,
    });
    await holds(SCHUBERT, 'Schubert.jpg');
    await refresh();
    expect(await row()).toMatchObject({ image_url: at('Schubert.jpg'), chosen_by_curator: false });
  });

  it('leaves the person with no row where the copy of Wikidata states no portrait, for a run to fill', async () => {
    await say({ show: 'none' });
    await holds(SCHUBERT);
    expect((await say({ show: 'wikidata' })).body).toMatchObject({ portrait: null });
    expect(await row()).toBeUndefined();
    await holds(SCHUBERT, 'Schubert.jpg');
    await refresh();
    expect(await row()).toMatchObject({ image_url: at('Schubert.jpg') });
  });

  it('is not given back twice: the second answer says it is Wikidata\'s already, and logs nothing', async () => {
    const { status, body } = await say({ show: 'wikidata' });
    expect(status).toBe(409);
    expect(body.error).toBe(`The portrait of ${SCHUBERT} is Wikidata's already. Nothing was saved.`);
    expect(await log()).toEqual([]);
  });

  it('is in the history of the place it was made at, with what was shown before and after', async () => {
    await say(CHOSEN);
    await say({ show: 'none' });
    await say({ show: 'wikidata' });
    const wikidatas = { imageUrl: at('Schubert.jpg'), chosen: false };
    const curators = { imageUrl: CHOSEN_AT, chosen: true };
    const none = { imageUrl: null, chosen: true };
    expect(await log()).toEqual([[wikidatas, curators], [curators, none], [none, wikidatas]].map(([old, next]) => (
      { curator_id: admin.id, details: { item: SCHUBERT, person: SCHUBERT, portrait: { old, new: next } } })));
    expect(await log(P.shared)).toEqual([]);
  });

  it('is refused for a person the place does not name in their life', async () => {
    // Kafka did nothing here, and the monument only commemorates Lincoln.
    expect((await say(CHOSEN, { item: KAFKA })).status).toBe(404);
    expect((await say(CHOSEN, { id: P.monument, item: LINCOLN })).status).toBe(404);
    expect(creditOfSave).not.toHaveBeenCalled();
    expect(await row(LINCOLN)).toBeUndefined();
    expect(await row(KAFKA)).toMatchObject({ chosen_by_curator: false });
  });

  it('is refused where the place left the person while Commons was asked', async () => {
    creditOfSave.mockImplementation(async () => {
      await pool.query('DELETE FROM experience_subjects WHERE experience_id = $1', [P.alone]);
      return rieder;
    });
    expect((await say(CHOSEN)).status).toBe(404);
    expect(await row()).toMatchObject({ image_url: at('Schubert.jpg'), chosen_by_curator: false });
  });

  it('is a curator\'s only at a place their scope reaches', async () => {
    const other = (await pool.query<{ id: number }>("SELECT id FROM experience_sources WHERE name = 'Art Museums'")).rows[0].id;
    await lets('source', other);
    expect((await say(CHOSEN, { user: curator })).status).toBe(403);
    expect(creditOfSave).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ chosen_by_curator: false });
    await lets('region', regionId);
    expect((await say(CHOSEN, { user: curator })).status).toBe(200);
    expect(await log()).toMatchObject([{ curator_id: curator.id }]);
  });

  it.each([
    ['another site', { show: 'picture', imageUrl: 'https://example.org/schubert.jpg' }],
    ['a picture we host', { show: 'picture', imageUrl: '/images/schubert.jpg' }],
    ['no address', { show: 'picture' }],
    ['an address beside "none"', { show: 'none', imageUrl: CHOSEN.imageUrl }],
  ])('refuses %s before anything is asked', async (_what, body) => {
    await say(body).then(({ status }) => expect(status).toBe(400), error => expect(error).toHaveProperty('issues'));
    expect(creditOfSave).not.toHaveBeenCalled();
    expect(await row()).toMatchObject({ chosen_by_curator: false });
  });

  it('stays while no place names the person, and is theirs again once one does', async () => {
    await say(CHOSEN, { id: P.shared });
    await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[P.alone, P.shared]]);
    await refresh();
    expect(await row()).toMatchObject({ image_url: CHOSEN_AT, chosen_by_curator: true, chosen_at_id: null });
    // Kafka's was a run's, and went with his only place.
    expect(await row(KAFKA)).toBeUndefined();
    await place(P.alone, 14, [[SCHUBERT, ['died']]]);
    await refresh();
    expect((await person(P.alone)).portrait).toMatchObject({ image_url: CHOSEN_AT });
  });

  describe('beside a run', () => {
    /** Resolves once a statement waits on a lock: the run's, on the row the curator holds. */
    async function someoneWaits(): Promise<void> {
      await vi.waitFor(async () => {
        const { rows } = await pool.query(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%person_portraits%'",
        );
        expect(rows).not.toEqual([]);
      }, { timeout: 10_000, interval: 25 });
    }

    /** A curator's save, open until the run waits on it, then committed. */
    async function whileARunWaits(run: () => Promise<unknown>): Promise<void> {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await choosePortrait(client, SCHUBERT, { image_url: CHOSEN_AT, image_credit: rieder }, P.alone);
        const ran = run();
        await someoneWaits();
        await client.query('COMMIT');
        await ran;
      } finally {
        client.release();
      }
    }

    it.each([
      ['writing another picture', async () => { await holds(SCHUBERT, 'Young_Schubert.jpg'); }],
      ['taking the portrait away, Wikidata having none', async () => { await holds(SCHUBERT); }],
      ['taking away those nobody is named with', async () => { await pool.query('DELETE FROM experience_subjects WHERE item = $1', [SCHUBERT]); }],
      ['writing a first portrait', async () => { await pool.query('DELETE FROM person_portraits WHERE item = $1', [SCHUBERT]); }],
    ])('is kept where it is saved while the run is %s', async (_what, before) => {
      await before();
      await whileARunWaits(() => refresh());
      expect(await row()).toMatchObject({ image_url: CHOSEN_AT, statement: null, chosen_by_curator: true });
    });

    it('is kept where it is saved while the run waits for Commons', async () => {
      await holds(SCHUBERT, 'Young_Schubert.jpg');
      commons.mockImplementation(async () => {
        await say({ show: 'none' });
        return new Map();
      });
      await refresh();
      expect(await row()).toMatchObject({ image_url: null, chosen_by_curator: true });
    });
  });

  describe('told to a curator at each of the person\'s places', () => {
    const NAME = 'Portraits (fixture)';

    it('says a curator chose it and at which place, by the name it has now', async () => {
      expect(await person(P.shared)).not.toHaveProperty('portrait_choice');
      await say(CHOSEN);
      expect((await person(P.shared)).portrait_choice).toEqual({ place: { id: P.alone, name: NAME } });
      await pool.query("UPDATE experiences SET name = 'Schubert''s last home' WHERE id = $1", [P.alone]);
      expect((await person(P.shared)).portrait_choice).toEqual({ place: { id: P.alone, name: 'Schubert\'s last home' } });
    });

    it('says so of no portrait too, and nothing of a person nobody chose for', async () => {
      await say({ show: 'none' });
      expect((await person(P.shared)).portrait_choice).toEqual({ place: { id: P.alone, name: NAME } });
      expect(await person(P.shared, KAFKA)).not.toHaveProperty('portrait_choice');
    });

    it('names the place that stayed where that one was merged into another, and none once it is deleted', async () => {
      await say(CHOSEN);
      await pool.query('UPDATE experiences SET merged_into_id = $2 WHERE id = $1', [P.alone, P.monument]);
      expect((await person(P.shared)).portrait_choice).toEqual({ place: { id: P.monument, name: NAME } });
      await pool.query('DELETE FROM experiences WHERE id = $1', [P.alone]);
      expect((await person(P.shared)).portrait_choice).toEqual({ place: null });
    });

    it('is not told to a traveller, nor to a curator whose scope does not reach the place', async () => {
      await say(CHOSEN);
      const [readByTraveller] = (await getExperience({ params: { id: P.shared }, caller: undefined })).commemorates;
      expect(readByTraveller).toMatchObject({ qid: SCHUBERT, portrait: { image_url: CHOSEN_AT } });
      expect(readByTraveller).not.toHaveProperty('portrait_choice');
      expect(await person(P.shared, SCHUBERT, curator)).not.toHaveProperty('portrait_choice');
      await lets('region', regionId);
      expect(await person(P.shared, SCHUBERT, curator)).toHaveProperty('portrait_choice');
    });
  });
});
