import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../services/jev/jevClient.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/jev/jevClient.js')>()),
  jevConfigured: vi.fn(() => true),
  askJevChoices: vi.fn(),
}));
vi.mock('../../services/dumps/wikidata/subsetTables.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/dumps/wikidata/subsetTables.js')>()),
  heldSubset: vi.fn(async () => ({ dumpDate: '2026-12-14' })),
}));
vi.mock('../../services/sync/componentItemQueries.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/sync/componentItemQueries.js')>()), labelsOf: vi.fn(),
}));
import { pool } from '../../db/index.js';
import { askJevChoices, jevConfigured } from '../../services/jev/jevClient.js';
import { writeComponentContents } from '../../services/sync/componentContentWriter.js';
import { labelsOf } from '../../services/sync/componentItemQueries.js';
import { writeLineItems } from '../../services/sync/componentLineWriter.js';
import { newComponentReport, resolveSiteComponents } from '../../services/sync/unescoComponents.js';
import { indexWorldHeritageFacts } from '../../services/sync/unescoWikidata.js';
import { joinPlacesClaimingOneItem } from './equalItemMerges.js';
import { settleHeldItems } from './heldItemStep.js';
import { separateMembership, undoSeparation } from './membershipSeparation.js';
import { undoPlaceSeparation } from './membershipSeparationController.js';
import { mergePlaces, undoMerge } from './placeMerge.js';
import { openProposalSql } from './reviewQueuePredicates.js';
import { takeBackCatalogueRefusalUnderLock, takeBackRecordItemUnderLock } from './pointItemTakeBackController.js';

/**
 * The items the parts of World Heritage sites hold by their own number, read
 * and the ones of other places taken off (#1944, ADR-0301), against
 * PostgreSQL. The parts are the development catalogue's: Trelleborg in
 * Denmark, which held the ring fort of Trelleborg in Sweden, 119 km away, and
 * Archaeology's record of it; St. Wiperti in Quedlinburg, which held the
 * church of St. Servatius 460 m off; Fort Werk IV of the Dutch Water Defence
 * Lines, whose item states no coordinate; and Mycenae, whose item is the town
 * of Mycenae itself, some way from the point the list gives. Jev's answers are the test's.
 */

const VIKING = 9660;
const QUEDLINBURG = 9535;
const WATER = 9759;
const MYCENAE = 9941;
/** A place of the Swedish fort older than the Danish part: its id is the lower. */
const OLDER = 9600;
const SITES = [VIKING, QUEDLINBURG, WATER, MYCENAE];
const CURATOR = '00000000-0000-4000-8000-000000009660';

const SWEDISH = 'Q99660004';
const AGGERSBORG = 'Q99660001';
const SERVATIUS = 'Q99535002';
const WERK = 'Q99759007';
const CITY = 'Q99941001';
/** Rusovce mansion (Q2241828), a curator's no for the vicus of Gerulata. */
const MANSION = 'Q99660074';
const ITEMS = [SWEDISH, AGGERSBORG, SERVATIUS, WERK, CITY, MANSION];

const commons = (file: string) => `http://commons.wikimedia.org/wiki/Special:FilePath/${file}`;
const CREDIT = { author: 'Väsk', license: 'CC BY-SA 3.0', licenseUrl: null, detailsUrl: null };
const ARTICLE = 'https://sv.wikipedia.org/wiki/Trelleborgen';

interface Line { site: number; ref: string; name: string; lon: number; lat: number; item: string | null; label?: string; at?: [lon: number, lat: number] }
const LINES: Line[] = [
  { site: VIKING, ref: '9660-001', name: 'Aggersborg', lon: 9.255, lat: 56.9956, item: AGGERSBORG, label: 'Aggersborg', at: [9.2553, 56.9954] },
  { site: VIKING, ref: '9660-002', name: 'Fyrkat', lon: 9.7703, lat: 56.6233, item: null },
  { site: VIKING, ref: '9660-004', name: 'Trelleborg', lon: 11.2653, lat: 55.3942, item: SWEDISH, label: 'Trelleborg', at: [13.1475, 55.3764] },
  { site: VIKING, ref: '9660-005', name: 'Borgring', lon: 12.1217, lat: 55.4697, item: null },
  { site: QUEDLINBURG, ref: '9535-001', name: 'Quedlinburg', lon: 11.1372, lat: 51.7864, item: null },
  { site: QUEDLINBURG, ref: '9535-002', name: 'St. Wiperti', lon: 11.13139, lat: 51.78278, item: SERVATIUS, label: 'St. Servatius', at: [11.1369, 51.7858] },
  { site: WATER, ref: '9759bis-007', name: 'Fort Werk IV', lon: 5.1678, lat: 52.2786, item: WERK, label: 'Werk IV' },
  { site: MYCENAE, ref: '9941-001', name: 'Archaeological Site of Mycenae', lon: 22.75, lat: 37.73333, item: CITY, label: 'Mycenae', at: [22.7561, 37.7308] },
];
const NAMES: Record<number, string> = {
  [VIKING]: 'Viking-Age Ring Fortresses', [QUEDLINBURG]: 'Collegiate Church, Castle and Old Town of Quedlinburg',
  [WATER]: 'Dutch Water Defence Lines', [MYCENAE]: 'Archaeological Sites of Mycenae and Tiryns',
};

let curatorId = 0;
const parts: Record<string, number> = {};
const records: Record<string, number> = {};

