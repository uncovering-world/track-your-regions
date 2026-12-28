import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { pool } from '../../db/index.js';
import { newComponentReport, resolveSiteComponents } from './unescoComponents.js';
import { indexWorldHeritageFacts } from './unescoWikidata.js';

/**
 * What a World Heritage run takes back from a part whose number it does not
 * believe (#1944, ADR-0298), against PostgreSQL, on the parts of three sites
 * as the development catalogue held them: the Cornwall and West Devon Mining
 * Landscape (1215), whose numbers Wikidata shifts from Trewavas on; Landscapes
 * of Dauria (1448), where two lines share 1448rev-002; and the Domus de Janas
 * of Sardinia (1730), where Roccia dell'Elefante took the item of Su
 * Crucifissu Mannu and Archaeology's record of that necropolis with it.
 */

/** The World Heritage source, whose run this is. */
const UNESCO_SOURCE_ID = 1;
const CORNWALL = 9215;
const DAURIA = 9448;
const SARDINIA = 9730;
const SITES = [CORNWALL, DAURIA, SARDINIA];
/** The other site a part of Cornwall is also in, in one test. */
const OTHER_SITE = 9216;

const commons = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const CREDIT = { author: 'Tony Atkin', license: 'CC BY-SA 2.0', licenseUrl: null, detailsUrl: null };
const WENDRON = 'Q64810745';
const CARADON = 'Q64810759';
const DAURSKY = 'Q64787575';
const CRUCIFISSU = 'Q3874164';

interface Statement { whc: string; item: string; label: string; point: string; image?: string; description?: string; article?: string; website?: string }

const index = (statements: readonly Statement[]) => ({ websites: new Map(statements.map(one => [one.item, one.website ? [one.website] : []])), ...indexWorldHeritageFacts(statements.map(one => ({
  whc: { type: 'literal', value: one.whc }, item: { type: 'uri', value: `http://www.wikidata.org/entity/${one.item}` },
  label: { type: 'literal', value: one.label }, points: { type: 'literal', value: `Point(${one.point})` },
  ...(one.image ? { image: { type: 'uri', value: one.image } } : {}),
  ...(one.description ? { description: { type: 'literal', value: one.description } } : {}),
  ...(one.article ? { article: { type: 'uri', value: one.article } } : {}),
})) as never) });

interface Listed { ref: string; name: string; lon: number; lat: number }

const CORNWALL_LINES: Listed[] = [
  { ref: '1215-003', name: 'Tregonning and Gwinear Mining Districts (A3i)', lon: -5.375, lat: 50.14 },
  { ref: '1215-004', name: 'Trewavas (A3ii)', lon: -5.3647, lat: 50.0939 },
  { ref: '1215-005', name: 'Wendron Mining District (A4)', lon: -5.2144, lat: 50.1589 },
  { ref: '1215-009', name: 'Wheal Peevor (A5ii)', lon: -5.2194, lat: 50.2522 },
  { ref: '1215-017', name: 'Caradon Mining District (A9)', lon: -4.4114, lat: 50.4972 },
];
const TREGONNING: Statement = {
  whc: '1215-003', item: 'Q64810512', label: 'Tregonning and Gwinear Mining Districts with Trewavas', point: '-5.38333 50.13333',
  image: commons('Tregonning.jpg'), description: 'part of a World Heritage site in the United Kingdom',
};
const CORNWALL_FACTS: Statement[] = [
  TREGONNING,
  {
    whc: '1215-004', item: WENDRON, label: 'Wendron Mining District', point: '-5.2 50.15', image: commons('Poldark.JPG'),
    description: 'part of a World Heritage site in the United Kingdom', article: 'https://en.wikipedia.org/wiki/Wendron_Mining_District',
    website: 'https://poldark.example/',
  },
  {
    whc: '1215-009', item: CARADON, label: 'Caradon Mining District', point: '-4.43333 50.5', image: commons('Caradon.jpg'),
    description: 'mining district in Cornwall',
  },
];

async function clear(): Promise<void> {
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE whole_id = ANY($1) AND experience_id <> whole_id)',
    [[...SITES, OTHER_SITE]],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[...SITES, OTHER_SITE]]);
}

