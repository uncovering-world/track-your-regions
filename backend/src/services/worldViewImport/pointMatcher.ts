/**
 * Point-based region matcher.
 *
 * Fetches Wikivoyage page wikitext, parses {{marker}} templates for POI
 * coordinates, resolves missing coords via Wikidata P625, then finds GADM
 * divisions containing those points via ST_Contains.
 *
 * Less precise than geoshape matching (score base = 500 vs 1000).
 */

import { z } from 'zod/v4';
import { readActionApiAnswer, wikiMap, wikitextAnswerSchema } from '../actionApiAnswer.js';
import { ANSWER_MEGABYTES } from '../outsideAnswer.js';
import { actionApiFetch } from '../wikimediaApi.js';
import { pool } from '../../db/index.js';
import { parseMarkers, parseGeoTag } from '../wikivoyageExtract/markerParser.js';
import type { ParsedMarker } from '../wikivoyageExtract/markerParser.js';
import { userAgent } from '../../config/userAgent.js';
import { buildCoveringSet, deepestCommonDivisions, type CandidateDivision, type PointDivision } from './pointCovering.js';
import { assertRobotsAllow } from '../robots/robotsSignals.js';

const WIKIVOYAGE_API = 'https://en.wikivoyage.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
const USER_AGENT = userAgent({ bot: true });

export interface ResolvedPoint {
  name: string;
  lat: number;
  lon: number;
  wikidataId: string | null;
}

/** The coordinates items state; that a value is one is tested where it is read. */
const coordinatesAnswerSchema = z.object({
  entities: z.record(z.string(), z.object({
    claims: wikiMap(z.object({
      P625: z.array(z.object({
        mainsnak: z.object({
          datavalue: z.object({ value: z.unknown().optional() }).optional(),
        }).optional(),
      })).optional(),
    }).optional()),
  })).optional(),
});
type WikidataEntities = z.output<typeof coordinatesAnswerSchema>;

async function fetchWikidataP625Batch(qids: string[]): Promise<WikidataEntities> {
  const url = new URL(WIKIDATA_API);
  url.searchParams.set('action', 'wbgetentities');
  url.searchParams.set('ids', qids.join('|'));
  url.searchParams.set('props', 'claims');
  url.searchParams.set('format', 'json');

  await assertRobotsAllow(url.toString());
  const resp = await actionApiFetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT },
  }, { retryHeld: true, timeoutMs: 30000, megabytes: ANSWER_MEGABYTES.wholeItems });
  if (!resp.ok) throw new Error(`Wikidata answered ${resp.status}`);
  return readActionApiAnswer(resp, {
    service: 'Wikidata', schema: coordinatesAnswerSchema, megabytes: ANSWER_MEGABYTES.wholeItems,
  });
}

function extractCoordsFromBatch(
  batch: ParsedMarker[],
  data: WikidataEntities,
  resolved: ResolvedPoint[],
): void {
  if (!data.entities) return;
  for (const m of batch) {
    const entity = data.entities[m.wikidataId!];
    const coord = entity?.claims?.P625?.[0]?.mainsnak?.datavalue?.value as { latitude?: unknown; longitude?: unknown } | undefined;
    if (coord && typeof coord.latitude === 'number' && typeof coord.longitude === 'number') {
      resolved.push({
        name: m.name,
        lat: coord.latitude,
        lon: coord.longitude,
        wikidataId: m.wikidataId,
      });
    }
  }
}

/**
 * Resolve coordinates for parsed markers.
 * Markers with explicit lat/lon are used directly.
 * Markers with only a Wikidata ID get their P625 coordinate claim fetched. An
 * id that is not one names no item, and would have the whole batch refused.
 *
 * `unread` counts the markers Wikidata gave no answer about. They are not
 * markers without a coordinate, so a caller that writes what it found from the
 * points has to stop where there are any.
 */