async function clear(): Promise<void> {
  const places = (await pool.query<{ id: number }>(
    `SELECT DISTINCT experience_id AS id FROM source_records WHERE whole_id = ANY($1) OR external_id = ANY($2)
     UNION SELECT unnest($1::int[])`, [[...SITES, OLDER], ITEMS],
  )).rows.map(row => row.id);
  // A place folded into one of them holds no record of its own.
  places.push(...(await pool.query<{ id: number }>('SELECT id FROM experiences WHERE merged_into_id = ANY($1)', [places])).rows.map(row => row.id));
  await pool.query('DELETE FROM experience_separations WHERE original_id = ANY($1) OR separated_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_merges WHERE survivor_id = ANY($1) OR folded_id = ANY($1)', [places]);
  await pool.query('UPDATE experiences SET merged_into_id = NULL WHERE merged_into_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experience_curation_log WHERE experience_id = ANY($1)', [places]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [places]);
  await pool.query('DELETE FROM workbench.wikidata_claims WHERE subject = ANY($1::text[])', [ITEMS]);
  await pool.query('DELETE FROM workbench.wikidata_labels WHERE id = ANY($1::text[])', [ITEMS]);
  await pool.query("DELETE FROM experience_sync_logs WHERE component_items ->> 'fixture' = 'held-items'");
  await pool.query('DELETE FROM users WHERE uuid = $1', [CURATOR]);
}

async function statement(item: string, property: string, value: unknown): Promise<void> {
  await pool.query(
    'INSERT INTO workbench.wikidata_claims (subject, property, statement_id, rank, value) VALUES ($1, $2, $3, 0, $4)',
    [item, property, `${item}-${property}`, JSON.stringify(value)],
  );
}

/** The part of one line as a run left it: holding the item that states its number, and what the item says. */
async function line(one: Line, ordinal: number): Promise<void> {
  const image = one.item ? commons(`${one.item}.jpg`) : null;
  const subtitle = one.item ? `what ${one.item} is` : null;
  const credit = one.item ? CREDIT : null;
  parts[one.name] = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location, image_url, subtitle, metadata)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326), $4, $5, $6) RETURNING id`,
    [one.name, one.lon, one.lat, image, subtitle, credit ? { imageCredit: credit } : {}],
  )).rows[0].id;
  records[one.name] = (await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items, curation_state, published_at,
                                 reported_name, reported_location, listing_ordinal,
                                 reported_image_url, reported_image_credit, reported_subtitle,
                                 accepted_image_url, accepted_image_credit, accepted_subtitle)
     VALUES ($1, $2, 10, $3, $4, 'auto', NOW(), $5, ST_SetSRID(ST_MakePoint($6, $7), 4326), $8, $9, $10, $11, $9, $10, $11) RETURNING id`,
    [parts[one.name], one.site, one.ref, one.item && [one.item], one.name, one.lon, one.lat, ordinal, image, credit && JSON.stringify(credit), subtitle],
  )).rows[0].id;
  if (!one.item) return;
  await pool.query("INSERT INTO workbench.wikidata_labels (id, language, label) VALUES ($1, 'en', $2)", [one.item, one.label]);
  await statement(one.item, 'P757', one.ref);
  if (one.at) await statement(one.item, 'P625', { latitude: one.at[1], longitude: one.at[0], globe: 'http://www.wikidata.org/entity/Q2' });
}

/** Archaeology's record of the item, on the part it joined by it, with what it wrote on the part. */
async function archaeology(name: string, item: string, kind = 'Archaeology'): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, reported_name, reported_location,
                                 reported_image_url, reported_image_credit, reported_subtitle, reported_wikipedia_url,
                                 accepted_image_url, accepted_image_credit, accepted_subtitle, accepted_wikipedia_url)
     SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), 'Trelleborg', ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326),
            $3, $4, 'viking age ring fort in Trelleborg, Sweden', $5, $3, $4, 'viking age ring fort in Trelleborg, Sweden', $5
       FROM experience_sources s WHERE s.name = $6 RETURNING id`,
    [parts[name], item, commons(`${item}.jpg`), JSON.stringify(CREDIT), ARTICLE, kind],
  );
  await pool.query(
    `UPDATE experiences SET subtitle = 'viking age ring fort in Trelleborg, Sweden', metadata = metadata || $2::jsonb WHERE id = $1`,
    [parts[name], { wikipediaUrl: ARTICLE }],
  );
  return rows[0].id;
}

/** The Swedish fort as Archaeology's place of its own, which the first run after ADR-0301 made of it. */
async function fortOfItsOwn(): Promise<void> {
  const record = await archaeology('Trelleborg', SWEDISH);
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location) VALUES ('Trelleborg', ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326)) RETURNING id`,
  );
  await pool.query('UPDATE source_records SET experience_id = $2 WHERE id = $1', [record, rows[0].id]);
}

/** An alias of each item, which only the second question tells. */
const ALIAS = 'Trelleborgen in Skåne';
/** Jev answers *other* for the items named, as sure as said, and *same*, sure, for the rest; told every name, by `again`. */
function answering(first: Record<string, number>, again = first): void {
  vi.mocked(askJevChoices).mockImplementation(async (_state, questions) => ({
    model: 'jev-1.16.0', inputTokens: 100,
    answers: Object.fromEntries(Object.entries(questions).map(([key, question]) => {
      const item = ITEMS.find(one => key.includes(one))!;
      const others = JSON.stringify(question).includes(ALIAS) ? again : first;
      return [key, { choice: item in others ? 'other' : 'same', confidence: others[item] ?? 1, probabilities: {} }];
    })),
  }));
}
const SURE = { [SWEDISH]: 0.99, [SERVATIUS]: 0.99, [WERK]: 1 };

const settle = (more: { siteId?: number; logId?: number; asksJev?: boolean; isCancelled?: () => boolean } = {}) =>
  settleHeldItems({ asksJev: true, isCancelled: () => false, ...more });

