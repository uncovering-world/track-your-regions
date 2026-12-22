/**
 * What the catalogue answered near pairs by itself and a curator reads back
 * (ADR-0291).
 */

import { ON_JEVS_READING, catalogueSureSql, catalogueWordSql } from '../../experience/mergeProposalAnswers.js';
import { CLEAR_OF_DRAWING_M } from '../../experience/sureNearPairs.js';
import { SURE_OTHER_DISTANCE_M } from '../../experience/sureReadings.js';
import { count, text } from './assertion.js';
import type { AssertionRow, CatalogueAssertion } from './assertion.js';

/**
 * A near pair the catalogue answered *two places* on Jev's reading (#3370,
 * ADR-0291): Jev was sure of it, neither place's outline held the other's pin,
 * and nothing on the card spoke for one place. Each row is legitimate by that
 * rule, so it is a watch: the list is where these answers are read back, with
 * what made each. That is the distance the pair was answered at, which a drain
 * leaves on an answered pair; the clause that let it through, which the
 * distance alone tells, since a pair under `SURE_OTHER_DISTANCE_M` passes by
 * the drawing or not at all; and Jev's confidence, off the answer's history
 * row, since a reading asked before or after may be of another question. The World Heritage list's *two places* (ADR-0272) and
 * a curator's are not in it. Measured on the development catalogue on
 * 2026-12-22, before the first run answered any: 85 pairs, each read by hand
 * on #3370 as two places.
 */
const pairAnsweredOnReading: CatalogueAssertion = {
  id: 'near-pair-answered-on-reading',
  area: 'places',
  title: "Two near places the catalogue kept apart on Jev's reading",
  kind: 'watch',
  meaning:
    'Jev was sure these are two places, and they stand apart on the ground. '
    + 'Nothing on their card spoke for one place, so the catalogue answered without a curator. '
    + 'A curator who knows better takes the answer back in the History of the place named first.',
  sql: `SELECT p.place_a AS first_id, a.name AS first_name, p.place_b AS second_id, b.name AS second_name,
               p.distance_m AS metres, p.distance_m >= ${SURE_OTHER_DISTANCE_M} AS apart,
               ${catalogueSureSql('p')} AS confidence
          FROM experience_merge_proposals p
          JOIN experiences a ON a.id = p.place_a
          JOIN experiences b ON b.id = p.place_b
         WHERE p.answer = 'two' AND p.answered_by_catalogue AND ${catalogueWordSql('p')} = '${ON_JEVS_READING}'
         ORDER BY a.name, b.name, p.id`,
  describe: (row: AssertionRow) => {
    const why = row.apart ? `${SURE_OTHER_DISTANCE_M} m or more apart` : `${CLEAR_OF_DRAWING_M} m or more outside the square's or street's drawing`;
    const confidence = row.confidence === null || row.confidence === undefined
      ? '' : `, and Jev is sure at ${Number(row.confidence).toFixed(2)}`;
    return `${text(row, 'first_name')} (#${count(row, 'first_id')}) and ${text(row, 'second_name')} (#${count(row, 'second_id')}). `
      + `They stand ${count(row, 'metres')} m apart${confidence}. Let through: ${why}`;
  },
};

/** The near pairs' watch. */
export const nearPairAssertions: CatalogueAssertion[] = [pairAnsweredOnReading];