export async function resolveMarkerCoordinates(markers: ParsedMarker[]): Promise<{ points: ResolvedPoint[]; unread: number }> {
  const resolved: ResolvedPoint[] = [];
  const needsWikidata: ParsedMarker[] = [];
  let unread = 0;

  for (const m of markers) {
    if (m.lat != null && m.lon != null) {
      resolved.push({ name: m.name, lat: m.lat, lon: m.lon, wikidataId: m.wikidataId });
    } else if (m.wikidataId && /^Q\d+$/.test(m.wikidataId)) {
      needsWikidata.push(m);
    }
  }

  for (let i = 0; i < needsWikidata.length; i += 50) {
    const batch = needsWikidata.slice(i, i + 50);
    try {
      extractCoordsFromBatch(batch, await fetchWikidataP625Batch(batch.map(m => m.wikidataId!)), resolved);
    } catch (err) {
      unread += batch.length;
      console.warn(`[PointMatcher] Failed to fetch Wikidata P625 batch:`, err instanceof Error ? err.message : err);
    }
  }

  return { points: resolved, unread };
}

interface RegionImportInfo {
  sourceUrl?: string;
  isLeaf?: boolean;
  parentRegionId?: number | null;
}

interface DivisionConflict {
  type: 'direct' | 'split';
  donorRegionId: number;
  donorRegionName: string;
  donorDivisionId: number;
  donorDivisionName: string;
}

interface ScopeWalkResult {
  scopeDivisionIds: number[];
  scopeAncestorName?: string;
  nextScope?: { ancestorId: number; ancestorName: string };
}

async function loadRegionImportInfo(
  worldViewId: number,
  regionId: number,
): Promise<RegionImportInfo> {
  const regionResult = await pool.query(
    `SELECT ris.source_url, r.is_leaf, r.parent_region_id
     FROM region_import_state ris
     JOIN regions r ON r.id = ris.region_id
     WHERE ris.region_id = $1 AND r.world_view_id = $2`,
    [regionId, worldViewId],
  );
  return {
    sourceUrl: regionResult.rows[0]?.source_url as string | undefined,
    isLeaf: regionResult.rows[0]?.is_leaf as boolean | undefined,
    parentRegionId: regionResult.rows[0]?.parent_region_id as number | null | undefined,
  };
}

/**
 * The article's wikitext, or '' where Wikivoyage has no such page. A read that
 * failed throws: an article nobody read is not one without markers.
 */
async function fetchWikitextForPage(pageTitle: string): Promise<string> {
  const url = new URL(WIKIVOYAGE_API);
  url.searchParams.set('action', 'parse');
  url.searchParams.set('page', pageTitle);
  url.searchParams.set('prop', 'wikitext');
  url.searchParams.set('format', 'json');

  await assertRobotsAllow(url.toString());
  const resp = await actionApiFetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT },
  }, { retryHeld: true, timeoutMs: 30000 });
  if (!resp.ok) throw new Error(`Wikivoyage answered ${resp.status} for "${pageTitle}"`);
  const data = await readActionApiAnswer(resp, {
    service: 'Wikivoyage', schema: wikitextAnswerSchema, megabytes: ANSWER_MEGABYTES.actionApi,
    answered: ['missingtitle'],
  });
  return data.parse?.wikitext?.['*'] ?? '';
}

async function fetchSiblingDivisionIds(
  regionId: number,
  parentRegionId: number | null | undefined,
): Promise<Set<number>> {
  if (parentRegionId == null) return new Set<number>();
  const siblingResult = await pool.query(
    `SELECT rm.division_id
     FROM region_members rm
     JOIN regions r ON r.id = rm.region_id
     WHERE r.parent_region_id = $1 AND r.id != $2`,
    [parentRegionId, regionId],
  );
  return new Set(siblingResult.rows.map(r => r.division_id as number));
}

interface AncestorRow {
  id: number;
  name: string;
  ids: number[] | null;
  hasDivisions: boolean;
}

interface ScopeWalkState {
  result: ScopeWalkResult;
  foundScope: boolean;
  passedRequestedAncestor: boolean;
}

