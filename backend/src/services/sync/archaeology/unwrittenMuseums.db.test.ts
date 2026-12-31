import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The collection is the fixture's: what the pipeline would answer, handed in whole.
vi.mock('./pipeline.js', () => ({ collectArchaeology: vi.fn() }));
// Nothing reaches Wikidata, OpenStreetMap or Commons.
vi.mock('../subset/runDoor.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../subset/runDoor.js')>()),
  subsetRunDoor: vi.fn(async () => Object.assign(vi.fn(), { reader: 'subset' })),
  unreadOnSubset: vi.fn(async () => []),
}));
vi.mock('../commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));

import { pool } from '../../../db/index.js';
import { archaeologySource } from '../archaeologySyncService.js';
import type { PlaceGather } from '../places/gather.js';
import { unreadOnSubset } from '../subset/runDoor.js';
import type { AfterItemsContents, SyncRunContext } from '../syncContract.js';
import type { ProcessedContent, SyncProgress } from '../types.js';
import { collectArchaeology, type CollectedArchaeology, type CollectedArchaeologyMuseum } from './pipeline.js';
import { ARCHAEOLOGY_SITE_KIND } from './sites.js';

/**
 * The Archaeology run writes the finds it places at every museum it holds a
 * record of, whether it admits the museum or not (#3252), executed against
 * PostgreSQL through the run itself: its collection, then its after-items step.
 *
 * The museums are the issue's: the Bargello and the National Palace Museum are
 * refused as archaeology museums and shown as art museums, and hold finds an
 * earlier run linked there; the British Museum is admitted. The Mao Gong ding
 * is in Taipei, and the Franks Casket in London but for one panel in Florence,
 * so Wikidata names both museums. The finds that leave are the fixture's own, as
 * are the ids and references, deleted before and after.
 */

const MUSEUMS = { bargello: 9530, palace: 9531, british: 9532 } as const;
type Museum = keyof typeof MUSEUMS;
const qidOf = (museum: Museum) => `Q${MUSEUMS[museum]}901`;

const find = (ref: string, name: string, sitelinksCount: number): ProcessedContent => ({
  externalId: `Q9530-${ref}-fixture`, name, treasureType: 'archaeological artefact', artists: [], made: null, imageUrl: null,
  sitelinksCount, findSpot: null,
});
const FINDS = {
  casket: find('casket', 'Franks Casket', 21),
  // The fixture's own: a find that left, and one that is no find.
  stele: find('stele', 'A stele moved to London', 21),
  bust: find('bust', 'A bust of 1538', 15),
  // At the finds' line of 18 and under the art museums' 22.
  ding: find('ding', 'Mao Gong ding', 19),
  jade: find('jade', 'A jade newly stated there', 12),
};
type Find = keyof typeof FINDS;

type Source = { id: number; kind_id: number };
let archaeology: Source;
let artMuseums: Source;
const logs: number[] = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(FINDS).map((f) => f.externalId)]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(MUSEUMS)]);
  if (logs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

async function place(museum: Museum, name: string, records: [Source, 'admitted' | 'refused', 'auto' | 'verified'][]): Promise<void> {
  await pool.query(
    'INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(11.26, 43.77), 4326))',
    [MUSEUMS[museum], name],
  );
  for (const [source, admission, curation] of records) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, type, admission, curation_state, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::varchar, CASE WHEN $7::varchar = 'verified' THEN NOW() END)`,
      [MUSEUMS[museum], source.kind_id, source.id, qidOf(museum), source === archaeology ? 'museum' : null, admission, curation],
    );
  }
}

/** A link earlier runs of `placers` wrote and placed, on show today. */
async function linked(museum: Museum, name: Find, placers: Source[] = [archaeology]): Promise<void> {
  const { rows: [{ id: treasure }] } = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, $2, 'archaeological artefact')
     ON CONFLICT (external_id) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [FINDS[name].externalId, FINDS[name].name],
  );
  const { rows: [{ id: link }] } = await pool.query<{ id: number }>(
    'INSERT INTO experience_treasures (experience_id, treasure_id) VALUES ($1, $2) RETURNING id', [MUSEUMS[museum], treasure],
  );
  await pool.query(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence)
     SELECT $1::int, m.id, 'statement' FROM source_records m WHERE m.experience_id = $2 AND m.source_id = ANY($3::int[])`,
    [link, MUSEUMS[museum], placers.map((source) => source.id)],
  );
}

/** Each link at the museum: its state, whether it is marked, whether its find is Iconic, and the sources that place it. */
const links = async (museum: Museum) => Object.fromEntries((await pool.query<{
  name: string; state: string; missing: boolean; iconic: boolean; placers: number[];
}>(
  `SELECT t.name, et.curation_state AS state, et.missing_since IS NOT NULL AS missing, t.is_iconic AS iconic,
          COALESCE(array_agg(m.source_id ORDER BY m.source_id) FILTER (WHERE m.id IS NOT NULL), '{}') AS placers
     FROM experience_treasures et
     JOIN treasures t ON t.id = et.treasure_id
     LEFT JOIN experience_treasure_placements p ON p.link_id = et.id
     LEFT JOIN source_records m ON m.id = p.membership_id
    WHERE et.experience_id = $1
    GROUP BY t.name, et.curation_state, et.missing_since, t.is_iconic`,
  [MUSEUMS[museum]],
)).rows.map(({ name, ...row }) => [name, row]));

