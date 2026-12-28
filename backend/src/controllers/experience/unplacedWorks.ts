/**
 * The card of a famous work no place is known to show (#1751, ADR-0345):
 * "Where is this shown?" about the Book of Kells, whose library the catalogue
 * does not hold. It is about no place, so it is a list of its own in the
 * queue's answer and carries none of a place's facts.
 */

import type { UnplacedWorkCard } from '../../api/responses/unplacedWork.js';
import type { ImageCredit } from '../../api/responses/imageCredit.js';
import { pool } from '../../db/index.js';
import { unplacedWorkOpenSql } from './unplacedWorkPredicates.js';

interface UnplacedWorkRow extends Omit<UnplacedWorkCard, 'askedAt' | 'imageCredit'> {
  imageCredit: ImageCredit | null;
  askedAt: Date;
}

/**
 * The cards of the page's questions, by the numbers its order names them with
 * (`unplacedWorksKeysSql`, where the caller's scope was asked). One answered or
 * placed since the page was chosen is left out.
 */
export async function queryUnplacedWorks(keys: readonly number[]): Promise<UnplacedWorkCard[]> {
  if (keys.length === 0) return [];
  const { rows } = await pool.query<UnplacedWorkRow>(
    `SELECT -u.id AS id, u.item, u.name, u.work_type AS type, u.makers, u.image_url AS "imageUrl", u.image_credit AS "imageCredit",
            u.sitelinks_count AS wikipedias, u.stated_at AS "statedAt", s.name AS "sourceName", u.asked_at AS "askedAt"
       FROM unplaced_works u JOIN experience_sources s ON s.id = u.source_id
      WHERE u.id = ANY($1::int[]) AND ${unplacedWorkOpenSql('u')}
      ORDER BY u.id DESC`,
    [keys.map(key => -key)],
  );
  return rows.map(row => ({ ...row, askedAt: row.askedAt.toISOString() }));
}
