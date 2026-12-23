/**
 * The photos of Commons beside a marker with no words
 * (`workbench.life_marker_photos`, `db/init/15-life-markers.sql`), each with
 * how it is filed: what `photoLives.ts` reads. A run reads what is kept and
 * asks Commons for none (ADR-0300 decision 6), so nothing writes a row.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { LifeMarkerPhotosRow } from '../../../db/schema.generated.js';
import type { LifeMarker } from './candidates.js';

/** A photo beside a marker: its title on Commons, without the namespace, how far off it was taken, and how it is filed. */
export interface MarkerPhoto {
  file: string;
  distanceM: number;
  categories: string[];
}

type KeptRow = Pick<LifeMarkerPhotosRow, 'marker' | 'lon' | 'lat'> & { photos: MarkerPhoto[] };

/**
 * The photos kept of each marker, nearest first, by its ref. One nothing is kept
 * of, or that stood elsewhere when it was read, is missing, which `choice.ts`
 * takes as unread and never as "no photo".
 */
export async function photosKept(markers: readonly Pick<LifeMarker, 'ref' | 'lon' | 'lat'>[]): Promise<Map<string, MarkerPhoto[]>> {
  const { rows } = await pool.query<KeptRow>(
    'SELECT marker, lon, lat, photos FROM life_marker_photos WHERE marker = ANY($1::text[])', [markers.map(({ ref }) => ref)],
  );
  const kept = new Map(rows.map(row => [row.marker, row]));
  return new Map(markers.flatMap(({ ref, lon, lat }) => {
    const row = kept.get(ref);
    return row?.lon === lon && row.lat === lat ? [[ref, row.photos] as const] : [];
  }));
}
