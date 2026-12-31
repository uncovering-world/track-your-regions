/**
 * Why a museum Archaeology holds a record of is out when the run did not name
 * it (#3887): the National Palace Museum in Taipei, which came in for a find
 * and is no museum of archaeology by any sign. No question of the run names
 * such a museum once its find is shown elsewhere, so its own item is read here
 * and put to the rule's first test, what the museum is.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { fetchEntitiesByIds } from '../publicArt/queries.js';
import { belowLineWhy, type LinePair } from '../sourceLine.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import type { MuseumFacts, MuseumNatureOrVeto } from './museumTest.js';
import type { MuseumRow } from './museums.js';

const BATCH = 50;

/** What the run already reads a museum by, asked of the few it did not name. */
export interface MuseumsReader {
  factsOf: (rows: Map<string, MuseumRow>) => Promise<(qid: string) => MuseumFacts>;
  natureOf: (facts: MuseumFacts) => MuseumNatureOrVeto;
  line: LinePair;
  /** One the category walk named by its article and the read by its id gave none for: what it is goes unjudged (`readMembers`). */
  articleLost: (qid: string) => boolean;
}

/**
 * Why each of the museums is out, by item. One the source answers nothing of,
 * or whose nature and fame would let it in, has no entry: no rule of these
 * keeps it out, and it is not for a reason to say one does.
 */
export async function whyMuseumsOut(run: QueryRunner, qids: readonly string[], read: MuseumsReader): Promise<Map<string, AdmissionWhy>> {
  const rows = new Map<string, MuseumRow>();
  for (const batch of chunk([...qids], BATCH)) {
    await run.step();
    for (const entity of await fetchEntitiesByIds(run, batch, 'museums the run did not name')) rows.set(entity.qid, entity);
  }
  if (rows.size === 0) return new Map();
  const facts = await read.factsOf(rows);
  return new Map([...rows].flatMap(([qid, row]) => {
    const reason = whyOut(read.natureOf(facts(qid)), row.sitelinks, read.line, read.articleLost(qid));
    return reason ? [[qid, reason] as const] : [];
  }));
}

function whyOut(nature: MuseumNatureOrVeto, sitelinks: number, line: LinePair, articleLost: boolean): AdmissionWhy | null {
  if ('veto' in nature) return nature.veto;
  if (nature.nature === 'none' && !articleLost) return nature.naturalHistory ? why('natural-history') : why('not-archaeology-museum', { held: 0 });
  return sitelinks < line.enterSitelinks ? belowLineWhy(sitelinks, line) : null;
}
