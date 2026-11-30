/**
 * The run's proposal pass of closures and seasons (#2649, ADR-0217 decisions
 * 9 and 13): after its changeset, a run reads the `opening_hours` of the
 * OpenStreetMap objects that carry the items of the places its kind offers,
 * on the layer (ADR-0134), and proposes to a curator what they say
 * (`osm/openingHours.ts`). Nothing is written to a place: a curator confirms,
 * completes or refuses each proposal on the review page
 * (`controllers/experience/timeProposals.ts`).
 *
 * The layer is local, so the pass makes no outside call. Each proposal keeps
 * the object, the value read and the date the layer is current to
 * (ADR-0059 decision 2), and the run that proposed it. A proposal already
 * there is not written again, so a refused one never comes back; on a fresh
 * layer, an unanswered proposal whose object no longer says it is taken back.
 * A run whose kind offers no place with such an object reads one indexed
 * join and writes nothing.
 */

import { pool, rollbackQuietly } from '../../db/index.js';
import { MEMBERSHIPS, membershipOfferedSql } from '../../db/membership.js';
import { withdrawTimeProposals, writeTimeProposals, type ReadProposal } from '../../db/timeProposalWriter.js';
import { latestDayOnEarth, type CalendarDay } from '@tyr/shared/lifetime';
import { layerState } from '../dumps/osm/layerTables.js';
import { layerVouches } from './osm/localOsm.js';
import { commentOf, readOpeningHours } from './osm/openingHours.js';
import type { SyncProgress, TimeProposalTally } from './types.js';

const KINDS: Record<string, string> = { N: 'node', W: 'way', R: 'relation' };

/** One object of the layer that carries an offered place's item and an `opening_hours`. */
export interface HoursRow {
  experience_id: number;
  osm_type: string;
  osm_id: string;
  opening_hours: string;
  name: string | null;
  description: string | null;
}

/**
 * The objects with an `opening_hours` that carry an item of a place the source
 * offers. The items are the place's, from the registry (`place_identifiers`,
 * ADR-0143 decision 2), which every membership of the place feeds, so two
 * sources that offer one place read the same objects and neither takes back
 * what the other proposed. An item counts only where it is the place, the
 * curator's word included: one church of a serial site tagged `off` says the
 * church is closed, never the whole site.
 */
async function objectsWithHours(sourceId: number): Promise<HoursRow[]> {
  const result = await pool.query<HoursRow>(
    `SELECT DISTINCT i.experience_id, o.osm_type, o.osm_id::text AS osm_id, o.tags->>'opening_hours' AS opening_hours,
            o.tags->>'name' AS name, COALESCE(o.tags->>'description:en', o.tags->>'description') AS description
       FROM (SELECT DISTINCT m.experience_id FROM ${MEMBERSHIPS} m
              WHERE m.source_id = $1 AND ${membershipOfferedSql('m')}) p
       JOIN place_identifiers i ON i.experience_id = p.experience_id AND i.scheme = 'wikidata' AND i.claims_identity
       JOIN osm_objects o ON o.wikidata = i.value
      WHERE o.tags ? 'opening_hours'
      ORDER BY i.experience_id, o.osm_type, osm_id`,
    [sourceId],
  );
  return result.rows;
}

/** The places the source offers: those whose unanswered proposals a fresh layer may take back. */
async function offeredPlaceIds(sourceId: number): Promise<number[]> {
  const result = await pool.query<{ id: number }>(
    `SELECT DISTINCT m.experience_id AS id FROM ${MEMBERSHIPS} m WHERE m.source_id = $1 AND ${membershipOfferedSql('m')}`,
    [sourceId],
  );
  return result.rows.map((row) => row.id);
}

/** What the objects propose on `today`, each with its provenance, from a layer current to `layerAsOf`. */
export function proposalsOf(rows: readonly HoursRow[], today: CalendarDay, layerAsOf: string): ReadProposal[] {
  return rows.flatMap((row) => {
    const osmRef = `${KINDS[row.osm_type.trim()]}/${row.osm_id}`;
    const description = row.description ?? commentOf(row.opening_hours);
    return readOpeningHours(row.opening_hours, today).map((read): ReadProposal => ({
      experienceId: row.experience_id,
      what: read.what,
      from: read.what === 'closure' ? read.from : null,
      until: read.what === 'closure' ? read.until : null,
      seasonFromMonth: read.what === 'season' ? read.fromMonth : null,
      seasonUntilMonth: read.what === 'season' ? read.untilMonth : null,
      osmRef,
      openingHours: row.opening_hours,
      osmName: row.name,
      osmDescription: description,
      layerAsOf,
      fingerprint: `${osmRef}:${row.opening_hours}`,
    }));
  });
}

/**
 * The run's step: propose what the objects of the places its source offers
 * say, and take back what they no longer say, then say so on
 * `progress.timeProposals` for the run's closing line. A preview writes
 * nothing and says what it would propose. Without a layer, nothing is read.
 */
export async function proposeOpeningTimes(sourceId: number, progress: SyncProgress): Promise<void> {
  const layer = await layerState();
  if (!layer) return;
  const rows = await objectsWithHours(sourceId);
  const proposals = proposalsOf(rows, latestDayOnEarth(new Date()), layer.currentTo.toISOString());
  const anyOpen = await pool.query(
    'SELECT 1 FROM experience_time_proposals WHERE decided_at IS NULL AND refused_at IS NULL LIMIT 1',
  );
  const mayWithdraw = (anyOpen.rowCount ?? 0) > 0 && layerVouches({ currentTo: layer.currentTo.toISOString() }, new Date());
  if (rows.length === 0 && !mayWithdraw) return;
  if (progress.dryRun) {
    progress.timeProposals = { objects: rows.length, proposed: proposals.length, withdrawn: 0 };
    return;
  }
  const places = mayWithdraw ? await offeredPlaceIds(sourceId) : [];
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const proposed = await writeTimeProposals(client, proposals, progress.logId);
    const withdrawn = await withdrawTimeProposals(client, places, proposals);
    await client.query('COMMIT');
    progress.timeProposals = { objects: rows.length, proposed, withdrawn } satisfies TimeProposalTally;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}
