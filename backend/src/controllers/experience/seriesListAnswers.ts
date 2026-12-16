/**
 * The series question the World Heritage list answers itself (#3080,
 * ADR-0260): *A group of places*, with no curator asked, where at least ten
 * places are offered as the place's parts and at least nine in ten of them are
 * listed components of one World Heritage site. Its parts are those
 * components. On the development catalogue on 2026-12-16 that is three of the
 * 234 open questions: Hadrian's Wall, all 182 of its offered places components
 * of the Frontiers of the Roman Empire; the Upper Germanic-Rhaetian Limes, 220
 * of 220; the Mozu Kofun Group, 19 of 20 components of the Mozu-Furuichi Kofun
 * Group. Zvartnots, whose three offered churches are components of Echmiatsin
 * and Zvartnots, stays with a curator: at three a group is as often wrong.
 *
 * The answer takes the curator's path (`seriesAnswers.ts`): under the place's
 * and every part's lock, the question read open, each part written by its
 * record in the whole, then the answer on the question and in the place's
 * history. What differs is whose word it is. Each part's record is the record
 * of the Wikidata statement that names it a part (`groupStatements`,
 * `writeGroupStatementParts`), keyed by the statement, never a curator's
 * record; the place is not pinned, so its shape follows the parts it now holds
 * (ADR-0255); the question and the history row name no curator and carry what
 * the answer rests on: the site, its components among the places offered, and
 * how many were offered. A curator takes it back from the history as any
 * answer, and a question once taken back, or answered by a curator, is never
 * answered here.
 *
 * A part the curator rules keep apart (a loop, a chain of wholes too deep, a
 * whole another place stands merged into) rolls the whole answer back, and the
 * question waits for a curator, as a curator's answer is refused whole.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../db/index.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import {
  WORLD_HERITAGE_LIST, answerSeriesQuestionFromTheList, curatorHadSeriesQuestionSql, type ListBasis,
} from '../../db/seriesQuestionWriter.js';
import { groupStatements } from '../../services/sync/seriesCandidates.js';
import { writeGroupStatementParts } from '../../services/sync/statementPartWriter.js';
import { placeAfterRelease } from './publishContents.js';
import { namesOf, openQuestion, underLocks, type Outcome } from './seriesAnswers.js';
import { seriesQuestionOpenSql } from './seriesQuestionPredicates.js';

/** The fewest places offered as parts that the list answers a group of: Zvartnots's three are too few. */
export const LIST_MIN_OFFERED = 10;
/** The share of the offered places, in percent, that must be listed components of the one site. */
export const LIST_MIN_PERCENT = 90;

/**
 * Whether the list answers a group of places: `offered` places offered as its
 * parts, `components` of them listed components of one site. The Mozu Kofun
 * Group's 19 of 20 does; a place of 9 components does not, nor 17 of 20.
 */
export function listAnswers(offered: number, components: number): boolean {
  return offered >= LIST_MIN_OFFERED && components * 100 >= offered * LIST_MIN_PERCENT;
}

/**
 * The site most of the question `q`'s offered places are listed components
 * of, the lower id on a tie, and those of them still standing on their own,
 * as `site_id` and `components`.
 */
const listedSiteSql = (q: string): string => `LATERAL (
    SELECT p.whole_id AS site_id, array_agg(p.part_id ORDER BY p.part_id) AS components
      FROM experience_parts p JOIN experiences o ON o.id = p.part_id AND o.merged_into_id IS NULL
     WHERE p.part_id = ANY(${q}.offered_ids) AND p.reason = 'component'
     GROUP BY p.whole_id ORDER BY count(*) DESC, p.whole_id LIMIT 1)`;

/** A question the list may answer, as read: the place, how many places were offered, the site and its components among them. */
interface ListRead {
  experience_id: number;
  offered: number;
  site_id: number;
  components: number[];
}

