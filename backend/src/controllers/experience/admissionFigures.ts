/**
 * The figures a kind's rule weighed a membership by (#2650, #2179): what a
 * curator reads under the refused and the arriving card, the place against
 * the bar and against the kind.
 *
 * GET /api/experiences/review/admission-figures/:membershipId
 *
 * Answered only for a membership whose place the caller may be shown, a 404
 * otherwise, as the kind neighbours' read does.
 *
 * - **The place**: what the rule read where its code carries the figures
 *   (`below-world-bars`, `admitted-by-a-mark`), so Aqua Claudia's card shows
 *   the 24 editions and 45,185 readers the run refused it at; otherwise the
 *   membership's fame as last measured (`membership_fame`), its readers and
 *   guide's mark only where a reading is dated (ADR-0175 decision 6).
 * - **The bars**: the world tier's of the run that last saw the membership
 *   (`last_seen_sync_log_id`), the run that judged it; none where that run read
 *   no pool.
 * - **The kind's median**: over the kind's memberships readers are offered,
 *   measured, computed per read: a curator's read is rare, and Places of
 *   worship, the largest kind, holds about 8,700, at which size the read was
 *   measured on #2680.
 */

import type { z } from 'zod/v4';
import type { AdmissionCode, AdmissionEvidence } from '@tyr/shared/admission';
import type { AdmissionFigures } from '../../api/responses/admissionFigures.js';
import { pool } from '../../db/index.js';
import { FAME, MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { notFound } from '../../middleware/errorHandler.js';
import { yearInWordsSql } from '../../services/sync/places/worldMemory.js';
import type { guideArticlesParamSchema } from '../../types/guideArticlesSchema.js';
import { shownToCallerSql, type CallerParams } from './partRecordRead.js';

/** Something that answers a query: the pool, or a client inside a transaction. */
interface Queryable {
  query: typeof pool.query;
}

/** The codes whose evidence holds the place's figures as the rule read them (`worldBars.ts`). */
const FIGURED: readonly AdmissionCode[] = ['below-world-bars', 'admitted-by-a-mark'];

interface FiguresRow {
  admission_code: AdmissionCode | null;
  admission_evidence: AdmissionEvidence | null;
  wikipedia_editions: number | null;
  readers: number | null;
  readers_read: boolean;
  guide_editions: number | null;
  guides_read: boolean;
  item: string | null;
  wikipedia_url: string | null;
  bars: AdmissionFigures['bars'];
  median: { editions: number | null; readers: number | null; places: number };
}

const asCount = (value: unknown): number | null => (typeof value === 'number' ? value : null);
const asMark = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

/** The place's figures: the rule's reading where its code carries one, else the fame as last measured. */
function placeOf(row: FiguresRow): AdmissionFigures['place'] {
  if (row.admission_code !== null && FIGURED.includes(row.admission_code) && row.admission_evidence) {
    const read = row.admission_evidence;
    return {
      editions: asCount(read.editions), readers: asCount(read.readers),
      guide: asMark(read.guide), atlas: asMark(read.atlas), heritage: asMark(read.heritage),
    };
  }
  return {
    editions: row.wikipedia_editions,
    readers: row.readers_read ? row.readers : null,
    guide: row.guides_read && row.guide_editions !== null ? row.guide_editions > 0 : null,
    atlas: null,
    heritage: null,
  };
}

/** The bar of a signal of the pool `p`, its value or null. */
const barSql = (signal: string) => `(SELECT b.value FROM experience_sync_bars b
                WHERE b.sync_log_id = p.sync_log_id AND b.tier = p.tier AND b.signal = '${signal}')`;

/**
 * The membership's figures, its run's bars and its kind's median, through `db`
 * so a spec can measure it inside a transaction it rolls back. `caller` is
 * asked of the place as the neighbours' read asks it; null where none is found.
 */
export async function readAdmissionFigures(
  db: Queryable, membershipId: number, caller: Express.User,
): Promise<AdmissionFigures | null> {
  const asked: CallerParams = { user: '$1', admin: '$3::boolean' };
  // $1 the caller, $2 the membership, $3 whether an admin asks.
  const found = await db.query<FiguresRow>(
    `WITH asked AS (
       SELECT m.id, m.kind_id, m.admission_code, m.admission_evidence, m.last_seen_sync_log_id,
              CASE WHEN m.external_id ~ '^Q[0-9]+$' THEN m.external_id END AS item, e.wikipedia_url,
              f.wikipedia_editions, f.readers, f.readers_read_at IS NOT NULL AS readers_read,
              f.guide_editions, f.guides_read_at IS NOT NULL AS guides_read
         FROM ${MEMBERSHIPS} m
         JOIN experiences e ON e.id = m.experience_id
         LEFT JOIN ${FAME} f ON f.membership_id = m.id
        WHERE m.id = $2 AND m.kind_id IS NOT NULL AND ${shownToCallerSql('e', asked)}
     )
     SELECT asked.*,
            (SELECT json_build_object('editions', ${barSql('editions')}, 'readers', ${barSql('readers')},
                                      'guidedReaders', ${barSql('guided_readers')}, 'year', ${yearInWordsSql('p')})
               FROM experience_sync_pools p
              WHERE p.sync_log_id = asked.last_seen_sync_log_id AND p.tier = 'world'
                AND ${barSql('editions')} IS NOT NULL) AS bars,
            (SELECT json_build_object(
                      'editions', percentile_cont(0.5) WITHIN GROUP (ORDER BY nf.wikipedia_editions),
                      'readers', percentile_cont(0.5) WITHIN GROUP (ORDER BY nf.readers) FILTER (WHERE nf.readers_read_at IS NOT NULL),
                      'places', count(*))
               FROM ${MEMBERSHIPS} n
               JOIN ${FAME} nf ON nf.membership_id = n.id
              WHERE n.kind_id = asked.kind_id AND ${membershipOfferedSql('n')}) AS median
       FROM asked`,
    [caller.id, membershipId, caller.role === 'admin'],
  );
  const row = found.rows[0];
  if (!row) return null;
  return {
    place: placeOf(row),
    bars: row.bars,
    median: row.median.places > 0 ? row.median : null,
    item: row.item,
    wikipediaUrl: row.wikipedia_url,
  };
}

export async function getAdmissionFigures(
  { params: { membershipId }, caller }: { params: z.output<typeof guideArticlesParamSchema>; caller: Express.User },
): Promise<AdmissionFigures> {
  const figures = await readAdmissionFigures(pool, membershipId, caller);
  if (!figures) throw notFound('Membership not found');
  return figures;
}
