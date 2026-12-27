/**
 * The photos of Commons taken beside a point the kept copy was looked through
 * for (`workbench.commons_files`, `db/init/24-commons-files.sql`, ADR-0332),
 * each with how it is filed: what `photoLives.ts` reads beside a marker with no
 * words, and `placePhoto.ts` beside a place that has no picture. A run reads
 * the copy and asks Commons for none of it.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { CommonsFilesRow } from '../../../db/schema.generated.js';
import { latestFiles } from '../../dumps/commonsFiles/fileTables.js';
import { NEAR_M, type SoughtPoint } from '../../dumps/commonsFiles/keeping.js';

/** A photo beside a point: its title on Commons, without the namespace, how far off it was taken, and how it is filed. */
export interface NearPhoto {
  file: string;
  distanceM: number;
  categories: string[];
}

/** The same with what says whether it is a photograph, and large enough. */
export type SizedPhoto = NearPhoto & Pick<CommonsFilesRow, 'mime' | 'width' | 'height'>;

/** Refuses the run while the copy is not held whole (ADR-0334): read as it is, it would say of every place that no photo is taken there. */
export async function needCommonsCopy(): Promise<void> {
  if ((await latestFiles())?.readable) return;
  throw new Error('The copy of the pictures on Wikimedia Commons is missing or not whole: start its build under Public Dumps, then start this sync again');
}

/**
 * The photos within `NEAR_M` of each point, nearest first, by its ref. A point the copy
 * was not looked through for, or that stood elsewhere when it was, is missing: its photos
 * are unread, and never "no photo".
 */
export async function photosBeside(points: readonly SoughtPoint[]): Promise<Map<string, SizedPhoto[]>> {
  if (points.length === 0) return new Map();
  const { rows } = await pool.query<{ ref: string; photos: SizedPhoto[] }>(
    `SELECT s.name AS ref,
            COALESCE(jsonb_agg(jsonb_build_object('file', f.title, 'distanceM', near.metres, 'categories', f.categories,
                                                  'mime', f.mime, 'width', f.width, 'height', f.height)
                               ORDER BY near.metres, f.title) FILTER (WHERE f.title IS NOT NULL), '[]') AS photos
       FROM unnest($1::text[], $2::float8[], $3::float8[]) AS asked(ref, lon, lat)
       JOIN commons_files_sought s ON s.what = 'point' AND s.name = asked.ref AND s.lon = asked.lon AND s.lat = asked.lat
      CROSS JOIN LATERAL (SELECT ST_SetSRID(ST_MakePoint(s.lon, s.lat), 4326)::geography AS point) stands
       LEFT JOIN commons_files f ON 'near' = ANY (f.kept_for) AND ST_DWithin(f.point::geography, stands.point, $4)
      CROSS JOIN LATERAL (SELECT ST_Distance(f.point::geography, stands.point) AS metres) near
      GROUP BY s.name`,
    [points.map(({ ref }) => ref), points.map(({ lon }) => lon), points.map(({ lat }) => lat), NEAR_M],
  );
  return new Map(rows.map(({ ref, photos }) => [ref, photos]));
}