const itemsOf = async (name: string) => (await pool.query<{ items: string[] | null }>(
  'SELECT wikidata_items AS items FROM source_records WHERE id = $1', [records[name]],
)).rows[0].items;
const proposal = async (name: string) => (await pool.query(
  `SELECT wikidata_item AS item, basis, distance_m AS metres, answer, answered_by AS by, answered_by_catalogue AS catalogue
     FROM experience_component_item_proposals WHERE record_id = $1`, [records[name]],
)).rows;
const shown = async (id: number) => (await pool.query(
  `SELECT image_url AS image, subtitle, metadata -> 'imageCredit' AS credit, metadata ->> 'wikipediaUrl' AS article
     FROM experiences WHERE id = $1`, [id],
)).rows[0];
/** A part that shows nothing of its own: its card is drawn through its site. */
const NOTHING = { image: null, subtitle: null, credit: null, article: null };
const placeOf = async (record: number) => (await pool.query<{ id: number }>(
  'SELECT experience_id AS id FROM source_records WHERE id = $1', [record],
)).rows[0].id;
/** The state of every row the step may write: a step that writes nothing leaves each version. */
const versions = async () => (await pool.query(
  `SELECT 'record' AS row, id, xmin::text FROM source_records WHERE whole_id = ANY($1) OR external_id = ANY($2)
   UNION ALL SELECT 'part', e.id, e.xmin::text FROM experiences e JOIN source_records r ON r.experience_id = e.id WHERE r.whole_id = ANY($1)
   UNION ALL SELECT 'proposal', p.id, p.xmin::text FROM experience_component_item_proposals p JOIN source_records r ON r.id = p.record_id WHERE r.whole_id = ANY($1)
   ORDER BY 1, 2`, [SITES, ITEMS],
)).rows;

/** The World Heritage run's own step for the ring fortresses, over what Wikidata states. */
async function runViking(more: readonly Line[] = []) {
  const lines = [...LINES.filter(one => one.site === VIKING), ...more];
  const facts = indexWorldHeritageFacts(lines.flatMap(one => (one.item ? [{
    whc: { type: 'literal', value: one.ref }, item: { type: 'uri', value: `http://www.wikidata.org/entity/${one.item}` },
    label: { type: 'literal', value: one.label! }, points: { type: 'literal', value: `Point(${one.at!.join(' ')})` },
    image: { type: 'uri', value: commons(`${one.item}.jpg`) }, description: { type: 'literal', value: `what ${one.item} is` },
  }] : [])) as never);
  const report = newComponentReport();
  await resolveSiteComponents(
    facts, { id_no: String(VIKING), name_en: NAMES[VIKING] },
    { locations: lines.map(({ ref, name, lon, lat }) => ({ name, lon, lat, externalRef: ref })) },
    VIKING, report, { syncLogId: null, sourceId: 1 }, new Map(),
  );
  expect(report.failedSites).toBe(0);
  return report;
}

/** The catalogue's refusal of the item for the part, as a step before this one left it. */
const refusedBefore = async (name: string, item: string) => pool.query(
  `INSERT INTO experience_component_item_proposals
          (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_at, answered_by_catalogue)
   VALUES ($1, $2::text, $2::text, 460, 0.3, 'own_number', 'refused', NOW(), true)`, [records[name], item],
);
/** A curator's word that the item is the part. */
const saidItIs = async (name: string, item: string) => pool.query(
  `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict, curator_id) VALUES ($1, 'wikidata', $2, 'identifies', $3)`,
  [parts[name], item, curatorId],
);