/** The open questions no curator ever had, which the list answers as they stand now. */
async function answerable(): Promise<ListRead[]> {
  const read = await pool.query<ListRead>(
    `SELECT q.experience_id, cardinality(q.offered_ids) AS offered, s.site_id, s.components
       FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
       CROSS JOIN ${listedSiteSql('q')} s
      WHERE ${seriesQuestionOpenSql('q', 'e')} AND NOT ${curatorHadSeriesQuestionSql('q.experience_id')} AND cardinality(q.offered_ids) >= $1
      ORDER BY q.experience_id`,
    [LIST_MIN_OFFERED],
  );
  return read.rows.filter(row => listAnswers(row.offered, row.components.length));
}

/**
 * Answer every open question the list answers (above), each under its own
 * locks and transaction, then place each group made, as a curator's answer
 * does. Answers how many it answered; one refused, or changed since it was
 * read, is left for a curator, or for the next run, and one that fails is
 * logged and leaves the others to be answered.
 */
export async function answerSeriesFromTheList(): Promise<number> {
  let answered = 0;
  for (const read of await answerable()) {
    try {
      const outcome = await underLocks(read.experience_id, read.components, (client, locks) => answerUnderLock(client, read, locks));
      if (outcome.refusal) {
        console.warn('[Series check] The World Heritage list did not answer experience %d: %s', read.experience_id, outcome.refusal.error);
        continue;
      }
      answered += 1;
      await placeAfterRelease(read.experience_id, 'The World Heritage list answered that experience %d is a group of places');
    } catch (error) {
      console.error('[Series check] The World Heritage list\'s answer to experience %d failed:', read.experience_id, error);
    }
  }
  return answered;
}

/**
 * The answer for the place `read` names, under its locks: the question read
 * open, the components read again and the same as locked, the list's bar met
 * by those a statement names a part, then each part's record, the answer and
 * its history row. The answer's writer refuses a question a curator had since
 * the read, which rolls the records back with it.
 */
async function answerUnderLock(
  client: PoolClient, read: ListRead, locks: Map<number, LockedExperience>,
): Promise<Outcome<null>> {
  const placeId = read.experience_id;
  const changed = { refusal: { status: 409, error: 'the question or its offered places changed since it was read' } };
  const question = await openQuestion(client, placeId);
  if (question === null) return changed;
  const now = await client.query<Pick<ListRead, 'site_id' | 'components'> & { site_name: string }>(
    `SELECT s.site_id, s.components, (SELECT w.name FROM experiences w WHERE w.id = s.site_id) AS site_name
       FROM experience_series_proposals q CROSS JOIN ${listedSiteSql('q')} s WHERE q.id = $1`,
    [question.id],
  );
  const site = now.rows[0];
  const sameAsLocked = site !== undefined && site.site_id === read.site_id
    && site.components.length === read.components.length && site.components.every(id => locks.has(id));
  if (!sameAsLocked) return changed;
  const statements = await groupStatements(client, placeId, site.components);
  const parts = site.components.filter(id => statements.has(id));
  const offered = question.offered_ids.length;
  if (!listAnswers(offered, parts.length)) {
    return { refusal: { status: 409, error: `${parts.length} of ${offered} offered places are components a statement names` } };
  }
  const whole = locks.get(placeId)!;
  const apart = await writeGroupStatementParts(client, whole, parts.map(id => ({ part: locks.get(id)!, statementId: statements.get(id)! })));
  if (apart !== null) return { refusal: { status: 409, error: `the curator rules keep experience ${apart} out of it` } };
  const basis: ListBasis = { siteId: site.site_id, components: parts.length, offered };
  if (await answerSeriesQuestionFromTheList(client, whole, parts, basis) === null) return changed;
  await logCurationAct(client, {
    experienceId: placeId, curatorId: null, action: 'series_question_answered',
    details: {
      proposalId: question.id, answer: 'series', members: await namesOf(client, parts),
      catalogue: WORLD_HERITAGE_LIST, basis: { ...basis, siteName: site.site_name },
    },
  });
  return { result: null };
}
