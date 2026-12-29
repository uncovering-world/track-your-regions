/**
 * What each museum holds of a work made in several copies from one matrix: the
 * impressions of a print, the casts of a bronze (#1733). It stays one work at
 * all of them (ADR-0225 decision 26), and a museum shows its own copy's picture
 * where Wikidata has one: the Rijksmuseum shows its own *Great Wave*, where all
 * eleven museums showed the impression of the Library of Congress. A museum
 * with no picture of its own keeps the work's, and its link says that this is
 * another copy.
 *
 * The rule:
 *
 * 1. A work is one of these where one of its classes is an edition's
 *    (`editionClasses`), and the run writes it at two venues or more.
 * 2. A museum's own picture is, in this order: the picture that qualifies the
 *    work's statement about that museum (`P195` or `P276` with `P18`); the
 *    work's picture that names the museum (`P18` with `P195` or `P276`); the
 *    picture of a copy with an item of its own (`P527`, or `P361` back) that is
 *    at that museum. An ended statement gives none.
 * 3. Where a museum has no such picture, the work's shared one may still be of
 *    its own copy: Commons files the picture of *St. Jerome in His Study* under
 *    engravings in the Cleveland Museum of Art. So a museum whose Commons
 *    category (`P373`) ends one of the file's categories shows it as its own,
 *    and every other museum as another copy. Where the file could not be read,
 *    nothing is said and the link keeps what it held.
 * 4. A work based on another (`P144`) is none of its copies: Johann Geminger's
 *    *Ritter, Tod und Teufel* in Karlsruhe is his own, after Dürer.
 * 5. A copy hangs in one museum. An item that names two is the copy of the one
 *    the work names beside it, and of neither where the work names none: one
 *    impression of the *Great Wave* (Q28912605) names the Metropolitan and
 *    Chicago, the work says the Metropolitan, and the picture is its.
 * 6. Nothing here places a work: a copy at a museum the run does not write the
 *    work at adds nothing.
 */

import { survivorOf } from './venueGraph.js';
import type { FileCategories } from './pictureHolders.js';
import { fetchCommonsCategories, fetchWorkCopies } from './seriesVersionQueries.js';
import type { WorksCollection } from './worksCollector.js';
import { chunk, unique, type QueryRunner } from '../wikidataQueries.js';
import type { HeldCopy } from '../types.js';

const BATCH = 50;

/** One copy as Wikidata states it: whose, at which entity, its own item where it has one, its picture. */
export interface StatedCopy {
  work: string;
  venue: string;
  item: string | null;
  imageUrl: string | null;
  /** The work names this place beside the copy (`P527` with `P195` or `P276`). */
  named?: boolean;
}

/** What a museum holds of a work: a copy, null for a work that is one original, or undefined where it could not be read. */
export type CopyAt = (work: string, venue: string) => HeldCopy | null | undefined;

/** Whether a copy with an item of its own is at the museum (rule 5), among all that is stated. */
function isThere(copy: StatedCopy & { museum: string }, stated: ReadonlyArray<StatedCopy & { museum: string }>): boolean {
  if (copy.item === null || copy.named) return true;
  const same = stated.filter((other) => other.item === copy.item && other.work === copy.work);
  return same.every((other) => other.museum === copy.museum) || same.some((other) => other.named && other.museum === copy.museum);
}

export async function copiesOf(
  run: QueryRunner,
  { collection, resolver, writtenAt, fileCategories, logPrefix }: {
    collection: Pick<WorksCollection, 'pool' | 'editionClasses' | 'folds'>;
    resolver: WorksCollection['resolver'];
    /** Every venue the run writes a work at, whichever way. */
    writtenAt: (work: string) => readonly string[];
    fileCategories: FileCategories;
    logPrefix: string;
  },
): Promise<CopyAt> {
  const works = [...collection.pool.values()]
    .filter((work) => [work.typeQid, ...(work.classes ?? []).map((cls) => cls.qid)].some((cls) => cls && collection.editionClasses.has(cls)))
    .map((work) => work.qid)
    .filter((work) => unique([...writtenAt(work)]).length > 1);
  if (works.length > 0) run.phase(`Reading which copy each museum holds of ${works.length} prints and casts...`);
  const held = new Map<string, Map<string, HeldCopy>>(works.map((work) => [work, new Map()]));
  for (const batch of chunk(works, BATCH)) {
    await run.step();
    const stated = (await fetchWorkCopies(run.sparql, batch)).flatMap((copy) => {
      const at = resolver.resolve(copy.venue);
      return at === null ? [] : [{ ...copy, museum: survivorOf(collection.folds, at) }];
    });
    for (const { work, museum, item, imageUrl } of stated.filter((copy) => isThere(copy, stated))) {
      const copies = held.get(work);
      if (!copies) continue;
      const before = copies.get(museum);
      copies.set(museum, { item: before?.item ?? item, imageUrl: before?.imageUrl ?? imageUrl });
    }
  }
  const pictured = works.map((work) => collection.pool.get(work)?.imageUrl).filter((url) => url != null);
  const filedUnder = await fileCategories(unique(pictured));
  const named = filedUnder.size === 0 ? new Map<string, string>() : await fetchCommonsCategories(run.sparql, unique(works.flatMap((work) => [...writtenAt(work)])));
  const at = (work: string, venue: string): HeldCopy | null | undefined => {
    const copies = held.get(work);
    if (!copies) return null;
    const copy = copies.get(venue) ?? { item: null, imageUrl: null };
    const shared = collection.pool.get(work)?.imageUrl ?? null;
    if (copy.imageUrl || !shared) return copy;
    const categories = filedUnder.get(shared);
    if (!categories) return undefined;
    const museum = named.get(venue);
    return museum && categories.some((category) => category === museum || category.endsWith(` ${museum}`)) ? { ...copy, imageUrl: shared } : copy;
  };
  const links = works.flatMap((work) => unique([...writtenAt(work)]).map((venue) => at(work, venue)));
  console.log(`${logPrefix} Prints and casts held at several museums: ${works.length}, `
    + `over ${links.length} links, ${links.filter((copy) => copy?.imageUrl).length} of them with a picture of the museum's own, `
    + `${links.filter((copy) => copy === undefined).length} not read`);
  return at;
}