async function setUp(): Promise<void> {
  await clear();
  vi.mocked(jevConfigured).mockReturnValue(true);
  vi.mocked(askJevChoices).mockReset();
  answering(SURE);
  vi.mocked(labelsOf).mockReset().mockImplementation(async items => new Map(items.map(item => [item, { all: [], everyName: [ALIAS], english: null }])));
  curatorId = (await pool.query<{ id: number }>(
    "INSERT INTO users (uuid, display_name, role) VALUES ($1, 'A curator', 'curator') RETURNING id", [CURATOR],
  )).rows[0].id;
  for (const site of SITES) {
    await pool.query(
      `INSERT INTO experiences (id, name, description, location) VALUES ($1, $2, 'What the list says of it.', ST_SetSRID(ST_MakePoint(10, 50), 4326))`,
      [site, NAMES[site]],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at)
       SELECT $1, s.kind_id, s.id, $2, 'verified', NOW() FROM experience_sources s WHERE s.id = 1`,
      [site, String(site)],
    );
    for (const [i, one] of LINES.filter(each => each.site === site).entries()) await line(one, i + 1);
  }
}
beforeEach(setUp);

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('an item a part holds by its number and is another place', () => {
  it('is refused by the catalogue and taken off with what it gave: 460 m away, 119 km away, and with no coordinate', async () => {
    const settled = await settle();

    // The three to be refused are asked about twice, and are four items read all the same.
    expect(vi.mocked(askJevChoices).mock.calls.flatMap(([, questions]) => Object.keys(questions))).toHaveLength(7);
    expect(settled).toMatchObject({ read: 4, left: 0, kept: 0, refused: 3, separated: 0 });
    expect(settled.released.sort()).toEqual([parts.Trelleborg, parts['St. Wiperti'], parts['Fort Werk IV']].sort());
    for (const name of ['Trelleborg', 'St. Wiperti', 'Fort Werk IV']) {
      expect(await itemsOf(name)).toBeNull();
      expect(await shown(parts[name])).toEqual(NOTHING);
    }
    const refused = { basis: 'own_number', answer: 'refused', by: null, catalogue: true };
    expect(await proposal('Trelleborg')).toEqual([{ item: SWEDISH, metres: expect.any(Number), ...refused }]);
    expect((await proposal('St. Wiperti'))[0].metres).toBeGreaterThan(400);
    expect((await proposal('St. Wiperti'))[0].metres).toBeLessThan(550);
    expect(await proposal('Fort Werk IV')).toEqual([{ item: WERK, metres: -1, ...refused }]);
    const log = (await pool.query(
      `SELECT curator_id, details FROM experience_curation_log WHERE experience_id = $1 AND action = 'component_items_answered'`, [VIKING],
    )).rows;
    expect(log).toEqual([{
      curator_id: null,
      details: {
        accepted: [], catalogue: 'reading',
        refused: [{ recordId: records.Trelleborg, point: 'Trelleborg', item: SWEDISH, label: 'Trelleborg', confidence: 0.99 }],
      },
    }]);
  });

  it('is asked about only where it stands apart, and kept where Jev reads the part itself: Mycenae', async () => {
    await settle();

    const asked = vi.mocked(askJevChoices).mock.calls.flatMap(([, questions]) => Object.keys(questions));
    expect(asked.some(key => key.includes(CITY))).toBe(true);
    // Aggersborg's item stands at the fortress.
    expect(asked.some(key => key.includes(AGGERSBORG))).toBe(false);
    expect(await itemsOf('Archaeological Site of Mycenae')).toEqual([CITY]);
    expect(await proposal('Archaeological Site of Mycenae')).toEqual([]);
  });

  it('stays where Jev is less sure than the line, or is another model than the one measured', async () => {
    answering({ [SWEDISH]: 0.89 });
    expect(await settle({ siteId: VIKING })).toMatchObject({ read: 1, refused: 0, released: [] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    await pool.query("UPDATE experience_component_item_suggestions SET confidence = 0.99, model = 'jev-9' WHERE record_id = $1", [records.Trelleborg]);
    expect(await settle({ siteId: VIKING })).toMatchObject({ read: 0, kept: 1, refused: 0 });
  });

  it('stays where Jev, told every name of it, is no longer sure: its alias is the name of the part (ADR-0305)', async () => {
    answering(SURE, { [SERVATIUS]: 0.89, [WERK]: 0.97 });
    expect(await settle()).toMatchObject({ read: 4, refused: 1, released: [parts['Fort Werk IV']] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    expect(await itemsOf('St. Wiperti')).toEqual([SERVATIUS]);
    expect(await proposal('Trelleborg')).toEqual([]);
    // The history says how sure it was the second time.
    const { rows } = await pool.query(`SELECT details -> 'refused' -> 0 -> 'confidence' AS sure FROM experience_curation_log
                                        WHERE experience_id = $1 AND action = 'component_items_answered'`, [WATER]);
    expect(rows).toEqual([{ sure: 0.97 }]);

    vi.mocked(labelsOf).mockClear();
    expect(await settle()).toMatchObject({ read: 0, refused: 0 });
    expect(labelsOf).not.toHaveBeenCalled();
  });

  it('is asked about the second time only where it would be refused, and anew once the first question changed', async () => {
    answering(SURE, {});
    await settle({ siteId: VIKING });
    expect(vi.mocked(labelsOf).mock.calls.map(([items]) => items)).toEqual([[SWEDISH]]);
    await pool.query("UPDATE source_records SET reported_name = 'Fyrkat, Hobro' WHERE id = $1", [records.Fyrkat]);
    answering(SURE);
    expect(await settle({ siteId: VIKING })).toMatchObject({ read: 1, refused: 1 });
    expect(vi.mocked(labelsOf)).toHaveBeenCalledTimes(2);
  });

  it('is refused by no pass that could not read its names, and by the next that can', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(labelsOf).mockRejectedValueOnce(new Error('Wikidata did not answer'));
    expect(await settle()).toMatchObject({ read: 4, left: 3, refused: 0, released: [] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    // The Swedish fort's own place claims the item too: the two are not joined on the one reading.
    await fortOfItsOwn();
    expect((await joinPlacesClaimingOneItem([SWEDISH])).merged).toEqual([]);
    expect(await settle()).toMatchObject({ read: 3, left: 0, refused: 3 });
    vi.mocked(console.error).mockRestore();
  });

  it.each([
    ['another model', "model = 'jev-9'"], ['another question', `asked = jsonb_set(asked, '{heldQuestion}', '99')`],
  ])('joins its place all the same where the sure answer is of %s, which refuses nothing', async (_what, change) => {
    answering({ [SWEDISH]: 0.89 });
    await settle({ siteId: VIKING });
    await pool.query(`UPDATE experience_component_item_suggestions SET confidence = 0.99, ${change} WHERE record_id = $1`, [records.Trelleborg]);
    await fortOfItsOwn();
    expect((await joinPlacesClaimingOneItem([SWEDISH])).merged).toHaveLength(1);
  });

  it('is asked about by the names the copy holds where Wikidata has none now, and joins its place once the second answer spares it', async () => {
    answering(SURE, {});
    vi.mocked(labelsOf).mockResolvedValue(new Map([[SWEDISH, { all: [], everyName: [ALIAS], english: null }]]));
    // Jev is told no alias of the two others, so its second answer about them is the first again.
    expect(await settle()).toMatchObject({ refused: 2 });
    await fortOfItsOwn();
    expect((await joinPlacesClaimingOneItem([SWEDISH])).merged).toHaveLength(1);
  });

  it("is left alone where a curator chose it, said it is the part, or took the catalogue's refusal back", async () => {
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE id = $1`, [records.Trelleborg]);
    await pool.query(
      `INSERT INTO place_identifier_verdicts (experience_id, scheme, value, verdict) VALUES ($1, 'wikidata', $2, 'identifies')`,
      [parts['St. Wiperti'], SERVATIUS],
    );
    await pool.query(
      `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, taken_back_at)
       VALUES ($1, $2, 'Werk IV', -1, 0.5, 'own_number', NOW())`, [records['Fort Werk IV'], WERK],
    );

    expect(await settle()).toMatchObject({ read: 1, refused: 0, separated: 0, released: [], places: [] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    expect(await itemsOf('St. Wiperti')).toEqual([SERVATIUS]);
    expect(await itemsOf('Fort Werk IV')).toEqual([WERK]);
  });

  it('is asked about once: an unchanged part costs nothing again, and one whose facts changed is asked anew', async () => {
    answering({});
    await settle();
    vi.mocked(askJevChoices).mockClear();
    expect(await settle()).toMatchObject({ read: 0, kept: 4 });
    expect(askJevChoices).not.toHaveBeenCalled();

    // A neighbour in the list renamed: the question the part is asked is another one.
    await pool.query("UPDATE source_records SET reported_name = 'Fyrkat, Hobro' WHERE id = $1", [records.Fyrkat]);
    expect(await settle()).toMatchObject({ read: 1, kept: 3 });
  });

  it('is a question on no card, until a curator takes the refusal of it back', async () => {
    const open = async () => (await pool.query(
      `SELECT p.id FROM experience_component_item_proposals p JOIN source_records rec ON rec.id = p.record_id
         JOIN experiences pl ON pl.id = rec.experience_id WHERE rec.whole_id = $1 AND ${openProposalSql('p', 'rec', 'pl')}`, [VIKING],
    )).rows.length;
    // A refusal the step had not come to: its row is there, and unanswered.
    await pool.query(
      `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, basis)
       VALUES ($1, $2, 'Rusovce mansion', 119000, 0, 'own_number')`, [records.Fyrkat, MANSION],
    );
    expect(await open()).toBe(0);
    await pool.query('UPDATE experience_component_item_proposals SET taken_back_at = NOW() WHERE record_id = $1', [records.Fyrkat]);
    expect(await open()).toBe(1);
  });

  it('is not asked about with Jev turned off, while what was refused before is still finished', async () => {
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_at, answered_by_catalogue)
       VALUES ($1, $2, 'St. Servatius', 460, 0.3, 'own_number', 'refused', NOW(), true)`, [records['St. Wiperti'], SERVATIUS],
    );
    expect(await settle({ asksJev: false })).toMatchObject({ read: 0, refused: 0, released: [parts['St. Wiperti']] });
    expect(askJevChoices).not.toHaveBeenCalled();
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
  });
});

describe('the run after a refusal', () => {
  it('does not give the item by its number again, names the number, and changes nothing the second time', async () => {
    await settle({ siteId: VIKING });
    const before = await versions();

    const report = await runViking();
    expect(await itemsOf('Trelleborg')).toBeNull();
    expect(await itemsOf('Aggersborg')).toEqual([AGGERSBORG]);
    expect(report.notBelieved).toEqual([
      { site: String(VIKING), ref: '9660-004', name: 'Trelleborg', item: SWEDISH, label: 'Trelleborg', refused: true },
    ]);
    expect(await settle({ siteId: VIKING })).toEqual({ read: 0, left: 0, kept: 0, refused: 0, separated: 0, released: [], places: [] });
    expect(await versions()).toEqual(before);
  });

  it("does not give a component the item a curator refused for it: Rusovce mansion and the vicus of Gerulata (#3428)", async () => {
    const VICUS = 'Rusovce – Gerulata, vicus';
    const vicus: Line = {
      site: VIKING, ref: '9660-074', name: VICUS, lon: 17.1497, lat: 48.0547, item: null,
    };
    await line(vicus, 5);
    // The mansion's item, since given the vicus's World Heritage number on Wikidata.
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_by, answered_at)
       VALUES ($1, $2, 'Rusovce mansion', 520, 0.3, 'near', 'refused', $3, NOW())`, [records[VICUS], MANSION, curatorId],
    );
    const stated = { ...vicus, item: MANSION, label: 'Rusovce mansion', at: [17.1532, 48.0508] as [number, number] };
    const report = await runViking([stated]);

    expect(await itemsOf(VICUS)).toBeNull();
    expect(await shown(parts[VICUS])).toMatchObject({ image: null, subtitle: null });
    expect(report.notBelieved).toEqual([{ site: String(VIKING), ref: '9660-074', name: VICUS, item: MANSION, label: 'Rusovce mansion', refused: true }]);
    // The writer asks for itself, under the site's lock: a refusal made since the run read the lines holds too.
    expect(await writeLineItems(VIKING, [{ ref: '9660-074', item: MANSION }])).toBe(0);
    const mansion = { ref: '9660-074', imageUrl: commons('Mansion.jpg'), imageCredit: CREDIT, subtitle: 'mansion in Bratislava', articleUrl: null, websiteUrl: null };
    expect(await writeComponentContents(VIKING, [{ ...mansion, item: MANSION }], { sourceId: 1, syncLogId: null })).toEqual([]);
    expect(await shown(parts[VICUS])).toMatchObject({ image: null, subtitle: null });
    // Another item is not refused by it.
    expect(await writeLineItems(VIKING, [{ ref: '9660-074', item: 'Q99660999' }])).toBe(1);
  });

  it('does not give back an item a curator took off the component, whatever became of its candidate (#3428)', async () => {
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE id = $1`, [records.Aggersborg]);
    const back = await takeBackRecordItemUnderLock(records.Aggersborg, VIKING, curatorId, null, AGGERSBORG);
    expect(back.refusal).toBeUndefined();
    expect((await pool.query('SELECT 1 FROM experience_component_item_proposals WHERE record_id = $1', [records.Aggersborg])).rows).toEqual([]);

    await runViking();
    expect(await itemsOf('Aggersborg')).toBeNull();
    expect(await shown(parts.Aggersborg)).toMatchObject({ image: null });
  });

  it("holds a curator's own no against the number too", async () => {
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, basis, answer, answered_by, answered_at)
       VALUES ($1, $2, 'Trelleborg', 119000, 1, 'near', 'refused', $3, NOW())`, [records.Trelleborg, SWEDISH, curatorId],
    );
    await runViking();
    expect(await itemsOf('Trelleborg')).toBeNull();
    expect(await shown(parts.Trelleborg)).toMatchObject({ image: null, subtitle: null });
  });

  it('gives the item again once a curator takes the refusal back, and the catalogue never refuses it again', async () => {
    await settle({ siteId: VIKING });
    const back = await takeBackCatalogueRefusalUnderLock(records.Trelleborg, VIKING, curatorId, null, SWEDISH);
    expect(back.refusal).toBeUndefined();

    await runViking();
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    vi.mocked(askJevChoices).mockClear();
    expect(await settle({ siteId: VIKING })).toMatchObject({ read: 0, kept: 0, refused: 0, released: [] });
    expect(askJevChoices).not.toHaveBeenCalled();
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
  });
});

