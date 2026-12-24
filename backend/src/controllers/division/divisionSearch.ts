/**
 * Division search operations
 */

import type { z } from 'zod/v4';
import type { DivisionSearchResults } from '../../api/responses/divisions.js';
import { pool } from '../../db/index.js';
import { divisionSearchResultOf, type DivisionRow } from './divisionAnswerRows.js';
import { FOCUS_JSON_COLUMNS } from './focusColumns.js';
import type { searchQuerySchema } from '../../types/index.js';

/** One match, as the search's final SELECT lists it. */
type DivisionSearchRow = DivisionRow & { path: string; relevance_score: number };

/** How a name is matched: by the letters typed, or, where nothing holds them, by how alike it is (a typo). */
type MatchMode = 'letters' | 'alike';

/** A parameter written as `name_normalized` is: lower case, without accents. */
const normalized = (param: string): string => `lower(immutable_unaccent(${param}))`;

/**
 * The divisions that match, the best first, cut to the limit.
 *
 * Every match has a score, and the score needs only `name_normalized` of the
 * division and of the divisions above it, with the length of its name as it is
 * written (`ß` is two letters once normalized), so the walk up carries that alone,
 * once for each parent however many of its children match. The rest of a
 * division, its path as a reader sees it included, is read for the rows the
 * cut keeps: "an" matches a quarter of GADM's divisions, and twenty are shown.
 * The match reads `idx_admin_div_name_norm_trgm`. The walk's `LIMIT 1` keeps it
 * on the primary key: the planner cannot tell how many rows a level holds, and
 * reads the whole table at each of the seven otherwise.
 *
 * `$1` is the whole query, `$2` the limit and `$3` onward the terms.
 */
function searchSql(mode: MatchMode, termCount: number): string {
  const terms = Array.from({ length: termCount }, (_, i) => normalized(`$${i + 3}`));
  const whole = normalized('$1');
  const allInPath = terms.map((term) => `path LIKE ${term}`).join(' AND ');
  const matches = mode === 'letters'
    ? terms.map((term) => `name_normalized LIKE ${term}`).join(' OR ')
    : `name_normalized % ${whole} AND similarity(name_normalized, ${whole}) > 0.3`;
  return `
    WITH RECURSIVE matched AS MATERIALIZED (
      SELECT id, parent_id, name_normalized AS name, length(name) AS letters
        FROM administrative_divisions
       WHERE ${matches}
    ),
    up AS (
      SELECT p.id AS parent, p.name_normalized AS path, p.parent_id, 2 AS depth
        FROM administrative_divisions p
       WHERE p.id IN (SELECT parent_id FROM matched)
      UNION ALL
      SELECT up.parent, above.name_normalized || ' > ' || up.path, above.parent_id, up.depth + 1
        FROM up
       CROSS JOIN LATERAL (
         SELECT name_normalized, parent_id FROM administrative_divisions WHERE id = up.parent_id LIMIT 1
       ) above
    ),
    placed AS (
      SELECT m.id AS target_id, m.name, m.letters, concat(up.path || ' > ', m.name) AS path, coalesce(up.depth, 1) AS depth
        FROM matched m
        LEFT JOIN up ON up.parent = m.parent_id AND up.parent_id IS NULL
    ),
    best AS (
      SELECT target_id,
             CASE WHEN name = ${whole} THEN 1000 ELSE 0 END
             + CASE WHEN name LIKE ${whole} || '%' THEN 500 ELSE 0 END
             ${mode === 'alike' ? `+ (similarity(name, ${whole}) * 400)::int` : ''}
             + CASE WHEN path LIKE '%' || ${whole} || '%' THEN 300 ELSE 0 END
             + CASE WHEN name LIKE '%' || ${whole} || '%' THEN 200 ELSE 0 END
             + CASE WHEN ${allInPath} THEN 100 ELSE 0 END
             + GREATEST(10 - depth, 0) * 10
             + GREATEST(20 - letters, 0) * 2 AS relevance_score
        FROM placed
       ${mode === 'letters' ? `WHERE ${allInPath}` : ''}
       ORDER BY relevance_score DESC, target_id
       LIMIT $2
    )
    SELECT d.id, d.name, d.parent_id, d.has_children, shown.path, best.relevance_score, ${FOCUS_JSON_COLUMNS}
      FROM best
      JOIN administrative_divisions d ON d.id = best.target_id
      CROSS JOIN LATERAL (
        WITH RECURSIVE above AS (
          SELECT d.name::text AS path, d.parent_id
          UNION ALL
          SELECT a.name || ' > ' || above.path, a.parent_id
            FROM above
            JOIN administrative_divisions a ON a.id = above.parent_id
        )
        SELECT path FROM above WHERE parent_id IS NULL
      ) shown
     ORDER BY best.relevance_score DESC, d.id`;
}

