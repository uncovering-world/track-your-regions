/**
 * The surroundings pool and every candidate's surroundings, read once per pass
 * from the local Wikidata subset (ADR-0171, #2178): every item of the pass
 * kinds' classes with a point — the group a place is measured among, whatever
 * its editions, as ADR-0171's measurement counted it — with its Wikipedia
 * editions, the Wikivoyage editions that use it and a year of its readers (the
 * counter the world bars read with, ADR-0175 decision 3), built in one
 * temporary table for the session and read into the run's memory, with the
 * readers' floor the same year yields at the cut's rank (ADR-0184); then each
 * place's density over the whole pool, and, for every item with the cut's
 * languages and the readers a held place stays at, its neighbours of its own
 * density within the radius and the best places' signals (ADR-0181,
 * `surroundingsNeighbourhood.ts`).
 *
 * Whose places set a candidate's references is the cut's `neighbours`
 * (`surroundingsCut.ts`): every kind's together — a church in Cairo measured
 * against Giza and Saqqara, as the measurement measured it — or one group per
 * kind or per type, each read over the pool's rows of that group's classes.
 * A place's density is read over the whole pool whatever the group, since it
 * says how crowded the ground around it is. The groups are read side by side
 * in the review (#2177); a run reads one.
 *
 * Subset only: the live Wikidata door cannot answer a radius over the pool,
 * and ADR-0171 reads the cut from the local copy. With no year of readers in
 * place the pool is not read at all (`unread`): the readers' floor and the
 * readers test cannot be read, and a missing year is never read as no
 * readers (ADR-0175 decision 6). With no Wikivoyage usage build in place the
 * pool is read and says its guides are not (`unreadGuides`), so a missing
 * build is never read as no guide.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../../db/index.js';
import { NOT_WIKIPEDIA } from '../subset/kit.js';
import { termsOf } from '../subset/entities.js';
import { yearCut, type SurroundingsCut, type Surroundings, type SurroundingsTop } from './surroundingsCut.js';
import { yearlyReadersAtRank, yearlyReadersOfMany } from './candidates.js';
import { latestUsage } from '../../dumps/wikivoyage/usageTables.js';
import { layerState } from '../../dumps/osm/layerTables.js';
import { densityNear, densityOf, SphereIndex, surroundingsNear, surroundingsOf } from './surroundingsNeighbourhood.js';
import { countVenues, layerSwapped, streetLines, thinlyLined, venueAreas, venuesAlong, venueLayer, type PoolVenues } from './surroundingsVenues.js';

/** An item as the pool holds it. */
export interface SurroundingsPoolRow {
  qid: string;
  editions: number;
  guideEditions: number;
  /** A year's readers; 0 for an item read in no counted edition. */
  readers: number;
  classes: string[];
  lat: number;
  lon: number;
}

/** One neighbourhood to read: whose places set the references, by the classes that name them. */
export interface SurroundingsGroup {
  /** `all`, the kind's group (`SurroundingsKind.group`, else its name), or `<group>:<type>` (`surroundingsGroupKey`). */
  key: string;
  /** The classes of the group's places; the whole pool for `all`. */
  classes: ReadonlySet<string> | null;
  /** The items of the group beside its classes' instances (`PoolMembers.items`). */
  items?: ReadonlySet<string>;
}

/**
 * What the pool holds: every item of `classes` with a point, and every one of
 * `items` with a point whatever its classes — what an entrance named that the
 * kind decides by the entrance (#2171: Mount Rushmore, typed a mountain, is a
 * monument by English Wikipedia's category). An item of `items` of none of
 * `classes` is measured against the pool's places and is no neighbour of any:
 * the entrance names towns, roads and airports its kind's rule refuses after,
 * and the surroundings of every other place stay what the classes make them.
 */
export interface PoolMembers {
  classes: ReadonlySet<string>;
  items?: ReadonlySet<string>;
  /** The classes of the kinds that read the venues around their places (ADR-0192): the places of these the pool counts venues around. */
  venues?: ReadonlySet<string>;
  /** Whether a place of these classes is read along its line where the layer keeps one (ADR-0194). */
  venueLine?: (classes: readonly string[]) => boolean;
}

