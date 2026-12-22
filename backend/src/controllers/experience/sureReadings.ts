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
 * Weissenhof Estate under the line. Measured again on question version 6
 * (#3179), which tells Jev what a later building on the component's ground
 * is and what makes a name the component's own: 211 readings cross the line
 * where version 5 put 174, none of those 174 is read otherwise, four of them
 * fall under the line, and the 39 it adds that no earlier check had read were
 * each the component, 28 of them components of the beech forests read as
 * the reserve or the forest of their name.
 *
 * The opposite answer (#3139, ADR-0271): a candidate Jev read as another
 * place, at the same line, standing `SURE_OTHER_DISTANCE_M` or more from its
 * component, is refused without a curator when nothing on its card speaks for
 * it: no warning, as above, no curator took it back, and none of the card's
 * evidence that it is the component — not exact, no register code that agrees
 * with the site's other candidates, not found by the component's own number
 * under another inscription, and not stating it is part of the site under the
 * component's own name (where the card says Jev disagrees with the evidence).
 * Read by hand on jev-1.16 on 2026-12-19: of the 15 readings of another place
 * at 0.9 or more, none was the component; the four that were a building
 * standing on or in the component (a cathedral over a legionary camp, a church
 * on a watchtower, an abbey over a camp, a palace inside a historic centre)
 * all stood within 82 m, and nine of the ten readings of another place stood
 * 157 m or more away. Question version 6 (#3179) reads those four as a part
 * of the component or a wider place holding it, and the nine readings of
 * another place it puts over the line standing apart were all read by hand
 * there: eight of the ten another place, and Pöchlarn's Burgerturm.
 *
 * Both answers go through the curator's writer, as the exact rule's does
 * (`answerBySite`), and are taken back from the history the same way.
 */

import { pool } from '../../db/index.js';
import { MEMBERSHIPS, recordAnswererSql } from '../../db/membership.js';
import { candidateHoldsSql } from '../../db/placeWholes.js';
import { COMPONENT_ITEM_QUESTION_VERSION } from './componentItemSuggestions.js';
import { jevConfigured } from '../../services/jev/jevClient.js';
import { candidateOtherSitesSql, referenceCarriersSql } from '../../db/componentItemSites.js';
import { itemReadingSql } from './candidateReading.js';
import type { CandidateAnswer } from './componentItemController.js';
import type { ProposalAnswer } from './componentItemAnswers.js';
import { answerBySite, type AcceptanceRun, type ExactAcceptance, type Queryable } from './exactCandidates.js';
import { openProposalSql } from './reviewQueuePredicates.js';

/**
 * The confidence from which Jev's word is the catalogue's answer: its *same*, or
 * its *another place* standing apart, of a component candidate (ADR-0264,
 * ADR-0271), and its *two places* of a near pair (`sureNearPairs.ts`, ADR-0291).
 */
export const SURE_READING = 0.9;

/**
 * How far from its component a candidate Jev is sure is another place must
 * stand to be refused (ADR-0271): the buildings standing on or in a component
 * that Jev read as another place all stood within 82 m. Two near places Jev is
 * sure of stand apart at the same distance (ADR-0291).
 */
export const SURE_OTHER_DISTANCE_M = 150;

/**
 * The models the acceptance was measured on (ADR-0264): jev-1.14.0 on #1408,
 * and jev-1.16.0, the model the client now asks, on #3142. A reading another
 * model gave stays a hint until the line is measured again on that model's
 * answers.
 */
export const MEASURED_MODELS: readonly string[] = ['jev-1.14.0', 'jev-1.16.0'];

/**
 * The models the refusal was measured on (ADR-0271): jev-1.16.0, whose every
 * reading of another place was read by hand on #3139. jev-1.14.0's were not.
 */
export const MEASURED_REFUSAL_MODELS: readonly string[] = ['jev-1.16.0'];

/**
 * The component-items question version both lines were measured on (`COMPONENT_ITEM_QUESTION_VERSION`):
 * version 6, every stored reading of version 5 asked with both on jev-1.16.0 on 2026-12-20
 * (#3179). None of the 174 the old question read as the same place at the line was read
 * otherwise, and every one the new question adds over it was read by hand and was the
 * component; its readings of another place over the line, standing apart, are some of those
 * read by hand on #3139.
 */
export const MEASURED_QUESTION = 6;

/** A candidate Jev is sure is its component, and nothing on the card speaks against (ADR-0264). */
const SURE_SAME = `c.reading->>'judgement' = 'same' AND (c.reading->>'confidence')::float >= $2
        AND c.reading->>'model' = ANY($3::text[])
        AND c.unwarned AND c.taken_back_at IS NULL AND NOT c.register_disagrees
        AND NOT EXISTS (SELECT 1 FROM open other
                         WHERE other.record_id = c.record_id AND other.id <> c.id
                           AND (other.exact OR other.reading->>'judgement' = 'same'))
        AND NOT EXISTS (SELECT 1 FROM open other
                         WHERE other.wikidata_item = c.wikidata_item AND other.record_id <> c.record_id
                           AND other.whole_id = c.whole_id)`;

/**
 * A candidate Jev is sure is another place, standing apart from its component,
 * and nothing on the card speaks for (ADR-0271): no warning, and none of the
 * evidence the card shows for it.
 */
const SURE_OTHER = `c.reading->>'judgement' = 'other' AND (c.reading->>'confidence')::float >= $2
        AND c.reading->>'model' = ANY($4::text[]) AND c.distance_m >= $5
        AND c.unwarned AND c.taken_back_at IS NULL
        AND NOT c.exact AND NOT (c.register_code IS NOT NULL AND NOT c.register_disagrees)
        AND c.basis <> 'numbered' AND NOT (c.basis = 'part_of' AND c.name_similarity >= 1)`;

/** The open candidates the rule answers and its answer, by the place that answers for their components (`recordAnswererSql`). */
export async function sureAnswers(siteId?: number, db: Queryable = pool): Promise<Map<number, CandidateAnswer[]>> {
  const result = await db.query<{ site_id: number; record_id: number; wikidata_item: string; answer: ProposalAnswer }>(
    `WITH open AS (
       SELECT ${recordAnswererSql('rec')} AS site_id, rec.whole_id, p.id, p.record_id, p.wikidata_item, p.exact,
              p.register_code, p.register_disagrees, p.taken_back_at, p.distance_m, p.basis, p.name_similarity,
              ${itemReadingSql('p', true)} AS reading,
              ${candidateHoldsSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${candidateOtherSitesSql('p.wikidata_item', 'rec')} = '[]'::jsonb
                AND ${referenceCarriersSql('p', 'rec')} = '[]'::jsonb AS unwarned
         FROM experience_component_item_proposals p
         JOIN ${MEMBERSHIPS} rec ON rec.id = p.record_id
         JOIN experiences pl ON pl.id = rec.experience_id
        WHERE ${openProposalSql('p', 'rec', 'pl')})
     SELECT c.site_id, c.record_id, c.wikidata_item,
            CASE WHEN c.reading->>'judgement' = 'same' THEN 'accepted' ELSE 'refused' END AS answer
       FROM open c
      WHERE ($1::int IS NULL OR c.site_id = $1 OR c.whole_id = $1)
        AND ((${SURE_SAME}) OR (${SURE_OTHER}))
      ORDER BY c.site_id, c.id`,
    [siteId ?? null, SURE_READING, MEASURED_MODELS, MEASURED_REFUSAL_MODELS, SURE_OTHER_DISTANCE_M],
  );
  const bySite = new Map<number, CandidateAnswer[]>();
  for (const row of result.rows) {
    bySite.set(row.site_id, [
      ...(bySite.get(row.site_id) ?? []), { recordId: row.record_id, item: row.wikidata_item, answer: row.answer },
    ]);
  }
  return bySite;
}

/**
 * Answer every candidate Jev is sure of and nothing on its card speaks
 * against, as the catalogue's answer (`reading`): the same place accepted,
 * another place standing apart refused. Nothing on a deployment without Jev,
 * or while the component-items question is worded otherwise than the one the
 * line was measured on.
 */
export async function answerSureReadings(siteId?: number, run: AcceptanceRun = {}): Promise<ExactAcceptance> {
  // Without Jev the deployment records nothing on its readings, stored ones included.
  if (!jevConfigured() || COMPONENT_ITEM_QUESTION_VERSION !== MEASURED_QUESTION) {
    return { accepted: 0, refused: 0, sites: 0, leftForNextPass: 0 };
  }
  return answerBySite(sureAnswers, 'reading', run, siteId);
}
