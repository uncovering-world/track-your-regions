/**
 * One person's marker and house within 150 m are one place (ADR-0293 decision
 * 6). The plaque on Berggasse 19 in Vienna and Freud's flat behind it are what a
 * traveller sees once, so the house gives the place its record and its name,
 * and the place keeps its visits, its ratings and what a curator said of it.
 *
 * Both runs of the kind join them, so neither undoes the other: the houses'
 * before it writes a house, and the markers' before it chooses, for a marker the
 * map or an inscription brought to a house since. Only a marker every person of
 * which the house names is joined: one that names somebody else besides is a
 * place of theirs too, and stays.
 *
 * - **The house has no place yet:** the marker's place becomes it
 *   (`giveRecordToSource`).
 * - **Another kind holds the house already** (Freud's museum in London is in
 *   Archaeology): the marker's place is folded into that one, as any two rows of
 *   one place are (`mergePlaces`), and the record goes to the house.
 * - **The house has its place:** the marker's visits are written on it too, and
 *   the marker is offered no more, which its history says. A place holds one
 *   record of a kind, so the two are not folded.
 *
 * Two places a curator set apart stay two, whichever of these would join them
 * (ADR-0299 decision 5): as the run read it (`apartFrom`), and asked again under
 * the locks of each join, since a curator may answer while a run is going.
 */

import type { PoolClient } from 'pg';
import { LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool, rollbackQuietly } from '../../db/index.js';
import { logCurationAct } from '../../db/curationLogWriter.js';
import { curatorKeepsApart } from '../../db/keptApart.js';
import { holdPairingShared, lockTwoExperiences } from '../../db/experienceWriter.js';
import { admissionPinnedSql, MEMBERSHIPS, membershipAdmittedSql } from '../../db/membership.js';
import { shareViewTrees } from '../../db/regionWriter.js';
import { foldVisits } from '../../db/visitWriter.js';
import { markersOfHouse, type House, type JoinMarkers, type LifePlace } from '../../services/sync/lifeMarkers/houses.js';
import { besideTheirPlace } from '../../services/sync/lifeMarkers/whyOut.js';
import { giveRecordToSource, standDownRecord } from './membershipWriter.js';
import { mergePlaces } from './placeMerge.js';

/**
 * The place that holds the house's item: by its own record of the kind, or in
 * another kind alone. The record is asked first, since the item identifies no
 * place while two of them claim it (`place_identifiers.identifies`).
 */
async function placeOfHouse(client: Pick<PoolClient, 'query'>, item: string): Promise<{ id: number; inKind: boolean } | null> {
  const { rows: [own] } = await client.query<{ id: number }>(
    `SELECT own.experience_id AS id FROM ${MEMBERSHIPS} own WHERE own.source_id = $2 AND own.external_id = $1`, [item, LIFE_HOMES_SOURCE_ID],
  );
  if (own) return { id: own.id, inKind: true };
  const { rows } = await client.query<{ id: number; inKind: boolean }>(
    `SELECT pi.experience_id AS id,
            EXISTS (SELECT 1 FROM ${MEMBERSHIPS} own WHERE own.experience_id = pi.experience_id
                       AND own.kind_id = (SELECT kind_id FROM experience_sources WHERE id = $2)) AS "inKind"
       FROM place_identifiers pi
      WHERE pi.scheme = 'wikidata' AND pi.value = $1 AND pi.identifies
      ORDER BY "inKind" DESC, pi.experience_id LIMIT 1`,
    [item, LIFE_HOMES_SOURCE_ID],
  );
  return rows[0] ?? null;
}

