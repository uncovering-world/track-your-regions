/**
 * A curator adds a work to a place by hand (#3741), against PostgreSQL. What
 * Wikidata and Commons answer is given here; the ids are the fixture's own.
 */

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { inTransaction, pool } from '../../db/index.js';
import { reconcileLinks } from '../../services/sync/museum/linkWithdrawal.js';
import { creditForSave } from '../../services/sync/commonsCredits.js';
import { addWorkBodySchema } from '../../types/workSchemas.js';
import { wikidataItemsNamed } from './commemorationSearch.js';
import { takeBackEdit } from './editTakeBackController.js';
import { addWork, searchWorksToAdd } from './workAddition.js';
import { readNatures, readWorkFacts, type WorkFacts } from './workItemFacts.js';

vi.mock('./commemorationSearch.js', async (original) => ({ ...await original<object>(), wikidataItemsNamed: vi.fn() }));
vi.mock('./workItemFacts.js', async (original) => ({ ...await original<object>(), readWorkFacts: vi.fn(), readNatures: vi.fn() }));
vi.mock('../../services/sync/commonsCredits.js', async (original) => ({ ...await original<object>(), creditForSave: vi.fn() }));

const [MUSEUM, OTHER, HIDDEN] = [939730, 939731, 939732];
const STATUES = 'Q939730001';
const PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Rahotep%20and%20Nofret.jpg';
const CREDIT = { author: 'Djehouty', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };
const FACTS: WorkFacts = {
  item: STATUES, name: 'Rahotep and Nofret (test)', type: 'statue', notWork: null, makers: ['A sculptor'], attributedMakers: [],
  made: { year: -2600, month: null, day: null, span: 'century', circa: false }, imageUrl: PICTURE, sitelinks: 5, wikipediaUrl: null,
};
const USERS = ['works-admin@example.test', 'works-nobody@example.test'];
let admin: Express.User;
let nobody: Express.User;

const clear = async () => {
  await pool.query(`DELETE FROM treasures WHERE external_id = $1 OR id IN (
    SELECT treasure_id FROM experience_treasures WHERE experience_id = ANY($2))`, [STATUES, [MUSEUM, OTHER, HIDDEN]]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[MUSEUM, OTHER, HIDDEN]]);
  await pool.query('DELETE FROM users WHERE email = ANY($1)', [USERS]);
};
const user = async (email: string, role: string) => (await pool.query<Express.User>(
  `INSERT INTO users (uuid, email, display_name, role) VALUES (gen_random_uuid(), $1, 'Works', $2) RETURNING id, uuid, role`, [email, role])).rows[0];
/** As the route sends it: through the body's schema. */
const add = (body: object, id = MUSEUM, caller = admin) => addWork({ params: { id }, body: addWorkBodySchema.parse(body), caller });
const works = async (id = MUSEUM) => (await pool.query(
  `SELECT t.id, t.external_id, t.name, t.treasure_type, t.artists, t.made_year, t.made_span, t.image_url, t.is_iconic, t.curated_fields,
          t.metadata->'imageCredit'->>'author' AS author, et.missing_since IS NULL AS here, p.evidence
     FROM treasures t JOIN experience_treasures et ON et.treasure_id = t.id
     LEFT JOIN experience_treasure_placements p ON p.link_id = et.id WHERE et.experience_id = $1 ORDER BY t.id`, [id])).rows;
const search = (q: string) => searchWorksToAdd({ params: { id: MUSEUM }, query: { q }, caller: admin });

