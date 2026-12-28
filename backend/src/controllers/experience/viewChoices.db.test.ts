import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { openViewFieldsSql } from '../../db/sourceViews.js';
import { editExperienceBodySchema } from '../../types/index.js';
import { editExperience } from './curationEditController.js';
import { chooseViewsUnderLock, keepingChoices } from './viewChoiceController.js';
import { querySources } from './reviewQueueSources.js';

/**
 * A curator's choice between two data sources' views of one place (#1246),
 * executed against PostgreSQL.
 *
 * The fixture is Rila Monastery as a merge of a World Heritage row and a
 * Wikidata one will hold it: one place, a UNESCO membership (id 216) calling
 * it "Rila Monastery" with one photograph, and a Places of worship membership
 * (Q207945) calling it "Monastery of Saint John of Rila" with another, the two
 * points eight metres apart. The place shows UNESCO's view.
 */

const RILA = 9800;
const CURATOR = '00000000-0000-4000-8000-000000009800';
const UNESCO_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Klosterkirche%20des%20Rilaklosters.jpg';
const WIKIDATA_PICTURE = 'http://commons.wikimedia.org/wiki/Special:FilePath/Rila%20Monastery%2C%20August%202013.jpg';
const WIKIDATA_CREDIT = { author: 'Raggatt2000', license: 'CC BY-SA 3.0' };

let curatorId = 0;
let unescoView = 0;
let wikidataView = 0;