async function inTransaction<T>(write: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    // The views' trees and the pairing key before any place, as a merge takes them (`db/locks.ts`).
    await shareViewTrees(client);
    await holdPairingShared(client);
    const answer = await write(client);
    await client.query('COMMIT');
    return answer;
  } catch (error) {
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * What came of one marker and one house: `became` where the marker's place is
 * the house now, `waiting` where the house has no place yet that the marker could join.
 */
type Joining = 'became' | 'joined' | 'waiting' | 'apart';

const recordOf = (marker: LifePlace) => ({ sourceId: LIFE_MARKERS_SOURCE_ID, externalId: marker.externalId });
const recordOfHouse = (house: House) => ({ sourceId: LIFE_HOMES_SOURCE_ID, externalId: house.externalId });

/**
 * The marker's visits on the house's place too, and the marker offered no more,
 * logged as the run's act. Neither where a curator has set the two apart since
 * the run read its markers: no later run takes the visits off the house again.
 */
const standBehind = (marker: LifePlace, house: House, houseId: number, syncLogId: number | null): Promise<Joining> => inTransaction(async (client) => {
  const locked = await lockTwoExperiences(client, marker.placeId, houseId);
  if (!locked) return 'joined';
  if (await curatorKeepsApart(client, marker.placeId, houseId)) return 'apart';
  // The run writes the house after this, so only a curator's own refusal keeps it out.
  const { rows: [known] } = await client.query<{ name: string; offered: boolean }>(
    `SELECT e.name, COALESCE(NOT bool_or(${admissionPinnedSql('m')} AND NOT ${membershipAdmittedSql('m')}), true) AS offered
       FROM experiences e LEFT JOIN source_records m ON m.experience_id = e.id AND m.source_id = $2 AND m.external_id = $3
      WHERE e.id = $1 GROUP BY e.id`, [houseId, LIFE_HOMES_SOURCE_ID, house.externalId],
  );
  const membership = await standDownRecord(client, locked.get(marker.placeId)!.lock, recordOf(marker),
    besideTheirPlace(marker, { ...house, ref: house.externalId }, known));
  // Taken off, or answered by a curator, since the run read it.
  if (!membership) return 'joined';
  await foldVisits(client, marker.placeId, houseId);
  await logCurationAct(client, {
    action: 'admission_changed', curatorId: null, syncLogId, experienceId: marker.placeId, membership,
    details: { systemNote: `It stands at ${known.name}, which is ${known.offered ? 'in the list instead' : 'kept out of the list'}` },
  });
  return 'joined';
});

const becomeHouse = (marker: LifePlace, house: House): Promise<void> => inTransaction(async (client) => {
  const locked = await lockTwoExperiences(client, marker.placeId, marker.placeId);
  if (locked) await giveRecordToSource(client, locked.get(marker.placeId)!.lock, recordOf(marker), recordOfHouse(house));
});

async function joinOne(house: House, marker: LifePlace, syncLogId: number | null): Promise<Joining> {
  const place = await placeOfHouse(pool, house.externalId);
  if (place === null) {
    await becomeHouse(marker, house);
    return 'became';
  }
  if (marker.apartFrom.includes(place.id)) return 'apart';
  if (!place.inKind) {
    const { refusal } = await mergePlaces({
      survivorId: place.id, foldedId: marker.placeId, mergedBy: null, reason: 'equal_wikidata_item',
      detail: { item: house.externalId, marker: marker.externalId },
      within: (client, _mergeId, { survivor }) => giveRecordToSource(client, survivor, recordOf(marker), recordOfHouse(house)),
    });
    // A site shown by its parts takes no place in: the house joins it by its item first, and the marker then stands behind it.
    return refusal ? 'waiting' : 'joined';
  }
  // A curator's own word on the marker stands beside the house.
  return marker.admitted && !marker.pinned ? standBehind(marker, house, place.id, syncLogId) : 'joined';
}

/**
 * Every marker that is one of the houses, joined with it: with one house, though
 * the person has two within reach. A place that has just become the house bears
 * the marker's name until the house is written, so the next marker waits for that.
 */
export const joinMarkers: JoinMarkers = async (houses, markers, syncLogId) => {
  const joined = new Set<LifePlace>();
  const waiting = new Set<LifePlace>();
  for (const house of houses) {
    let unwritten = false;
    for (const marker of markersOfHouse(house, markers.filter(one => !joined.has(one)))) {
      const came: Joining = unwritten ? 'waiting' : await joinOne(house, marker, syncLogId);
      unwritten ||= came === 'became';
      if (came === 'joined' || came === 'became') joined.add(marker);
      if (came === 'waiting') waiting.add(marker);
    }
  }
  return { left: markers.filter(marker => !joined.has(marker)), waiting: [...waiting].filter(marker => !joined.has(marker)) };
};
