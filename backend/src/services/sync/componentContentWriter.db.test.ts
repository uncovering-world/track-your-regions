import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./subset/websites.js', () => ({ subsetWebsites: vi.fn() }));

import { pool } from '../../db/index.js';
import { fillChosenItemWebsites } from './chosenItemWebsites.js';
import { writeComponentContents } from './componentContentWriter.js';
import { creditOnFilePage } from './imageCredit.js';
import { subsetWebsites } from './subset/websites.js';

/**
 * A component's own picture, credit, subtitle (#1270) and article (#1963),
 * written on its part's row (ADR-0156 decision 3), against PostgreSQL, on four
 * components of Prehistoric Pile Dwellings around the Alps (1363) under a gated
 * source, each a part of the site. Riesi and Bourg are on show: Riesi shows
 * nothing of its own yet, so the run fills it (ADR-0089), while Bourg's picture
 * and subtitle are what readers see, so their replacement waits for a curator.
 * See and Port are unread, so the run writes them, but a curator wrote Port's
 * subtitle and the run keeps it.
 */

const PILES = 9987;
const SOURCE_NAME = 'Component contents fixture source';
const RIESI = 'http://commons.wikimedia.org/wiki/Special:FilePath/Riesi%20Pfahlbau.jpg';
const SEE = 'http://commons.wikimedia.org/wiki/Special:FilePath/See%20Pfahlbau.jpg';
const BOURG_OLD = 'http://commons.wikimedia.org/wiki/Special:FilePath/Bourg%20old.jpg';
const BOURG_NEW = 'http://commons.wikimedia.org/wiki/Special:FilePath/Bourg%20new.jpg';
const OLD_CREDIT = { author: 'An earlier photographer', license: 'CC BY 4.0', licenseUrl: null, detailsUrl: null };
const CREDIT = { author: 'A photographer', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };

let sourceId: number;

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)', [PILES],
  );
  await pool.query('DELETE FROM experiences WHERE id = $1', [PILES]);
  await pool.query('DELETE FROM experience_sources WHERE name = $1', [SOURCE_NAME]);
}

/** One component as the run leaves it: a part of the site, with its record in the site in the state given. */
async function part(
  ref: string, name: string, state: string,
  own: { claims?: string[]; subtitle?: string | null; picture?: { url: string; credit: object }; article?: string } = {},
): Promise<number> {
  const metadata = {
    ...(own.picture ? { imageCredit: own.picture.credit } : {}),
    ...(own.article ? { wikipediaUrl: own.article } : {}),
  };
  const placed = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location, subtitle, image_url, metadata, curated_fields)
     VALUES ($1, ST_SetSRID(ST_MakePoint(9.0, 47.5), 4326), $2, $3, $4::jsonb, $5::varchar[]) RETURNING id`,
    [name, own.subtitle ?? null, own.picture?.url ?? null, JSON.stringify(metadata), own.claims ?? []],
  );
  const partId = placed.rows[0].id;
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 curation_state, published_at)
     VALUES ($2, $1, 10, $3, $4, ST_SetSRID(ST_MakePoint(9.0, 47.5), 4326), $5::text,
             CASE WHEN $5::text = 'verified' THEN NOW() END)`,
    [PILES, partId, ref, name, state],
  );
  return partId;
}

const stored = async () => (await pool.query<{
  external_ref: string; image_url: string | null; credit: unknown; subtitle: string | null;
}>(
  `SELECT pr.external_id AS external_ref, e.image_url, e.metadata -> 'imageCredit' AS credit, e.subtitle
     FROM experience_parts p JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
    WHERE p.whole_id = $1 ORDER BY pr.external_id`, [PILES],
)).rows;

/** What the component's record holds of its item: reported, and of that accepted. */
const readings = async (ref: string) => (await pool.query<{ reported: unknown[]; accepted: unknown[]; written: string }>(
  `SELECT jsonb_build_array(reported_subtitle, reported_image_url, reported_image_credit, reported_wikipedia_url) AS reported,
          jsonb_build_array(accepted_subtitle, accepted_image_url, accepted_image_credit, accepted_wikipedia_url) AS accepted, xmin::text AS written
     FROM source_records WHERE whole_id = $1 AND source_id = 10 AND external_id = $2`, [PILES, ref],
)).rows[0];