beforeEach(async () => {
  await clear();
  admin = await user(USERS[0], 'admin');
  nobody = await user(USERS[1], 'curator');
  await pool.query(
    `INSERT INTO experiences (id, name, location) SELECT i, 'Museum ' || i, ST_SetSRID(ST_MakePoint(31.2336, 30.0478), 4326) FROM unnest($1::int[]) i`,
    [[MUSEUM, OTHER, HIDDEN]]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT i, s.kind_id, s.id, 'Q' || i, CASE WHEN i = $2 THEN 'pending' ELSE 'verified' END, CASE WHEN i = $2 THEN NULL ELSE NOW() END
       FROM experience_sources s, unnest($1::int[]) i WHERE s.name = 'Art Museums'`, [[MUSEUM, OTHER, HIDDEN], HIDDEN]);
  vi.mocked(readWorkFacts).mockReset().mockResolvedValue(FACTS);
  vi.mocked(creditForSave).mockReset().mockResolvedValue(CREDIT);
  vi.mocked(wikidataItemsNamed).mockReset().mockResolvedValue([]);
  vi.mocked(readNatures).mockReset().mockResolvedValue(new Map());
});
afterAll(async () => {
  await clear();
  await pool.end();
});

describe('a work added by hand', () => {
  it("takes Wikidata's facts, and claims only what the curator changed", async () => {
    await add({ item: STATUES, name: 'Statues of Rahotep and Nofret' });
    expect(await works()).toEqual([expect.objectContaining({
      external_id: STATUES, name: 'Statues of Rahotep and Nofret', treasure_type: 'statue', artists: ['A sculptor'],
      made_year: -2600, made_span: 'century', image_url: PICTURE, author: 'Djehouty', is_iconic: false,
      curated_fields: ['name'], here: true, evidence: 'curator',
    })]);
  });

  it('is a highlight from the line a run draws it at', async () => {
    vi.mocked(readWorkFacts).mockResolvedValue({ ...FACTS, sitelinks: 22 });
    await add({ item: STATUES });
    expect(await works()).toMatchObject([{ is_iconic: true, curated_fields: [] }]);
  });

  it('keeps no picture and no credit where the curator took the picture off', async () => {
    await add({ item: STATUES, imageUrl: '' });
    expect(await works()).toMatchObject([{ image_url: null, author: null, curated_fields: ['image_url'] }]);
    expect(creditForSave).not.toHaveBeenCalled();
  });

  it('can be typed in with a name alone, and asks Wikidata nothing', async () => {
    await add({ name: 'A stone nobody wrote about' });
    expect(await works()).toMatchObject([{ name: 'A stone nobody wrote about', treasure_type: 'artwork', artists: [], curated_fields: ['name'] }]);
    expect((await works())[0].external_id).toMatch(/^curator-\d+-\d+$/);
    expect(readWorkFacts).not.toHaveBeenCalled();
  });

  it('is one work where a second place shows it too', async () => {
    const { treasureId } = await add({ item: STATUES });
    await expect(add({ item: STATUES, name: 'Another name' }, OTHER)).rejects.toThrow('already holds this work');
    expect(await add({ treasureId }, OTHER)).toEqual({ treasureId, name: FACTS.name });
    expect((await works(OTHER))[0].id).toBe(treasureId);
    await expect(add({ treasureId }, OTHER)).rejects.toThrow('already here');
  });

  it("stays through a run that does not know it, and goes with its history's take-back", async () => {
    const { treasureId } = await add({ item: STATUES });
    const { rows: [{ source_id: sourceId }] } = await pool.query('SELECT source_id FROM source_records WHERE experience_id = $1', [MUSEUM]);
    await reconcileLinks(MUSEUM, { sourceId, offered: [], placedElsewhere: [], withdraw: true });
    expect(await works()).toMatchObject([{ here: true }]);
    const { rows: [log] } = await pool.query(
      `SELECT id FROM experience_curation_log WHERE experience_id = $1 AND action = 'work_placed'`, [MUSEUM]);
    await takeBackEdit({ params: { id: MUSEUM, logId: log.id }, caller: admin });
    expect(await works()).toMatchObject([{ here: false, evidence: null }]);
    // Added again: the same work, not a second.
    expect((await add({ treasureId })).treasureId).toBe(treasureId);
    expect(await works()).toMatchObject([{ here: true, evidence: 'curator' }]);
  });

  it('is refused to a curator of another place, and at a place no visitor sees', async () => {
    await expect(add({ item: STATUES }, MUSEUM, nobody)).rejects.toMatchObject({ statusCode: 403 });
    await expect(add({ item: STATUES }, HIDDEN)).rejects.toMatchObject({ statusCode: 409 });
    expect(readWorkFacts).toHaveBeenCalledTimes(1);
  });

  it('is refused where Wikidata has no such entry, or does not answer', async () => {
    vi.mocked(readWorkFacts).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('timed out'));
    await expect(add({ item: STATUES })).rejects.toMatchObject({ statusCode: 404 });
    await expect(add({ item: STATUES })).rejects.toMatchObject({ statusCode: 502 });
  });

  it.each(['living', 'namesakes', 'body'] as const)('is refused where the entry is no work: %s', async (notWork) => {
    vi.mocked(readWorkFacts).mockResolvedValue({ ...FACTS, notWork });
    await expect(add({ item: STATUES })).rejects.toMatchObject({ statusCode: 400 });
    expect(await works()).toEqual([]);
  });
});

describe('the search for a work to add', () => {
  const hit = { item: STATUES, label: 'Rahotep and Nofret', description: 'statues', articleUrl: null };

  it('offers what the catalogue holds once, with where it is, and the rest from Wikidata', async () => {
    await add({ item: STATUES }, OTHER);
    vi.mocked(wikidataItemsNamed).mockResolvedValue([hit, { ...hit, item: 'Q939730002', label: 'Rahotep' }]);
    expect(await search('nofret (test')).toEqual({
      held: [expect.objectContaining({ item: STATUES, shownAt: [`Museum ${OTHER}`], here: false })],
      items: [{ item: 'Q939730002', label: 'Rahotep', description: 'statues', notWork: null }],
    });
    await add({ treasureId: (await works(OTHER))[0].id });
    expect((await search('nofret (test')).held).toMatchObject([{ here: true }]);
  });

  it('leaves out no held work Wikidata found, however many better-known ones carry the name', async () => {
    await add({ item: STATUES }, OTHER);
    for (let i = 0; i < 7; i++) await add({ name: `Famous nofret (test) ${i}` }, OTHER);
    await pool.query("UPDATE treasures SET sitelinks_count = 90 WHERE name LIKE 'Famous nofret (test)%'");
    vi.mocked(wikidataItemsNamed).mockResolvedValue([hit]);
    const { held, items } = await search('nofret (test');
    expect(held.map((work) => work.item)).toEqual([STATUES, null, null, null, null, null, null]);
    expect(items).toEqual([]);
  });

  it('leaves out the people and the lists of namesakes a name finds, says what one with no description is, and says why one named by a link is no work', async () => {
    const namesakes = { ...hit, item: 'Q939730005', label: 'Rahotep' };
    const [prince, painting] = [{ ...hit, item: 'Q939730003', label: 'Prince Rahotep' }, { ...hit, item: 'Q939730004', label: 'Rahotep', description: null }];
    vi.mocked(readNatures).mockResolvedValue(new Map([[prince.item, { notWork: 'living', type: null }], [painting.item, { notWork: null, type: 'painting' }],
      [namesakes.item, { notWork: 'namesakes', type: null }]]));
    vi.mocked(wikidataItemsNamed).mockResolvedValue([prince, namesakes, painting]);
    expect((await search('rahotep (test')).items).toEqual([{ item: painting.item, label: 'Rahotep', description: 'painting', notWork: null }]);
    vi.mocked(wikidataItemsNamed).mockResolvedValue([prince]);
    expect((await search(prince.item)).items).toMatchObject([{ item: prince.item, notWork: 'living' }]);
    vi.mocked(wikidataItemsNamed).mockResolvedValue([namesakes]);
    expect((await search(namesakes.item)).items).toMatchObject([{ item: namesakes.item, notWork: 'namesakes' }]);
  });

  it('finds a held work by its words in any order, and by none where one is missing', async () => {
    await add({ name: 'Mask of Nofret (test)' }, OTHER);
    vi.mocked(wikidataItemsNamed).mockResolvedValue([]);
    expect((await search(' nofret  mask (test) ')).held).toMatchObject([{ name: 'Mask of Nofret (test)' }]);
    expect((await search('nofret mask_ (test)')).held).toEqual([]);
    expect((await search('nofret crown (test)')).held).toEqual([]);
  });

  it('says so where Wikidata does not answer, and still searches the catalogue', async () => {
    await add({ name: 'A stone (test)' }, OTHER);
    vi.mocked(wikidataItemsNamed).mockRejectedValue(new Error('timed out'));
    expect(await search('a stone (test')).toMatchObject({ held: [{ name: 'A stone (test)', item: null }], items: null });
    await add({ item: STATUES }, OTHER);
    expect(await search(`https://www.wikidata.org/wiki/${STATUES}`)).toMatchObject({ held: [{ item: STATUES }], items: null });
  });
});

it('refuses one of two typed in as the same row, at two places at one moment, and loses neither unsaid', async () => {
  const at = vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
  try {
    const both = await Promise.allSettled([add({ name: 'A stone (test)' }), add({ name: 'A jar (test)' }, OTHER)]);
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect([...await works(), ...await works(OTHER)]).toHaveLength(1);
  } finally { at.mockRestore(); }
});

it('holds no lock while Wikidata is asked', async () => {
  vi.mocked(readWorkFacts).mockImplementation(async () => {
    await inTransaction((client) => client.query('SELECT 1 FROM experiences WHERE id = $1 FOR UPDATE NOWAIT', [MUSEUM]));
    return FACTS;
  });
  await expect(add({ item: STATUES })).resolves.toMatchObject({ name: FACTS.name });
});
