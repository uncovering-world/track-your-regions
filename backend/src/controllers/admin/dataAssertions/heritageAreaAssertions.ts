/**
 * What must be true of the areas a World Heritage site and its components are
 * given (#2811): UNESCO's own of the property, and Wikidata's of each
 * component, copied by hand from UNESCO's pages. Where they do not fit each
 * other, no check measures by them (`areaFaultsSql`, `db/inscription.ts`), and
 * this one lists the site.
 */

import { areaFaultsSql, type AreaFault } from '../../../db/inscription.js';
import { MEMBERSHIPS } from '../../../db/membership.js';
import { count, hectares, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/** What is wrong with a site's areas, by its cause. */
const SAYS: Record<AreaFault, (row: AssertionRow) => string> = {
  'component-over': (row) => `its part ${text(row, 'part_name')} is given ${hectares(row, 'largest_ha')}, `
    + `more than the property's ${hectares(row, 'property_ha')}`,
  'component-equal': (row) => `its part ${text(row, 'part_name')} is given the whole property's ${hectares(row, 'property_ha')}`,
  'sum-off': (row) => `its parts add up to ${hectares(row, 'components_ha')}, `
    + `and the property is given ${hectares(row, 'property_ha')}`,
  'no-property-area': () => 'its parts are given areas, and the property none to compare them with',
};

/**
 * A serial World Heritage site whose components' areas do not fit the
 * property's, one row a site with the plainest cause, the causes together.
 *
 * A number to watch, since the figures are another's: a slip is corrected in
 * Wikidata, or stands on UNESCO's own page. What `areaFaultsSql` calls a slip
 * is stated there.
 */
const areasThatDoNotAddUp: CatalogueAssertion = {
  id: 'world-heritage-areas-do-not-add-up',
  area: 'places',
  title: "A World Heritage site whose parts' areas do not fit the property's",
  kind: 'watch',
  meaning:
    "One of these sites' areas is wrong or missing, or one area stands for several parts. "
    + 'No check measures an outline by them. '
    + "Where UNESCO's page gives a part another area, correct it in Wikidata, and a later run reads it.",
  sql: `SELECT e.id AS experience_id, e.name AS experience_name, fault.cause, fault.property_ha, fault.largest_ha,
               fault.components_ha, part.name AS part_name
          FROM (${areaFaultsSql()}) fault
          JOIN experiences e ON e.id = fault.site_id
          JOIN ${MEMBERSHIPS} largest ON largest.id = fault.largest_record_id
          JOIN experiences part ON part.id = largest.experience_id
         ORDER BY array_position(ARRAY['component-over', 'component-equal', 'sum-off', 'no-property-area'], fault.cause),
                  e.name, e.id`,
  describe: (row) => `${text(row, 'experience_name')}: ${SAYS[row.cause as AreaFault](row)} (experience ${count(row, 'experience_id')})`,
};

export const heritageAreaAssertions: CatalogueAssertion[] = [areasThatDoNotAddUp];
