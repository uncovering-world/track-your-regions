/**
 * World views, from the rows their queries answer to the shapes the answers
 * declare (`api/responses/worldViews.ts`, ADR-0066). Each mapper writes the
 * keys its schema names and nothing else a query selects.
 */

import type { DeleteImpact, WorldView } from '../../api/responses/worldViews.js';
import type { WorldViewsRow } from '../../db/schema.generated.js';

/** The columns every world view answer selects, as they are stored, and whether a region of it is drawn as a hull. */
export const WORLD_VIEW_COLUMNS_SQL =
  `id, name, description, source, is_default, is_public, tile_version, source_credit, source_licence, source_adapted,
   EXISTS (SELECT 1 FROM regions r WHERE r.world_view_id = world_views.id AND r.uses_hull) AS has_hull_regions`;

export type WorldViewRow = Pick<
  WorldViewsRow,
  'id' | 'name' | 'description' | 'source' | 'is_default' | 'is_public' | 'tile_version'
  | 'source_credit' | 'source_licence' | 'source_adapted'
> & { has_hull_regions: boolean };

export function worldViewOf(row: WorldViewRow): WorldView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    source: row.source,
    isDefault: row.is_default ?? false,
    isPublic: row.is_public,
    tileVersion: row.tile_version ?? 0,
    hasHullRegions: row.has_hull_regions,
    // Both or neither (`world_views_credit_pair`).
    credit: row.source_credit && row.source_licence
      ? { credit: row.source_credit, licence: row.source_licence, adapted: row.source_adapted }
      : null,
  };
}

export interface DeleteImpactRow {
  region_count: number;
  experience_assignment_count: number;
  user_visit_count: number;
}

export function deleteImpactOf(row: DeleteImpactRow, isDefault: boolean | null, homeless: string[] = []): DeleteImpact {
  return {
    regionCount: row.region_count,
    experienceAssignmentCount: row.experience_assignment_count,
    userVisitCount: row.user_visit_count,
    visitsWithNowhereToGo: homeless,
    isDefault: isDefault ?? false,
  };
}
