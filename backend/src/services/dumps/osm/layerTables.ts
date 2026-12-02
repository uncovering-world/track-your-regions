/**
 * The table the OpenStreetMap layer is kept in (ADR-0134), and how a build
 * swaps a new one in. osm2pgsql creates and loads the `_next` copy itself
 * (`layer.lua`); the build gives it the live table's key and indexes and
 * swaps it in whole with the record of the build, as the Wikivoyage usage is
 * kept (`usageTables.ts`), so a reader never sees half a layer.
 */

import type { PoolClient } from 'pg';
import { pool } from '../../../db/index.js';
import { inWorkbench } from '../../../db/workbench.js';
import { cancellable, indexesOf } from '../wikidata/subsetTables.js';
import type { KeepWkt } from '../../sync/osm/types.js';
import { sideBySide } from './tools.js';

const TABLE = 'osm_objects';
/** The name osm2pgsql creates the copy under, in the workbench schema (`OSM_LAYER_TABLE`). */
export const NEXT_TABLE = `${TABLE}_next`;
const NEXT = inWorkbench(NEXT_TABLE);
/** What osm2pgsql leaves beside its tables: the settings of its import, which a layer that is never updated in place does not need. */
const PROPERTIES = inWorkbench('osm2pgsql_properties');

/**
 * osm2pgsql's node store, under the build's prefix (`--prefix=osm_layer_middle`):
 * `--drop` removes it only when a load ends well.
 */
export const MIDDLE_PREFIX = 'osm_layer_middle';
const MIDDLE = ['nodes', 'ways', 'rels', 'users'].map(part => inWorkbench(`${MIDDLE_PREFIX}_${part}`));

/** Drop the `_next` copy and what osm2pgsql left beside it: a build that failed or was cancelled leaves nothing behind. */
export async function dropNextTable(): Promise<void> {
  await pool.query(`DROP TABLE IF EXISTS ${[NEXT, PROPERTIES, ...MIDDLE].join(', ')}`);
}

/** Drop the record osm2pgsql leaves of its import once the copy is loaded. */
export async function dropImportProperties(): Promise<void> {
  await pool.query(`DROP TABLE IF EXISTS ${PROPERTIES}`);
}

/** How many of the `_next` copy's rows are a street item's line, and how many items they are the lines of (ADR-0194). */
export async function nextStreetLines(): Promise<{ lines: number; items: number }> {
  const result = await pool.query<{ lines: string; items: string }>(
    `SELECT count(*) AS lines, count(DISTINCT street_item) AS items FROM ${NEXT} WHERE street_item IS NOT NULL`,
  );
  return { lines: Number(result.rows[0].lines), items: Number(result.rows[0].items) };
}

/** How many objects the `_next` copy holds. */
export async function nextTableCount(): Promise<number> {
  const result = await pool.query<{ objects: string }>(`SELECT count(*) AS objects FROM ${NEXT}`);
  return Number(result.rows[0].objects);
}

/**
 * Give the `_next` copy the live table's key and indexes, under the live names
 * with `_next` appended. The key first, since adding a constraint locks the
 * table; then the indexes side by side, each on a connection of its own, since
 * building one only shares the table with the others and the GiST index alone
 * takes longest.
 */
export async function indexNextTable(signal: AbortSignal): Promise<void> {
  const client = await pool.connect();
  let indexes: Awaited<ReturnType<typeof indexesOf>>;
  try {
    indexes = await indexesOf(client, TABLE);
  } finally {
    client.release();
  }
  for (const index of indexes.filter(each => each.constraint)) {
    await cancellable(signal, `ALTER TABLE ${NEXT} ADD CONSTRAINT ${index.name}_next ${index.definition}`);
  }
  await sideBySide(signal, indexes.filter(each => !each.constraint).map(index => (each: AbortSignal) => cancellable(
    each, index.definition.replace(`INDEX ${index.name} ON`, `INDEX ${index.name}_next ON`).replace(`ON ${inWorkbench(TABLE)} `, `ON ${NEXT} `),
  )));
}

