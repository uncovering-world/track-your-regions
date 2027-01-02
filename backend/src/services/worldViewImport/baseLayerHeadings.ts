/**
 * The continents a base-layer world view groups its countries under.
 *
 * A continent is no unit of the base layer (#2982): the provider files each
 * country unit under one, and a list of 263 countries is read by it. The tree
 * builder writes a heading as a node above its countries, and the matcher knows
 * it for one, so neither takes the continent Antarctica for the unit Antarctica.
 */

import type { AdministrativeDivisionsRow } from '../../db/schema.generated.js';

type CountryUnitRow = Pick<AdministrativeDivisionsRow, 'id' | 'name' | 'provider_continent'>;

/**
 * Each continent with the ids of its country units. One whose only unit bears
 * its own name (Australia) is no heading: the country stands by itself.
 */
export function continentHeadings(rows: readonly CountryUnitRow[]): Map<string, number[]> {
  const headings = new Map<string, number[]>();
  const bearsItsName = new Set<string>();
  for (const { id, name, provider_continent: continent } of rows) {
    if (!continent) continue;
    const filed = headings.get(continent);
    if (filed) filed.push(id);
    else headings.set(continent, [id]);
    if (name === continent) bearsItsName.add(continent);
  }
  for (const continent of bearsItsName) {
    if (headings.get(continent)?.length === 1) headings.delete(continent);
  }
  return headings;
}
