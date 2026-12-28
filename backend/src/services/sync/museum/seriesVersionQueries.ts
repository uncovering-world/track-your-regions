/**
 * The one question the swap of a painting series for its versions sends
 * (`seriesVersions.ts`, #1733): which items are the versions of each series.
 */

import { extractQid, isQid } from '../wikidataUtils.js';
import { values, type SparqlFn } from '../wikidataQueries.js';
import { readsSubset } from '../subset/reader.js';
import { subsetSeriesVersions } from '../subset/museum.js';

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