const british = (treasures: ProcessedContent[]): CollectedArchaeologyMuseum => ({
  qid: qidOf('british'), label: 'British Museum', description: null, lat: 51.52, lon: -0.13, imageUrl: null, stated: {},
  sitelinks: 109, articleUrl: null, website: null, type: 'museum', classes: [], categories: [], nature: 'archaeological',
  natureWhy: 'fixture', admissionWhy: null, treasures,
});

/** One Archaeology run over the fixture: the collection the pipeline answers, then the step after the items. */
async function run(
  collected: Pick<CollectedArchaeology, 'items' | 'unwritten' | 'placedToday'> & Partial<Pick<CollectedArchaeology, 'refusedFinds'>>,
  { ownFloor = null, unread = [], dryRun = false }: { ownFloor?: string | null; unread?: Museum[]; dryRun?: boolean } = {},
): Promise<{ moved: Record<string, AfterItemsContents['contents']>; scopedSkip: string | null | undefined }> {
  vi.mocked(unreadOnSubset).mockResolvedValue(unread.map((museum) => ({ externalId: qidOf(museum), name: museum })));
  vi.mocked(collectArchaeology).mockResolvedValue({
    fetched: 3, filtered: [], refusedContents: [], refusedOutlines: [], diff: { moved: [], gained: [], lost: [], dropped: [] }, refusedFinds: new Set(), whyMuseumsOut: async () => new Map(), ...collected,
  });
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [archaeology.id],
  )).rows[0].id;
  logs.push(log);
  const progress = {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0,
    created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0,
    filtered: 0, errors: 0, currentItem: '', logId: log, dryRun,
  } as SyncProgress;
  // The pass's gather, which names no site here.
  const gather = async () => ({
    gathered: { shares: new Map([[ARCHAEOLOGY_SITE_KIND, { facts: new Map() }]]), pooled: 0, classes: new Set() }, sparql: vi.fn(),
  }) as unknown as PlaceGather;
  const config = archaeologySource(gather, {});
  const fetched = await config.fetchItems(progress, []);
  const context: SyncRunContext = { dryRun, syncLogId: log, onLocationsChanged: () => {}, withdrawalSkippedReason: ownFloor };
  const answered = (await config.afterItems!(progress, context)) ?? [];
  return {
    moved: Object.fromEntries(answered.flatMap((entry) => ('contents' in entry ? [[entry.nameSnapshot, entry.contents]] : []))),
    scopedSkip: fetched.scopedWithdrawalSkippedReason,
  };
}

/** A run that places the stele in London alone, and the ding in Taipei. */
const THE_RUN = {
  items: [british([FINDS.stele])],
  unwritten: [{ qid: qidOf('bargello'), artworks: [] }, { qid: qidOf('palace'), artworks: [FINDS.ding] }],
  placedToday: [FINDS.stele.externalId, FINDS.ding.externalId],
};

const names = (items: { name: string | null }[] | undefined) => (items ?? []).map((item) => item.name);

