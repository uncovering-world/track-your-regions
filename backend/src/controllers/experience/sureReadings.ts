/**
 * The catalogue's answer to a component candidate Jev is sure of (#1408,
 * ADR-0264): a candidate Jev read as the same place as its component, with a
 * confidence of at least `SURE_READING`, is accepted without a curator when
 * nothing on its card speaks against it:
 * - no curator took it back (`taken_back_at`), and no heritage register
 *   disagrees with it;
 * - its item holds no other part of the site (`candidateHoldsSql`), is no
 *   part of another site (`candidateOtherSitesSql`), and carries no reference
 *   of another component (`referenceCarriersSql`);
 * - no other open candidate of its component is exact or read as the same
 *   place, and its item is proposed for no other component of the site.
 *
 * The reading is the component-items card's own (`itemReadingSql`), never the
 * *Where is it?* card's reading of the candidate as a hint: that question asks
 * where the component stands, has no *part of* or *contains*, and is not the
 * one the line was measured on.
 *
 * Measured on the development catalogue on 2026-12-17, after a pass read
 * every open candidate: of the 103 candidates this rule takes, 102 were the
 * component and one was the whole the component stands in (the Weissenhof
 * Estate for Le Corbusier's houses in it); below 0.9, eight of 126 were
 * another object, a part or a whole. Measured again on jev-1.16.0 on
 * 2026-12-18 (#3142), every stored reading asked anew: 169 readings cross the
 * line, 76 of them new; of those, 74 were the component, one the complex the
 * component stands in (Herrenchiemsee for its New Palace) and one a district
 * that is the historic centre (Graz's Innere Stadt). 1.16 leaves the
 * Weissenhof Estate under the line. The acceptance goes through the
 * curator's writer, as the exact rule's does (`acceptBySite`), and is taken
 * back the same way.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS, recordAnswererSql } from '../../db/membership.js';
import { candidateHoldsSql } from '../../db/placeWholes.js';
import { COMPONENT_ITEM_QUESTION_VERSION } from './componentItemSuggestions.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { candidateOtherSitesSql, referenceCarriersSql } from '../../db/componentItemSites.js';
import { itemReadingSql } from './candidateReading.js';
import type { CandidateKey } from './componentItemAnswers.js';
import { acceptBySite, type AcceptanceRun, type ExactAcceptance, type Queryable } from './exactCandidates.js';
import { openProposalSql } from './reviewQueuePredicates.js';

/** The confidence from which Jev's *same* is the catalogue's answer (ADR-0264). */
export const SURE_READING = 0.9;

/**
 * The models the line was measured on (ADR-0264): jev-1.14.0 on #1408, and
 * jev-1.16.0, the model the client now asks, on #3142. A reading another model
 * gave stays a hint until the line is measured again on that model's answers.
 */
export const MEASURED_MODELS: readonly string[] = ['jev-1.14.0', 'jev-1.16.0'];

/** The component-items question version the line was measured on (`COMPONENT_ITEM_QUESTION_VERSION`). */
export const MEASURED_QUESTION = 5;

/** The open candidates the rule accepts, by the place that answers for their components (`recordAnswererSql`). */
async function sureCandidates(siteId?: number, db: Queryable = pool): Promise<Map<number, CandidateKey[]>> {
  const result = await db.query<{ site_id: number; record_id: number; wikidata_item: string }>(
    `WITH open AS (
       SELECT ${recordAnswererSql('rec')} AS site_id, rec.whole_id, p.id, p.record_id, p.wikidata_item, p.exact,
              p.register_disagrees, p.taken_back_at, ${itemReadingSql('p', true)} AS reading,
              ${candidateHoldsSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${candidateOtherSitesSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${referenceCarriersSql('p', 'rec')} = '[]'::jsonb AS unwarned
         FROM experience_component_item_proposals p
         JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
         JOIN experiences pl ON pl.id = rec.experience_id
        WHERE ${openProposalSql('p', 'rec', 'pl')})
     SELECT c.site_id, c.record_id, c.wikidata_item FROM open c
      WHERE c.reading->>'judgement' = 'same' AND (c.reading->>'confidence')::float >= $2
        AND c.reading->>'model' = ANY($3::text[])
        AND c.unwarned AND c.taken_back_at IS NULL AND NOT c.register_disagrees
        AND ($1::int IS NULL OR c.site_id = $1 OR c.whole_id = $1)
        AND NOT EXISTS (SELECT 1 FROM open other
                         WHERE other.record_id = c.record_id AND other.id <> c.id
                           AND (other.exact OR other.reading->>'judgement' = 'same'))
        AND NOT EXISTS (SELECT 1 FROM open other
                         WHERE other.wikidata_item = c.wikidata_item AND other.record_id <> c.record_id
                           AND other.whole_id = c.whole_id)
      ORDER BY c.site_id, c.id`,
    [siteId ?? null, SURE_READING, MEASURED_MODELS],
  );
  const bySite = new Map<number, CandidateKey[]>();
  for (const row of result.rows) {
    bySite.set(row.site_id, [...(bySite.get(row.site_id) ?? []), { recordId: row.record_id, item: row.wikidata_item }]);
  }
  return bySite;
}

/**
 * Accept every candidate Jev is sure of and nothing speaks against, as the
 * catalogue's answer (`reading`). Nothing on a deployment without Jev, or
 * while the component-items question is worded otherwise than the one the
 * line was measured on.
 */
export async function acceptSureReadings(siteId?: number, run: AcceptanceRun = {}): Promise<ExactAcceptance> {
  // Without Jev the deployment records nothing on its readings, stored ones included.
  if (!jevConfigured() || COMPONENT_ITEM_QUESTION_VERSION !== MEASURED_QUESTION) {
    return { accepted: 0, sites: 0, leftForNextPass: 0 };
  }
  return acceptBySite(sureCandidates, 'reading', run, siteId);
}