/**
 * Mutate `state` for one ancestor row. Returns true to break out of the loop,
 * false to continue.
 */
function applyAncestorRow(
  row: AncestorRow,
  scopeAncestorId: number | undefined,
  state: ScopeWalkState,
): boolean {
  const skipUntilPassed = scopeAncestorId != null;
  if (skipUntilPassed && !state.passedRequestedAncestor) {
    if (row.id === scopeAncestorId) {
      state.passedRequestedAncestor = true;
      if (row.hasDivisions) {
        state.result.scopeDivisionIds = row.ids!;
        state.result.scopeAncestorName = row.name;
        state.foundScope = true;
      }
    }
    return false;
  }

  if (!state.foundScope && row.hasDivisions) {
    state.result.scopeDivisionIds = row.ids!;
    state.result.scopeAncestorName = row.name;
    state.foundScope = true;
    return false;
  }
  if (state.foundScope && row.hasDivisions) {
    state.result.nextScope = { ancestorId: row.id, ancestorName: row.name };
    return true;
  }
  return false;
}

async function walkScopeAncestors(
  regionId: number,
  scopeAncestorId?: number,
): Promise<ScopeWalkResult> {
  const ancestorResult = await pool.query(`
    WITH RECURSIVE ancestors AS (
      SELECT id, name, parent_region_id, 0 AS depth FROM regions WHERE id = $1
      UNION ALL
      SELECT r.id, r.name, r.parent_region_id, a.depth + 1
      FROM regions r JOIN ancestors a ON r.id = a.parent_region_id
    )
    SELECT a.id, a.name,
      (SELECT array_agg(rm.division_id) FROM region_members rm WHERE rm.region_id = a.id) AS division_ids
    FROM ancestors a
    ORDER BY a.depth
  `, [regionId]);

  const state: ScopeWalkState = {
    result: { scopeDivisionIds: [] },
    foundScope: false,
    passedRequestedAncestor: false,
  };

  for (const raw of ancestorResult.rows) {
    const rowId = raw.id as number;
    if (rowId === regionId) continue;
    const ids = raw.division_ids as number[] | null;
    const row: AncestorRow = {
      id: rowId,
      name: raw.name as string,
      ids,
      hasDivisions: ids != null && ids.length > 0,
    };
    if (applyAncestorRow(row, scopeAncestorId, state)) break;
  }

  return state.result;
}

const DIVISION_CONTAINS_SQL_WITH_SCOPE = `
  WITH RECURSIVE scope_descendants AS (
    SELECT id, parent_id, 0 AS gadm_depth FROM administrative_divisions WHERE id = ANY($3)
    UNION ALL
    SELECT ad.id, ad.parent_id, sd.gadm_depth + 1
    FROM administrative_divisions ad
    JOIN scope_descendants sd ON ad.parent_id = sd.id
  )
  SELECT ad.id, ad.name, ad.parent_id, sd.gadm_depth,
    (WITH RECURSIVE div_ancestors AS (
      SELECT ad.id AS aid, ad.name AS aname, ad.parent_id AS apid, 0 AS lvl
      UNION ALL
      SELECT d.id, d.name, d.parent_id, da.lvl + 1
      FROM administrative_divisions d JOIN div_ancestors da ON d.id = da.apid
    )
    SELECT string_agg(aname, ' > ' ORDER BY lvl DESC) FROM div_ancestors) AS path
  FROM administrative_divisions ad
  JOIN scope_descendants sd ON ad.id = sd.id
  WHERE ad.geom_simplified_medium IS NOT NULL
    AND ST_Contains(ad.geom_simplified_medium, ST_SetSRID(ST_MakePoint($1, $2), 4326))
`;

