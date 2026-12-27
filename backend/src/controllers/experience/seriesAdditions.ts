/** Candidate facts come exclusively from the last series check. A save locks
 * that question, then reserves the same item keys a concurrent import uses. */
import type { PoolClient } from 'pg';
import type { SeriesCandidates } from '../../api/responses/seriesQuestion.js';
import { pool } from '../../db/index.js';
import { insertCuratedExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { CURATOR_SCOPED_REGIONS_CTE } from '../../middleware/auth.js';
import { createError } from '../../middleware/errorHandler.js';
import { seriesItemSql } from '../../services/sync/seriesCandidates.js';
import { resolveExperienceScope } from './experienceScope.js';
import { shownToCallerSql, wikidataPartsOfferedSql } from './partRecordRead.js';
import { writeIdentifierVerdict } from './placeIdentifierVerdictWriter.js';
import { seriesQuestionOpenSql } from './seriesQuestionPredicates.js';

type Caller = Pick<Express.User, 'id' | 'role'>;
type Candidate = SeriesCandidates['candidates'][number];
type Row = Candidate & { version: string; region: number | null };
const changed = () => createError('The parts changed. Reload the question and review the current list.', 409);

/** New places have no kind to confer source scope. Regional scope is tested
 * against the actual point, using the same leaf lookup as placement. */
async function candidates(db: Pick<PoolClient, 'query'>, id: number, caller: Caller, selected: string[] | null) {
  const who = { user: '$1' as const, admin: '$3::boolean' };
  const result = await db.query<Row>(`${CURATOR_SCOPED_REGIONS_CTE},
    facts AS MATERIALIZED (
      SELECT a.*, (extract(epoch from q.read_at)*1000000)::bigint::text AS version,
             q.offered_ids, row_number() OVER (ORDER BY a.item)::int AS n
        FROM experience_series_proposals q JOIN experiences e ON e.id = q.experience_id
        CROSS JOIN LATERAL jsonb_to_recordset(q.named_parts) a(
          item text, label text, latitude float8, longitude float8, parent text, redirected boolean, aliases text[])
       WHERE e.id = $2 AND ${seriesQuestionOpenSql('q','e')} AND a.parent = ${seriesItemSql('e')}
         AND ($4::text[] IS NULL OR a.item = ANY($4))),
    authority AS (
      SELECT $3::boolean OR EXISTS (SELECT 1 FROM curator_assignments WHERE user_id = $1 AND scope_type = 'global') AS broad),
    points AS (
      SELECT array_agg(n ORDER BY n) ids, array_agg(ST_Point(longitude, latitude, 4326) ORDER BY n) pts
        FROM facts WHERE NOT (SELECT broad FROM authority) AND latitude IS NOT NULL AND longitude IS NOT NULL),
    scoped AS (
      SELECT h.point_id, min(h.region_id) AS region FROM points
        CROSS JOIN (SELECT DISTINCT r.world_view_id FROM regions r JOIN curator_scoped_regions c ON c.id = r.id) w
        CROSS JOIN LATERAL point_regions(points.ids, points.pts, w.world_view_id) h
        JOIN curator_scoped_regions s ON s.id = h.region_id GROUP BY h.point_id)
    SELECT f.item, f.label, f.latitude, f.longitude, f.version, s.region, o.id AS "memberId",
           CASE WHEN o.id IS NOT NULL THEN NULL
                WHEN pi.experience_id IS NOT NULL THEN 'Already referenced in the catalogue. Review its identity first.'
                WHEN f.redirected THEN 'Redirected item. Review the current item first.'
                WHEN nullif(trim(f.label), '') IS NULL OR length(f.label) > 500 THEN 'No usable name'
                WHEN f.latitude IS NULL OR f.longitude IS NULL OR abs(f.latitude)>90 OR abs(f.longitude)>180
                  THEN 'No usable coordinates'
                WHEN NOT (SELECT broad FROM authority) AND s.region IS NULL THEN 'Unavailable in your scope'
           END AS reason
      FROM facts f JOIN experiences e ON e.id = $2
      LEFT JOIN scoped s ON s.point_id = f.n
      LEFT JOIN LATERAL (SELECT p.experience_id, p.identifies FROM place_identifiers p
                           JOIN experiences visible ON visible.id = p.experience_id AND ${shownToCallerSql('visible', who)}
                          WHERE p.scheme = 'wikidata' AND p.value = ANY(array_prepend(f.item, f.aliases))
                          ORDER BY p.identifies DESC, p.experience_id LIMIT 1) pi ON true
      LEFT JOIN experiences o ON pi.identifies AND o.id = pi.experience_id AND ${wikidataPartsOfferedSql('f','e','o',who)}
     ORDER BY f.item`, [caller.id, id, caller.role === 'admin', selected]);
  return result.rows;
}

export async function getSeriesCandidates({ params: { id }, caller }: {
  params: { id: number }; caller: Express.User;
}): Promise<SeriesCandidates> {
  const scope = await resolveExperienceScope(caller.id, caller.role, id, 'place');
  if (!scope.permitted) throw createError('This place is outside your curator scope', 403);
  const rows = await candidates(pool, id, caller, null);
  if (!rows.length) throw changed();
  return {
    version: rows[0].version,
    candidates: rows.map(({ item, label, latitude, longitude, memberId, reason }) =>
      ({ item, label, latitude, longitude, memberId, reason })),
  };
}

/** The registry verdict survives removal from the group. A subsequent run
 * can join the same place, including its visit history, by this item. */
export async function addSelectedPlaces(
  client: PoolClient, id: number, caller: Caller, additions: { version: string; items: string[] },
  locks: Map<number, LockedExperience>, regions: Map<number, number | null>,
): Promise<number[]> {
  const items = [...new Set(additions.items)].sort();
  // The check stores redirect keys alongside the facts. Never ask a workbench
  // table during review, including when reserving identities for an import.
  const aliases = await client.query<{ value: string }>(
    `SELECT unnest(a.aliases) AS value FROM experience_series_proposals q
       CROSS JOIN LATERAL jsonb_to_recordset(q.named_parts) a(item text, aliases text[])
      WHERE q.experience_id = $1 AND a.item = ANY($2::text[])`, [id, items]);
  const keys = [...items, ...aliases.rows.map(r => r.value)];
  await client.query("SELECT lock_place_identifiers('wikidata', $1::text[])", [keys]);
  const conflict = await client.query(
    "SELECT 1 FROM place_identifiers WHERE scheme = 'wikidata' AND value = ANY($1::text[]) LIMIT 1", [keys]);
  if (conflict.rowCount) throw changed();
  const rows = await candidates(client, id, caller, items);
  if (rows.length !== items.length || rows.some(r => r.version !== additions.version || r.reason || r.memberId)) throw changed();
  const created: number[] = [];
  for (const row of rows) {
    const place = await insertCuratedExperience(client, {
      name: row.label, latitude: row.latitude, longitude: row.longitude, createdBy: caller.id,
      description: null, imageUrl: null, tags: null, metadata: null, address: null,
      // The name and the coordinate are the item's, which a source that lists it may correct.
      claims: [],
    });
    await writeIdentifierVerdict(client, {
      experienceId: place.id, scheme: 'wikidata', value: row.item, verdict: 'identifies',
      userId: caller.id, note: 'Confirmed as a part of a group from Wikidata',
    });
    locks.set(place.id, place);
    regions.set(place.id, row.region);
    created.push(place.id);
  }
  return created;
}
