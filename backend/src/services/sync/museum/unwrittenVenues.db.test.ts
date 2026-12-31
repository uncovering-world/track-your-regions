import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The collection is the fixture's: what the pipeline would answer, handed in whole.
vi.mock('./pipeline.js', () => ({ collectTier1Museums: vi.fn() }));
// Nothing reaches Wikidata or Commons: the door is a stub, and no work is counted below the fame floor.
vi.mock('../subset/runDoor.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../subset/runDoor.js')>()),
  wikidataRunDoor: vi.fn(),
  unreadOnSubset: vi.fn(async () => []),
}));
vi.mock('../wikidataQueries.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../wikidataQueries.js')>()),
  fetchWikipediaEditions: vi.fn(async () => new Map<string, number>()),
}));
// The real writer, which a case makes fail at one venue.
vi.mock('./treasureWriter.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./treasureWriter.js')>();
  return { ...actual, upsertVenueTreasures: vi.fn(actual.upsertVenueTreasures) };
});
// It takes back every question of the source, those that are not the fixture's too.
vi.mock('../../../db/unplacedWorkWriter.js', () => ({ writeUnplacedWorks: vi.fn(async () => ({ asked: 0, withdrawn: 0 })) }));
vi.mock('../commonsCredits.js', () => ({ creditsForRun: vi.fn().mockResolvedValue(new Map()) }));

import { pool } from '../../../db/index.js';
import { collectTier1Museums, type PipelineResult } from './pipeline.js';
import { unreadOnSubset, wikidataRunDoor } from '../subset/runDoor.js';
import { upsertVenueTreasures } from './treasureWriter.js';
import { museumSource } from '../museumSyncService.js';
import type { AfterItemsContents, SyncRunContext } from '../syncContract.js';
import { insertChange } from '../../../testSupport/changes.js';
import type { CollectedMuseum, ProcessedContent, SyncProgress } from '../types.js';

/**
 * The Art Museums run writes the works it places at every venue it holds a
 * record of, whether it writes the venue or not (#3236), executed against
 * PostgreSQL through the run itself: its collection, then its after-items step.
 *
 * The fixture is the case the issue was filed for. The Scrovegni Chapel is below
 * the tier's line, its Art Museums record refused, and a place of worship
 * offers it. The Amsterdam Museum is refused too and no kind offers it. The
 * Rijksmuseum is admitted and written as an item. Ids and references are the
 * fixture's own, deleted before and after.
 */

const VENUES = { chapel: 9520, amsterdam: 9521, rijks: 9522 } as const;
type Venue = keyof typeof VENUES;
const qidOf = (venue: Venue) => `Q${VENUES[venue]}901`;

const work = (ref: string, name: string): ProcessedContent => ({
  externalId: `Q9520-${ref}-fixture`, name, treasureType: 'painting', artists: [], made: null, imageUrl: null, sitelinksCount: 40,
});
const WORKS = {
  lamentation: work('lamentation', 'Lamentation'),
  tribute: work('tribute', 'The Tribute Money'),
  nightWatch: work('night-watch', 'The Night Watch'),
  stale: work('stale', 'A work the Rijksmuseum lent away'),
};
type Work = keyof typeof WORKS;

type Source = { id: number; kind_id: number };
let artMuseums: Source;
let worship: Source;
const logs: number[] = [];

async function clear(): Promise<void> {
  await pool.query('DELETE FROM treasures WHERE external_id = ANY($1::text[])', [Object.values(WORKS).map((w) => w.externalId)]);
  await pool.query('DELETE FROM experiences WHERE id = ANY($1::int[])', [Object.values(VENUES)]);
  if (logs.length > 0) await pool.query('DELETE FROM experience_sync_logs WHERE id = ANY($1::int[])', [logs]);
  logs.length = 0;
}

async function place(venue: Venue, name: string, records: [Source, 'admitted' | 'refused', 'auto' | 'pending' | 'verified'][]): Promise<void> {
  await pool.query(
    `INSERT INTO experiences (id, name, location) VALUES ($1, $2, ST_SetSRID(ST_MakePoint(11.88, 45.41), 4326))`,
    [VENUES[venue], name],
  );
  for (const [source, admission, curation] of records) {
    await pool.query(
      `INSERT INTO source_records (experience_id, kind_id, source_id, external_id, admission, curation_state, published_at)
       VALUES ($1, $2, $3, $4, $5, $6::varchar, CASE WHEN $6::varchar = 'verified' THEN NOW() END)`,
      [VENUES[venue], source.kind_id, source.id, qidOf(venue), admission, curation],
    );
  }
}

