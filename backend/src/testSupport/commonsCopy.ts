import { pool } from '../db/index.js';

/** A photo of the copy of Wikimedia Commons as a database spec gives it, taken `metres` north of a point. */
export interface CopiedPhoto {
  file: string;
  lon: number;
  lat: number;
  metres: number;
  categories?: string[];
}

const COPY = 'commons_files, commons_files_sought, commons_files_builds';

/** No copy of Commons at all. */
export async function clearCommonsCopy(): Promise<void> {
  await pool.query(`TRUNCATE ${COPY}`);
  await pool.query("DELETE FROM dump_builds WHERE dump = 'commons-files'");
}

/** A whole copy of Commons in place: the points it was looked through for, by ref, and the photos kept beside them. */
export async function commonsCopyOf(points: Record<string, [lon: number, lat: number]>, photos: readonly CopiedPhoto[]): Promise<void> {
  await clearCommonsCopy();
  const { rows: [build] } = await pool.query<{ id: number }>("INSERT INTO dump_builds (dump, mode, status) VALUES ('commons-files', 'local', 'success') RETURNING id");
  await pool.query("INSERT INTO commons_files_builds (build_id, dump_date, files) VALUES ($1, '2026-12-20', $2)", [build.id, photos.length]);
  for (const [name, [lon, lat]] of Object.entries(points)) {
    await pool.query("INSERT INTO commons_files_sought (what, name, lon, lat) VALUES ('point', $1, $2, $3)", [name, lon, lat]);
  }
  for (const { file, lon, lat, metres, categories = [] } of photos) {
    await pool.query(
      `INSERT INTO commons_files (title, categories, point, depicts, mime, width, height, bytes, licences, kept_for)
       VALUES ($1, $2, ST_Project(ST_SetSRID(ST_MakePoint($3, $4), 4326)::geography, $5::float8, 0::float8)::geometry, '{}', 'image/jpeg', 3000, 2000, 900000, '{}', '{near}')`,
      [file, categories, lon, lat, metres],
    );
  }
}