/** The pass's surroundings pool, read once: the rows, and each group's surroundings of every row with the cut's languages. */
export interface SurroundingsPool {
  rows: ReadonlyMap<string, SurroundingsPoolRow>;
  /** By group key, the surroundings of each candidate of that group. */
  around: ReadonlyMap<string, ReadonlyMap<string, Surroundings>>;
  /** How long the read took, for the run's log. */
  seconds: number;
  /** Why the pool was not read, when it was not: the rows and the surroundings are then empty. */
  unread?: string;
  /**
   * The readers' floor the pool's year yields (`SurroundingsCut.minReadersRank`,
   * ADR-0184), which the cut reads in place of the count the rank yielded when
   * it was derived (`yearCut`); absent where the pool was not read.
   */
  minReaders?: number;
  /**
   * Why no guide's use is read, when no Wikivoyage usage build is in place:
   * the rows' and the surroundings' guide editions are then no reading, and
   * the tier reads its held places' guides as last read (ADR-0175 decision 6).
   */
  unreadGuides?: string;
  /** The venues around the places of `PoolMembers.venues`, or why none were read; absent where no kind reads them (ADR-0192). */
  venues?: PoolVenues;
  /**
   * The readership year the pool's readers were read over, its first and last
   * month (`2025-12 to 2026-11`), as the run keeps it with the pool's row
   * (`keepSurroundingsPool`); absent where the pool was not read, or the year was not named.
   */
  year?: string;
}

const TABLE = 'surroundings_pool';
/** How many places' densities, and how many candidates' surroundings, are read between two of the run's stop points and status lines. */
const DENSITY_BATCH = 20_000;
const BATCH = 500;
/**
 * The longest the arithmetic holds the event loop before it lets the
 * backend's other work through. Measured by time, not by count: a dense
 * European candidate's 150 km reads many more neighbours than a remote one.
 */
const SLICE_MS = 50;

/** What the pool read reports to its run, and where it lets the run stop it (the pass's runner). */
export interface SurroundingsPoolRun {
  phase: (message: string) => void;
  /** Throws to abandon the run; called before every batch. */
  step: () => Promise<void>;
}

/**
 * A year of readers: each pool item's, and the readers of the item at the
 * floor's rank, null where the year keeps fewer items than the rank; null
 * altogether when no year is read. `year` names it in words.
 */
export type PoolReaders = (qids: readonly string[], rank: number, run?: SurroundingsPoolRun)
  => Promise<{ readers: ReadonlyMap<string, number>; minReaders: number | null; year?: string } | null>;

const yearOfReaders: PoolReaders = async (qids, rank, run) => {
  const read = await yearlyReadersOfMany(qids, '[Surroundings pool]', run?.step);
  if (!read) return null;
  run?.phase('Reading the readers\' floor the year yields...');
  return { readers: read.readers, minReaders: await yearlyReadersAtRank(rank), year: read.year };
};

/** Whether a Wikivoyage usage build is in place, so the guide editions the pool counts are a reading. */
type UsageBuilt = () => Promise<boolean>;

const usageInPlace: UsageBuilt = async () => (await latestUsage()) !== null;

/** Why the pool reads no guide's use, where no usage build is in place. */
const UNREAD_GUIDES = 'No Wikivoyage usage is built, so no guide\'s use is read: the surroundings tier reads the guides of the places it holds '
  + 'as last read, and admits no new place by a guide (ADR-0175 decision 6)';

/**
 * Build the pool of `members` and read every group's candidates' surroundings,
 * in one session that leaves nothing behind.
 */