export interface LayerRecord {
  buildId: number;
  planetFile: string;
  dumpDate: string;
  /** The replication timestamp the planet was current to, as an ISO instant. */
  replicatedAt: string;
  objects: number;
  pinned: number;
  /** How many of the objects the catalogue names the planet no longer holds. */
  pinnedGone: number;
  /** The rule the build kept full geometries by (ADR-0136). */
  drawn: KeepWkt;
  /** The selection the build kept objects by (`LAYER_SELECTION`, ADR-0191). */
  selection: readonly string[];
  /** How many of Squares & streets' candidates the build looked for the lines of, and how many it found one for (ADR-0194). */
  streets: number;
  streetsLined: number;
  /** The digest of what the code cut and loaded the layer by (`layerRules.ts`). */
  rules: string;
}

/**
 * Swap the `_next` copy in and record the build, in one transaction. A cancel
 * that arrived while the swap was being made rolls it back, and the layer in
 * place stays.
 */
export async function swapIn(record: LayerRecord, signal: AbortSignal): Promise<void> {
  const client: PoolClient = await pool.connect();
  try {
    await client.query('BEGIN');
    const indexes = await indexesOf(client, TABLE);
    await client.query(`DROP TABLE ${inWorkbench(TABLE)}`);
    await client.query(`ALTER TABLE ${NEXT} RENAME TO ${TABLE}`);
    for (const index of indexes) await client.query(`ALTER INDEX ${inWorkbench(index.name + '_next')} RENAME TO ${index.name}`);
    await client.query(
      `INSERT INTO osm_layer_builds (build_id, planet_file, dump_date, replicated_at, objects, pinned, pinned_gone, drawn, selection, streets, streets_lined, rules)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [record.buildId, record.planetFile, record.dumpDate, record.replicatedAt, record.objects, record.pinned, record.pinnedGone,
        JSON.stringify(record.drawn), [...record.selection], record.streets, record.streetsLined, record.rules],
    );
    signal.throwIfAborted();
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The layer in place, or null where none is: the instant it is current to,
 * the rule it kept full geometries by, null for a layer cut before ADR-0136,
 * which kept every one, the selection it kept objects by, null for a layer
 * cut before ADR-0191, and how many street items it looked for the lines of,
 * null for a layer cut before ADR-0194, and the build that made it, which a
 * reader of several statements compares before and after to know no other
 * layer was swapped in between. The one statement of "the layer in place" the
 * schedule, the layer's door and the venues' reader read (`layerSchedule.ts`,
 * `sync/osm/localOsm.ts`, `sync/places/surroundingsVenues.ts`).
 */
export async function layerState(): Promise<LayerState | null> {
  const result = await pool.query<{ build_id: number; replicated_at: Date; drawn: KeepWkt | null; selection: string[] | null; streets: number | null }>(
    'SELECT build_id, replicated_at, drawn, selection, streets FROM osm_layer_builds ORDER BY swapped_at DESC LIMIT 1',
  );
  const row = result.rows[0];
  return row ? { buildId: row.build_id, currentTo: row.replicated_at, drawn: row.drawn, selection: row.selection, streets: row.streets } : null;
}

/** The layer in place, as `layerState` reads it. */
export interface LayerState {
  buildId: number;
  currentTo: Date;
  drawn: KeepWkt | null;
  selection: string[] | null;
  streets: number | null;
}

/** The instant the layer in place is current to, or null where none is. */
export async function layerCurrentTo(): Promise<Date | null> {
  return (await layerState())?.currentTo ?? null;
}

/**
 * The layer in place, if any: its planet's date, when it was swapped in, and
 * the digest of what it was cut by, null for a layer cut before it was
 * recorded (`layerRules.ts`, which compares it with the code's).
 */
export async function latestLayer(): Promise<{ dumpDate: string; swappedAt: Date; rules: string | null } | null> {
  const result = await pool.query<{ dump_date: string; swapped_at: Date; rules: string | null }>(
    `SELECT to_char(dump_date, 'YYYY-MM-DD') AS dump_date, swapped_at, rules FROM osm_layer_builds
      ORDER BY swapped_at DESC LIMIT 1`,
  );
  const row = result.rows[0];
  return row ? { dumpDate: row.dump_date, swappedAt: row.swapped_at, rules: row.rules } : null;
}
