/**
 * Base Layer Importer
 *
 * Reads the administrative base layer (`administrative_divisions`) down to a
 * chosen depth and shapes it as an import tree — one node per division (siblings
 * of one name share one), and one
 * per continent the provider files its country units under.
 *
 * The base layer is whatever provider currently populates that table. Nothing
 * here names one: the shape comes from `parent_id`, and the provider label is
 * passed in by the caller and stored as data.
 *
 * The tree carries names and hierarchy and nothing else. Tagging each node with
 * the division it was read from would let the importer assert the mapping the
 * matcher is supposed to resolve, and resolving it honestly is the point: this
 * import is how the generic pipeline gets exercised by a second source.
 */

import { pool } from '../../db/index.js';
import type { AdministrativeDivisionsRow } from '../../db/schema.generated.js';
import { continentHeadings } from './baseLayerHeadings.js';
import type { ImportTreeNode } from './types.js';

export interface BaseLayerTreeOptions {
  /**
   * Deepest level of the tree to include: 0 is a continent, 1 a country, 2 a
   * country's first divisions, whether the continent is a heading or, in a tree
   * loaded before its provider's levels were kept, a root division. The import endpoint
   * restricts this to 1-3 (`baseLayerImportBodySchema`); nothing below that
   * floor reaches this function in practice.
   */
  maxDepth: number;
}

type DivisionRow = Pick<AdministrativeDivisionsRow, 'id' | 'name' | 'parent_id' | 'provider_continent'> & { depth: number };

/**
 * Read the base layer down to `maxDepth` and shape it as an import tree under a
 * synthetic `World` root (importTree skips the root and promotes its children).
 */
export async function buildBaseLayerTree(options: BaseLayerTreeOptions): Promise<ImportTreeNode> {
  const result = await pool.query<DivisionRow>(`
    WITH RECURSIVE tree AS (
      SELECT id, name, parent_id, provider_continent, CASE WHEN provider_level IS NULL THEN 0 ELSE 1 END AS depth
      FROM administrative_divisions
      WHERE parent_id IS NULL
      UNION ALL
      SELECT d.id, d.name, d.parent_id, d.provider_continent, t.depth + 1
      FROM administrative_divisions d
      JOIN tree t ON d.parent_id = t.id
      WHERE t.depth < $1
    )
    SELECT id, name, parent_id, provider_continent, depth FROM tree ORDER BY depth, name, id
  `, [options.maxDepth]);

  const root: ImportTreeNode = { name: 'World', children: [] };
  // Keyed by division id only to reassemble the hierarchy here; the id is a
  // local detail and never reaches the emitted nodes.
  const nodes = new Map<number, ImportTreeNode>();

  for (const row of result.rows) {
    nodes.set(row.id, { name: row.name, children: [] });
  }

  const headings = new Map<number, ImportTreeNode>();
  for (const [continent, units] of [...continentHeadings(result.rows)].sort(([a], [b]) => a.localeCompare(b))) {
    const heading: ImportTreeNode = { name: continent, children: [] };
    root.children.push(heading);
    for (const id of units) headings.set(id, heading);
  }

  // Siblings of one name are one region, since a region's name is unique under
  // its parent: Belarus's two units named Minsk, the region and the city, are
  // one node, and the matcher gives its region both divisions.
  const siblings = new Map<ImportTreeNode, Map<string, ImportTreeNode>>();
  const place = (row: DivisionRow, above: ImportTreeNode): void => {
    const named = siblings.get(above) ?? new Map<string, ImportTreeNode>();
    siblings.set(above, named);
    const namesake = named.get(row.name);
    if (namesake) {
      nodes.set(row.id, namesake);
      return;
    }
    const node = nodes.get(row.id)!;
    named.set(row.name, node);
    above.children.push(node);
  };

  // Rows are depth-ordered, so a parent is always in the map before its children.
  for (const row of result.rows) {
    if (row.parent_id === null) {
      place(row, headings.get(row.id) ?? root);
      continue;
    }
    const parent = nodes.get(row.parent_id);
    if (!parent) {
      throw new Error(`Base layer division ${row.id} references parent ${row.parent_id}, which is not in the tree`);
    }
    place(row, parent);
  }

  console.log(`[Base Layer Import] Built tree: ${result.rows.length} divisions, depth <= ${options.maxDepth}`);
  return root;
}