/**
 * Search the divisions by name: every term of the query stands in the
 * division's path and at least one in its name, accents and case apart. Where
 * nothing matches, the names most like the query are answered.
 *
 * Ranking (higher = better):
 * - The name is the query: +1000
 * - The name starts with the query: +500
 * - The name is like the query (the fallback only): +0-400
 * - The path contains the query: +300
 * - The name contains the query: +200
 * - Every term stands in the path: +100
 * - A shorter path (countries before cities): +0-90
 * - A shorter name: +0-40
 */
export async function searchDivisions(
  { query: { query, limit, worldViewId } }: { query: z.output<typeof searchQuerySchema> },
): Promise<DivisionSearchResults> {
  const inputQuery = query.trim();

  if (inputQuery.length < 2) return [];

  const terms = inputQuery.split(/\s+/).filter(t => t.length > 0).map((term) => `%${term}%`);
  const found = async (mode: MatchMode): Promise<DivisionSearchRow[]> =>
    (await pool.query<DivisionSearchRow>(searchSql(mode, terms.length), [inputQuery, limit, ...terms])).rows;

  const byLetters = await found('letters');
  const sorted = byLetters.length > 0 ? byLetters : await found('alike');

  // Usage counts in the world view asked about (the schema defaults it to 1)
  const usageCounts: Record<number, number> = {};
  const usedAsSubdivisionCount: Record<number, number> = {};
  const hasUsedSubdivisions: Record<number, boolean> = {};

  if (sorted.length > 0) {
    const divisionIds = sorted.map(d => d.id);

    // Get direct usage counts
    const usageResult = await pool.query(`
      SELECT
        rm.division_id,
        COUNT(DISTINCT rm.region_id) as usage_count
      FROM region_members rm
      JOIN regions r ON rm.region_id = r.id
      WHERE r.world_view_id = $1
        AND rm.division_id = ANY($2::int[])
      GROUP BY rm.division_id
    `, [worldViewId, divisionIds]);

    for (const row of usageResult.rows) {
      usageCounts[row.division_id] = parseInt(row.usage_count);
    }

    // Check if this division is a descendant of any division that's included in a region
    // (i.e., used as a subdivision of another included division)
    const usedAsSubdivisionResult = await pool.query(`
      WITH RECURSIVE ancestors AS (
        -- Start with the searched divisions
        SELECT id, parent_id, id as original_id
        FROM administrative_divisions
        WHERE id = ANY($2::int[])

        UNION ALL

        -- Recursively get all ancestors (go up the tree)
        SELECT parent.id, parent.parent_id, a.original_id
        FROM administrative_divisions parent
        JOIN ancestors a ON parent.id = a.parent_id
        WHERE a.parent_id IS NOT NULL
      )
      SELECT
        a.original_id as division_id,
        COUNT(DISTINCT rm.region_id) as ancestor_usage_count
      FROM ancestors a
      JOIN region_members rm ON rm.division_id = a.id
      JOIN regions r ON rm.region_id = r.id
      WHERE r.world_view_id = $1
        AND a.id != a.original_id  -- Exclude self (direct usage is counted separately)
      GROUP BY a.original_id
    `, [worldViewId, divisionIds]);

    for (const row of usedAsSubdivisionResult.rows) {
      usedAsSubdivisionCount[row.division_id] = parseInt(row.ancestor_usage_count);
    }

    // Check if any subdivisions (at any level) are used
    const subdivisionUsageResult = await pool.query(`
      WITH RECURSIVE all_subdivisions AS (
        -- Direct children of the searched divisions
        SELECT id, parent_id
        FROM administrative_divisions
        WHERE parent_id = ANY($2::int[])

        UNION ALL

        -- Recursively get all descendants
        SELECT ad.id, ad.parent_id
        FROM administrative_divisions ad
        JOIN all_subdivisions s ON ad.parent_id = s.id
      )
      SELECT DISTINCT
        -- Find the root parent from our search results
        (
          WITH RECURSIVE ancestors AS (
            SELECT id, parent_id FROM administrative_divisions WHERE id = sub.id
            UNION ALL
            SELECT ad.id, ad.parent_id
            FROM administrative_divisions ad
            JOIN ancestors a ON ad.id = a.parent_id
          )
          SELECT id FROM ancestors WHERE id = ANY($2::int[]) LIMIT 1
        ) as root_division_id
      FROM all_subdivisions sub
      WHERE EXISTS (
        SELECT 1 FROM region_members rm
        JOIN regions r ON rm.region_id = r.id
        WHERE r.world_view_id = $1 AND rm.division_id = sub.id
      )
    `, [worldViewId, divisionIds]);

    for (const row of subdivisionUsageResult.rows) {
      if (row.root_division_id) {
        hasUsedSubdivisions[row.root_division_id] = true;
      }
    }
  }

  return sorted.map(d => divisionSearchResultOf(d, {
    usageCount: usageCounts[d.id] || 0,
    usedAsSubdivisionCount: usedAsSubdivisionCount[d.id] || 0,
    hasUsedSubdivisions: hasUsedSubdivisions[d.id] || false,
  }));
}
