/**
 * What Wikidata says of a work that exists more than once (#1733): which items
 * are the versions of a painting series (`seriesVersions.ts`), and what each
 * museum holds of a print or a cast (`workCopies.ts`).
 */

import { extractQid, isQid } from '../wikidataUtils.js';
import { values, type SparqlFn } from '../wikidataQueries.js';
import { readsSubset } from '../subset/reader.js';
import { subsetCommonsCategories, subsetSeriesVersions, subsetWorkCopies } from '../subset/museum.js';
import type { StatedCopy } from './workCopies.js';

/**
 * The items each series names as its parts (`P527`) and the items that name it
 * as what they are part of (`P361`), both at best rank, in item order. Both
 * directions, because Wikidata often states one alone: *Dance* names *Dance II*,
 * which does not name it back. `P144` (based on) is not read, since a copy by
 * another hand states it too. Every branch names the series itself, which the
 * query service asks for (`docs/tech/external-services.md`).
 */
export async function fetchSeriesVersions(sparql: SparqlFn, series: string[]): Promise<Map<string, string[]>> {
  const asked = series.filter(isQid);
  if (!asked.length) return new Map();
  const pairs = readsSubset(sparql) ? await subsetSeriesVersions(asked) : await liveSeriesVersions(sparql, asked);
  const versions = new Map<string, Set<string>>();
  for (const { series: whole, version } of pairs) {
    if (version !== whole) versions.set(whole, (versions.get(whole) ?? new Set()).add(version));
  }
  return new Map([...versions].map(([whole, found]) => [whole, [...found].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)))]));
}

async function liveSeriesVersions(sparql: SparqlFn, asked: string[]): Promise<Array<{ series: string; version: string }>> {
  const rows = await sparql(`
    SELECT DISTINCT ?series ?version WHERE {
      { VALUES ?series { ${values(asked)} } ?series wdt:P527 ?version }
      UNION
      { VALUES ?series { ${values(asked)} } ?version wdt:P361 ?series }
    }`, { kind: 'statements', label: `versions of ${asked.length} painting series` });
  return rows.map((row) => ({ series: extractQid(row.series?.value ?? ''), version: extractQid(row.version?.value ?? '') }))
    .filter((pair) => isQid(pair.series) && isQid(pair.version));
}

/** The copies in the order a museum's own is chosen: the work's statement about it, the work's picture that names it, a copy's item. */
const FROM = ['venue', 'picture', 'copy'];

/**
 * The copies of each work Wikidata ties to a place (`workCopies.ts`, rule 2),
 * the ones that speak first in front, then in item and file order, so that two
 * runs choose alike.
 */
export async function fetchWorkCopies(sparql: SparqlFn, works: string[]): Promise<StatedCopy[]> {
  const asked = works.filter(isQid);
  if (!asked.length) return [];
  if (readsSubset(sparql)) return subsetWorkCopies(asked);
  const from = `VALUES ?w { ${values(asked)} }`;
  const ofPart = (link: string) => `{ ${from} ${link} ?copy ?at ?st . VALUES (?at ?atValue) { (p:P195 ps:P195) (p:P276 ps:P276) }
        ?st ?atValue ?venue ; wikibase:rank ?rank . OPTIONAL { ?copy wdt:P18 ?img } BIND("copy" AS ?from)
        OPTIONAL { ?w p:P527 ?names . ?names ps:P527 ?copy ; pq:P195|pq:P276 ?venue . BIND(true AS ?named) } }`;
  const rows = await sparql(`
    SELECT DISTINCT ?w ?from ?venue ?copy ?img ?named WHERE {
      { ${from} VALUES (?at ?atValue) { (p:P195 ps:P195) (p:P276 ps:P276) }
        ?w ?at ?st . ?st ?atValue ?venue ; pq:P18 ?img ; wikibase:rank ?rank . BIND("venue" AS ?from) }
      UNION
      { ${from} ?w p:P18 ?st . ?st ps:P18 ?img ; pq:P195|pq:P276 ?venue ; wikibase:rank ?rank . BIND("picture" AS ?from) }
      UNION
      ${ofPart('?w wdt:P527 ?copy .')}
      UNION
      ${ofPart('?copy wdt:P361 ?w .')}
      FILTER(?rank != wikibase:DeprecatedRank)
      FILTER NOT EXISTS { ?st pq:P582 ?ended }
    }`, { kind: 'statements', label: `copies of ${asked.length} works` });
  return rows.flatMap((row) => {
    const [work, venue, copy] = [row.w, row.venue, row.copy].map((value) => extractQid(value?.value ?? ''));
    if (!isQid(work) || !isQid(venue)) return [];
    return [{ from: FROM.indexOf(row.from?.value ?? ''), work, venue, item: isQid(copy) ? copy : null, imageUrl: row.img?.value ?? null, named: row.named !== undefined }];
  }).sort((a, b) => a.from - b.from || (a.item ?? '').localeCompare(b.item ?? '', 'en', { numeric: true }) || (a.imageUrl ?? '').localeCompare(b.imageUrl ?? '', 'en'))
    .map(({ from: _from, ...copy }) => copy);
}

/** Each museum's category on Commons (`P373`), without the namespace; a museum that names none is absent. */
export async function fetchCommonsCategories(sparql: SparqlFn, venues: string[]): Promise<Map<string, string>> {
  const asked = venues.filter(isQid);
  if (!asked.length) return new Map();
  if (readsSubset(sparql)) return subsetCommonsCategories(asked);
  const rows = await sparql(`
    SELECT ?v ?category WHERE { VALUES ?v { ${values(asked)} } ?v wdt:P373 ?category }
    ORDER BY DESC(?category)`, { kind: 'statements', label: `Commons categories of ${asked.length} museums` });
  return new Map(rows.flatMap((row) => (row.category ? [[extractQid(row.v?.value ?? ''), row.category.value] as const] : [])));
}