// Unscoped, a division's depth is its own in GADM and its root is the top of
// its ancestry, so the points under each root are matched on their own. The
// ancestors of a division holding the point come back too: a simplified
// outline can miss a point its child holds (Calvados one Caen holds).
const DIVISION_CONTAINS_SQL_NO_SCOPE = `
  WITH RECURSIVE held AS (
    SELECT ad.id, ad.parent_id FROM administrative_divisions ad
    WHERE ad.geom_simplified_medium IS NOT NULL
      AND ST_Contains(ad.geom_simplified_medium, ST_SetSRID(ST_MakePoint($1, $2), 4326))
    UNION
    SELECT p.id, p.parent_id FROM administrative_divisions p JOIN held h ON p.id = h.parent_id
  )
  SELECT ad.id, ad.name, ad.parent_id, anc.gadm_depth, anc.root_id, anc.path
  FROM held JOIN administrative_divisions ad ON ad.id = held.id
  CROSS JOIN LATERAL (
    WITH RECURSIVE div_ancestors AS (
      SELECT ad.id AS aid, ad.name AS aname, ad.parent_id AS apid, 0 AS lvl
      UNION ALL
      SELECT d.id, d.name, d.parent_id, da.lvl + 1
      FROM administrative_divisions d JOIN div_ancestors da ON d.id = da.apid
    )
    SELECT max(lvl) AS gadm_depth, (array_agg(aid ORDER BY lvl DESC))[1] AS root_id,
      string_agg(aname, ' > ' ORDER BY lvl DESC) AS path
    FROM div_ancestors
  ) anc
`;

/** The divisions that hold each point, one list per point; unscoped, with their ancestors. */
async function collectPointDivisions(
  points: ResolvedPoint[],
  scopeDivisionIds: number[],
): Promise<PointDivision[][]> {
  const useScope = scopeDivisionIds.length > 0;
  const pointHits: PointDivision[][] = [];

  for (const point of points) {
    const result = await pool.query(
      useScope ? DIVISION_CONTAINS_SQL_WITH_SCOPE : DIVISION_CONTAINS_SQL_NO_SCOPE,
      useScope ? [point.lon, point.lat, scopeDivisionIds] : [point.lon, point.lat],
    );
    pointHits.push(result.rows.map(row => ({
      id: row.id as number,
      name: row.name as string,
      parentId: row.parent_id as number | null,
      gadmDepth: row.gadm_depth as number,
      path: row.path as string,
      rootId: useScope ? null : row.root_id as number,
    })));
  }
  return pointHits;
}

async function detectScopeConflicts(
  candidateIds: number[],
  worldViewId: number,
  regionId: number,
): Promise<Map<number, DivisionConflict>> {
  const conflictMap = new Map<number, DivisionConflict>();
  if (candidateIds.length === 0) return conflictMap;

  const conflictResult = await pool.query(`
    WITH RECURSIVE candidate_ancestors AS (
      SELECT ad.id AS candidate_id, ad.id AS ancestor_id, ad.name AS ancestor_name, ad.parent_id, 0 AS depth
      FROM administrative_divisions ad
      WHERE ad.id = ANY($1)
      UNION ALL
      SELECT ca.candidate_id, ad.id, ad.name, ad.parent_id, ca.depth + 1
      FROM administrative_divisions ad
      JOIN candidate_ancestors ca ON ad.id = ca.parent_id
    )
    SELECT DISTINCT ON (ca.candidate_id)
      ca.candidate_id,
      ca.ancestor_id AS donor_division_id,
      ca.ancestor_name AS donor_division_name,
      ca.depth,
      rm.region_id AS donor_region_id,
      r.name AS donor_region_name
    FROM candidate_ancestors ca
    JOIN region_members rm ON rm.division_id = ca.ancestor_id
    JOIN regions r ON r.id = rm.region_id AND r.world_view_id = $2
    WHERE rm.region_id != $3
    ORDER BY ca.candidate_id, ca.depth ASC
  `, [candidateIds, worldViewId, regionId]);

  for (const row of conflictResult.rows) {
    const candidateId = row.candidate_id as number;
    const donorDivisionId = row.donor_division_id as number;
    conflictMap.set(candidateId, {
      type: candidateId === donorDivisionId ? 'direct' : 'split',
      donorRegionId: row.donor_region_id as number,
      donorRegionName: row.donor_region_name as string,
      donorDivisionId,
      donorDivisionName: row.donor_division_name as string,
    });
  }
  return conflictMap;
}

