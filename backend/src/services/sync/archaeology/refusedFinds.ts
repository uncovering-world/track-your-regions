/**
 * The finds the run's own rule refuses today (#3252): Archaeology's line for
 * the exemption of ADR-0110, taken only at the museums the run does not write
 * (ADR-0339). A work its own rule decided leaves the base of the floor there:
 * Michelangelo's Brutus, made in 1538, is no find, and a floor that counted it
 * as one the run failed to see would hold back every withdrawal at them.
 */

import type { PoolWork } from '../museum/queries.js';
import { belowFameFloor } from '../museum/unwrittenVenues.js';
import { survivorOf } from '../museum/venueGraph.js';
import { fetchWorksByIds } from '../museum/venueSideQueries.js';
import type { HandOver } from '../museum/venueSide.js';
import type { WorkFacts, WorksCollection, WorksCollectorOptions } from '../museum/worksCollector.js';
import type { UnderFloorReader } from '../readershipDoor.js';
import type { QueryRunner } from '../wikidataQueries.js';
import type { CollectedArchaeologyMuseum } from './museumVerdict.js';

/**
 * The reader of the finds under the pool's floor, keeping what it answered
 * (ADR-0165): null where it answered nothing, which is no year of readers read
 * and so no decision about any of them. A run handed no such reader has the
 * pool's floor alone.
 */
export function rememberUnderFloor(read: UnderFloorReader | undefined): {
  read: UnderFloorReader | undefined; named: () => ReadonlySet<string> | null;
} {
  if (!read) return { read, named: () => new Set() };
  let named: ReadonlySet<string> | null = null;
  return {
    read: async (items) => {
      const answer = await read(items);
      named = answer.length ? new Set(answer) : null;
      return answer;
    },
    named: () => named,
  };
}

/**
 * The stored finds placed nowhere today that the run read and its own rule
 * refused: the find rule (`options.keep`, over the facts `options.workFacts`
 * reads), or the pool's fame floor, as Art Museums has it (`belowFameFloor`).
 *
 * Everything else placed nowhere stays in that floor's base, as a find the run
 * may have failed to see: one no row or no class is read of (a deleted item, one
 * the subset does not hold), one the rule takes, one the readership names under
 * the fame floor, and one a museum the run admits would keep whatever the rule
 * says, handed over there (ADR-0102) or a sculpture in a museum of archaeology
 * (ADR-0229): such a museum's holdings were read short.
 */
export async function refusedFinds(run: QueryRunner, input: {
  stored: Record<string, string[]>;
  placedToday: readonly string[];
  options: Pick<WorksCollectorOptions, 'keep' | 'workFacts'>;
  underFloor: ReadonlySet<string> | null;
  museums: readonly Pick<CollectedArchaeologyMuseum, 'qid' | 'nature'>[];
  folds: WorksCollection['folds'];
  handOvers?: ReadonlyMap<string, HandOver>;
  keptInItsMuseum: (work: PoolWork, facts: WorkFacts | undefined) => boolean;
}): Promise<Set<string>> {
  const { stored, options: { keep, workFacts }, underFloor, folds, handOvers } = input;
  const placed = new Set(input.placedToday);
  const unplaced = Object.keys(stored).filter((find) => !placed.has(find));
  if (!unplaced.length || !keep || !workFacts) return new Set();

  const natures = new Map(input.museums.map((museum) => [museum.qid, museum.nature]));
  const keptByAMuseum = (find: string, work: PoolWork, facts: WorkFacts) => (
    (handOvers?.get(find)?.heldIn ?? []).some((venue) => natures.has(survivorOf(folds, venue)))
    || (stored[find].some((venue) => natures.get(venue) === 'archaeological') && input.keptInItsMuseum(work, facts))
  );

  const refused = new Set<string>();
  const rows = await fetchWorksByIds(run, unplaced);
  const facts = await workFacts(run, unplaced);
  for (const find of unplaced) {
    const work = rows.get(find)?.work;
    const read = facts.get(find);
    if (!work || !read?.classes.length) continue;
    if (!keep(work, read) && !keptByAMuseum(find, work, read)) refused.add(find);
  }
  if (underFloor) {
    const below = await belowFameFloor(run.sparql, stored, placed, () => true, () => run.step());
    for (const find of below) if (!underFloor.has(find)) refused.add(find);
  }
  return refused;
}