describe("a kind's record that joined the part by the item", () => {
  it('leaves for a place of its own with what it brought, the refusal is the site\'s, and nothing joins them again', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);

    expect(await settle({ siteId: VIKING })).toMatchObject({ refused: 1, separated: 1, released: [parts.Trelleborg] });

    const own = await placeOf(record);
    expect(own).not.toBe(parts.Trelleborg);
    // The part shows nothing of the Swedish fort.
    expect(await shown(parts.Trelleborg)).toEqual(NOTHING);
    expect(await itemsOf('Trelleborg')).toBeNull();
    expect((await shown(own)).image).toBe(commons(`${SWEDISH}.jpg`));
    const log = (await pool.query(
      `SELECT experience_id AS place, action, curator_id, details ->> 'catalogue' AS catalogue FROM experience_curation_log
        WHERE experience_id = ANY($1) ORDER BY id`, [[parts.Trelleborg, own, VIKING]],
    )).rows;
    expect(log).toEqual([
      { place: parts.Trelleborg, action: 'separated', curator_id: null, catalogue: 'other-place' },
      { place: own, action: 'separated', curator_id: null, catalogue: 'other-place' },
      { place: VIKING, action: 'component_items_answered', curator_id: null, catalogue: 'reading' },
    ]);
    expect((await pool.query('SELECT 1 FROM place_identifier_verdicts WHERE experience_id = ANY($1)', [[parts.Trelleborg, own]])).rows).toEqual([]);

    await joinPlacesClaimingOneItem();
    await runViking();
    await joinPlacesClaimingOneItem();
    expect(await placeOf(record)).toBe(own);
    expect(await itemsOf('Trelleborg')).toBeNull();
    expect(await settle({ siteId: VIKING })).toMatchObject({ refused: 0, separated: 0, released: [], places: [] });
  });

  it('leaves the part of a number the run did not believe, as the run\'s log names it (ADR-0298)', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    // The run took the item off already; Archaeology's record stayed.
    await pool.query('UPDATE source_records SET wikidata_items = NULL WHERE id = $1', [records.Trelleborg]);
    const log = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, component_items) VALUES (1, 'success', $1) RETURNING id`,
      [JSON.stringify({ fixture: 'held-items', notBelieved: [{ site: String(VIKING), ref: '9660-004', name: 'Trelleborg', item: SWEDISH, label: 'Trelleborg' }] })],
    )).rows[0].id;

    expect(await settle({ asksJev: false })).toMatchObject({ separated: 0 });
    expect(await settle({ asksJev: false, logId: log })).toMatchObject({ separated: 1, refused: 0 });
    expect(await placeOf(record)).not.toBe(parts.Trelleborg);
    expect(await shown(parts.Trelleborg)).toEqual(NOTHING);

    const before = await versions();
    await settle({ asksJev: false, logId: log });
    expect(await versions()).toEqual(before);
  });

  it('leaves the part what a curator claimed on it, and takes the rest', async () => {
    await archaeology('Trelleborg', SWEDISH);
    await pool.query("UPDATE experiences SET subtitle = 'ring fortress near Slagelse', curated_fields = '{subtitle}' WHERE id = $1", [parts.Trelleborg]);
    expect(await settle({ siteId: VIKING })).toMatchObject({ separated: 1, released: [parts.Trelleborg] });
    expect(await shown(parts.Trelleborg)).toEqual({ ...NOTHING, subtitle: 'ring fortress near Slagelse' });
  });

  it('keeps an item a curator chose for it, refused before or not, with all it shows of the item', async () => {
    const before = await shown(parts.Trelleborg);
    await refusedBefore('Trelleborg', SWEDISH);
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE id = $1`, [records.Trelleborg]);
    expect(await settle({ siteId: VIKING })).toMatchObject({ released: [] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    expect(await shown(parts.Trelleborg)).toEqual(before);
    expect(before).not.toEqual(NOTHING);
  });

  it('stays where a curator put the two back together after the catalogue parted them', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    await settle({ siteId: VIKING });
    const separation = (await pool.query<{ id: number }>(
      'SELECT id FROM experience_separations WHERE original_id = $1', [parts.Trelleborg],
    )).rows[0].id;
    const undone = await undoSeparation(separation, curatorId);
    expect(undone.refusal).toBeUndefined();
    expect(await placeOf(record)).toBe(parts.Trelleborg);

    expect(await settle({ siteId: VIKING })).toMatchObject({ separated: 0 });
    expect(await placeOf(record)).toBe(parts.Trelleborg);
  });

  it("asks each visitor of the part, and leaves the visit where it is", async () => {
    await archaeology('Trelleborg', SWEDISH);
    await pool.query("INSERT INTO user_visits (user_id, experience_id, marked_at) VALUES ($1, $2, '2019-08-10')", [curatorId, parts.Trelleborg]);
    await settle({ siteId: VIKING });
    expect((await pool.query('SELECT experience_id FROM user_visits WHERE user_id = $1', [curatorId])).rows).toEqual([{ experience_id: parts.Trelleborg }]);
    expect(await questionsTo(curatorId)).toEqual([{ original_id: parts.Trelleborg, answer: null }]);
  });

  it('leaves with every other record that joined by the item, for one place, with one question to a visitor and one undo', async () => {
    const kinds = [await archaeology('Trelleborg', SWEDISH)];
    // Places of worship had a place of its own of the item, which the catalogue joined with the part.
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Trelleborg', ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326))", [OLDER]);
    const there = parts.Trelleborg;
    parts.Trelleborg = OLDER;
    kinds.push(await archaeology('Trelleborg', SWEDISH, 'Places of worship'));
    parts.Trelleborg = there;
    const joined = await mergePlaces({ survivorId: there, foldedId: OLDER, mergedBy: null, reason: 'equal_wikidata_item', detail: { qid: SWEDISH } });
    expect(joined.refusal).toBeUndefined();
    await pool.query("INSERT INTO user_visits (user_id, experience_id, marked_at) VALUES ($1, $2, '2019-08-10')", [curatorId, parts.Trelleborg]);

    expect(await settle({ siteId: VIKING })).toMatchObject({ separated: 1, refused: 1 });
    const own = await placeOf(kinds[0]);
    expect(own).not.toBe(parts.Trelleborg);
    expect(await placeOf(kinds[1])).toBe(own);
    expect(await questionsTo(curatorId)).toHaveLength(1);
    expect(await shown(parts.Trelleborg)).toEqual(NOTHING);
    // What the earlier joining brought is on the new place: it is not the part's to give back.
    expect((await undoMerge(joined.result!.mergeId, curatorId)).refusal).toMatchObject({ status: 409 });

    const separation = (await pool.query<{ id: number }>('SELECT id FROM experience_separations WHERE original_id = $1', [parts.Trelleborg])).rows;
    expect(separation).toHaveLength(1);
    // Every record that comes back is a source's the curator answers for.
    const answersFor = async (kind: string) => pool.query(
      `INSERT INTO curator_assignments (user_id, scope_type, source_id, assigned_by) SELECT $1, 'source', s.id, $1 FROM experience_sources s WHERE s.name = $2`,
      [curatorId, kind],
    );
    const undo = () => undoPlaceSeparation({
      params: { separationId: separation[0].id }, caller: { id: curatorId, role: 'curator' } as Express.User,
    });
    await answersFor('Archaeology');
    await expect(undo()).rejects.toMatchObject({ statusCode: 403 });
    await answersFor('Places of worship');
    await undo();
    for (const kind of kinds) expect(await placeOf(kind)).toBe(parts.Trelleborg);
    expect(await questionsTo(curatorId)).toEqual([]);
  });

  it("does not take a curator's separation for the catalogue's once the curator's account is gone", async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    await pool.query('UPDATE source_records SET wikidata_items = NULL WHERE id = $1', [records.Trelleborg]);
    const parted = await separateMembership({ placeId: parts.Trelleborg, membershipId: record, separatedBy: curatorId });
    expect(parted.refusal).toBeUndefined();
    await pool.query("UPDATE experiences SET subtitle = 'ring fortress' WHERE id = $1", [parts.Trelleborg]);
    await pool.query('DELETE FROM users WHERE id = $1', [curatorId]);
    await settle({ asksJev: false });
    expect(await shown(parts.Trelleborg)).toMatchObject({ subtitle: 'ring fortress' });
  });
});

