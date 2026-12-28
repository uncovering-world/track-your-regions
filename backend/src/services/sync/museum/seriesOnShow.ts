/**
 * The series a reader sees at a museum, asked before its works are written: a
 * version that takes the place of one is shown at once (#1733, ADR-0340).
 */

import { pool } from '../../../db/index.js';
import { linkedForReaderSql, publishedContentSql } from '../../../db/readerPredicates.js';
import type { ProcessedContent } from '../types.js';

/**
 * Which of the series these works stand for (`versionOf`) a reader sees at the
 * museum today: the link offered and published, and the work published. *Dance*
 * on show at MoMA lets *Dance (I)* in with no question, since the version
 * corrects what readers already see there. A series whose link waits, was
 * refused or is withdrawn is not on show, and its version meets the gate as any
 * new work does (ADR-0230). Read once, before the first work is written, as
 * `firstWorksHere` is, and not asked at a museum that takes no version.
 */
export async function seriesOnShowHere(
  experienceId: number, artworks: readonly Pick<ProcessedContent, 'versionOf'>[],
): Promise<ReadonlySet<string>> {
  const series = [...new Set(artworks.flatMap((artwork) => artwork.versionOf ?? []))];
  if (series.length === 0) return new Set();
  const { rows } = await pool.query<{ external_id: string }>(
    `SELECT t.external_id
       FROM experience_treasures et
       JOIN treasures t ON t.id = et.treasure_id
       JOIN experiences e ON e.id = et.experience_id
      WHERE et.experience_id = $1 AND t.external_id = ANY($2::text[])
        AND ${linkedForReaderSql('e', 'et')} AND ${publishedContentSql('t')}`,
    [experienceId, series],
  );
  return new Set(rows.map((row) => row.external_id));
}
