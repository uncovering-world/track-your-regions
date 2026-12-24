/**
 * The Catalogue Checks over a place's closures (#2649, ADR-0217 decision 9).
 *
 * A closure with no end is the one mark nothing takes away: one with an end
 * stops showing the day after it (`periodInForceSql`), but "Closed for now"
 * stays until a curator ends it. So does the line of a named part ("Closed: the
 * inside of the pyramid", #3378). A museum closed for renovation reopens, and
 * the catalogue is told by nobody; so a closure nobody has looked at for six
 * months is asked about again.
 */

import { count, text } from './assertion.js';
import type { CatalogueAssertion } from './assertion.js';

/** How long a closure with no end stands before a curator is asked whether it still holds. */
export const OPEN_CLOSURE_RECHECK = '6 months';

const openClosureUnchecked: CatalogueAssertion = {
  id: 'closure-with-no-end-unchecked',
  area: 'places',
  title: 'A closure with no end that nobody has checked for six months',
  kind: 'invariant',
  meaning:
    'Readers see a closed place greyed as "Closed for now" in every list, and a closed part named on the card of a place that is open. '
    + 'Nothing takes either away, and six months on it may have reopened. '
    + 'Check the website, then end the closure in the curate dialog or give it the end it now announces.',
  sql: `SELECT e.id AS experience_id,
               e.name AS experience_name,
               c.ordinal,
               c.part,
               to_char(c.decided_at, 'YYYY-MM-DD') AS decided_on
          FROM place_periods c
          JOIN experiences e ON e.id = c.experience_id
         WHERE c.says = 'closed' AND c.kind_id IS NULL AND NOT c.ended
           AND (c.from_first IS NULL OR c.from_first <= current_day_index())
           AND c.decided_at < now() - interval '${OPEN_CLOSURE_RECHECK}'
         ORDER BY c.decided_at, e.name`,
  describe: row =>
    `${text(row, 'experience_name')}: ${row.part ? text(row, 'part') + ', ' : ''}closed with no end since a curator confirmed it on `
    + `${text(row, 'decided_on')}. Experience ${count(row, 'experience_id')}, closure ${count(row, 'ordinal')}`,
};

export const closureAssertions: CatalogueAssertion[] = [openClosureUnchecked];