beforeEach(async () => {
  const sources = await pool.query<Source & { name: string }>(
    "SELECT id, kind_id, name FROM experience_sources WHERE name IN ('Archaeology', 'Art Museums') AND requires_curation",
  );
  archaeology = sources.rows.find((row) => row.name === 'Archaeology')!;
  artMuseums = sources.rows.find((row) => row.name === 'Art Museums')!;
  expect(archaeology, 'the fixture needs Archaeology gated').toBeDefined();
  expect(artMuseums, 'the fixture needs Art Museums gated').toBeDefined();
  await clear();
  await place('bargello', 'Bargello National Museum', [[archaeology, 'refused', 'auto'], [artMuseums, 'admitted', 'verified']]);
  await place('palace', 'National Palace Museum', [[archaeology, 'refused', 'auto'], [artMuseums, 'admitted', 'verified']]);
  await place('british', 'British Museum', [[archaeology, 'admitted', 'verified']]);
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the finds at a museum the Archaeology run no longer admits (#3252)', () => {
  it('withdraws the find the run places at another museum, and keeps the one that stays', async () => {
    await linked('bargello', 'stele');
    await linked('british', 'stele');
    await linked('palace', 'ding');

    const { moved, scopedSkip } = await run(THE_RUN);

    expect(await links('bargello')).toMatchObject({ 'A stele moved to London': { missing: true, placers: [] } });
    expect(await links('british')).toMatchObject({ 'A stele moved to London': { missing: false, placers: [archaeology.id] } });
    // Kept at a refused museum, and badged at the finds' own line.
    expect(await links('palace')).toEqual({ 'Mao Gong ding': { state: 'auto', missing: false, iconic: true, placers: [archaeology.id] } });
    expect(names(moved['Bargello National Museum'].treasures?.withdrawn)).toEqual(['A stele moved to London']);
    expect(scopedSkip).toBeNull();
  });

  it('keeps the find at both museums while the run places it at both', async () => {
    await linked('bargello', 'casket');
    await linked('british', 'casket');

    await run({ ...THE_RUN, items: [british([FINDS.casket])], unwritten: [{ qid: qidOf('bargello'), artworks: [FINDS.casket] }], placedToday: [FINDS.casket.externalId] });

    for (const museum of ['bargello', 'british'] as const) {
      expect(await links(museum)).toMatchObject({ 'Franks Casket': { missing: false, placers: [archaeology.id] } });
    }
  });

  it('takes away its own placement alone where Art Museums places the find too', async () => {
    await linked('bargello', 'stele', [archaeology, artMuseums]);
    await linked('british', 'stele');

    const { moved } = await run(THE_RUN);

    expect(await links('bargello')).toMatchObject({ 'A stele moved to London': { missing: false, placers: [artMuseums.id] } });
    expect(names(moved['Bargello National Museum'].treasures?.withdrawn)).toEqual([]);
  });

  it('adds a find newly placed there, held for a curator, and leaves the museum\'s record as it was', async () => {
    await linked('palace', 'ding');

    await run({
      ...THE_RUN, unwritten: [{ qid: qidOf('palace'), artworks: [FINDS.ding, FINDS.jade] }],
      placedToday: Object.values(FINDS).map((f) => f.externalId),
    });

    expect(await links('palace')).toMatchObject({
      'A jade newly stated there': { state: 'pending', missing: false, iconic: false, placers: [archaeology.id] },
    });
    const { rows } = await pool.query(
      'SELECT admission, curation_state FROM source_records WHERE experience_id = $1 AND source_id = $2', [MUSEUMS.palace, archaeology.id],
    );
    expect(rows).toEqual([{ admission: 'refused', curation_state: 'auto' }]);
  });

  it('holds the link a reader sees while the find\'s new place, a museum the run does not write either, is unread', async () => {
    await linked('bargello', 'stele');

    await run({
      items: [british([])], placedToday: [FINDS.stele.externalId],
      unwritten: [{ qid: qidOf('bargello'), artworks: [] }, { qid: qidOf('palace'), artworks: [FINDS.stele] }],
    });

    expect(await links('palace')).toMatchObject({ 'A stele moved to London': { state: 'pending' } });
    expect(await links('bargello')).toMatchObject({ 'A stele moved to London': { missing: false, placers: [archaeology.id] } });
  });

  it('withdraws nothing below either floor, and says which it was', async () => {
    await linked('bargello', 'stele');
    await linked('british', 'stele');
    const standing = { 'A stele moved to London': { missing: false, placers: [archaeology.id] } };

    await run(THE_RUN, { ownFloor: 'this run placed 1 of the 10 works' });
    expect(await links('bargello')).toMatchObject(standing);

    // A thin pool: the stele, and the ding the run before linked in Taipei, are placed nowhere.
    const { scopedSkip } = await run({ ...THE_RUN, items: [british([])], placedToday: [] });
    expect(await links('bargello')).toMatchObject(standing);
    expect(scopedSkip).toBe('at the venues it does not write, this run placed 0 of the 2 works its links hold there, below the 90% floor');
  });

  it('withdraws a find its own rule refused, one of the few there, and holds one it read nothing of', async () => {
    // Two finds at the museums the run does not write: one unplaced is half of
    // them, which the floor would never clear.
    await linked('bargello', 'bust');
    await linked('palace', 'ding');
    const theRun = { items: [british([])], unwritten: THE_RUN.unwritten, placedToday: [FINDS.ding.externalId] };

    const unread = await run(theRun);
    expect(await links('bargello')).toMatchObject({ 'A bust of 1538': { missing: false, placers: [archaeology.id] } });
    expect(unread.scopedSkip).toContain('placed 1 of the 2 works');

    const read = await run({ ...theRun, refusedFinds: new Set([FINDS.bust.externalId]) });
    expect(await links('bargello')).toMatchObject({ 'A bust of 1538': { missing: true, placers: [] } });
    expect(await links('palace')).toMatchObject({ 'Mao Gong ding': { missing: false, placers: [archaeology.id] } });
    expect(read.scopedSkip).toBeNull();
  });

  it('leaves a museum the subset could not read as it stands, and writes nothing on a preview', async () => {
    await linked('bargello', 'stele');
    await linked('british', 'stele');
    const standing = { 'A stele moved to London': { missing: false, placers: [archaeology.id] } };

    await run(THE_RUN, { unread: ['bargello'] });
    expect(await links('bargello')).toMatchObject(standing);

    expect((await run(THE_RUN, { dryRun: true })).moved).toEqual({});
    expect(await links('bargello')).toMatchObject(standing);
  });
});