/** Each part's website as a reader is shown it, and as its record holds it: reported, and of that accepted. */
const websites = async () => Object.fromEntries((await pool.query<{ ref: string; held: Array<string | null> }>(
  `SELECT pr.external_id AS ref, jsonb_build_array(e.metadata ->> 'website', pr.reported_website, pr.accepted_website) AS held
     FROM source_records pr JOIN experiences e ON e.id = pr.experience_id
    WHERE pr.whole_id = $1 AND pr.source_id = 10`, [PILES],
)).rows.map(row => [row.ref, row.held]));

const articles = async () => (await pool.query<{ external_ref: string; article: string | null }>(
  `SELECT pr.external_id AS external_ref, e.metadata ->> 'wikipediaUrl' AS article
     FROM experience_parts p JOIN source_records pr ON pr.experience_id = p.part_id AND pr.whole_id = p.whole_id AND pr.source_id = 10 JOIN experiences e ON e.id = p.part_id
    WHERE p.whole_id = $1 ORDER BY pr.external_id`, [PILES],
)).rows.map(row => [row.external_ref, row.article]);

beforeEach(async () => {
  await clear();
  const source = await pool.query<{ id: number }>(
    `INSERT INTO experience_sources (name, description, display_priority, requires_curation, kind_id, id_scheme)
     SELECT $1, 'A gated source for this test', 99, true, kind_id, id_scheme FROM experience_sources
      WHERE name = 'UNESCO World Heritage Sites' RETURNING id`,
    [SOURCE_NAME],
  );
  sourceId = source.rows[0].id;
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Prehistoric Pile Dwellings around the Alps', ST_SetSRID(ST_MakePoint(9.0, 47.5), 4326))`,
    [PILES],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, kind_id, id, '9987', 'verified', NOW() FROM experience_sources WHERE id = $2`,
    [PILES, sourceId],
  );
  await part('9987-002', 'Riesi', 'verified');
  await part('9987-015', 'Port', 'pending', { claims: ['subtitle'], subtitle: "A curator's words" });
  await part('9987-016', 'Bourg', 'verified', { subtitle: 'pile dwelling', picture: { url: BOURG_OLD, credit: OLD_CREDIT } });
  await part('9987-061', 'See', 'pending');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe("a component's own picture and subtitle, on its part (ADR-0156)", () => {
  it('holds what a reader sees, fills what is empty, writes what nobody has passed, and keeps a claim', async () => {
    const changed = await writeComponentContents(PILES, [
      { ref: '9987-002', imageUrl: RIESI, imageCredit: CREDIT, subtitle: 'pile dwelling at Riesi', articleUrl: null, websiteUrl: null },
      { ref: '9987-015', imageUrl: null, imageCredit: null, subtitle: 'pile dwelling at Port', articleUrl: null, websiteUrl: null },
      { ref: '9987-016', imageUrl: BOURG_NEW, imageCredit: CREDIT, subtitle: 'pile dwelling at Bourg', articleUrl: null, websiteUrl: null },
      { ref: '9987-061', imageUrl: SEE, imageCredit: CREDIT, subtitle: 'pile dwelling at See', articleUrl: null, websiteUrl: null },
    ], { syncLogId: null, sourceId });

    expect(await stored()).toEqual([
      { external_ref: '9987-002', image_url: RIESI, credit: CREDIT, subtitle: 'pile dwelling at Riesi' },
      { external_ref: '9987-015', image_url: null, credit: null, subtitle: "A curator's words" },
      { external_ref: '9987-016', image_url: BOURG_OLD, credit: OLD_CREDIT, subtitle: 'pile dwelling' },
      { external_ref: '9987-061', image_url: SEE, credit: CREDIT, subtitle: 'pile dwelling at See' },
    ]);
    const flags = (ref: string) => changed.find(entry => entry.item.ref === ref)?.fields
      .map(field => [field.field, field.held, field.curatedConflict]);
    expect(flags('9987-002')).toEqual([
      ['image_url', false, false], ['metadata.imageCredit', false, false], ['subtitle', false, false],
    ]);
    expect(flags('9987-016')).toEqual([
      ['image_url', true, false], ['metadata.imageCredit', true, false], ['subtitle', true, false],
    ]);
    expect(changed.find(entry => entry.item.ref === '9987-016')?.fields
      .find(field => field.field === 'metadata.imageCredit')?.new).toEqual(CREDIT);
    expect(flags('9987-015')).toEqual([['subtitle', false, true]]);
  });

  it('holds a new credit for a picture a reader sees, and fills a missing one', async () => {
    const run = { syncLogId: null, sourceId };
    const changed = await writeComponentContents(PILES, [
      { ref: '9987-016', imageUrl: BOURG_OLD, imageCredit: CREDIT, subtitle: 'pile dwelling', articleUrl: null, websiteUrl: null },
    ], run);
    expect(changed[0].fields.map(field => [field.field, field.held])).toEqual([['metadata.imageCredit', true]]);
    expect((await stored())[2].credit).toEqual(OLD_CREDIT);
  });

  it('keeps the credit it holds for the same file, and takes picture and credit away together', async () => {
    const run = { syncLogId: null, sourceId };
    await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: SEE, imageCredit: CREDIT, subtitle: null, articleUrl: null, websiteUrl: null }], run);

    expect(await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: SEE, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null }], run))
      .toEqual([]);
    expect((await stored())[3]).toEqual({ external_ref: '9987-061', image_url: SEE, credit: CREDIT, subtitle: null });

    await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    expect((await stored())[3]).toEqual({ external_ref: '9987-061', image_url: null, credit: null, subtitle: null });
  });

  it('gives a second part the credit another place holds for the same file', async () => {
    const run = { syncLogId: null, sourceId };
    await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: SEE, imageCredit: CREDIT, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    // Riesi resolves to an item with the same picture, and the run asked
    // Commons nothing about a file a place already holds a credit for.
    await writeComponentContents(PILES, [{ ref: '9987-002', imageUrl: SEE, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    expect((await stored())[0]).toEqual({ external_ref: '9987-002', image_url: SEE, credit: CREDIT, subtitle: null });
  });

  it('credits a picture nobody has read the credit of by its file page, until it is read (ADR-0303)', async () => {
    const run = { syncLogId: null, sourceId };
    const offer = (credit: typeof CREDIT | null) => [{ ref: '9987-002', imageUrl: RIESI, imageCredit: credit, subtitle: null, articleUrl: null, websiteUrl: null }];
    await writeComponentContents(PILES, offer(null), run);
    expect((await stored())[0].credit).toEqual(creditOnFilePage(RIESI));
    const [read] = await writeComponentContents(PILES, offer(CREDIT), run);
    expect(read.fields.some((field) => field.held)).toBe(false);
    expect((await stored())[0].credit).toEqual(CREDIT);
  });

  it("writes a part's own article as its picture and subtitle are written, and asks nothing where it changes nothing (#1963)", async () => {
    const run = { syncLogId: null, sourceId };
    const article = (name: string) => `https://en.wikipedia.org/wiki/${name}`;
    // Bourg shows readers an article already.
    await pool.query(
      `UPDATE experiences SET metadata = metadata || '{"wikipediaUrl": "https://en.wikipedia.org/wiki/Bourg_old"}'::jsonb
        WHERE id = (SELECT experience_id FROM source_records WHERE whole_id = $1 AND source_id = 10 AND external_id = '9987-016')`, [PILES],
    );
    const changed = await writeComponentContents(PILES, [
      { ref: '9987-002', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: article('Riesi'), websiteUrl: null },
      { ref: '9987-016', imageUrl: BOURG_OLD, imageCredit: OLD_CREDIT, subtitle: 'pile dwelling', articleUrl: article('Bourg'), websiteUrl: null },
      { ref: '9987-061', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: 'javascript:alert(1)', websiteUrl: null },
    ], run);

    // Riesi showed none and is filled; Bourg's is what readers see, so the new
    // one waits for a curator; a value that is no web address is no article.
    expect(await articles()).toEqual([
      ['9987-002', article('Riesi')], ['9987-015', null], ['9987-016', 'https://en.wikipedia.org/wiki/Bourg_old'], ['9987-061', null],
    ]);
    const field = (entries: typeof changed, ref: string) => entries.find(entry => entry.item.ref === ref)?.fields
      .find(one => one.field === 'metadata.wikipediaUrl');
    expect(field(changed, '9987-002')).toMatchObject({ held: false, new: article('Riesi') });
    expect(field(changed, '9987-016')).toMatchObject({ held: true, old: 'https://en.wikipedia.org/wiki/Bourg_old', new: article('Bourg') });
    // The article is written beside the credit, never in its place.
    expect((await stored())[2].credit).toEqual(OLD_CREDIT);

    // The article a reader is shown offered again asks nothing.
    const same = await writeComponentContents(PILES, [
      { ref: '9987-016', imageUrl: BOURG_OLD, imageCredit: OLD_CREDIT, subtitle: 'pile dwelling', articleUrl: 'https://en.wikipedia.org/wiki/Bourg_old', websiteUrl: null },
    ], run);
    expect(field(same, '9987-016')).toBeUndefined();

    // An item that has no article any more takes it from a part nobody has passed.
    await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: article('See'), websiteUrl: null }], run);
    await writeComponentContents(PILES, [{ ref: '9987-061', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    expect((await articles())[3]).toEqual(['9987-061', null]);
  });

  it('fills the website of a part whose item a curator chose, off that item, where it shows none and none was read (#3650)', async () => {
    const [RIESI_ITEM, PORT_ITEM, BOURG_ITEM, SEE_ITEM] = ['Q93650001', 'Q93650002', 'Q93650003', 'Q93650004'];
    const url = 'https://riesi.example/';
    vi.mocked(subsetWebsites).mockResolvedValue(new Map([
      [RIESI_ITEM, [url]], [PORT_ITEM, ['https://port.example/']], [BOURG_ITEM, ['https://bourg.example/']], [SEE_ITEM, ['javascript:alert(1)']],
    ]));
    const hold = (ref: string, item: string, chosen: boolean) => pool.query(
      `UPDATE source_records SET wikidata_items = ARRAY[$3], curated_fields = CASE WHEN $4 THEN '{wikidata_items}'::varchar[] ELSE '{}' END
        WHERE whole_id = $1 AND source_id = 10 AND external_id = $2`, [PILES, ref, item, chosen],
    );
    await hold('9987-002', RIESI_ITEM, true);
    await hold('9987-015', PORT_ITEM, true);
    await hold('9987-016', BOURG_ITEM, false);
    await hold('9987-061', SEE_ITEM, true);
    // A curator wants no website on Port.
    await pool.query(`UPDATE experiences SET curated_fields = curated_fields || '{metadata.website}' WHERE name = 'Port' AND id IN (SELECT part_id FROM experience_parts WHERE whole_id = $1)`, [PILES]);

    expect(await fillChosenItemWebsites(PILES)).toEqual([
      { item: { name: 'Riesi', ref: '9987-002' }, fields: [expect.objectContaining({ field: 'metadata.website', old: null, new: url, held: false })] },
    ]);
    const filled = { '9987-002': [url, url, url], '9987-015': [null, null, null], '9987-016': [null, null, null], '9987-061': [null, null, null] };
    expect(await websites()).toEqual(filled);
    // A subset that cannot be read costs the run nothing else.
    vi.mocked(subsetWebsites).mockRejectedValueOnce(new Error('no such table'));
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE whole_id = $1 AND external_id = '9987-016'`, [PILES]);
    expect(await fillChosenItemWebsites(PILES)).toEqual([]);
    await hold('9987-016', BOURG_ITEM, false);
    // The next run finds it read, and a changed item is not written over it.
    vi.mocked(subsetWebsites).mockResolvedValue(new Map([[RIESI_ITEM, ['https://other.example/']]]));
    expect(await fillChosenItemWebsites(PILES)).toEqual([]);
    expect(await websites()).toEqual(filled);
  });

  it('keeps the picture and the website accepted of the item while the item states them as equally good, and holds the change once it does not (ADR-0341)', async () => {
    const run = { syncLogId: null, sourceId };
    const [held, first] = ['B_held', 'A_first'].map(name => `https://commons.wikimedia.org/wiki/Special:FilePath/${name}.jpg`);
    const [heldSite, firstSite] = ['https://riesi.example/en/', 'https://riesi.example/'];
    const credit = { author: 'Whoever took the held one', license: 'CC BY-SA 4.0', licenseUrl: null, detailsUrl: null };
    const gives = (imageUrl: string, websiteUrl: string, stated?: { imageUrl: string[]; website: string[] }) => ({
      ref: '9987-061', imageUrl, imageCredit: imageUrl === held ? credit : null, subtitle: null, articleUrl: null, websiteUrl, stated,
    });
    const shown = async () => ({ image: (await stored())[3].image_url, credit: (await stored())[3].credit, website: (await websites())['9987-061'] });
    await writeComponentContents(PILES, [gives(held, heldSite)], run);
    const before = await shown();
    expect(before).toEqual({ image: held, credit, website: [heldSite, heldSite, heldSite] });

    expect(await writeComponentContents(PILES, [gives(first, firstSite, { imageUrl: [first, held], website: [firstSite, heldSite] })], run)).toEqual([]);
    expect(await shown()).toEqual(before);

    const [changed] = await writeComponentContents(PILES, [gives(first, firstSite, { imageUrl: [first], website: [firstSite] })], run);
    expect(changed.fields).toEqual(expect.arrayContaining([
      expect.objectContaining({ field: 'image_url', old: held, new: first }), expect.objectContaining({ field: 'metadata.website', old: heldSite, new: firstSite }),
    ]));
  });

  it("gives a part its item's official website: an empty one filled, a shown one held, a claimed one kept (#3650)", async () => {
    const run = { syncLogId: null, sourceId };
    const site = (name: string) => `https://${name}.example/`;
    const gives = (ref: string, websiteUrl: string | null) => ({
      ref, imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl,
    });
    await pool.query(
      `UPDATE experiences SET curated_fields = curated_fields || '{metadata.website}', metadata = metadata || '{"website": "https://curator.example/"}'
        WHERE id = (SELECT experience_id FROM source_records WHERE whole_id = $1 AND source_id = 10 AND external_id = '9987-015')`, [PILES],
    );
    const website = (entries: Awaited<ReturnType<typeof writeComponentContents>>, ref: string) => entries.find(entry => entry.item.ref === ref)?.fields
      .find(one => one.field === 'metadata.website');

    // A reader sees Riesi and Bourg and no website of either: there is nothing to protect.
    const first = await writeComponentContents(PILES, [
      gives('9987-002', site('riesi')), gives('9987-015', site('port')), gives('9987-016', site('bourg')), gives('9987-061', 'javascript:alert(1)'),
    ], run);
    expect(await websites()).toEqual({
      '9987-002': [site('riesi'), site('riesi'), site('riesi')], '9987-015': [site('curator'), site('port'), null],
      '9987-016': [site('bourg'), site('bourg'), site('bourg')], '9987-061': [null, null, null],
    });
    expect(website(first, '9987-002')).toMatchObject({ old: null, new: site('riesi'), held: false });
    expect(website(first, '9987-015')).toMatchObject({ old: site('curator'), new: site('port'), curatedConflict: true });

    // Once shown, another address waits for a curator, and so does its going.
    const second = await writeComponentContents(PILES, [gives('9987-002', site('new')), gives('9987-016', null)], run);
    expect(website(second, '9987-002')).toMatchObject({ old: site('riesi'), new: site('new'), held: true });
    expect(website(second, '9987-016')).toMatchObject({ old: site('bourg'), new: null, held: true });
    expect(await websites()).toMatchObject({
      '9987-002': [site('riesi'), site('new'), site('riesi')], '9987-016': [site('bourg'), null, site('bourg')],
    });

    // An item whose website was not read leaves both as they were, and what waits goes on waiting.
    const third = await writeComponentContents(PILES, [{ ...gives('9987-002', null), websiteUrl: undefined }], run);
    expect(website(third, '9987-002')).toMatchObject({ old: site('riesi'), new: site('new'), held: true });
    expect((await websites())['9987-002']).toEqual([site('riesi'), site('new'), site('riesi')]);

    // On a part nobody has passed it is written, and goes with the item's statement.
    await writeComponentContents(PILES, [gives('9987-061', site('see'))], run);
    expect((await websites())['9987-061']).toEqual([site('see'), site('see'), site('see')]);
    await writeComponentContents(PILES, [gives('9987-061', null)], run);
    expect((await websites())['9987-061']).toEqual([null, null, null]);
  });

  it("shows the website a published record in a kind accepted of the same item, whatever the run reads (#3650)", async () => {
    const KIND_SITE = 'https://kind.example/';
    await pool.query(
      `UPDATE source_records SET source_id = (SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites')
        WHERE experience_id = $1 AND source_id = $2`, [PILES, sourceId],
    );
    const { rows: [{ part_id: riesi }] } = await pool.query<{ part_id: number }>(
      `UPDATE source_records SET wikidata_items = '{Q9987002}'
        WHERE whole_id = $1 AND source_id = 10 AND external_id = '9987-002' RETURNING experience_id AS part_id`, [PILES],
    );
    // The kind comes after the World Heritage components in the order of the sources.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                   reported_name, accepted_name, reported_website, accepted_website)
       SELECT $1, kind_id, id, 'Q9987002', 'verified', NOW(), 'Riesi', 'Riesi', $2, $2 FROM experience_sources WHERE name = 'Skyscrapers'`,
      [riesi, KIND_SITE],
    );
    const changed = await writeComponentContents(PILES, [{
      ref: '9987-002', item: 'Q9987002', imageUrl: null, imageCredit: null, subtitle: null, articleUrl: null, websiteUrl: 'https://item.example/',
    }], { syncLogId: null, sourceId });
    expect(changed).toEqual([]);
    expect((await websites())['9987-002']).toEqual([KIND_SITE, 'https://item.example/', KIND_SITE]);
  });

  it('writes nothing on a part in a kind, which shows its kind\'s value first and the item\'s where the kind gives none', async () => {
    const run = { syncLogId: null, sourceId };
    const riesi = (await pool.query<{ part_id: number }>(
      `SELECT experience_id AS part_id FROM source_records WHERE whole_id = $1 AND source_id = 10 AND external_id = '9987-002'`, [PILES],
    )).rows[0].part_id;
    // The site as the World Heritage list holds it, and Riesi as another kind brought it: a picture of its own, and no subtitle.
    await pool.query(
      `UPDATE source_records SET source_id = (SELECT id FROM experience_sources WHERE name = 'UNESCO World Heritage Sites')
        WHERE experience_id = $1 AND source_id = $2`, [PILES, sourceId],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_image_url, accepted_image_url)
       VALUES ($1, 5, 5, 'Q9987002', 'verified', NOW(), $2, $2)`, [riesi, BOURG_OLD],
    );

    const changed = await writeComponentContents(PILES, [
      { ref: '9987-002', imageUrl: RIESI, imageCredit: CREDIT, subtitle: 'pile dwelling at Riesi', articleUrl: null, websiteUrl: null },
    ], run);

    expect((await stored())[0]).toEqual({ external_ref: '9987-002', image_url: BOURG_OLD, credit: null, subtitle: 'pile dwelling at Riesi' });
    expect(changed[0].fields.map(field => field.field)).toEqual(['subtitle']);
    // The kind's picture is the one shown, so accepting the item's changes nothing.
    expect(await readings('9987-002')).toMatchObject({
      reported: ['pile dwelling at Riesi', RIESI, CREDIT, null], accepted: ['pile dwelling at Riesi', RIESI, CREDIT, null],
    });

    // The item gives no subtitle any more, nor does the kind: a reader would see none, so it waits for a curator.
    const emptied = await writeComponentContents(PILES, [
      { ref: '9987-002', imageUrl: RIESI, imageCredit: CREDIT, subtitle: null, articleUrl: null, websiteUrl: null },
    ], run);
    expect(emptied[0].fields).toMatchObject([{ field: 'subtitle', new: null, held: true }]);
    expect((await stored())[0].subtitle).toBe('pile dwelling at Riesi');
  });

  it('keeps what the item gives as the reading of its record, and a second run writes nothing (#3350)', async () => {
    const run = { syncLogId: null, sourceId };
    const article = 'https://en.wikipedia.org/wiki/Riesi';
    const riesi = [{ ref: '9987-002', imageUrl: RIESI, imageCredit: CREDIT, subtitle: 'pile dwelling at Riesi', articleUrl: article, websiteUrl: 'https://riesi.example/' }];
    await writeComponentContents(PILES, riesi, run);
    const first = await readings('9987-002');
    const given = ['pile dwelling at Riesi', RIESI, CREDIT, article];
    expect(first).toMatchObject({ reported: given, accepted: given });

    expect(await writeComponentContents(PILES, riesi, run)).toEqual([]);
    expect(await readings('9987-002')).toEqual(first);
  });

  it('accepts neither what the gate holds nor what a claim refuses, and reports both (#3350)', async () => {
    const run = { syncLogId: null, sourceId };
    // What Bourg shows is what its item gave before.
    await writeComponentContents(PILES, [
      { ref: '9987-016', imageUrl: BOURG_OLD, imageCredit: OLD_CREDIT, subtitle: 'pile dwelling', articleUrl: null, websiteUrl: null },
    ], run);
    await writeComponentContents(PILES, [
      { ref: '9987-015', imageUrl: null, imageCredit: null, subtitle: 'pile dwelling at Port', articleUrl: null, websiteUrl: null },
      { ref: '9987-016', imageUrl: BOURG_NEW, imageCredit: CREDIT, subtitle: 'pile dwelling at Bourg', articleUrl: null, websiteUrl: null },
    ], run);
    expect(await readings('9987-016')).toMatchObject({
      reported: ['pile dwelling at Bourg', BOURG_NEW, CREDIT, null], accepted: ['pile dwelling', BOURG_OLD, OLD_CREDIT, null],
    });
    expect(await readings('9987-015')).toMatchObject({ reported: ['pile dwelling at Port', null, null, null], accepted: [null, null, null, null] });
  });

  it('accepts a picture only with its credit (#3350)', async () => {
    const run = { syncLogId: null, sourceId };
    await writeComponentContents(PILES, [{ ref: '9987-016', imageUrl: BOURG_OLD, imageCredit: CREDIT, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    expect(await readings('9987-016')).toMatchObject({ reported: [null, BOURG_OLD, CREDIT, null], accepted: [null, null, null, null] });
    // Another picture by the photographer of the one shown waits, and its credit with it.
    await writeComponentContents(PILES, [{ ref: '9987-016', imageUrl: BOURG_NEW, imageCredit: OLD_CREDIT, subtitle: null, articleUrl: null, websiteUrl: null }], run);
    expect(await readings('9987-016')).toMatchObject({ reported: [null, BOURG_NEW, OLD_CREDIT, null], accepted: [null, null, null, null] });
  });

  it('writes no picture that is not a Commons file, and no credit beside it', async () => {
    await writeComponentContents(PILES, [
      { ref: '9987-061', imageUrl: 'https://whc.unesco.org/uploads/sites/gallery/site_1363.jpg', imageCredit: CREDIT, subtitle: null, articleUrl: null, websiteUrl: null },
    ], { syncLogId: null, sourceId });
    expect((await stored())[3]).toEqual({ external_ref: '9987-061', image_url: null, credit: null, subtitle: null });
  });
});