/** A link an earlier Art Museums run wrote and placed, on show or marked missing. */
async function linked(venue: Venue, name: Work, marked = false): Promise<void> {
  const { rows: [{ id: treasure }] } = await pool.query<{ id: number }>(
    `INSERT INTO treasures (external_id, name, treasure_type) VALUES ($1, $2, 'painting')
     ON CONFLICT (external_id) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
    [WORKS[name].externalId, WORKS[name].name],
  );
  const { rows: [{ id: link }] } = await pool.query<{ id: number }>(
    `INSERT INTO experience_treasures (experience_id, treasure_id, missing_since)
     VALUES ($1, $2, CASE WHEN $3::boolean THEN NOW() END) RETURNING id`,
    [VENUES[venue], treasure, marked],
  );
  await pool.query(
    `INSERT INTO experience_treasure_placements (link_id, membership_id, evidence)
     SELECT $1::int, m.id, 'statement' FROM source_records m WHERE m.experience_id = $2 AND m.source_id = $3`,
    [link, VENUES[venue], artMuseums.id],
  );
}

/** Each link at the venue: its state, whether it is marked, and the sources that place it. */
const links = async (venue: Venue) => Object.fromEntries((await pool.query<{
  name: string; state: string; missing: boolean; placers: number[];
}>(
  `SELECT t.name, et.curation_state AS state, et.missing_since IS NOT NULL AS missing,
          COALESCE(array_agg(m.source_id ORDER BY m.source_id) FILTER (WHERE m.id IS NOT NULL), '{}') AS placers
     FROM experience_treasures et
     JOIN treasures t ON t.id = et.treasure_id
     LEFT JOIN experience_treasure_placements p ON p.link_id = et.id
     LEFT JOIN source_records m ON m.id = p.membership_id
    WHERE et.experience_id = $1
    GROUP BY t.name, et.curation_state, et.missing_since`,
  [VENUES[venue]],
)).rows.map(({ name, ...row }) => [name, row]));

const museum = (venue: Venue, works: ProcessedContent[]): CollectedMuseum => ({
  qid: qidOf(venue), label: venue, artworks: works,
  details: {
    museumQid: qidOf(venue), museumLabel: venue, description: null, lat: 52.36, lon: 4.88,
    imageUrl: null, stated: {}, website: null, articleUrl: null,
  },
});

/** What one run did at the venues it does not write. */
interface RunAnswer {
  /** What moved at each venue, by its name. */
  moved: Record<string, AfterItemsContents['contents']>;
  /** Each venue whose write failed, by its name, with the error. */
  failed: Record<string, string>;
  /** The run's log id. */
  log: number;
  /** Why the run withdrew nothing at these venues alone, as its fetch reported it. */
  scopedSkip: string | null | undefined;
}

/**
 * One Art Museums run over the fixture: the collection the pipeline answers,
 * then the step after the items, with the run's own floor as `ownFloor` says.
 */
async function run(
  collected: Pick<PipelineResult, 'items' | 'unwritten' | 'placedToday'>,
  { ownFloor = null, unread = [] }: { ownFloor?: string | null; unread?: Venue[] } = {},
): Promise<RunAnswer> {
  const sparql = Object.assign(vi.fn(), unread.length > 0 ? { reader: 'subset' } : {});
  vi.mocked(wikidataRunDoor).mockResolvedValue(sparql);
  vi.mocked(unreadOnSubset).mockResolvedValue(unread.map((venue) => ({ externalId: qidOf(venue), name: venue })));
  vi.mocked(collectTier1Museums).mockResolvedValue({
    fetched: 4, filtered: [], refusedContents: [], diff: { moved: [], gained: [], lost: [], dropped: [] }, replaced: [], unplacedWorks: [], whyOut: new Map(), ...collected,
  });
  const log = (await pool.query<{ id: number }>(
    `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'running', NOW(), 'live') RETURNING id`,
    [artMuseums.id],
  )).rows[0].id;
  logs.push(log);
  const progress = {
    cancel: false, kind: 'sync', status: 'fetching', statusMessage: '', progress: 0, total: 0,
    created: 0, updated: 0, unchanged: 0, missing: 0, curatedConflicts: 0, held: 0,
    filtered: 0, errors: 0, currentItem: '', logId: log, dryRun: false,
  } as SyncProgress;
  const config = museumSource(null, {});
  const fetched = await config.fetchItems(progress, []);
  const context: SyncRunContext = {
    dryRun: false, syncLogId: log, onLocationsChanged: () => {}, withdrawalSkippedReason: ownFloor,
  };
  const answered = (await config.afterItems!(progress, context)) ?? [];
  return {
    moved: Object.fromEntries(answered.flatMap((entry) => ('contents' in entry ? [[entry.nameSnapshot, entry.contents]] : []))),
    failed: Object.fromEntries(answered.flatMap((entry) => ('error' in entry ? [[entry.nameSnapshot, entry.error]] : []))),
    log,
    scopedSkip: fetched.scopedWithdrawalSkippedReason,
  };
}

/** The run of the issue: the chapel keeps the Lamentation and gains the Tribute Money; the Night Watch moved. */
const THE_RUN = {
  items: [museum('rijks', [WORKS.nightWatch])],
  unwritten: [
    { qid: qidOf('chapel'), artworks: [WORKS.lamentation, WORKS.tribute] },
    { qid: qidOf('amsterdam'), artworks: [] },
  ],
  placedToday: [WORKS.lamentation, WORKS.tribute, WORKS.nightWatch].map((w) => w.externalId),
};

const names = (items: { name: string | null }[] | undefined) => (items ?? []).map((item) => item.name);

beforeEach(async () => {
  const sources = await pool.query<Source & { name: string; requires_curation: boolean }>(
    "SELECT id, kind_id, name, requires_curation FROM experience_sources WHERE name IN ('Art Museums', 'Places of worship')",
  );
  artMuseums = sources.rows.find((row) => row.name === 'Art Museums' && row.requires_curation)!;
  worship = sources.rows.find((row) => row.name === 'Places of worship')!;
  expect(artMuseums, 'the fixture needs Art Museums gated').toBeDefined();
  expect(worship, 'the fixture needs Places of worship').toBeDefined();
  await clear();
  await place('chapel', 'Scrovegni Chapel', [[artMuseums, 'refused', 'pending'], [worship, 'admitted', 'verified']]);
  await place('amsterdam', 'Amsterdam Museum', [[artMuseums, 'refused', 'auto']]);
  await place('rijks', 'Rijksmuseum', [[artMuseums, 'admitted', 'verified']]);
  // An earlier run marked the Lamentation at the chapel, placed the Night Watch
  // at the Amsterdam Museum, and a work at the Rijksmuseum it no longer places.
  await linked('chapel', 'lamentation', true);
  await linked('amsterdam', 'nightWatch');
  await linked('rijks', 'stale');
});

afterAll(async () => {
  await clear();
  await pool.end();
});

describe('the works at a venue the run does not write (#3236)', () => {
  it('adds a work placed there anew under the same gate, and gives a marked one back', async () => {
    const { moved } = await run(THE_RUN);

    expect(await links('chapel')).toEqual({
      // Art Museums is gated and its record of the chapel did not pass on arriving this run: held.
      'The Tribute Money': { state: 'pending', missing: false, placers: [artMuseums.id] },
      Lamentation: { state: 'auto', missing: false, placers: [artMuseums.id] },
    });
    expect(names(moved['Scrovegni Chapel'].treasures?.added)).toEqual(['The Tribute Money']);
    expect(names(moved['Scrovegni Chapel'].treasures?.returned)).toEqual(['Lamentation']);
  });

  it('withdraws a work the run now places elsewhere, and records it', async () => {
    const { moved, scopedSkip } = await run(THE_RUN);

    expect(await links('amsterdam')).toEqual({ 'The Night Watch': { state: 'auto', missing: true, placers: [] } });
    expect(names(moved['Amsterdam Museum'].treasures?.withdrawn)).toEqual(['The Night Watch']);
    expect(scopedSkip).toBeNull();
  });

  it('writes nothing of the venue itself, and leaves a venue it writes as an item to that item', async () => {
    await run(THE_RUN);

    const records = await pool.query<{ external_id: string; admission: string; curation_state: string }>(
      `SELECT external_id, admission, curation_state FROM source_records
        WHERE source_id = $1 AND experience_id = ANY($2::int[]) ORDER BY external_id`,
      [artMuseums.id, Object.values(VENUES)],
    );
    expect(records.rows).toEqual([
      { external_id: qidOf('chapel'), admission: 'refused', curation_state: 'pending' },
      { external_id: qidOf('amsterdam'), admission: 'refused', curation_state: 'auto' },
      { external_id: qidOf('rijks'), admission: 'admitted', curation_state: 'verified' },
    ].sort((a, b) => a.external_id.localeCompare(b.external_id)));
    expect(await links('rijks')).toEqual({ 'A work the Rijksmuseum lent away': { state: 'auto', missing: false, placers: [artMuseums.id] } });
  });

  it('withdraws nothing below the run\'s own floor, and still adds and gives back', async () => {
    await run(THE_RUN, { ownFloor: 'this run placed 1 of the 10 works' });

    expect(await links('amsterdam')).toEqual({ 'The Night Watch': { state: 'auto', missing: false, placers: [artMuseums.id] } });
    expect(Object.keys(await links('chapel')).sort()).toEqual(['Lamentation', 'The Tribute Money']);
    expect((await links('chapel')).Lamentation.missing).toBe(false);
  });

  it('withdraws nothing where the run places too few of these venues\' works anywhere, though its own floor passed', async () => {
    // A thin pool: the Night Watch, the one work the run's links hold at these venues today, is placed nowhere.
    const { scopedSkip } = await run({
      ...THE_RUN, items: [museum('rijks', [])], placedToday: [WORKS.lamentation.externalId, WORKS.tribute.externalId],
    });

    expect(await links('amsterdam')).toEqual({ 'The Night Watch': { state: 'auto', missing: false, placers: [artMuseums.id] } });
    // Reported for the log row and the status, scoped to these venues.
    expect(scopedSkip).toBe('at the venues it does not write, this run placed 0 of the 1 works its links hold there, below the 90% floor');
  });

  it('answers a venue whose write fails as failed, and writes the next one', async () => {
    vi.mocked(upsertVenueTreasures).mockRejectedValueOnce(new Error('deadlock detected'));

    const { moved, failed } = await run(THE_RUN);

    expect(failed).toEqual({ 'Scrovegni Chapel': 'deadlock detected' });
    expect(moved['Scrovegni Chapel']).toBeUndefined();
    expect(names(moved['Amsterdam Museum'].treasures?.withdrawn)).toEqual(['The Night Watch']);
  });

  it('leaves a venue the run could not read as it stands', async () => {
    const { moved } = await run(THE_RUN, { unread: ['amsterdam'] });

    expect(await links('amsterdam')).toEqual({ 'The Night Watch': { state: 'auto', missing: false, placers: [artMuseums.id] } });
    expect(moved['Amsterdam Museum']).toBeUndefined();
    expect(names(moved['Scrovegni Chapel'].treasures?.added)).toEqual(['The Tribute Money']);
  });
});

/**
 * The Rijksmuseum admitted with no coordinate: an unwritten venue whose record
 * a reader sees, where an earlier run held a work's field and set the record's
 * pointer to its proposal (ADR-0037).
 */
describe('the held proposal at a venue the run does not write (#3236)', () => {
  const NO_COORDINATE_RUN = {
    items: [],
    unwritten: [{ qid: qidOf('rijks'), artworks: [WORKS.stale] }],
    placedToday: [WORKS.stale.externalId],
  };

  /** An earlier run of Art Museums, whose proposal the Rijksmuseum's record points at. */
  async function earlierHold(fields: Parameters<typeof insertChange>[1]['fields'] = []): Promise<number> {
    const earlier = (await pool.query<{ id: number }>(
      `INSERT INTO experience_sync_logs (source_id, status, started_at, mode) VALUES ($1, 'success', NOW(), 'live') RETURNING id`,
      [artMuseums.id],
    )).rows[0].id;
    logs.push(earlier);
    await insertChange(pool, {
      syncLogId: earlier, experienceId: VENUES.rijks, externalId: qidOf('rijks'), changeType: 'held', fields,
      contents: { treasures: { added: [], withdrawn: [], returned: [], changed: [{
        item: { name: WORKS.stale.name, ref: WORKS.stale.externalId },
        fields: [{ field: 'name', old: WORKS.stale.name, new: 'Lent Away', significance: 'minor', curatedConflict: false, held: true }],
      }] } },
    });
    await pool.query(
      'UPDATE source_records SET pending_change_sync_log_id = $1 WHERE experience_id = $2 AND source_id = $3',
      [earlier, VENUES.rijks, artMuseums.id],
    );
    return earlier;
  }

  const pointer = async (): Promise<number | null> => (await pool.query<{ pointer: number | null }>(
    'SELECT pending_change_sync_log_id AS pointer FROM source_records WHERE experience_id = $1 AND source_id = $2',
    [VENUES.rijks, artMuseums.id],
  )).rows[0].pointer;

  it('takes the pointer away once the run holds nothing of the works there', async () => {
    await earlierHold();

    const { moved } = await run(NO_COORDINATE_RUN);

    // The work stands as stored: nothing held this time.
    expect(moved['Rijksmuseum'].treasures?.changed).toEqual([]);
    expect(await pointer()).toBeNull();
  });

  it('keeps it where the earlier run also held a field of the venue\'s own, which this run did not read', async () => {
    const earlier = await earlierHold([{ field: 'name', old: 'Rijksmuseum', new: 'Rijks', held: true }]);

    await run(NO_COORDINATE_RUN);

    expect(await pointer()).toBe(earlier);
  });

  it('points it at this run where this run holds a work\'s field there', async () => {
    await earlierHold();

    const { moved, log } = await run({
      ...NO_COORDINATE_RUN, unwritten: [{ qid: qidOf('rijks'), artworks: [{ ...WORKS.stale, name: 'Lent Away' }] }],
    });

    expect(moved['Rijksmuseum'].treasures?.changed.flatMap((entry) => entry.fields))
      .toContainEqual(expect.objectContaining({ field: 'name', new: 'Lent Away', held: true }));
    expect(await pointer()).toBe(log);
  });
});