export async function readSurroundingsPool(
  members: PoolMembers, cut: SurroundingsCut, groups: readonly SurroundingsGroup[], run?: SurroundingsPoolRun,
  readers: PoolReaders = yearOfReaders, usageBuilt: UsageBuilt = usageInPlace,
): Promise<SurroundingsPool> {
  const started = Date.now();
  const client = await pool.connect();
  try {
    run?.phase('Building the surroundings tier\'s pool from the subset...');
    await run?.step();
    // Asked before the pool counts the guides, so the answer is of the usage it counted.
    const guides = await usageBuilt() ? {} : { unreadGuides: UNREAD_GUIDES };
    await createPool(client, members);
    const year = await readPoolReaders(client, readers, cut.minReadersRank, run);
    const minReaders = year?.minReaders;
    if (minReaders === undefined || minReaders === null) {
      const why = minReaders === undefined
        ? 'No year of readers is read, so the surroundings tier\'s readers\' floor and readers test cannot be read'
        : `The year keeps fewer items than the readers' floor's rank (${cut.minReadersRank.toLocaleString('en')}), `
          + 'so the surroundings tier\'s readers\' floor cannot be read (ADR-0184)';
      return { rows: new Map(), around: new Map(), seconds: Math.round((Date.now() - started) / 1000),
        unread: `${why}: the tier is not read this run, and its places keep their standing (ADR-0175 decision 6)` };
    }
    const yearly = yearCut(cut, minReaders);
    const result = await client.query<{
      qid: string; editions: number; guide_editions: number; readers: string; classes: string[]; lat: number; lon: number; of_classes: boolean;
    }>(`SELECT qid, editions, guide_editions, readers, classes, lat, lon, of_classes FROM ${TABLE}`);
    const rowOf = (r: (typeof result.rows)[number]): SurroundingsPoolRow => ({
      qid: r.qid, editions: r.editions, guideEditions: r.guide_editions, readers: Number(r.readers), classes: r.classes, lat: r.lat, lon: r.lon,
    });
    // The neighbours are the classes' items alone; an item named beside them is measured, never a neighbour.
    const list: SurroundingsPoolRow[] = result.rows.filter((r) => r.of_classes).map(rowOf);
    const named: SurroundingsPoolRow[] = result.rows.filter((r) => !r.of_classes).map(rowOf);
    const rows = new Map([...list, ...named].map((row) => [row.qid, row]));
    const index = new SphereIndex(list);
    const density = await densitiesOf(index, yearly, run);
    // The verdict refuses a place under the languages, or under the readers a
    // held place stays at, before it reads the surroundings: none are read for it.
    const floor = yearly.stayReadersShare * yearly.minReaders;
    const around = new Map<string, ReadonlyMap<string, Surroundings>>();
    for (const group of groups) {
      const inGroup = (row: SurroundingsPoolRow) => group.classes === null || row.classes.some((c) => group.classes!.has(c))
        || group.items?.has(row.qid) === true;
      const measured = (row: SurroundingsPoolRow) => row.editions >= yearly.minLanguages && row.readers >= floor && inGroup(row);
      const candidates = list.flatMap((row, i) => (measured(row) ? [i] : []));
      const neighbours = group.classes === null ? undefined : (j: number) => inGroup(list[j]);
      const surroundings = await readSurroundings({ index, list, density }, candidates, yearly, neighbours, run);
      for (const row of named.filter(measured)) {
        surroundings.set(row.qid, surroundingsNear(index, list, density, { ...row, density: densityNear(index, row, yearly.densityNeighbours) }, yearly, neighbours));
      }
      around.set(group.key, surroundings);
    }
    const venues = members.venues?.size ? { venues: await readPoolVenues(client, list, members, yearly, run) } : {};
    await nameTops(around, venues.venues);
    const inWords = year?.year === undefined ? {} : { year: year.year };
    return { rows, around, minReaders, seconds: Math.round((Date.now() - started) / 1000), ...guides, ...venues, ...inWords };
  } finally {
    await client.query(`DROP TABLE IF EXISTS ${TABLE}`).catch(() => undefined);
    client.release();
  }
}

/**
 * Names the best place around by each signal, as the run saw it (#2783): its
 * label in the first of the label service's languages that has one (`termsOf`),
 * read once for the few places that lead anywhere rather than for the pool.
 * The tops are the pool's own, built by this read, so they are named in place.
 */
async function nameTops(around: ReadonlyMap<string, ReadonlyMap<string, Surroundings>>, venues: PoolVenues | undefined): Promise<void> {
  const tops: SurroundingsTop[] = [];
  for (const group of around.values()) {
    for (const near of group.values()) tops.push(...Object.values(near.tops ?? {}));
  }
  if (venues && venues.unread === undefined) {
    for (const area of venues.around.values()) if (area.top) tops.push(area.top);
  }
  const terms = await termsOf([...new Set(tops.map((top) => top.item))]);
  for (const top of tops) top.name = terms.get(top.item)?.label ?? null;
}