/** The questions which place they visited put to a traveller. */
const questionsTo = async (user: number) => (await pool.query(
  `SELECT s.original_id, q.answer FROM separated_visit_questions q JOIN experience_separations s ON s.id = q.separation_id WHERE q.user_id = $1`, [user],
)).rows;

describe("a curator's word that the part is the item", () => {
  /** Archaeology's own place of the Swedish fort, older than the part, into which a curator folds the part. */
  const foldedIntoTheOlder = async (reason: 'curator' | 'equal_wikidata_item' = 'curator'): Promise<number> => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Trelleborg', ST_SetSRID(ST_MakePoint(13.1475, 55.3764), 4326))", [OLDER]);
    const there = parts.Trelleborg;
    parts.Trelleborg = OLDER;
    const record = await archaeology('Trelleborg', SWEDISH);
    const merged = await mergePlaces({
      survivorId: OLDER, foldedId: there, mergedBy: reason === 'curator' ? curatorId : null, reason,
    });
    expect(merged.refusal).toBeUndefined();
    expect(await placeOf(records.Trelleborg)).toBe(OLDER);
    return record;
  };

  it("holds where the kind's place is the older and the part folded into it", async () => {
    const record = await foldedIntoTheOlder();
    expect(await settle({ siteId: VIKING })).toMatchObject({ read: 0, refused: 0, separated: 0, released: [] });
    expect(await placeOf(record)).toBe(OLDER);
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
  });

  it("is not the catalogue's joining of the same two", async () => {
    const record = await foldedIntoTheOlder('equal_wikidata_item');
    expect(await settle({ siteId: VIKING })).toMatchObject({ refused: 1, separated: 1 });
    expect(await placeOf(record)).not.toBe(OLDER);
  });

  it.each([
    ['joining the two', async () => foldedIntoTheOlder()],
    ['settling the item', async () => { const record = await archaeology('Trelleborg', SWEDISH); await saidItIs('Trelleborg', SWEDISH); return record; }],
  ])('given after a refusal, by %s, has the last word: the record and the item stay, with Jev off too', async (_how, say) => {
    await refusedBefore('Trelleborg', SWEDISH);
    const record = await say();
    expect(await settle({ asksJev: false })).toMatchObject({ separated: 0, released: [] });
    expect(await placeOf(record)).toBe(parts.Trelleborg);
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    await runViking();
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
  });

  it("has the last word over an item they had taken back off the component too", async () => {
    await pool.query(`UPDATE source_records SET curated_fields = '{wikidata_items}' WHERE id = $1`, [records.Aggersborg]);
    expect((await takeBackRecordItemUnderLock(records.Aggersborg, VIKING, curatorId, null, AGGERSBORG)).refusal).toBeUndefined();
    await saidItIs('Aggersborg', AGGERSBORG);
    await runViking();
    expect(await itemsOf('Aggersborg')).toEqual([AGGERSBORG]);
  });

  it('is of the two places they joined, not of a record that joined them later by an item', async () => {
    await pool.query("INSERT INTO experiences (id, name, location) VALUES ($1, 'Trelleborg', ST_SetSRID(ST_MakePoint(11.2653, 55.3942), 4326))", [OLDER]);
    const there = parts.Trelleborg;
    parts.Trelleborg = OLDER;
    const danish = await archaeology('Trelleborg', 'Q99660999', 'Places of worship');
    expect((await mergePlaces({ survivorId: OLDER, foldedId: there, mergedBy: curatorId, reason: 'curator' })).refusal).toBeUndefined();
    const swedish = await archaeology('Trelleborg', SWEDISH);
    expect(await settle({ siteId: VIKING })).toMatchObject({ refused: 1, separated: 1 });
    expect(await placeOf(swedish)).not.toBe(OLDER);
    expect(await placeOf(danish)).toBe(OLDER);
  });

  it('given before a refusal does not outrank it', async () => {
    await saidItIs('Trelleborg', SWEDISH);
    await pool.query("UPDATE place_identifier_verdicts SET decided_at = NOW() - interval '1 day' WHERE experience_id = $1", [parts.Trelleborg]);
    await refusedBefore('Trelleborg', SWEDISH);
    expect(await settle({ asksJev: false })).toMatchObject({ released: [parts.Trelleborg] });
  });

  /** Settle while another transaction holds the site's row until `meanwhile` is done: the step has read what it goes by, and waits for the lock. */
  async function wordWhileItWaits(meanwhile: () => Promise<unknown>, asksJev = true) {
    const holder = await pool.connect();
    try {
      await holder.query('BEGIN');
      await holder.query('SELECT 1 FROM experiences WHERE id = $1 FOR UPDATE', [VIKING]);
      const settled = settle({ siteId: VIKING, asksJev });
      await vi.waitFor(async () => {
        const { rows } = await pool.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
        expect(rows).toHaveLength(1);
      }, { timeout: 5000 });
      await meanwhile();
      await holder.query('COMMIT');
      return await settled;
    } finally {
      holder.release();
    }
  }
  /** Jev's two sure answers, kept by an earlier step. */
  const answeredBefore = async () => {
    answering(SURE, { [SWEDISH]: 0.89 });
    await settle({ siteId: VIKING });
    await pool.query('UPDATE experience_component_item_suggestions SET confidence = 0.99 WHERE record_id = $1', [records.Trelleborg]);
  };

  it.each([['with a record that joined by it', true], ['with none', false]])('given between the reading and the lock holds, %s', async (_which, joined) => {
    const record = joined ? await archaeology('Trelleborg', SWEDISH) : null;
    await answeredBefore();
    const settled = await wordWhileItWaits(() => saidItIs('Trelleborg', SWEDISH));
    expect(settled).toMatchObject({ kept: 1, refused: 0, separated: 0, released: [] });
    expect(await itemsOf('Trelleborg')).toEqual([SWEDISH]);
    expect((await proposal('Trelleborg'))[0]).toMatchObject({ answer: null });
    if (record !== null) expect(await placeOf(record)).toBe(parts.Trelleborg);
  });

  it('given while the step waits to finish an earlier refusal holds too', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    await refusedBefore('Trelleborg', SWEDISH);
    expect(await wordWhileItWaits(() => saidItIs('Trelleborg', SWEDISH), false)).toMatchObject({ separated: 0, released: [] });
    expect(await placeOf(record)).toBe(parts.Trelleborg);
  });

  it('takes the separation back with it where the refusal can no longer be written', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    await answeredBefore();
    await wordWhileItWaits(() => pool.query('UPDATE experience_component_item_suggestions SET confidence = 0.5 WHERE record_id = $1', [records.Trelleborg]));
    expect(await placeOf(record)).toBe(parts.Trelleborg);
    expect((await pool.query('SELECT 1 FROM experience_separations WHERE original_id = $1', [parts.Trelleborg])).rows).toEqual([]);
  });
});

