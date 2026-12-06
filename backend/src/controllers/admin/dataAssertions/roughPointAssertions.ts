/**
 * The World Heritage components the list placed only roughly and nobody has
 * placed since (#1853, #1903), by their records: those something says where
 * they may stand, which the *Where is it?* card asks about, and those nothing
 * does, which the queue lists apart to be kept or placed by hand. Both are
 * `watch`: the list gives these coordinates, so their count is expected, and
 * what carries the meaning is the number coming down as curators place them,
 * or one moving from the second list to the first when a pass finds a hint. A
 * component that holds a precise coordinate from another source is not rough
 * (`recordRoughSql`).
 */

import { MEMBERSHIPS, recordAnswererSql } from '../../../db/membership.js';
import { recordRoughSql } from '../../../db/placePins.js';
import { approximatePointAskedSql, approximatePointsOpenSql } from '../../experience/reviewQueuePredicates.js';
import { text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/**
 * The open rough components, `hinted` or not, by their records, on the place
 * whose card asks about them (`recordAnswererSql`), under the card's own
 * guards: what the queue asks, and only that.
 */
const roughPointsSql = (hinted: boolean) => `
  SELECT rec.id AS record_id, pl.name AS point_name, rec.external_id AS external_ref,
         ${recordRoughSql('rec', 'pl')} AS reason, site.id AS site_id, site.name AS site_name
    FROM ${MEMBERSHIPS} rec
    JOIN experiences pl ON pl.id = rec.experience_id
    JOIN experiences site ON site.id = ${recordAnswererSql('rec')}
   WHERE ${approximatePointAskedSql(hinted, 'rec', 'pl')}
     AND ${approximatePointsOpenSql('site', hinted)}
   ORDER BY site.name, rec.external_id, rec.id`;

const describeRoughPoint = (row: AssertionRow): string => {
  const why = text(row, 'reason') === 'shared' ? 'on a coordinate other components share' : 'given to the whole minute';
  return `${text(row, 'site_name')}: ${text(row, 'point_name') || text(row, 'external_ref')} `
    + `(${text(row, 'external_ref')}), ${why}`;
};

const roughPointsWithAHint: CatalogueAssertion = {
  id: 'rough-points-with-a-hint',
  area: 'objects',
  title: 'A World Heritage point placed only roughly, with a hint of where it stands',
  kind: 'watch',
  meaning:
    'The World Heritage list gives these components only to the whole minute, a cell about two kilometres '
    + 'across, or on one point several components share, and something says where they may really stand: '
    + 'an OpenStreetMap object carrying the component\'s number, its own Wikidata item, a candidate, or a '
    + 'namesake nearby. Each is asked on the review page\'s *Where is it?* card. Watch the number come down '
    + 'as curators place them; a jump means a Find component items pass found new hints.',
  sql: roughPointsSql(true),
  describe: describeRoughPoint,
};

const roughPointsWithNoHint: CatalogueAssertion = {
  id: 'rough-points-with-no-hint',
  area: 'objects',
  title: 'A World Heritage point placed only roughly that nothing says more about',
  kind: 'watch',
  meaning:
    'The World Heritage list gives these components only roughly, and nothing the catalogue reads says '
    + 'where else they stand: no map object carries their number, no Wikidata entry or namesake stands '
    + 'near. Readers see the list\'s point. The review page lists them apart, to be kept where the point '
    + 'serves a large area well enough or placed by hand; a point leaves this list when a pass finds it '
    + 'a hint, for the one above.',
  sql: roughPointsSql(false),
  describe: describeRoughPoint,
};

/** The rough components, asked and listed apart. */
export const roughPointAssertions: CatalogueAssertion[] = [roughPointsWithAHint, roughPointsWithNoHint];