async function site(id: number, name: string): Promise<void> {
  await pool.query('INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(8, 45), 4326))', [id, name]);
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
     SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = ${UNESCO_SOURCE_ID}`,
    [id, String(id)],
  );
}

/** One line's part and its record as a run before the rule left them: holding `from`'s item and what it says. Answers the part. */
async function part(whole: number, ordinal: number, line: Listed, from?: Statement): Promise<number> {
  const credit = from?.image ? CREDIT : null;
  const metadata = { ...(credit ? { imageCredit: credit } : {}), ...(from?.article ? { wikipediaUrl: from.article } : {}) };
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location, image_url, subtitle, metadata)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326), $4, $5, $6) RETURNING id`,
    [line.name, line.lon, line.lat, from?.image ?? null, from?.description ?? null, metadata],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curation_state, published_at,
                                 reported_name, reported_location, listing_ordinal,
                                 reported_image_url, reported_image_credit, reported_subtitle, reported_wikipedia_url, reported_website,
                                 accepted_image_url, accepted_image_credit, accepted_subtitle, accepted_wikipedia_url, accepted_website)
     VALUES ($1, $2, 10, $3, $4, 'auto', NOW(), $5, ST_SetSRID(ST_MakePoint($6, $7), 4326), $8,
             $9, $10, $11, $12, $13, $9, $10, $11, $12, $13)`,
    [rows[0].id, whole, line.ref, from ? [from.item] : null, line.name, line.lon, line.lat, ordinal,
      from?.image ?? null, credit && JSON.stringify(credit), from?.description ?? null, from?.article ?? null, from?.website ?? null],
  );
  return rows[0].id;
}

const parts: Record<string, number> = {};

/** The site's lines as parts of it, each holding what the item stating its number says. */
async function listed(whole: number, name: string, lines: readonly Listed[], facts: readonly Statement[]): Promise<void> {
  await site(whole, name);
  for (const [i, line] of lines.entries()) {
    parts[line.name] = await part(whole, i + 1, line, facts.find(one => one.whc === line.ref));
  }
}

/** What a part shows and its record in the site holds. */
async function shown(name: string, whole = CORNWALL) {
  const { rows } = await pool.query(
    `SELECT rec.wikidata_items AS items, e.image_url AS image, e.metadata -> 'imageCredit' AS credit, e.subtitle,
            e.metadata ->> 'wikipediaUrl' AS article, e.metadata ->> 'website' AS website,
            num_nonnulls(rec.reported_image_url, rec.reported_image_credit, rec.reported_subtitle, rec.reported_wikipedia_url, rec.reported_website,
                         rec.accepted_image_url, rec.accepted_image_credit, rec.accepted_subtitle, rec.accepted_wikipedia_url, rec.accepted_website) AS readings
       FROM source_records rec JOIN experiences e ON e.id = rec.experience_id
      WHERE rec.experience_id = $1 AND rec.whole_id = $2`,
    [parts[name], whole],
  );
  return rows[0];
}

const NOTHING = { items: null, image: null, credit: null, subtitle: null, article: null, website: null, readings: 0 };

/** The site's component step, as the run calls it, with the source gated or not. */
async function run(whole: number, number: string, lines: readonly Listed[], facts: readonly Statement[], gated = false) {
  const report = newComponentReport();
  const before = await pool.query<{ requires_curation: boolean }>('SELECT requires_curation FROM experience_sources WHERE id = $1', [UNESCO_SOURCE_ID]);
  await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [UNESCO_SOURCE_ID, gated]);
  try {
    const recorded = await resolveSiteComponents(
      index(facts), { id_no: number, name_en: 'A site' },
      { locations: lines.map(({ ref, ...line }) => ({ ...line, externalRef: ref })) },
      whole, report, { syncLogId: null, sourceId: UNESCO_SOURCE_ID }, new Map([[TREGONNING.image!, CREDIT]]),
    );
    expect(report.failedSites).toBe(0);
    return { ...recorded, report };
  } finally {
    await pool.query('UPDATE experience_sources SET requires_curation = $2 WHERE id = $1', [UNESCO_SOURCE_ID, before.rows[0].requires_curation]);
  }
}
const runCornwall = (facts = CORNWALL_FACTS, gated = false) => run(CORNWALL, '1215', CORNWALL_LINES, facts, gated);

/** When each row of the site and its parts was last written: a run that writes nothing leaves every one. */
const versions = async (whole = CORNWALL) => (await pool.query(
  `SELECT 'record' AS row, id, xmin::text FROM source_records WHERE whole_id = $1
   UNION ALL SELECT 'part', e.id, e.xmin::text FROM experiences e JOIN source_records r ON r.experience_id = e.id WHERE r.whole_id = $1
   ORDER BY 1, 2`, [whole],
)).rows;

beforeEach(async () => {
  await clear();
  await listed(CORNWALL, 'Cornwall and West Devon Mining Landscape', CORNWALL_LINES, CORNWALL_FACTS);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('what a part held by a number that is not believed', () => {
  it('loses the item, its picture with the credit, its subtitle, its article, its website and the record\'s readings of it', async () => {
    const { changed, released, report } = await runCornwall();

    expect(await shown('Trewavas (A3ii)')).toEqual(NOTHING);
    expect(await shown('Wheal Peevor (A5ii)')).toEqual(NOTHING);
    // The district whose own line the item names is still the finder's to find.
    expect(await shown('Wendron Mining District (A4)')).toEqual(NOTHING);
    expect(await shown('Tregonning and Gwinear Mining Districts (A3i)')).toMatchObject({
      items: ['Q64810512'], image: TREGONNING.image, credit: CREDIT, readings: 6,
    });
    expect(released.sort()).toEqual([parts['Trewavas (A3ii)'], parts['Wheal Peevor (A5ii)']].sort());
    expect(changed.map(entry => [entry.item.ref, entry.fields.map(field => [field.field, field.new])])).toEqual([
      ['1215-004', [['image_url', null], ['metadata.imageCredit', null], ['subtitle', null], ['metadata.wikipediaUrl', null], ['metadata.website', null]]],
      ['1215-009', [['image_url', null], ['metadata.imageCredit', null], ['subtitle', null]]],
    ]);
    expect(report).toMatchObject({ resolved: 1, total: 5 });
    expect(report.notBelieved).toEqual([
      { site: '1215', ref: '1215-004', name: 'Trewavas (A3ii)', item: WENDRON, label: 'Wendron Mining District' },
      { site: '1215', ref: '1215-009', name: 'Wheal Peevor (A5ii)', item: CARADON, label: 'Caradon Mining District' },
    ]);
  });

  it('is taken back once: the next run writes nothing and still names the numbers', async () => {
    await runCornwall();
    const before = await versions();
    const { changed, released, report } = await runCornwall();

    expect(await versions()).toEqual(before);
    expect({ changed, released }).toEqual({ changed: [], released: [] });
    expect(report.notBelieved).toHaveLength(2);
  });

  it('comes back by itself with the right item once Wikidata corrects the number', async () => {
    await runCornwall();
    const own: Statement = {
      whc: '1215-009', item: 'Q111', label: 'Wheal Peevor', point: '-5.2194 50.2522', description: 'mine in Redruth',
    };
    await runCornwall([TREGONNING, own]);
    expect(await shown('Wheal Peevor (A5ii)')).toMatchObject({ items: ['Q111'], subtitle: 'mine in Redruth' });
  });

  it('stays whole on a record whose item is claimed, and a field a curator claimed stays on the part', async () => {
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE experience_id = $1`, [parts['Trewavas (A3ii)']]);
    await pool.query(`UPDATE experiences SET curated_fields = '{image_url}' WHERE id = $1`, [parts['Wheal Peevor (A5ii)']]);
    const claimed = await shown('Trewavas (A3ii)');

    const { released } = await runCornwall();

    expect(await shown('Trewavas (A3ii)')).toEqual(claimed);
    expect(await shown('Wheal Peevor (A5ii)')).toEqual({
      ...NOTHING, image: commons('Caradon.jpg'), credit: CREDIT,
    });
    expect(released).toEqual([parts['Wheal Peevor (A5ii)']]);
  });

  it('is left alone where the record holds another item than the one stating the number', async () => {
    await pool.query(`UPDATE source_records SET wikidata_items = '{Q222}' WHERE experience_id = $1`, [parts['Trewavas (A3ii)']]);
    const before = await shown('Trewavas (A3ii)');
    await runCornwall();
    expect(await shown('Trewavas (A3ii)')).toEqual(before);
  });

  it('keeps showing what another site of the part holds an item for', async () => {
    await site(OTHER_SITE, 'Another site');
    await pool.query(
      `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curation_state, published_at)
       VALUES ($1, $2, 10, '9216-001', $3, 'auto', NOW())`, [parts['Trewavas (A3ii)'], OTHER_SITE, [WENDRON]],
    );
    await runCornwall();
    expect(await shown('Trewavas (A3ii)')).toMatchObject({ items: null, image: commons('Poldark.JPG'), readings: 0 });
  });

  it('waits whole for a curator where the source holds its changes', async () => {
    const before = await shown('Trewavas (A3ii)');
    const { changed, released } = await runCornwall(CORNWALL_FACTS, true);

    expect(await shown('Trewavas (A3ii)')).toEqual(before);
    expect(released).toEqual([]);
    expect(changed.flatMap(entry => entry.fields).every(field => field.held)).toBe(true);
    expect(changed.map(entry => entry.item.ref)).toEqual(['1215-004', '1215-009']);
  });

  it('is told by the line where the list gives one reference to two: Mongol Daguur lets go, Daursky keeps', async () => {
    const DAURSKY_NAME = 'Daursky SNBR and Valley of Dzeren Nature Refuge';
    const lines: Listed[] = [
      { ref: '1448rev-002', name: 'Mongol Daguur SPNA', lon: 115.0675, lat: 49.8294 },
      { ref: '1448rev-003', name: 'Chuh-Nuur Lake cluster', lon: 114.6411, lat: 49.5464 },
      { ref: '1448rev-002', name: DAURSKY_NAME, lon: 116, lat: 50.1972 },
    ];
    const facts: Statement[] = [
      { whc: '1448rev-002', item: DAURSKY, label: DAURSKY_NAME, point: '116.0 50.19722', description: 'part of a World Heritage site in Russia' },
      { whc: '1448rev-003', item: 'Q64787655', label: 'Mongol Daguur SPNA', point: '115.0675 49.82944' },
    ];
    await listed(DAURIA, 'Landscapes of Dauria', lines, facts);
    await run(DAURIA, '1448', lines, facts);

    expect(await shown('Mongol Daguur SPNA', DAURIA)).toEqual(NOTHING);
    expect(await shown('Chuh-Nuur Lake cluster', DAURIA)).toEqual(NOTHING);
    expect(await shown(DAURSKY_NAME, DAURIA)).toMatchObject({ items: [DAURSKY], subtitle: 'part of a World Heritage site in Russia' });
    const before = await versions(DAURIA);
    await run(DAURIA, '1448', lines, facts);
    expect(await versions(DAURIA)).toEqual(before);
  });

  it('keeps what a kind brought to the part, and the kind\'s record: Roccia dell\'Elefante under Archaeology', async () => {
    const lines: Listed[] = [
      { ref: '1730-005', name: 'Necropolis of Su Crucifissu Mannu', lon: 8.443058, lat: 40.810761 },
      { ref: '1730-007', name: 'Domus de janas of Roccia dell’Elefante', lon: 8.746267, lat: 40.889719 },
    ];
    const facts: Statement[] = [{
      whc: '1730-007', item: CRUCIFISSU, label: 'Necropolis of Su Crucifissu Mannu', point: '8.44417778 40.81029722',
      image: commons('Mannu.jpg'), description: 'building in Porto Torres, Italy',
      article: 'https://en.wikipedia.org/wiki/Necropolis_of_Su_Crucifissu_Mannu',
    }];
    await listed(SARDINIA, 'Domus de Janas of Sardinia', lines, facts);
    // Archaeology reads the picture and the article, and another subtitle than the part's record in the site.
    const elefante = parts['Domus de janas of Roccia dell’Elefante'];
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                   reported_image_url, reported_image_credit, reported_wikipedia_url,
                                   accepted_image_url, accepted_image_credit, accepted_wikipedia_url)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3, $4, $5, $3, $4, $5 FROM experience_sources s WHERE s.name = 'Archaeology'`,
      [elefante, CRUCIFISSU, facts[0].image, JSON.stringify(CREDIT), facts[0].article],
    );

    const { released } = await run(SARDINIA, '1730', lines, facts);

    expect(await shown('Domus de janas of Roccia dell’Elefante', SARDINIA)).toEqual({
      items: null, image: facts[0].image, credit: CREDIT, subtitle: null, article: facts[0].article, website: null, readings: 0,
    });
    expect(released).toEqual([elefante]);
    const kind = await pool.query(
      `SELECT external_id, accepted_image_url FROM source_records WHERE experience_id = $1 AND kind_id IS NOT NULL`, [elefante],
    );
    expect(kind.rows).toEqual([{ external_id: CRUCIFISSU, accepted_image_url: facts[0].image }]);
  });
});