async function loadFilterIds(regionId: number): Promise<{
  rejected: Set<number>;
  existing: Set<number>;
  assigned: Set<number>;
}> {
  const [rejectedResult, existingResult, assignedResult] = await Promise.all([
    pool.query(
      `SELECT division_id FROM region_match_suggestions WHERE region_id = $1 AND rejected = true`,
      [regionId],
    ),
    pool.query(
      `SELECT division_id FROM region_match_suggestions WHERE region_id = $1 AND rejected = false`,
      [regionId],
    ),
    pool.query(
      `WITH RECURSIVE assigned_tree AS (
        SELECT division_id AS id FROM region_members WHERE region_id = $1
        UNION ALL
        SELECT ad.id FROM administrative_divisions ad JOIN assigned_tree at ON ad.parent_id = at.id
      )
      SELECT id AS division_id FROM assigned_tree`,
      [regionId],
    ),
  ]);
  return {
    rejected: new Set<number>(rejectedResult.rows.map(r => r.division_id as number)),
    existing: new Set<number>(existingResult.rows.map(r => r.division_id as number)),
    assigned: new Set<number>(assignedResult.rows.map(r => r.division_id as number)),
  };
}

async function persistPointSuggestions(
  regionId: number,
  isLeaf: boolean | undefined,
  filteredSet: CandidateDivision[],
  conflictMap: Map<number, DivisionConflict>,
): Promise<Array<{ divisionId: number; name: string; path: string; score: number; conflict?: DivisionConflict }>> {
  const newStatus = !isLeaf ? 'suggested' : 'needs_review';
  const suggestions: Array<{ divisionId: number; name: string; path: string; score: number; conflict?: DivisionConflict }> = [];

  // Run the status update + per-suggestion inserts on a single client inside a
  // transaction so a failure mid-loop can't leave match_status updated while
  // only a partial set of region_match_suggestions is written.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE region_import_state SET match_status = $1 WHERE region_id = $2`,
      [newStatus, regionId],
    );
    for (const c of filteredSet) {
      const score = 500; // Point-based is less precise than geoshape
      const conflict = conflictMap.get(c.id);
      suggestions.push({ divisionId: c.id, name: c.name, path: c.path, score, conflict });
      await client.query(
        `INSERT INTO region_match_suggestions (region_id, division_id, name, path, score, conflict_type, donor_region_id, donor_division_id, donor_region_name, donor_division_name)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          regionId, c.id, c.name, c.path, score,
          conflict?.type ?? null, conflict?.donorRegionId ?? null,
          conflict?.donorDivisionId ?? null, conflict?.donorRegionName ?? null,
          conflict?.donorDivisionName ?? null,
        ],
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  return suggestions;
}

async function findRegionPoints(sourceUrl: string, regionId: number): Promise<{ pageTitle: string; points: ResolvedPoint[] }> {
  const titleMatch = sourceUrl.replace('https://en.wikivoyage.org/wiki/', '');
  const pageTitle = decodeURIComponent(titleMatch);
  if (!pageTitle) return { pageTitle: '', points: [] };

  const wikitext = await fetchWikitextForPage(pageTitle);
  if (!wikitext) {
    console.log(`[PointMatcher] No wikitext for "${pageTitle}"`);
    return { pageTitle, points: [] };
  }

  const markers = await resolveMarkerCoordinates(parseMarkers(wikitext));
  // Matched by some of its points, a region would be offered divisions its other
  // points rule out, and the points kept with it would be read as all it has.
  if (markers.unread > 0) {
    throw new Error(`Wikidata did not answer for ${markers.unread} of the markers of "${pageTitle}", so region ${regionId} is not matched by its points`);
  }
  let { points } = markers;
  if (points.length === 0) {
    const geo = parseGeoTag(wikitext);
    if (geo) points = [{ name: pageTitle, lat: geo.lat, lon: geo.lon, wikidataId: null }];
  }

  if (points.length === 0) {
    console.log(`[PointMatcher] No points found for region ${regionId} ("${pageTitle}")`);
    return { pageTitle, points: [] };
  }

  console.log(`[PointMatcher] ${points.length} points for region ${regionId} ("${pageTitle}")`);
  await pool.query(
    `UPDATE region_import_state SET marker_points = $1 WHERE region_id = $2`,
    [JSON.stringify(points.map(p => ({ name: p.name, lat: p.lat, lon: p.lon }))), regionId],
  );
  return { pageTitle, points };
}

/**
 * Match a region to GADM divisions using point-in-polygon containment.
 *
 * Fetches the Wikivoyage page, extracts marker/geo coordinates, then finds
 * GADM divisions containing those points. Under a matched ancestor it offers
 * the shallowest divisions below it that hold a point; with none, the deepest
 * division holding every point (`pointCovering.ts`). Sibling-assigned
 * divisions are left out.
 */
export async function pointMatchRegion(
  worldViewId: number,
  regionId: number,
  scopeAncestorId?: number,
): Promise<{
  found: number;
  suggestions: Array<{ divisionId: number; name: string; path: string; score: number; conflict?: DivisionConflict }>;
  scopeAncestorName?: string;
  nextScope?: { ancestorId: number; ancestorName: string };
}> {
  const { sourceUrl, isLeaf, parentRegionId } = await loadRegionImportInfo(worldViewId, regionId);
  if (!sourceUrl) return { found: 0, suggestions: [] };

  const { points } = await findRegionPoints(sourceUrl, regionId);
  if (points.length === 0) return { found: 0, suggestions: [] };

  const siblingDivisionIds = await fetchSiblingDivisionIds(regionId, parentRegionId);
  const { scopeDivisionIds, scopeAncestorName, nextScope } =
    await walkScopeAncestors(regionId, scopeAncestorId);

  const pointHits = await collectPointDivisions(points, scopeDivisionIds);
  const pointDivisionMap = new Map<number, CandidateDivision>(pointHits.flat().map(d => [d.id, d]));

  const conflictMap = scopeAncestorId != null
    ? await detectScopeConflicts([...pointDivisionMap.keys()], worldViewId, regionId)
    : new Map<number, DivisionConflict>();

  if (pointDivisionMap.size === 0) {
    console.log(`[PointMatcher] No GADM divisions contain any points for region ${regionId}`);
    return { found: 0, suggestions: [], scopeAncestorName, nextScope };
  }

  const coveringSet = scopeDivisionIds.length > 0
    ? buildCoveringSet(pointDivisionMap, new Set(scopeDivisionIds), siblingDivisionIds)
    : deepestCommonDivisions(pointHits).filter(c => !siblingDivisionIds.has(c.id));
  if (coveringSet.length === 0) {
    console.log(`[PointMatcher] No covering set after filtering for region ${regionId}`);
    return { found: 0, suggestions: [], scopeAncestorName, nextScope };
  }

  const { rejected, existing, assigned } = await loadFilterIds(regionId);
  const filteredSet = coveringSet.filter(
    c => !rejected.has(c.id) && !existing.has(c.id) && !assigned.has(c.id),
  );

  if (filteredSet.length === 0) {
    console.log(`[PointMatcher] All candidates already handled for region ${regionId}`);
    return { found: 0, suggestions: [], scopeAncestorName, nextScope };
  }

  const suggestions = await persistPointSuggestions(regionId, isLeaf, filteredSet, conflictMap);
  console.log(`[PointMatcher] ${suggestions.length} suggestions for region ${regionId}: ${suggestions.map(s => s.name).join(', ')}`);
  return { found: suggestions.length, suggestions, scopeAncestorName, nextScope };
}
