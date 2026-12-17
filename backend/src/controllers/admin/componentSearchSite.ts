import { pool } from '../../db/index.js';
import { componentRecordSql, recordsAnsweredUnderSql } from '../../db/membership.js';

/** A site a one-site component-item search names, and whether the search has a component to read. */
export interface ComponentSearchSite {
  id: number;
  name: string;
  hasComponents: boolean;
}

/**
 * The site of the source `sourceId` that a one-site search names by its place
 * (`experienceId`) or by its number on the World Heritage List (`listNumber`,
 * #3117), or undefined where the source has none.
 *
 * `hasComponents` asks the two sets the finder reads for one site
 * (`componentItemFinder.ts`): the component records in the site, and the ones
 * the site answers for in another whole (`recordsAnsweredUnderSql`). A part
 * that holds a kind of its own answers for its record in the site, and the
 * finder still reads that record for the site.
 */
export async function readComponentSearchSite(
  sourceId: number, experienceId: number | undefined, listNumber: string | undefined,
): Promise<ComponentSearchSite | undefined> {
  const found = await pool.query<{ id: number; name: string; has_components: boolean }>(
    `SELECT e.id, e.name,
            EXISTS (SELECT 1 FROM source_records c WHERE c.whole_id = e.id AND ${componentRecordSql('c')})
              OR EXISTS (SELECT 1 FROM ${recordsAnsweredUnderSql('e.id', 'a')} WHERE ${componentRecordSql('a')}) AS has_components
       FROM source_records m JOIN experiences e ON e.id = m.experience_id
      WHERE m.source_id = $1 AND m.kind_id IS NOT NULL
        AND (m.experience_id = $2::int OR m.external_id = $3::text)`,
    [sourceId, experienceId ?? null, listNumber ?? null],
  );
  const row = found.rows[0];
  return row && { id: row.id, name: row.name, hasComponents: row.has_components };
}