async function clear(): Promise<void> {
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = $1', [RILA]);
  await pool.query('DELETE FROM experiences WHERE id = $1', [RILA]);
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function membership(source: string, externalId: string, name: string, picture: string, lon: number, lat: number,
  credit: object | null): Promise<number> {
  const row = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
       reported_name, reported_image_url, reported_image_credit, reported_location)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3, $4, $5::jsonb, ST_SetSRID(ST_MakePoint($6, $7), 4326)
       FROM experience_sources s WHERE s.name = $8 RETURNING id`,
    [RILA, externalId, name, picture, credit ? JSON.stringify(credit) : null, lon, lat, source],
  );
  return row.rows[0].id;
}

/** The place's sources, as the curator's scope was resolved over them. */
const sources = async () => (await pool.query<{ source_id: number }>(
  'SELECT DISTINCT source_id FROM source_records WHERE experience_id = $1 ORDER BY source_id', [RILA],
)).rows.map(row => row.source_id);
const open = async () => (await pool.query<{ fields: string[] }>(
  `SELECT ${openViewFieldsSql('e.id')} AS fields FROM experiences e WHERE e.id = $1`, [RILA],
)).rows[0].fields;
const place = async () => (await pool.query<{ name: string; image_url: string; credit: unknown }>(
  `SELECT name, image_url, metadata->'imageCredit' AS credit FROM experiences WHERE id = $1`, [RILA],
)).rows[0];

beforeEach(async () => {
  await clear();
  curatorId = (await pool.query<{ id: number }>(
    `INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id`, [CURATOR],
  )).rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, image_url, location)
     VALUES ($1, 'Rila Monastery', $2, ST_SetSRID(ST_MakePoint(23.340187, 42.133298), 4326))`,
    [RILA, UNESCO_PICTURE],
  );
  unescoView = await membership('UNESCO World Heritage Sites', '9800', 'Rila Monastery', UNESCO_PICTURE, 23.340187, 42.133298, null);
  wikidataView = await membership('Places of worship', 'Q9800001', 'Monastery of Saint John of Rila', WIKIDATA_PICTURE,
    23.340278, 42.133333, WIKIDATA_CREDIT);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('two sources that describe one place differently (#1246)', () => {
  it('asks about the name and the picture, and says why the point and the description are not asked', async () => {
    expect(await open()).toEqual(['name', 'imageUrl']);

    const card = (await querySources([RILA])).rows[0];

    expect(card.source_views.map((f: { field: string }) => f.field)).toEqual(['name', 'imageUrl']);
    expect(card.source_views[0].views).toEqual([
      expect.objectContaining({ membership_id: unescoView, value: 'Rila Monastery', shown: true }),
      expect.objectContaining({ membership_id: wikidataView, value: 'Monastery of Saint John of Rila', shown: false }),
    ]);
    expect(card.source_views[1].views[1]).toMatchObject({ image_url: WIKIDATA_PICTURE, image_credit: WIKIDATA_CREDIT });
    expect(card.quiet_fields).toEqual([{ field: 'location', why: 'agree', metres: 8 }]);
  });

  it("shows the chosen source's name and picture, the picture with its credit, and asks no more", async () => {
    const outcome = await chooseViewsUnderLock(RILA, curatorId, null, [
      { field: 'name', membershipId: wikidataView },
      { field: 'imageUrl', membershipId: wikidataView },
    ], await sources());

    expect(outcome.result).toEqual({ fields: ['name', 'imageUrl'], changed: ['name', 'imageUrl'] });
    expect(await place()).toEqual({ name: 'Monastery of Saint John of Rila', image_url: WIKIDATA_PICTURE, credit: WIKIDATA_CREDIT });
    expect(await open()).toEqual([]);
    const log = await pool.query('SELECT action FROM experience_curation_log WHERE experience_id = $1', [RILA]);
    expect(log.rows).toEqual([{ action: 'views_chosen' }]);
  });

  it('keeps what readers see, and asks again once a source sends something different', async () => {
    const choices = await keepingChoices(RILA);
    expect(choices).toEqual([
      { field: 'name', membershipId: unescoView }, { field: 'imageUrl', membershipId: unescoView },
    ]);
    const outcome = await chooseViewsUnderLock(RILA, curatorId, null, choices, await sources());
    expect(outcome.result?.changed).toEqual([]);
    expect(await open()).toEqual([]);

    await pool.query(`UPDATE source_records SET reported_name = 'Rila Monastery of St John' WHERE id = $1`, [wikidataView]);

    expect(await open()).toEqual(['name']);
    expect((await place()).name).toBe('Rila Monastery');
  });

  it('never shows a picture without its photographer: refuses one nobody credited, takes one Commons named', async () => {
    await pool.query('UPDATE source_records SET reported_image_credit = NULL WHERE id = $1', [wikidataView]);

    const refused = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'imageUrl', membershipId: wikidataView }], await sources(),
    );
    expect(refused.refusal).toMatchObject({ status: 503 });
    expect((await place()).image_url).toBe(UNESCO_PICTURE);

    const read = {
      author: 'Raggatt2000', license: 'CC BY-SA 3.0',
      licenseUrl: 'https://creativecommons.org/licenses/by-sa/3.0', detailsUrl: 'https://commons.wikimedia.org/wiki/File:Rila_Monastery,_August_2013.jpg',
    };
    const taken = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'imageUrl', membershipId: wikidataView }], await sources(),
      { url: WIKIDATA_PICTURE, credit: read },
    );
    expect(taken.result?.changed).toEqual(['imageUrl']);
    expect(await place()).toMatchObject({ image_url: WIKIDATA_PICTURE, credit: read });
  });

  it('refuses a credit read for a picture the source has since replaced', async () => {
    await pool.query('UPDATE source_records SET reported_image_credit = NULL WHERE id = $1', [wikidataView]);
    const read = { author: 'Raggatt2000', license: 'CC BY-SA 3.0', licenseUrl: '', detailsUrl: '' };

    const outcome = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'imageUrl', membershipId: wikidataView }], await sources(),
      { url: 'http://commons.wikimedia.org/wiki/Special:FilePath/An%20older%20photograph.jpg', credit: read },
    );

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect((await place()).image_url).toBe(UNESCO_PICTURE);
  });

  it('refuses once the place holds a source the curator was not checked for', async () => {
    const outcome = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'name', membershipId: wikidataView }], (await sources()).slice(0, 1),
    );

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect((await place()).name).toBe('Rila Monastery');
  });

  it('refuses a field nobody is asked about, changing nothing', async () => {
    const outcome = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'location', membershipId: wikidataView }], await sources(),
    );

    expect(outcome.refusal).toMatchObject({ status: 409 });
    expect(await open()).toEqual(['name', 'imageUrl']);
  });

  it('asks which Wikipedia article the place links, and links the chosen one (#1975)', async () => {
    const site = 'https://en.wikipedia.org/wiki/Rila_Monastery';
    const saint = 'https://en.wikipedia.org/wiki/Monastery_of_Saint_John_of_Rila';
    await pool.query(`UPDATE experiences SET metadata = jsonb_build_object('wikipediaUrl', $2::text) WHERE id = $1`, [RILA, site]);
    await pool.query('UPDATE source_records SET reported_wikipedia_url = $2 WHERE id = $1', [unescoView, site]);
    await pool.query('UPDATE source_records SET reported_wikipedia_url = $2 WHERE id = $1', [wikidataView, saint]);
    expect(await open()).toEqual(['name', 'imageUrl', 'wikipediaUrl']);

    const outcome = await chooseViewsUnderLock(
      RILA, curatorId, null, [{ field: 'wikipediaUrl', membershipId: wikidataView }], await sources(),
    );

    expect(outcome.result?.changed).toEqual(['wikipediaUrl']);
    const article = await pool.query<{ article: string }>(
      `SELECT metadata->>'wikipediaUrl' AS article FROM experiences WHERE id = $1`, [RILA],
    );
    expect(article.rows[0].article).toBe(saint);
    expect(await open()).toEqual(['name', 'imageUrl']);
  });

  it('asks nothing of two views under one id, which read one Wikidata item (ADR-0085)', async () => {
    // Both memberships under one Wikidata item, the ADR's case: a second Wikidata
    // source in place of UNESCO, whose ids are site numbers (ADR-0198).
    await pool.query(
      `UPDATE source_records
          SET (source_id, kind_id, external_id) = (SELECT s.id, s.kind_id, 'Q9800001' FROM experience_sources s WHERE s.name = 'Archaeology')
        WHERE id = $1`,
      [unescoView],
    );

    expect(await open()).toEqual([]);
  });

  it('asks nothing of a kind that refused the place, which is no source of it (#2212)', async () => {
    // The Golden Gate's shape: a kind's rule refused the place while its source
    // still lists it. Its view counted while listed and raised a question the
    // card had no source to answer for.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE id = $1`, [wikidataView]);

    expect(await open()).toEqual([]);
    expect((await querySources([RILA])).rows).toEqual([]);

    // Admitted again, its view is a source's once more and the question is back.
    await pool.query(`UPDATE source_records SET admission = 'admitted' WHERE id = $1`, [wikidataView]);
    expect(await open()).toEqual(['name', 'imageUrl']);
  });

  it('keeps an answer when a view it recorded leaves, and asks again when one arrives (#2212)', async () => {
    // The Golden Gate's shape: the name answered over three views, one of them
    // a kind's that later refused the place. A third source on Rila stands in.
    const third = await membership('Archaeology', 'Q9800002', 'Rila', UNESCO_PICTURE, 23.340187, 42.133298, null);
    const outcome = await chooseViewsUnderLock(RILA, curatorId, null, await keepingChoices(RILA), await sources());
    expect(outcome.result?.changed).toEqual([]);
    expect(await open()).toEqual([]);

    // Its kind refuses the place: the answer holds over the views that stand.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE id = $1`, [third]);
    expect(await open()).toEqual([]);

    // Admitted again with a new name: a view the answer never saw, so it is asked.
    await pool.query(`UPDATE source_records SET admission = 'admitted', reported_name = 'Rilski manastir' WHERE id = $1`, [third]);
    expect(await open()).toEqual(['name']);
  });

  it('asks again when the view the answer chose leaves, since no standing source gives the value shown (#2212)', async () => {
    const third = await membership('Archaeology', 'Q9800002', 'Rila', UNESCO_PICTURE, 23.340187, 42.133298, null);
    const outcome = await chooseViewsUnderLock(RILA, curatorId, null, [
      { field: 'name', membershipId: third },
      { field: 'imageUrl', membershipId: unescoView },
    ], await sources());
    expect(outcome.result?.changed).toEqual(['name']);
    expect(await open()).toEqual([]);

    // The chosen view's kind refuses the place: the name readers see is no
    // standing source's now, while UNESCO and Places of worship still disagree.
    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE id = $1`, [third]);
    expect(await open()).toEqual(['name']);
  });

  it('asks again when the chosen view\'s row is deleted, which leaves the answer naming no view (#2212)', async () => {
    // A part's World Heritage components record goes with its last component
    // relation, and the choice's `chosen_membership_id` goes null with it
    // (ON DELETE SET NULL) — the shape of a keep, read off the values instead.
    const third = await membership('Archaeology', 'Q9800002', 'Rila', UNESCO_PICTURE, 23.340187, 42.133298, null);
    await chooseViewsUnderLock(RILA, curatorId, null, [
      { field: 'name', membershipId: third },
      { field: 'imageUrl', membershipId: unescoView },
    ], await sources());
    expect(await open()).toEqual([]);

    await pool.query('DELETE FROM source_records WHERE id = $1', [third]);
    expect((await pool.query(
      "SELECT chosen_membership_id FROM experience_view_choices WHERE experience_id = $1 AND field = 'name'", [RILA],
    )).rows).toEqual([{ chosen_membership_id: null }]);
    expect(await open()).toEqual(['name']);
  });

  it('keeps an answer that kept a value no source gives, whatever views leave', async () => {
    // A curator's own name, kept over the sources: in no recorded view, so it
    // never reads as a value a departed view gave.
    await pool.query(`UPDATE experiences SET name = 'Rila Monastery of Saint Ivan' WHERE id = $1`, [RILA]);
    const third = await membership('Archaeology', 'Q9800002', 'Rila', UNESCO_PICTURE, 23.340187, 42.133298, null);
    await chooseViewsUnderLock(RILA, curatorId, null, [
      { field: 'name', membershipId: null },
      { field: 'imageUrl', membershipId: unescoView },
    ], await sources());
    expect(await open()).toEqual([]);

    await pool.query(`UPDATE source_records SET admission = 'refused' WHERE id = $1`, [third]);
    expect(await open()).toEqual([]);
  });

  it("names the place by its article's title and settles the question with a choice of no source (#3476)", async () => {
    // What the card sends: the curator's own name first, then every choice with none for the name.
    await editExperience({
      params: { id: RILA }, body: editExperienceBodySchema.parse({ name: 'Rila monastery complex' }),
      caller: { id: curatorId, role: 'admin' } as Express.User,
    });
    expect(await open()).toEqual(['name', 'imageUrl']);
    await chooseViewsUnderLock(RILA, curatorId, null, [
      { field: 'name', membershipId: null }, { field: 'imageUrl', membershipId: wikidataView },
    ], await sources());

    expect(await place()).toMatchObject({ name: 'Rila monastery complex', image_url: WIKIDATA_PICTURE });
    expect(await open()).toEqual([]);
  });
});