async function createPool(client: PoolClient, { classes, items = new Set() }: PoolMembers): Promise<void> {
  await client.query(
    `CREATE TEMP TABLE ${TABLE} AS
     WITH points AS (
       SELECT DISTINCT ON (p.subject) p.subject AS qid,
              (p.value->>'latitude')::float8 AS lat, (p.value->>'longitude')::float8 AS lon
         FROM wikidata_claims p
        WHERE p.property = 'P625' AND p.rank >= 0 AND p.value ? 'latitude'
          AND ((p.value->>'globe') IS NULL OR (p.value->>'globe') LIKE '%/Q2')
        -- an item with two coordinates of one rank takes the same one every run:
        -- a neighbour that moved between reads would move every density around it
        ORDER BY p.subject, p.rank DESC, p.statement_id
     ),
     members AS (
       -- an item of the classes carries the classes it is of, as before; one
       -- named beside them and of none carries every class it has, which the
       -- kind's verdict and the type it is measured among read
       SELECT c.subject AS qid,
              array_agg(DISTINCT c.value_item) FILTER (WHERE c.value_item = ANY($1::text[])) AS own,
              array_agg(DISTINCT c.value_item) AS all_classes
         FROM wikidata_claims c
        WHERE c.property = 'P31' AND c.rank >= 0 AND (c.value_item = ANY($1::text[]) OR c.subject = ANY($3::text[]))
        GROUP BY c.subject
     )
     SELECT e.id AS qid, ed.n AS editions, coalesce(m.own, m.all_classes) AS classes, m.own IS NOT NULL AS of_classes, pt.lat, pt.lon,
            coalesce(g.n, 0) AS guide_editions, 0::bigint AS readers
       FROM wikidata_entities e
       JOIN members m ON m.qid = e.id
       JOIN points pt ON pt.qid = e.id
       -- the editions the runs count (subsetWikipediaEditions): Wikipedia sites alone
       JOIN LATERAL (SELECT count(*)::int AS n FROM wikidata_sitelinks l
                      WHERE l.id = e.id AND l.site LIKE '%wiki' AND l.site <> ALL($2::text[])) ed ON true
       LEFT JOIN (SELECT item, count(DISTINCT site)::int AS n FROM wikivoyage_usage GROUP BY item) g ON g.item = e.id`,
    [[...classes], NOT_WIKIPEDIA, [...items]],
  );
}

/**
 * A year of readers of every pool item with a Wikipedia article, written into
 * the session's pool, and the readers' floor that year yields at `rank`, null
 * where it cannot be read, with the year in words; undefined, with nothing
 * written, when no year is read.
 */
async function readPoolReaders(
  client: PoolClient, readers: PoolReaders, rank: number, run?: SurroundingsPoolRun,
): Promise<{ minReaders: number | null; year?: string } | undefined> {
  const read = (await client.query<{ qid: string }>(`SELECT qid FROM ${TABLE} WHERE editions > 0`)).rows.map((r) => r.qid);
  run?.phase(`Reading a year of readers of the surroundings pool's ${read.length.toLocaleString('en')} items with an article...`);
  const year = await readers(read, rank, run);
  if (!year) return undefined;
  const qids = [...year.readers.keys()];
  await client.query(
    `UPDATE ${TABLE} p SET readers = r.n FROM unnest($1::text[], $2::bigint[]) AS r(qid, n) WHERE p.qid = r.qid`,
    [qids, qids.map((qid) => year.readers.get(qid))],
  );
  return { minReaders: year.minReaders, ...(year.year === undefined ? {} : { year: year.year }) };
}

/**
 * The venues around the pool's places of the classes that read them, every
 * one of them whatever its editions, and the area of each candidate the cut
 * measures: those with the cut's languages and the readers a held place
 * stays at (ADR-0192). Not read where the layer in place keeps no venue.
 */
