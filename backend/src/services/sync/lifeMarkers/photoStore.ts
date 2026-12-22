/**
 * What Commons answered of the photos beside each marker with no words
 * (`workbench.life_marker_photos`, `db/init/15-life-markers.sql`): one row per
 * marker, the newest answer. All the photos are kept, with every category, so
 * a change of the rule or of the lists of people asks Commons nothing again.
 */

// ADR-0064: raw parameterized SQL on the pool, typed by the generated rows.
import { pool } from '../../../db/index.js';
import type { LifeMarkerPhotosRow } from '../../../db/schema.generated.js';

/** A photo beside a marker: its title on Commons, without the namespace, how far off it was taken, and how it is filed. */
export interface MarkerPhoto {
  file: string;
  distanceM: number;
  categories: string[];
}

/** Where a marker stood when Commons was asked. */
export interface AskedAt {
  ref: string;
  lon: number;
  lat: number;
}

/** What is kept of one marker. */
export interface KeptPhotos extends AskedAt {
  photos: MarkerPhoto[];
  askedAt: Date;
}

export interface PhotoStore {
  kept(refs: readonly string[]): Promise<KeptPhotos[]>;
  keep(asked: AskedAt, photos: readonly MarkerPhoto[]): Promise<void>;
}

type KeptRow = Pick<LifeMarkerPhotosRow, 'marker' | 'lon' | 'lat' | 'asked_at'> & { photos: MarkerPhoto[] };

export const databasePhotos: PhotoStore = {
  async kept(refs) {
    const { rows } = await pool.query<KeptRow>(
      'SELECT marker, lon, lat, photos, asked_at FROM life_marker_photos WHERE marker = ANY($1::text[])', [refs],
    );
    return rows.map(({ marker, asked_at, ...row }) => ({ ...row, ref: marker, askedAt: asked_at }));
  },
  async keep({ ref, lon, lat }, photos) {
    await pool.query(
      `INSERT INTO workbench.life_marker_photos (marker, lon, lat, photos) VALUES ($1, $2, $3, $4::jsonb)
       ON CONFLICT (marker) DO UPDATE SET lon = EXCLUDED.lon, lat = EXCLUDED.lat, photos = EXCLUDED.photos, asked_at = now()`,
      [ref, lon, lat, JSON.stringify(photos)],
    );
  },
};
