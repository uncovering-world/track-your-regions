import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CandidateItem } from './componentItemMatching.js';
import type { Box, StandingPlace } from './subset/componentItems.js';

/**
 * Finding a World Heritage component's Wikidata item and proposing it (#1272),
 * against PostgreSQL, with the subset's answers and the labels stood in
 * (`subset/componentItems.db.test.ts` reads the subset itself). A serial site of four
 * components: Villa Mairea, which an item says is part of the site; the fort
 * at Bologa, which an item of the site's kind stands beside; a component whose
 * only candidate a curator already refused; and one already resolved by its
 * reference, which teaches the site's kind and is never proposed again.
 */

const SITE_ITEM = 'Q98400';
const MAIREA_ITEM = 'Q98401';
const BOLOGA_ITEM = 'Q98402';
const REFUSED_ITEM = 'Q98403';
const STALE_ITEM = 'Q98404';
const RESOLVED_ITEM = 'Q98409';
const CASTRUM = 'Q88205';
/** The castrum at Gresia, whose label holds the component's place name and little else of its (#1340). */
const GRESIA_ITEM = 'Q98405';
/** A fort whose World Heritage designation names the site and the component, under labels that name it otherwise (#1944). */
const DESIGNATED_ITEM = 'Q98419';

const OTHER_SITES_PART = 'Q98410';
const parts: CandidateItem[] = [
  // A part of the site item that is another property's component: not this
  // site's candidate, however well it matches — first in the list and closest
  // to the point, so it would win the tie if the finder did not leave it out.
  { item: OTHER_SITES_PART, labels: ['Villa Mairea'], coords: [[61.5948, 21.8729]], references: ['9999-001'] },
  // The site's own component, filed on Wikidata under the inscription's
  // earlier numbering: the point says 09840bis-001, the item 9840-001 (#1344).
  // The point's number is zero-padded the way the list pads Thebes' (087-001),
  // which is still this property's number (#1393).
  { item: MAIREA_ITEM, labels: ['Villa Mairea'], coords: [[61.5949, 21.8731]], references: ['9840-001'] },
  { item: RESOLVED_ITEM, labels: ['Resolved'], coords: [[61.6, 21.9]] },
];
/** Buciumi's fort under the inscription's later numbering, which the list does not use (#1394). */
const NUMBERED_ITEM = 'Q98411';
const numbered: CandidateItem[] = [
  { item: NUMBERED_ITEM, labels: ['Buciumi'], coords: [[47.039, 23.059]], references: ['9840ter-003'] },
];
const nearby: CandidateItem[] = [
  { item: BOLOGA_ITEM, labels: ['Castra of Bologa'], coords: [[46.8851, 22.8754]], classes: [CASTRUM] },
  { item: REFUSED_ITEM, labels: ['Castra of Buciumi'], coords: [[47.0381, 23.0583]], classes: [CASTRUM] },
];

/** The same candidates in every box the near rule asks about: the rule's distance decides which point each is near. */
const inEveryBox = (items: CandidateItem[]) => async (boxes: readonly Box[]) =>
  new Map(boxes.map((_, index) => [index, items.map(c => ({ ...c, labels: [] }))]));

vi.mock('./subset/componentItems.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./subset/componentItems.js')>(),
  classesOfItems: vi.fn(async (items: string[]) => new Map(items.map(item => [item, item === RESOLVED_ITEM ? [CASTRUM] : []]))),
  partsOfSites: vi.fn(async () => new Map([[SITE_ITEM, parts.map(c => ({ ...c, labels: [] }))]])),
  itemsInBoxes: vi.fn(inEveryBox(nearby)),
  // Nothing here is a settlement unless a test says so.
  settlementsAmong: vi.fn(async () => new Set<string>()),
  // No class or item is under a root a rule names, unless a test says so.
  classesUnder: vi.fn(async () => new Set<string>()),
  itemsUnder: vi.fn(async () => new Set<string>()),
  // No place a candidate stands in, unless a test names one.
  placesOf: vi.fn(async () => new Map<string, StandingPlace[]>()),
  // The items carrying a component's number: none, unless a test names them.
  componentNumbers: vi.fn(async () => [] as CandidateItem[]),
  // The register codes the proposed items carry: none, unless a test names them.
  registerCodesOf: vi.fn(async () => new Map()),
}));
/** What Villa Mairea's item states of itself, as the subset would answer (#1944); the other items state nothing. */
const MAIREA_EVIDENCE = {
  description: 'villa in Noormarkku, Finland', names: [['fi', 'Villa Mairea']], kinds: ['villa'],
  partOf: ['Aalto Works'], designations: [], locatedIn: ['Pori'], references: ['9840-001'],
};
vi.mock('./subset/itemEvidence.js', () => ({
  evidenceOf: vi.fn(async (items: string[]) => new Map(items.map(item => [item, item === MAIREA_ITEM ? MAIREA_EVIDENCE : {
    description: null, names: [], kinds: [], partOf: [], designations: [], locatedIn: [], references: [],
  }]))),
}));
vi.mock('./componentItemQueries.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('./componentItemQueries.js')>(),
  // The labels come from Wikidata's API, read only for the items the distance leaves.
  labelsOf: vi.fn(async (items: string[]) => new Map(items.map(item => {
    const all = [...parts, ...nearby, ...numbered].find(c => c.item === item)?.labels ?? [];
    return [item, { all, everyName: all, english: all[0] ?? null }];
  }))),
}));
// Whether a copy is held is `heldSubset`'s own rule, specced in `subsetTables.test.ts`.
vi.mock('../dumps/wikidata/subsetTables.js', () => ({ heldSubset: vi.fn(async () => ({ dumpDate: '2026-10-05' })) }));