async function readPoolVenues(
  client: PoolClient, list: readonly SurroundingsPoolRow[], members: PoolMembers, cut: SurroundingsCut, run?: SurroundingsPoolRun,
): Promise<PoolVenues> {
  const readable = venueLayer(await layerState());
  if (readable.unread !== undefined) return { unread: readable.unread };
  const { layer } = readable;
  const classes = members.venues ?? new Set<string>();
  const places = list.filter((row) => row.classes.some((c) => classes.has(c)));
  const counts = await countVenues(client, TABLE, places.map((row) => row.qid), cut.venueRadiusM, run);
  // A street is read along its line where the layer keeps one long enough, in venues per 100 m (ADR-0194); a square, and a street with none, at its point.
  const lined = places.filter((row) => members.venueLine?.(row.classes) === true).map((row) => row.qid);
  const along = await streetLines(client, layer, lined, cut.venueLineM, run);
  // The counts and the lines are read in several statements: a layer swapped in between them would mix two maps.
  const swapped = layerSwapped(layer, await layerState());
  if (swapped) return { unread: swapped };
  const measures = new Map(counts);
  const alongIds = new Set<string>();
  for (const [qid, line] of along) {
    const perHundred = venuesAlong(line, cut.venueLineMinM);
    if (perHundred === null) continue;
    measures.set(qid, perHundred);
    alongIds.add(qid);
  }
  const arteries = new Set([...along].filter(([qid, line]) => alongIds.has(qid) && line.artery).map(([qid]) => qid));
  // Where too few streets around are read along their lines to make a reference, a street is read at its point; an artery stays one.
  const slice = slicer();
  for (const qid of await thinlyLined(places, alongIds, cut, slice)) {
    alongIds.delete(qid);
    measures.set(qid, counts.get(qid) ?? 0);
  }
  const floor = cut.stayReadersShare * cut.minReaders;
  const candidates = new Set(places.filter((row) => row.editions >= cut.minLanguages && row.readers >= floor).map((row) => row.qid));
  return {
    counts: measures, along: new Map([...along].filter(([qid]) => alongIds.has(qid))), arteries,
    around: await venueAreas(places, measures, candidates, cut, { ...run, slice }, alongIds),
  };
}

/** Lets the run's other work through between two batches of the pool's arithmetic, which holds the event loop while it runs. */
const yieldToRun = () => new Promise<void>((resolve) => { setImmediate(resolve); });

/** A clock that says when a slice of arithmetic has held the event loop for `SLICE_MS`, restarted at each yield. */
function slicer(): { due: () => boolean; yield: () => Promise<void> } {
  let since = Date.now();
  return {
    due: () => Date.now() - since >= SLICE_MS,
    yield: async () => { await yieldToRun(); since = Date.now(); },
  };
}

/** Every pool place's density (`densityOf`), by its position in the pool, read in batches the run can stop between. */
async function densitiesOf(index: SphereIndex, cut: SurroundingsCut, run?: SurroundingsPoolRun): Promise<Float64Array> {
  const density = new Float64Array(index.size);
  const slice = slicer();
  for (let i = 0; i < index.size; i += DENSITY_BATCH) {
    await run?.step();
    run?.phase(`Reading how crowded the ground is around the surroundings pool's places: ${i.toLocaleString('en')} of ${index.size.toLocaleString('en')}...`);
    for (let j = i; j < Math.min(index.size, i + DENSITY_BATCH); j++) {
      density[j] = densityOf(index, j, cut.densityNeighbours);
      if (slice.due()) await slice.yield();
    }
  }
  return density;
}

/** The pool as the neighbourhood reads it: its places in order, their tree and their densities. */
interface PoolGeometry {
  index: SphereIndex;
  list: readonly SurroundingsPoolRow[];
  density: Float64Array;
}

/**
 * The surroundings of each of the pool's places at `candidates` (positions in
 * `list`), among the places `inGroup` names (every place when absent): the
 * group of its own density within the radius, and the `best` highest
 * editions, guide editions and readers among the places that carry one,
 * highest first. Read in batches the run can stop between.
 */
async function readSurroundings(
  geometry: PoolGeometry, candidates: readonly number[], cut: SurroundingsCut, inGroup?: (j: number) => boolean,
  run?: SurroundingsPoolRun,
): Promise<Map<string, Surroundings>> {
  const out = new Map<string, Surroundings>();
  const slice = slicer();
  for (let i = 0; i < candidates.length; i += BATCH) {
    // The read takes a while over the world's pool: the run can be stopped
    // between batches, and its status says how far it has come.
    await run?.step();
    run?.phase(`Measuring places against their surroundings: ${i.toLocaleString('en')} of ${candidates.length.toLocaleString('en')}...`);
    for (const at of candidates.slice(i, i + BATCH)) {
      out.set(geometry.list[at].qid, surroundingsOf(geometry.index, geometry.list, geometry.density, at, cut, inGroup));
      if (slice.due()) await slice.yield();
    }
  }
  return out;
}
