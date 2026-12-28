/**
 * The famous works the run places nowhere, each a question to a curator
 * (#1751, ADR-0345): the Book of Kells, whose item names a library, which is
 * no museum of any sort, a Pollock in a private collection.
 *
 * Left out are the works nobody can see, and what is no movable thing however
 * it is classed: an item with a coordinate of its own says where it stands
 * (Madurodam and the Louisiana are collected as sculpture gardens), and a
 * person is no work (Erasmo of Narni, whose item is typed as his statue too).
 * Left out too is a work traced to a museum that the art test then refuses: a museum shows
 * it, only not one of ours. And a painting series one of whose versions stands in a museum: *The Card
 * Players* is five paintings, and their own items say where each hangs (ADR-0347 decision 2, `seriesVersions.ts`).
 * Whether another kind's run links the work, and whether the item is a place
 * of the catalogue, is asked where the questions are read.
 */

import { pool } from '../../../db/index.js';
import type { UnplacedWork } from '../../../db/unplacedWorkWriter.js';
import { BEST } from '../subset/entities.js';
import { readsSubset } from '../subset/reader.js';
import { chunk, doorOf, values, type Door } from '../wikidataQueries.js';
import { extractQid, isQid } from '../wikidataUtils.js';
import { standing } from './placement.js';
import type { PoolWork, RawStatement } from './queries.js';
import { ICONIC_SITELINKS } from './tier1.js';

const PERSON = 'Q5';
const BATCH = 200;

/** Which of `qids` stand somewhere by a coordinate of their own, or are a person. */
export async function fetchStandingAlone(door: Door, qids: readonly string[]): Promise<Set<string>> {
  const asked = qids.filter(isQid);
  if (!asked.length) return new Set();
  const { sparql, step } = doorOf(door);
  if (readsSubset(sparql)) {
    const { rows } = await pool.query<{ subject: string }>(
      `SELECT DISTINCT c.subject FROM wikidata_claims c
        WHERE c.subject = ANY($1::text[]) AND c.rank >= 0 AND ${BEST('c')}
          AND ((c.property = 'P625' AND c.value ? 'latitude') OR (c.property = 'P31' AND c.value_item = $2))`,
      [asked, PERSON],
    );
    return new Set(rows.map(row => row.subject));
  }
  const alone = new Set<string>();
  for (const batch of chunk(asked, BATCH)) {
    await step();
    const rows = await sparql(`
      SELECT DISTINCT ?e WHERE {
        VALUES ?e { ${values(batch)} }
        { ?e wdt:P625 ?coord } UNION { ?e wdt:P31 wd:${PERSON} }
      }`, { kind: 'edges', label: `which of ${batch.length} works stand by themselves` });
    for (const row of rows) alone.add(extractQid(row.e?.value ?? ''));
  }
  return alone;
}

/** A work placed nowhere before its picture's credit is read: the run asks Commons for every picture at once. */
export type UncreditedWork = Omit<UnplacedWork, 'imageCredit'>;

/** The run's works at the fame line that no venue holds, best known first, but for those named above. */
export async function unplacedWorksOf(door: Door, collection: {
  pool: ReadonlyMap<string, PoolWork>;
  statements: ReadonlyMap<string, RawStatement[]>;
  /** Where each work is placed, whatever kind of venue holds it. */
  placed: Readonly<Record<string, string[]>>;
  unseen: Readonly<Record<string, unknown>>;
}, labelOf: (qid: string) => string | undefined): Promise<UncreditedWork[]> {
  const homeless = [...collection.pool.values()].filter(work => work.sitelinks >= ICONIC_SITELINKS
    && !collection.placed[work.qid]?.length && !collection.unseen[work.qid]);
  const alone = await fetchStandingAlone(door, homeless.map(work => work.qid));
  return homeless.filter(work => !alone.has(work.qid)).sort((a, b) => b.sitelinks - a.sitelinks).map(work => ({
    item: work.qid,
    name: work.label,
    type: work.type,
    makers: work.creators,
    imageUrl: work.imageUrl,
    sitelinks: work.sitelinks,
    statedAt: [...new Set(standing(collection.statements.get(work.qid) ?? [])
      .map(statement => (statement.venue === null ? undefined : labelOf(statement.venue)))
      .filter(name => name !== undefined))],
  }));
}
