/**
 * The works only a curator hangs somewhere (#3741, ADR-0345): the statues of
 * Rahotep and Nofret, added to the Egyptian Museum in Cairo by hand, which no
 * source places there. No run offers them, so none would bring what Wikidata
 * corrects of them later. The run of the source whose record a curator hung the
 * work on reads them by id once its own writes are done, and writes each through
 * the gate every work goes through: what a curator changed stays theirs, and
 * where the work hangs is not touched.
 *
 * A work a run places anywhere today is that run's to read, and so is one this
 * run has just written: a curator's placement stays theirs once Wikidata places
 * the work there too, so the placement alone does not say it. A typed-in work has
 * no item to follow.
 */

import { pool } from '../../../db/index.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import { creditsForRun } from '../commonsCredits.js';
import { readStoredTreasureCredits } from '../imageCredit.js';
import { readsSubset } from '../subset/reader.js';
import type { AfterItemsOutcome, SyncRunContext } from '../syncContract.js';
import type { ProcessedContent, SyncProgress } from '../types.js';
import { chunk, type QueryRunner, type SparqlFn } from '../wikidataQueries.js';
import { delay, isQid, SPARQL_DELAY_MS } from '../wikidataUtils.js';
import { rewriteStoredWorks } from './treasureWriter.js';
import { fetchWorksByIds } from './venueSideQueries.js';
import { withArticles } from './workArticles.js';
import { toContent } from './worksCollector.js';

/** Works per question about what they are. */
const BATCH = 50;

/** A work, and the place whose card says what the run proposes of it. */
interface HungWork { work: string; type: string; experienceId: number; place: string; placeName: string }

/** The works a curator hung on this source's records that no run places anywhere and this one has not written, each once, at its first place. */
async function curatorWorks(sourceId: number, syncLogId: number | null): Promise<HungWork[]> {
  const { rows } = await pool.query<HungWork>(
    `SELECT DISTINCT ON (t.id) t.external_id AS work, t.treasure_type AS type,
            e.id AS "experienceId", m.external_id AS place, e.name AS "placeName"
       FROM experience_treasure_placements p
       JOIN experience_treasures et ON et.id = p.link_id AND et.missing_since IS NULL
       JOIN treasures t ON t.id = et.treasure_id
       JOIN ${MEMBERSHIPS} m ON m.id = p.membership_id
       JOIN experiences e ON e.id = et.experience_id
      WHERE p.evidence = 'curator' AND m.source_id = $1 AND t.external_id ~ '^Q[1-9][0-9]*$'
        -- Every work a run writes is stamped, changed or not. One a curator touched meanwhile waits for the next run.
        AND NOT EXISTS (SELECT 1 FROM experience_sync_logs run WHERE run.id = $2 AND t.updated_at >= run.started_at)
        AND NOT EXISTS (
          SELECT 1 FROM experience_treasure_placements run
            JOIN experience_treasures shown ON shown.id = run.link_id AND shown.missing_since IS NULL
           WHERE shown.treasure_id = t.id AND run.evidence <> 'curator')
      ORDER BY t.id, et.id`,
    [sourceId, syncLogId],
  );
  return rows;
}

/** What Wikidata says of each work now, in the type the catalogue holds it under; one it does not answer for is left out. */
async function readAgain(run: QueryRunner, hung: readonly HungWork[]): Promise<Map<string, ProcessedContent>> {
  const read = new Map<string, ProcessedContent>();
  const typeOf = new Map(hung.map(({ work, type }) => [work, type]));
  for (const batch of chunk([...typeOf.keys()], BATCH)) {
    await run.step();
    for (const [qid, { work }] of await fetchWorksByIds(run, batch)) {
      if (!isQid(work.label)) read.set(qid, toContent({ ...work, type: typeOf.get(qid)! }));
    }
  }
  await withArticles(run, [...read.values()]);
  return read;
}

/**
 * Bring what Wikidata says today to the works a curator hung on this source's
 * records, and answer what moved at each place. Asks nothing where there are
 * none; the door is opened only then.
 */
export async function followCuratorWorks(
  source: { id: number; logPrefix: string }, openDoor: () => Promise<SparqlFn>,
  progress: SyncProgress, context: Pick<SyncRunContext, 'dryRun' | 'syncLogId' | 'readAt'>,
): Promise<AfterItemsOutcome[]> {
  if (context.dryRun) return [];
  const hung = await curatorWorks(source.id, context.syncLogId);
  if (hung.length === 0) return [];
  const sparql = await openDoor();
  const read = await readAgain({
    sparql,
    phase: (message) => { progress.statusMessage = message; },
    // The pause spares the query service; the subset is our own database.
    step: () => (readsSubset(sparql) ? Promise.resolve() : delay(SPARQL_DELAY_MS)),
  }, hung);
  const credits = {
    fetched: await creditsForRun([...read.values()].map((work) => work.imageUrl), progress),
    stored: await readStoredTreasureCredits(),
  };
  const places = new Map<number, { externalId: string; nameSnapshot: string; works: ProcessedContent[] }>();
  for (const { work, experienceId, place, placeName } of hung) {
    const now = read.get(work);
    if (!now) continue;
    const at = places.get(experienceId) ?? { externalId: place, nameSnapshot: placeName, works: [] };
    at.works.push(now);
    places.set(experienceId, at);
  }
  const answered: AfterItemsOutcome[] = [];
  for (const [experienceId, { works, ...at }] of places) {
    try {
      const changed = await rewriteStoredWorks(experienceId, works, credits, { sourceId: source.id, syncLogId: context.syncLogId });
      answered.push({ experienceId, ...at, contents: { treasures: { added: [], withdrawn: [], returned: [], changed } } });
    } catch (error) {
      console.error('%s The works a curator added at %s could not be written:', source.logPrefix, at.nameSnapshot, error);
      answered.push({ experienceId, ...at, error: error instanceof Error ? error.message : String(error) });
    }
  }
  const unread = hung.filter(({ work }) => !read.has(work)).map(({ work }) => work);
  console.log('%s Works a curator added: %d, %d of them read again%s', source.logPrefix, hung.length, read.size,
    unread.length > 0 ? `; not answered for: ${unread.join(', ')}` : '');
  return answered;
}