describe('a step cut short', () => {
  it('leaves nothing a join would undo, wherever it is cut, and the next pass finishes what was refused with Jev off', async () => {
    const ends = new Set<string>();
    let calls = 0;
    let whole = false;
    while (!whole) {
      calls += 1;
      await setUp();
      const record = await archaeology('Trelleborg', SWEDISH);
      let asked = 0;
      await settle({ siteId: VIKING, isCancelled: () => { asked += 1; return asked >= calls; } });
      whole = asked < calls;
      const parted = await placeOf(record) !== parts.Trelleborg;
      const [refused] = await proposal('Trelleborg');
      // The two are parted and the item refused, or neither.
      expect(parted).toBe(refused?.answer === 'refused');
      const released = await itemsOf('Trelleborg') === null;

      expect(await joinPlacesClaimingOneItem([SWEDISH])).toEqual({ merged: [], refused: [] });
      await settle({ siteId: VIKING, asksJev: false });
      await joinPlacesClaimingOneItem([SWEDISH]);
      expect(await placeOf(record) !== parts.Trelleborg).toBe(parted);
      expect(await itemsOf('Trelleborg')).toEqual(parted ? null : [SWEDISH]);
      if (parted) expect(await shown(parts.Trelleborg)).toEqual(NOTHING);
      ends.add(`${parted ? 'parted' : 'whole'}, ${released ? 'released' : 'held'}`);
    }
    expect([...ends].sort()).toEqual(['parted, held', 'parted, released', 'whole, held']);
  }, 60_000);

  it('lets the two join again once a curator takes the refusal back: the catalogue\'s separation is no word of theirs', async () => {
    const record = await archaeology('Trelleborg', SWEDISH);
    await settle({ siteId: VIKING });
    expect((await takeBackCatalogueRefusalUnderLock(records.Trelleborg, VIKING, curatorId, null, SWEDISH)).refusal).toBeUndefined();
    await runViking();
    expect((await joinPlacesClaimingOneItem([SWEDISH])).merged).toHaveLength(1);
    expect(await placeOf(record)).toBe(await placeOf(records.Trelleborg));
  });
});