const { pool } = await import('../../db/index.js');
const queries = { ...await import('./componentItemQueries.js'), ...await import('./subset/componentItems.js') };
const { heldSubset } = await import('../dumps/wikidata/subsetTables.js');
const { FINDER_STEPS, findComponentItems } = await import('./componentItemFinder.js');
const { WaitBudget } = await import('./sourceRetry.js');

const SITE = 9840;
let points: Record<string, number> = {};

/** Five other sites with a resolved castrum each: the floor the catalogue-wide classes need. */
const OTHER_SITES = [9841, 9842, 9843, 9844, 9845];
const otherSiteItem = (site: number) => `Q${site}9`;
/** The place the item near Bologa stands in. */
const PLACE_ITEM = 'Q98420';

async function clear(): Promise<void> {
  // The components' places go before the site, while their records still name them.
  await pool.query(
    'DELETE FROM experiences WHERE id IN (SELECT experience_id FROM source_records WHERE whole_id = $1 AND experience_id <> $1)',
    [SITE],
  );
  await pool.query('DELETE FROM experiences WHERE id = ANY($1)', [[SITE, ...OTHER_SITES]]);
}

/** A component's item, on the record of its line: the site's record of its own line here (ADR-0200). */
async function lineItem(place: number, ref: string, item: string): Promise<void> {
  await pool.query(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, wikidata_items)
     VALUES ($1, $1, 10, $2, ARRAY[$3])`,
    [place, ref, item],
  );
}

/** Leaves the fixture site with no resolved component, so it falls back on the classes the other sites teach. */
async function fallBack(): Promise<void> {
  await pool.query('UPDATE source_records SET wikidata_items = NULL WHERE id = $1', [points.resolved]);
  for (const site of OTHER_SITES) {
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Another fixture site', ST_SetSRID(ST_MakePoint(10, 50), 4326))`,
      [site],
    );
    await lineItem(site, `${site}-001`, otherSiteItem(site));
  }
  vi.mocked(queries.classesOfItems).mockImplementation(async (items: readonly string[]) =>
    new Map(items.map(item => [item, OTHER_SITES.map(otherSiteItem).includes(item) ? [CASTRUM] : []])));
}

/**
 * A component of the site, as the World Heritage run writes it: a part place
 * where the list put it, and the part's record in the site with the list's
 * name for it and its item where one is recorded. The finder reads
 * components by these records. Answers the record.
 */
async function point(ref: string, name: string, lat: number, lon: number, item: string | null): Promise<number> {
  const part = (await pool.query<{ id: number }>(
    `INSERT INTO experiences (name, location)
     VALUES ($1, ST_SetSRID(ST_MakePoint($2, $3), 4326)) RETURNING id`,
    [name, lon, lat],
  )).rows[0].id;
  const row = await pool.query<{ id: number }>(
    `INSERT INTO source_records (experience_id, whole_id, source_id, external_id, reported_name, reported_location,
                                 wikidata_items, curation_state, published_at)
     VALUES ($1, $2, 10, $3, $4, ST_SetSRID(ST_MakePoint($5, $6), 4326), $7, 'auto', NOW()) RETURNING id`,
    [part, SITE, ref, name, lon, lat, item ? [item] : null],
  );
  return row.rows[0].id;
}

const proposals = async () => (await pool.query<{
  record_id: number; wikidata_item: string; basis: string; exact: boolean; answer: string | null;
}>(
  `SELECT record_id, wikidata_item, basis, exact, answer FROM experience_component_item_proposals
    WHERE record_id = ANY($1) ORDER BY record_id, wikidata_item`,
  [Object.values(points)],
)).rows;

const run = () => findComponentItems({ write: true, hooks: { budget: new WaitBudget(1000) } });

beforeEach(async () => {
  vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox(nearby));
  vi.mocked(queries.placesOf).mockReset().mockImplementation(async () => new Map<string, StandingPlace[]>());
  vi.mocked(queries.classesUnder).mockReset().mockImplementation(async () => new Set<string>());
  vi.mocked(queries.itemsUnder).mockReset().mockImplementation(async () => new Set<string>());
  vi.mocked(queries.componentNumbers).mockReset().mockImplementation(async () => []);
  vi.mocked(queries.registerCodesOf).mockReset().mockImplementation(async () => new Map());
  // A test that names its own labels must not leave them to the next one.
  vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
    const all = [...parts, ...nearby, ...numbered].find(c => c.item === item)?.labels ?? [];
    return [item, { all, everyName: all, english: all[0] ?? null }];
  })));
  vi.mocked(queries.classesOfItems).mockImplementation(async (items: readonly string[]) =>
    new Map(items.map(item => [item, item === RESOLVED_ITEM ? [CASTRUM] : []])));
  await clear();
  await pool.query(
    `INSERT INTO experiences (id, name, location)
     VALUES ($1, 'Component item fixture', ST_SetSRID(ST_MakePoint(21.87, 61.59), 4326))`,
    [SITE],
  );
  await pool.query(
    `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
     SELECT $1, s.kind_id, s.id, '9840', 'auto', NOW(), $2 FROM experience_sources s WHERE s.id = 1`,
    [SITE, [SITE_ITEM]],
  );
  points = {
    mairea: await point('09840bis-001', 'Villa Mairea', 61.5947, 21.8728, null),
    bologa: await point('9840-002', 'Bologa', 46.8853, 22.8752, null),
    buciumi: await point('9840-003', 'Buciumi', 47.0383, 23.0581, null),
    resolved: await point('9840-004', 'Resolved', 61.6, 21.9, RESOLVED_ITEM),
  };
  await pool.query(
    `INSERT INTO experience_component_item_proposals
            (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, answer, answered_at)
     VALUES ($1, $2, 'Castra of Buciumi', 30, 0.5, false, 'near', 'refused', NOW()),
            ($3, $4, 'Something stale', 400, 0.3, false, 'near', NULL, NULL)`,
    [points.buciumi, REFUSED_ITEM, points.bologa, STALE_ITEM],
  );
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('findComponentItems', () => {
  it("proposes the site's own part — under whatever numbering Wikidata files it — and an item of its kind beside a point, and nothing a curator refused, nor another property's part", async () => {
    await run();

    expect(await proposals()).toEqual([
      { record_id: points.mairea, wikidata_item: MAIREA_ITEM, basis: 'part_of', exact: true, answer: null },
      { record_id: points.bologa, wikidata_item: BOLOGA_ITEM, basis: 'near', exact: false, answer: null },
      { record_id: points.buciumi, wikidata_item: REFUSED_ITEM, basis: 'near', exact: false, answer: 'refused' },
    ]);
  });

  it("keeps on each proposal what its item states of itself, which Jev's question reads (#1944)", async () => {
    await run();

    const { rows } = await pool.query<{ wikidata_item: string; evidence: unknown }>(
      'SELECT wikidata_item, evidence FROM experience_component_item_proposals WHERE record_id = ANY($1) AND answer IS NULL ORDER BY wikidata_item',
      [[points.mairea, points.bologa]],
    );
    expect(rows).toEqual([
      { wikidata_item: MAIREA_ITEM, evidence: { ...MAIREA_EVIDENCE, carriesReference: false, carriersFor: '09840bis-001' } },
      { wikidata_item: BOLOGA_ITEM, evidence: { description: null, names: [], kinds: [], partOf: [], designations: [], locatedIn: [], references: [], carriesReference: false, carriersFor: '9840-002' } },
    ]);
  });

  it("keeps on each proposal the other items that carry its component's own reference, however written, and not its own (#1944)", async () => {
    // Two items far from every component carry Bologa's reference, and one of them Buciumi's too. One carries
    // Mairea's as Wikidata writes it, unpadded and in capitals, where the list pads it: 09840bis-001.
    vi.mocked(queries.componentNumbers).mockImplementationOnce(async () => [
      { item: 'Q98490', labels: [], coords: [], references: ['9840-002'] },
      { item: 'Q98491', labels: [], coords: [], references: ['9840-002', '9840-003'] },
      { item: 'Q98492', labels: [], coords: [], references: ['9840BIS-001'] },
      { item: BOLOGA_ITEM, labels: [], coords: [], references: ['9840-002'] },
    ]);
    await run();

    const { rows } = await pool.query<{ wikidata_item: string; reference_carriers: unknown; carries: boolean; for: string }>(
      `SELECT wikidata_item, reference_carriers, (evidence->>'carriesReference')::boolean AS carries,
              evidence->>'carriersFor' AS for
         FROM experience_component_item_proposals
        WHERE record_id = ANY($1) AND answer IS NULL ORDER BY wikidata_item`,
      [[points.mairea, points.bologa]],
    );
    // Bologa's candidate carries the reference itself, Mairea's does not: the question says which.
    expect(rows).toEqual([
      { wikidata_item: MAIREA_ITEM, reference_carriers: [{ item: 'Q98492', label: 'Q98492' }], carries: false, for: '09840bis-001' },
      { wikidata_item: BOLOGA_ITEM, reference_carriers: [{ item: 'Q98490', label: 'Q98490' }, { item: 'Q98491', label: 'Q98491' }], carries: true, for: '9840-002' },
    ]);
  });

  it("never offers a component the one item that states its own number, which the run gave it or did not believe (ADR-0298)", async () => {
    // Mairea's part of the site is named like it and stands on it, so nothing but its number keeps it back.
    vi.mocked(queries.componentNumbers).mockImplementationOnce(async () => [
      { item: MAIREA_ITEM, labels: [], coords: [], references: ['9840BIS-001'] },
    ]);
    await run();
    expect((await proposals()).filter(p => p.record_id === points.mairea)).toEqual([]);

    // Another item stating the number leaves the choice to a curator, with the other named on the card.
    vi.mocked(queries.componentNumbers).mockImplementationOnce(async () => [
      { item: MAIREA_ITEM, labels: [], coords: [], references: ['9840bis-001'] },
      { item: 'Q98492', labels: [], coords: [], references: ['9840bis-001'] },
    ]);
    await run();
    expect((await proposals()).filter(p => p.record_id === points.mairea).map(p => p.wikidata_item)).toEqual([MAIREA_ITEM]);
  });

  it("proposes a part its World Heritage designation names, by the component name that statement states, as Raigad Fort's (#1944)", async () => {
    // Its labels name it otherwise; its designation statement names the site as its parent and the component "Bologa".
    vi.mocked(queries.partsOfSites).mockImplementationOnce(async () => new Map([[SITE_ITEM, [
      ...parts.map(c => ({ ...c, labels: [] })),
      { item: DESIGNATED_ITEM, labels: [], coords: [[46.8852, 22.8753]], classes: [], officialNames: ['Bologa'] },
    ]]]));
    await run();

    expect((await proposals()).filter(p => p.record_id === points.bologa)).toEqual([
      { record_id: points.bologa, wikidata_item: DESIGNATED_ITEM, basis: 'part_of', exact: true, answer: null },
    ]);
  });

  it('announces its steps in order, each of the pass\'s count and none twice (#1356)', async () => {
    const steps: number[] = [];
    await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) }, onStep: (index) => steps.push(index) });

    expect(steps.length).toBeGreaterThan(5);
    expect(steps.every((index, i) => index >= 1 && index <= FINDER_STEPS && (i === 0 || index > steps[i - 1]))).toBe(true);
  });

  it("proposes by a place name of the component's where the name rule finds nothing, with the item's register code (#1340)", async () => {
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([
      { item: BOLOGA_ITEM, labels: [], coords: [[46.8851, 22.8754]], classes: [CASTRUM] },
      { item: GRESIA_ITEM, labels: [], coords: [[44.166667, 24.916667]], classes: [CASTRUM] },
    ]));
    vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
      const all = item === GRESIA_ITEM ? ['Castrul roman de la Gresia'] : [...parts, ...nearby].find(c => c.item === item)?.labels ?? [];
      return [item, { all, everyName: all, english: all[0] ?? null }];
    })));
    vi.mocked(queries.registerCodesOf).mockImplementation(async () => new Map([
      [GRESIA_ITEM, [{ property: 'P1770', code: 'TR-I-s-B-14205' }]],
      [BOLOGA_ITEM, [{ property: 'P1770', code: 'CJ-I-s-A-07104' }]],
    ]));
    const gresia = await point('9840-005', 'Gresia - La Biserică', 44.1666666667, 24.9166666667, null);

    await run();

    const row = (await pool.query(
      `SELECT basis, register_code, register_disagrees FROM experience_component_item_proposals WHERE record_id = $1`, [gresia],
    )).rows;
    expect(row).toEqual([{ basis: 'toponym', register_code: 'LMI TR-I-s-B-14205', register_disagrees: false }]);
  });

  it('never takes a hotel or a station on the catalogue\'s classes, nor a museum by the place name alone (#1671)', async () => {
    const MUSEUM = 'Q33506';
    const HOTEL = 'Q27686';
    const WELTMUSEUM = 'Q98430';
    const MERCURE = 'Q98431';
    await fallBack();
    // Some resolved components elsewhere are a museum or a hotel, so both classes clear the floor.
    vi.mocked(queries.classesOfItems).mockImplementation(async (items: readonly string[]) =>
      new Map(items.map(item => [item, OTHER_SITES.map(otherSiteItem).includes(item) ? [CASTRUM, MUSEUM, HOTEL] : []])));
    const underTheRoots = (closed: boolean) => async (classes: readonly string[], ancestors: readonly string[]) =>
      new Set(closed ? classes.filter(c => ancestors.includes(c)) : []);
    // What the class tree says of each candidate's classes: the Weltmuseum is a museum.
    const museumsAmong = (closed: boolean) => async (items: readonly string[]) =>
      new Set(closed ? items.filter(item => item === WELTMUSEUM) : []);
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([
      { item: WELTMUSEUM, labels: [], coords: [[48.205, 16.363055]], classes: [MUSEUM] },
      { item: MERCURE, labels: [], coords: [[48.2066, 16.3631]], classes: [HOTEL] },
    ]));
    const names: Record<string, string> = { [WELTMUSEUM]: 'Weltmuseum Wien', [MERCURE]: 'Mercure Wien Zentrum' };
    vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
      const all = item in names ? [names[item]] : [];
      return [item, { all, everyName: all, english: all[0] ?? null }];
    })));
    const canabae = await point('9840-006', 'Wien – Canabae Südwest', 48.2033, 16.3608, null);
    const offered = async () => (await pool.query(
      `SELECT wikidata_item, basis FROM experience_component_item_proposals WHERE record_id = $1`, [canabae],
    )).rows;

    vi.mocked(queries.classesUnder).mockImplementation(underTheRoots(true));
    vi.mocked(queries.itemsUnder).mockImplementation(museumsAmong(true));
    await run();
    expect(await offered()).toEqual([]);

    // Anti-vacuity: with the class tree naming neither, and the museum's ground
    // an archaeological site, which the town's name alone may take (#1689), the
    // town's museum is what the place name takes.
    vi.mocked(queries.classesUnder).mockImplementation(underTheRoots(false));
    vi.mocked(queries.itemsUnder).mockImplementation(async (items: readonly string[], ancestors: readonly string[]) =>
      new Set(ancestors.includes(MUSEUM) ? [] : items.filter(item => item === WELTMUSEUM)));
    await run();
    expect(await offered()).toEqual([{ wikidata_item: WELTMUSEUM, basis: 'toponym' }]);
  });

  it("takes by the town's name alone only an archaeological site on the catalogue's classes, else a word of the component's own (#1689)", async () => {
    const CHURCH = 'Q16970';
    const TOWER = 'Q12518';
    const ARCHAEOLOGICAL_SITE = 'Q839954';
    const PFARRKIRCHE = 'Q98440';
    const HUFEISENTURM = 'Q98441';
    await fallBack();
    // Some resolved components elsewhere are a church or a tower, so both classes clear the floor.
    vi.mocked(queries.classesOfItems).mockImplementation(async (items: readonly string[]) =>
      new Map(items.map(item => [item, OTHER_SITES.map(otherSiteItem).includes(item) ? [CASTRUM, CHURCH, TOWER] : []])));
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([
      { item: PFARRKIRCHE, labels: [], coords: [[48.21165, 15.2093]], classes: [CHURCH] },
      { item: HUFEISENTURM, labels: [], coords: [[48.2121, 15.2075]], classes: [TOWER] },
      { item: GRESIA_ITEM, labels: [], coords: [[44.166667, 24.916667]], classes: [CASTRUM] },
    ]));
    const names: Record<string, string> = {
      [PFARRKIRCHE]: 'Pfarrkirche Pöchlarn',
      [HUFEISENTURM]: 'Spätantiker Hufeisenturm im Kommunalzentrum Pöchlarn',
      [GRESIA_ITEM]: 'Castrul roman de la Gresia',
    };
    vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
      const all = item in names ? [names[item]] : [];
      return [item, { all, everyName: all, english: all[0] ?? null }];
    })));
    const centre = await point('9840-007', 'Pöchlarn – Kastell Zentralbereich', 48.2117, 15.2093, null);
    const west = await point('9840-008', 'Pöchlarn – Kastell Hufeisenturm West', 48.2121, 15.2076, null);
    const gresia = await point('9840-009', 'Gresia - La Biserică', 44.1666666667, 24.9166666667, null);
    const offered = async (recordId: number) => (await pool.query(
      `SELECT wikidata_item FROM experience_component_item_proposals WHERE record_id = $1`, [recordId],
    )).rows.map(row => row.wikidata_item);
    const archaeological = (among: readonly string[]) => async (items: readonly string[], ancestors: readonly string[]) =>
      new Set(ancestors.includes(ARCHAEOLOGICAL_SITE) ? items.filter(item => among.includes(item)) : []);

    // The Dacian castrum is named after its village alone and is an archaeological site; the
    // parish church on the fort is named after its town alone; the tower shares "Hufeisenturm".
    vi.mocked(queries.itemsUnder).mockImplementation(archaeological([GRESIA_ITEM]));
    await run();
    expect(await offered(centre)).toEqual([]);
    expect(await offered(west)).toEqual([HUFEISENTURM]);
    expect(await offered(gresia)).toEqual([GRESIA_ITEM]);

    // Anti-vacuity: were the church an archaeological site, the town's name would take it.
    vi.mocked(queries.itemsUnder).mockImplementation(archaeological([GRESIA_ITEM, PFARRKIRCHE]));
    await run();
    expect(await offered(centre)).toEqual([PFARRKIRCHE]);
  });

  it("narrowed to one site, asks about and writes that site's components only (#1429)", async () => {
    // Another site of the source: a pass narrowed to it leaves the fixture
    // site's stale proposal and its components alone.
    const other = OTHER_SITES[0];
    await pool.query(
      `INSERT INTO experiences (id, name, location)
       VALUES ($1, 'Another fixture site', ST_SetSRID(ST_MakePoint(10, 50), 4326))`,
      [other],
    );
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at, wikidata_items)
       SELECT $1, s.kind_id, s.id, $2, 'auto', NOW(), $3 FROM experience_sources s WHERE s.id = 1`,
      [other, `${other}`, [otherSiteItem(other)]],
    );
    vi.mocked(queries.partsOfSites).mockClear();

    const narrowed = await findComponentItems({ write: true, siteId: other, hooks: { budget: new WaitBudget(1000) } });

    expect(narrowed.report.points).toBe(0);
    expect(vi.mocked(queries.partsOfSites).mock.calls[0][0]).not.toContain(SITE_ITEM);
    expect((await proposals()).map(p => p.wikidata_item)).toEqual([STALE_ITEM, REFUSED_ITEM]);

    await findComponentItems({ write: true, siteId: SITE, hooks: { budget: new WaitBudget(1000) } });
    expect((await proposals()).map(p => p.wikidata_item)).toEqual([MAIREA_ITEM, BOLOGA_ITEM, REFUSED_ITEM]);
  });

  it('refuses to run without a subset held, built or not, leaving every proposal as it was (#1435)', async () => {
    vi.mocked(heldSubset).mockResolvedValueOnce(null);

    await expect(run()).rejects.toThrow(/subset is not built \(or a database crash emptied it\)/);
    expect((await proposals()).map(p => p.wikidata_item)).toEqual([STALE_ITEM, REFUSED_ITEM]);
  });

  it('names the dump the subset it read was built from', async () => {
    const { report } = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });

    expect(report.dumpDate).toBe('2026-10-05');
  });

  it('writes nothing on a dry pass', async () => {
    const { matches } = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });

    expect(matches.filter(m => Object.values(points).includes(m.recordId)).map(m => m.item).sort())
      .toEqual([MAIREA_ITEM, BOLOGA_ITEM]);
    expect((await proposals()).map(p => p.wikidata_item)).toEqual([STALE_ITEM, REFUSED_ITEM]);
  });

  it('rewrites a taken-back candidate it finds again and keeps one it no longer finds, marks kept (#1336, #1944)', async () => {
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, taken_back_at)
       VALUES ($1, $2, 'Castra of Bologa, as first found', 900, 0.1, false, 'near', NOW() - interval '1 day'),
              ($1, 'Q9840999', 'An item the pass no longer finds', 400, 0.3, false, 'near', NOW() - interval '1 day')`,
      [points.bologa, BOLOGA_ITEM],
    );

    await run();

    const rows = (await pool.query<{ wikidata_item: string; item_label: string; distance_m: number; marked: boolean }>(
      `SELECT wikidata_item, item_label, distance_m, taken_back_at IS NOT NULL AS marked
         FROM experience_component_item_proposals WHERE record_id = $1 ORDER BY wikidata_item`,
      [points.bologa],
    )).rows;
    // The one it no longer finds stays a curator's question, so no batch takes it when a later pass finds it again.
    expect(rows).toEqual([
      { wikidata_item: BOLOGA_ITEM, item_label: 'Castra of Bologa', distance_m: expect.any(Number), marked: true },
      { wikidata_item: 'Q9840999', item_label: 'An item the pass no longer finds', distance_m: 400, marked: true },
    ]);
    expect(rows[0].distance_m).toBeLessThan(100);
  });

  it('keeps its answer on a second pass rather than adding to it', async () => {
    await run();
    await run();

    expect((await proposals()).filter(p => p.answer === null)).toHaveLength(2);
  });

  it('keeps the date an open candidate was first asked when a later pass finds it again', async () => {
    await run();
    await pool.query(
      `UPDATE experience_component_item_proposals SET proposed_at = '2026-10-01', distance_m = 900 WHERE record_id = $1 AND wikidata_item = $2`,
      [points.bologa, BOLOGA_ITEM],
    );
    await run();

    const { rows } = await pool.query<{ first: boolean; measured: boolean }>(
      `SELECT proposed_at = '2026-10-01' AS first, distance_m < 100 AS measured
         FROM experience_component_item_proposals WHERE record_id = $1 AND wikidata_item = $2`,
      [points.bologa, BOLOGA_ITEM],
    );
    expect(rows).toEqual([{ first: true, measured: true }]);
  });

  it('sets a village aside before choosing, so the next candidate is taken, and counts it', async () => {
    // The tree names Bologa's first candidate a village; the castrum beside it is taken instead.
    const VILLAGE_ITEM = 'Q98406';
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([
      { item: VILLAGE_ITEM, labels: [], coords: [[46.8852, 22.8753]], classes: [CASTRUM] },
      ...nearby,
    ]));
    vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
      const all = item === VILLAGE_ITEM ? ['Bologa'] : ([...parts, ...nearby].find(c => c.item === item)?.labels ?? []);
      return [item, { all, everyName: all, english: all[0] ?? null }];
    })));
    vi.mocked(queries.settlementsAmong).mockImplementation(async (ids: readonly string[], _hooks, asClasses) =>
      new Set(asClasses ? [] : ids.filter(id => id === VILLAGE_ITEM)));

    const { report, matches } = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });

    expect(matches.find(m => m.recordId === points.bologa)?.item).toBe(BOLOGA_ITEM);
    expect(report.settlements).toBe(1);
  });

  it("clears an earlier pass's open proposal for a component that stands for its whole site", async () => {
    // A site of one standing component: its only component is the site itself.
    await pool.query(`UPDATE source_records SET missing_since = NOW() WHERE id = ANY($1)`,
      [[points.bologa, points.buciumi, points.resolved]]);
    await pool.query(
      `INSERT INTO experience_component_item_proposals (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis)
       VALUES ($1, 'Q98407', 'A building inside', 30, 0.5, false, 'near')`,
      [points.mairea],
    );

    // The site's own pass: another site of one line elsewhere in the database
    // stands for its whole site too.
    const { report } = await findComponentItems({ write: true, siteId: SITE, hooks: { budget: new WaitBudget(1000) } });

    expect(report.wholeSites).toBe(1);
    expect((await proposals()).filter(p => p.record_id === points.mairea && p.answer === null)).toHaveLength(0);
  });

  it("reads only the list's components: another kind's record of the site is no component, nor a second standing one", async () => {
    // Places of worship's own record of the site, referenced by its item, with
    // its own precise coordinate, as a run of that source writes it: read as a
    // component, it stood beside the castra the near rule offers.
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, curation_state, published_at,
                                   reported_location)
       SELECT $1, s.kind_id, s.id, 'Q9840001', 'auto', NOW(), ST_SetSRID(ST_MakePoint(22.8753, 46.8852), 4326)
         FROM experience_sources s WHERE s.id = 4`,
      [SITE],
    );

    // Asked of this site alone: the count is of its components, and another
    // serial site the database holds (the smoke fixture's Testland Walls, when
    // the lane shares its stack) has components of its own.
    const ofThisSite = () => findComponentItems({ write: true, siteId: SITE, hooks: { budget: new WaitBudget(1000) } });
    const { report } = await ofThisSite();

    // Three components no item records, as without the other kind's record.
    expect(report.points).toBe(3);

    // And a site of one listed component still stands for itself beside it.
    await pool.query(`UPDATE source_records SET missing_since = NOW() WHERE id = ANY($1)`,
      [[points.bologa, points.buciumi, points.resolved]]);
    expect((await ofThisSite()).report.wholeSites).toBe(1);
  });

  it('sets aside, on a site with no resolved component, a contender standing in a place named like the component, and counts it (#1349)', async () => {
    await fallBack();
    // Wikidata says the item near Bologa stands in Bologa, and it is not named "Bologa" itself;
    // the place states no coordinate, so it cannot be offered in its stead.
    vi.mocked(queries.placesOf).mockImplementation(async (items: readonly string[]) => new Map(items
      .filter(item => item === BOLOGA_ITEM)
      .map(item => [item, [{ item: PLACE_ITEM, names: ['Bologa'], coords: [], referenced: false }]])));

    const { report, matches } = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });

    // Asked only about what the near rule would take: the castra, not the whole neighbourhood.
    const asked = vi.mocked(queries.placesOf).mock.calls.flatMap(([items]) => [...items]);
    expect(asked).toContain(BOLOGA_ITEM);
    expect(asked).not.toContain(STALE_ITEM);
    expect(matches.find(m => m.recordId === points.bologa)).toBeUndefined();
    expect(report.atTheComponent).toBe(1);
  });

  it('offers the place a thing at the component stands in, in its stead, unless it carries a World Heritage reference (#1349)', async () => {
    await fallBack();
    const at = (referenced: boolean) => vi.mocked(queries.placesOf).mockImplementation(async (items: readonly string[]) => new Map(items
      .filter(item => item === BOLOGA_ITEM)
      .map(item => [item, [{ item: PLACE_ITEM, names: ['Bologa'], coords: [[46.8856, 22.8749]], referenced }]])));

    at(false);
    const offered = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });
    expect(offered.matches.find(m => m.recordId === points.bologa)).toMatchObject({ item: PLACE_ITEM, basis: 'near' });

    // A place with a reference of its own is the reference reader's to find, never the near rule's.
    at(true);
    const kept = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });
    expect(kept.matches.find(m => m.recordId === points.bologa)).toBeUndefined();

    // Nor a settlement: the village a thing at the component stands in is not the component.
    at(false);
    vi.mocked(queries.settlementsAmong).mockImplementation(async (ids: readonly string[], _hooks, asClasses) =>
      new Set(asClasses ? [] : ids.filter(id => id === PLACE_ITEM)));
    const village = await findComponentItems({ write: false, hooks: { budget: new WaitBudget(1000) } });
    expect(village.matches.find(m => m.recordId === points.bologa)).toBeUndefined();
    expect(vi.mocked(queries.settlementsAmong).mock.calls.some(([ids]) => ids.includes(PLACE_ITEM))).toBe(true);
    // And the museum question is asked of the place too, as of every candidate the place-name rule could take (#1671).
    expect(vi.mocked(queries.itemsUnder).mock.calls.some(([ids]) => ids.includes(PLACE_ITEM))).toBe(true);
  });

  it("proposes an item carrying the component's number under another inscription beside the other doors' answers (#1394)", async () => {
    vi.mocked(queries.componentNumbers).mockImplementation(async () => numbered.map(c => ({ ...c, labels: [] })));

    const { report } = await run();

    expect(report.numbered).toBe(1);
    expect((await proposals()).filter(p => p.record_id === points.buciumi)).toEqual([
      { record_id: points.buciumi, wikidata_item: REFUSED_ITEM, basis: 'near', exact: false, answer: 'refused' },
      { record_id: points.buciumi, wikidata_item: NUMBERED_ITEM, basis: 'numbered', exact: false, answer: null },
    ]);
  });
});

/** An item goes to the part of its site it stands nearest to (#3232), on the parts and items of the real cases. */
describe('findComponentItems, the nearest part', () => {
  const TIBISCUM_ITEM = 'Q98460';
  const SALVADOR_ITEM = 'Q98461';
  const STRAUBING_ITEM = 'Q98462';
  const SAO_PEDRO_ITEM = 'Q98463';
  const CHURCH_ITEM = 'Q98468';
  const LABELS: Record<string, string[]> = {
    [TIBISCUM_ITEM]: ['Castrum Tibiscum', 'Tibiscum'],
    [SALVADOR_ITEM]: ['Tower of Iglesia de San Salvador', 'Torre de la iglesia del Salvador'],
    [STRAUBING_ITEM]: ['Cultural heritage D-2-7141-0052 in Straubing', 'Bodendenkmal in Straubing, #D-2-7141-0052'],
    [SAO_PEDRO_ITEM]: ['Fortlet of São Pedro'],
    [CHURCH_ITEM]: ['Component item fixture (church)'],
  };
  const partsOf = (...items: CandidateItem[]) => vi.mocked(queries.partsOfSites).mockImplementation(async () => new Map([[SITE_ITEM, items]]));
  const tibiscum: CandidateItem = { item: TIBISCUM_ITEM, labels: [], coords: [[45.4663, 22.1895]] };

  beforeEach(() => {
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([]));
    vi.mocked(queries.labelsOf).mockImplementation(async (items: readonly string[]) => new Map(items.map(item => {
      const all = LABELS[item] ?? [];
      return [item, { all, everyName: all, english: all[0] ?? null }];
    })));
    partsOf(tibiscum);
  });
  afterAll(() => {
    vi.mocked(queries.partsOfSites).mockImplementation(async () => new Map([[SITE_ITEM, parts.map(c => ({ ...c, labels: [] }))]]));
  });

  const open = async (recordId: number, item: string, answer: string | null = null) => {
    await pool.query(
      `INSERT INTO experience_component_item_proposals
              (record_id, wikidata_item, item_label, distance_m, name_similarity, exact, basis, answer, answered_at)
       VALUES ($1, $2, 'From an earlier pass', 300, 0.4, false, 'part_of', $3::varchar, CASE WHEN $3::varchar IS NULL THEN NULL ELSE NOW() END)`,
      [recordId, item, answer],
    );
  };
  const held = async (...records: number[]) => (await pool.query<{ record_id: number; wikidata_item: string; basis: string; answer: string | null }>(
    `SELECT record_id, wikidata_item, basis, answer FROM experience_component_item_proposals
      WHERE record_id = ANY($1) ORDER BY record_id, wikidata_item`, [records],
  )).rows;

  it('takes Castrum Tibiscum off Dâmb and asks it of the nearest Tibiscum part, a refusal passing it on', async () => {
    const damb = await point('9840-013', 'Iaz Tibiscum Dâmb', 45.45, 22.2, null);
    const traianu = await point('9840-012', 'Iaz – Tibiscum / Traianu', 45.4666666667, 22.1833333333, null);
    const satuBatran = await point('9840-014', 'Iaz Tibiscum / Satu Bătrân', 45.4666666667, 22.2, null);
    await open(damb, TIBISCUM_ITEM);

    await run();
    expect(await held(damb, traianu, satuBatran)).toEqual([
      { record_id: traianu, wikidata_item: TIBISCUM_ITEM, basis: 'part_of', answer: null },
    ]);

    await pool.query(`UPDATE experience_component_item_proposals SET answer = 'refused', answered_at = NOW() WHERE record_id = $1`, [traianu]);
    await run();
    expect(await held(damb, traianu, satuBatran)).toEqual([
      { record_id: traianu, wikidata_item: TIBISCUM_ITEM, basis: 'part_of', answer: 'refused' },
      { record_id: satuBatran, wikidata_item: TIBISCUM_ITEM, basis: 'part_of', answer: null },
    ]);
  });

  it('reads the parts the pass does not search: narrowed to Dâmb alone, it still offers Dâmb nothing', async () => {
    const damb = await point('9840-013', 'Iaz Tibiscum Dâmb', 45.45, 22.2, null);
    const narrowed = () => findComponentItems({ write: false, recordIds: [damb], hooks: { budget: new WaitBudget(1000) } });
    expect((await narrowed()).matches.map(m => m.item)).toEqual([TIBISCUM_ITEM]);

    await point('9840-012', 'Iaz – Tibiscum / Traianu', 45.4666666667, 22.1833333333, null);
    expect((await narrowed()).matches).toEqual([]);
  });

  it('leaves out of the comparison a component that stands for the whole site, however near and alike', async () => {
    partsOf({ item: CHURCH_ITEM, labels: [], coords: [[45.4663, 22.1895]] });
    const church = await point('9840-016', 'Component item fixture, church', 45.4683, 22.1895, null);
    await point('9840-015', 'Component item fixture', 45.4663, 22.1895, null);

    await run();
    expect(await held(church)).toMatchObject([{ wikidata_item: CHURCH_ITEM, answer: null }]);
  });

  it('leaves out of the comparison a line the list withdrew', async () => {
    const damb = await point('9840-013', 'Iaz Tibiscum Dâmb', 45.45, 22.2, null);
    const gone = await point('9840-012', 'Iaz – Tibiscum / Traianu', 45.4666666667, 22.1833333333, null);
    await pool.query('UPDATE source_records SET missing_since = NOW() WHERE id = $1', [gone]);

    await run();
    expect(await held(damb)).toMatchObject([{ wikidata_item: TIBISCUM_ITEM, answer: null }]);
  });

  it("offers an item to neither where the nearer part has its own: Straubing's monument beside the Ostkastell", async () => {
    vi.mocked(queries.itemsInBoxes).mockImplementation(inEveryBox([
      { item: STRAUBING_ITEM, labels: [], coords: [[48.8870763362, 12.5921697648]], classes: [CASTRUM] },
    ]));
    const stPeter = await point('9840-020', 'Straubing – Kastell St. Peter', 48.8863583333, 12.5882194444, null);
    await run();
    expect(await held(stPeter)).toMatchObject([{ wikidata_item: STRAUBING_ITEM, basis: 'toponym' }]);

    const ostkastell = await point('9840-019', 'Straubing – Ostkastell', 48.8880805555, 12.5955, 'Q98464');
    await run();
    expect(await held(stPeter, ostkastell)).toEqual([]);
  });

  it("moves an item numbered as San Pedro's tower to the Salvador part it stands at, by the near rule and its kind", async () => {
    vi.mocked(queries.componentNumbers).mockImplementation(async () => [
      { item: SALVADOR_ITEM, labels: [], coords: [[40.3420956371, -1.1080907679]], references: ['9840-022'] },
    ]);
    const kinds = (tower: string[]) => {
      const known = new Map([[RESOLVED_ITEM, [CASTRUM]], [SALVADOR_ITEM, tower]]);
      vi.mocked(queries.classesOfItems).mockImplementation(async (items: readonly string[]) =>
        new Map(items.map(item => [item, known.get(item) ?? []])));
    };
    const sanPedro = await point('9840ter-022', 'Torre e iglesia de San Pedro', 40.3425555556, -1.1063333333, null);
    const salvador = await point('9840ter-024', 'Torre de la iglesia del Salvador', 40.3419722222, -1.108, null);
    await open(sanPedro, SALVADOR_ITEM);

    kinds([CASTRUM]);
    await run();
    expect(await held(sanPedro, salvador)).toEqual([{ record_id: salvador, wikidata_item: SALVADOR_ITEM, basis: 'near', answer: null }]);

    // Of a kind the site's parts are not of, it is offered to neither, nor counted as a settlement set aside.
    kinds(['Q571']);
    expect((await run()).report.settlements).toBe(0);
    expect(await held(sanPedro, salvador)).toEqual([]);
  });

  it('never touches an answer: an accepted and a refused proposal a nearer part would now take stay as they are', async () => {
    const damb = await point('9840-013', 'Iaz Tibiscum Dâmb', 45.45, 22.2, null);
    await point('9840-012', 'Iaz – Tibiscum / Traianu', 45.4666666667, 22.1833333333, 'Q98465');
    await open(damb, TIBISCUM_ITEM, 'accepted');
    await open(damb, 'Q98466', 'refused');

    await run();
    expect(await held(damb)).toEqual([
      { record_id: damb, wikidata_item: TIBISCUM_ITEM, basis: 'part_of', answer: 'accepted' },
      { record_id: damb, wikidata_item: 'Q98466', basis: 'part_of', answer: 'refused' },
    ]);
  });

  it('still offers the Fortlet of São Pedro, whose name ties it past the nearer São Domingos', async () => {
    partsOf({ item: SAO_PEDRO_ITEM, labels: [], coords: [[38.87183, -7.17698]] });
    const saoPedro = await point('9840-006', 'Fortlet of São Pedro', 38.8718305556, -7.1651638889, null);
    await point('9840-007', 'Fortlet of São Domingos', 38.8776638889, -7.1769805556, 'Q98467');

    await run();
    expect(await held(saoPedro)).toEqual([{ record_id: saoPedro, wikidata_item: SAO_PEDRO_ITEM, basis: 'part_of', answer: null }]);
  });
});
