/**
 * A curator's word on when a World Heritage Site stood on the List of World
 * Heritage in Danger (#2648), from the *World Heritage* block of the curate
 * dialog, as a dated fact of that kind (`endangered`, `datedFacts.ts`,
 * ADR-0302). UNESCO's dataset names only today's stay, so Cologne Cathedral's,
 * July 2004 to July 2006, is a curator's to add.
 *
 * The stays are held on the site's World Heritage membership
 * (`db/heritageWriter.ts`), each with who states it. A stay the curator leaves
 * as it was keeps that: UNESCO's open stay stays UNESCO's beside one they add,
 * and is never read as theirs. A stay they add or change is theirs (Curators,
 * with who decided it), which the schema allows only beside the claim on
 * `heritage.danger` (`danger_periods_hold`), written with it. From then on the
 * list is the curator's: a later run leaves it as it stands and, where it
 * reads otherwise, asks on the review page (`services/sync/heritageWrites.ts`),
 * where *Use UNESCO's* hands it back (`acceptSourceController.ts`).
 */

import type { PoolClient } from 'pg';
import { HERITAGE_FIELDS } from '@tyr/shared/heritage';
import { latestDayOnEarth, periodsFault, PLACE_STOOD, startOrder } from '@tyr/shared/lifetime';
import { claimedSql } from '../../db/claims.js';
import type { LockedExperience } from '../../db/experienceWriter.js';
import { heritageOf, writeDangerStays, type HeritagePeriod, type StoredStay } from '../../db/heritageWriter.js';
import { UNESCO_SOURCE_ID } from '../../db/inscription.js';
import { CURATOR_SOURCE_ID, MEMBERSHIPS } from '../../db/membership.js';
import type { HeldPeriods, SourcedPeriod } from '../../db/placePeriodsWriter.js';
import type { FactKind } from './kindStart.js';
import { setRecordClaims } from './membershipWriter.js';

/**
 * The site's stays, each with who states it. The list as a whole is a
 * curator's where they claimed it, an emptied one too, and UNESCO's otherwise;
 * none where no stay is held and none was taken off.
 */
export async function heldStaysOf(client: Pick<PoolClient, 'query'>, { id }: FactKind): Promise<HeldPeriods | undefined> {
  const { stays } = await heritageOf(client, id);
  const { rows: [record] } = await client.query<{ claimed: boolean }>(
    `SELECT ${claimedSql('m', HERITAGE_FIELDS.danger)} AS claimed FROM ${MEMBERSHIPS} m WHERE m.id = $1`, [id],
  );
  const claimed = record?.claimed ?? false;
  if (stays.length === 0 && !claimed) return undefined;
  return {
    periods: stays.map(({ from, ended, until, ...by }) => ({ from, ended, until, ending: null, what: null, by })),
    sourceId: claimed ? CURATOR_SOURCE_ID : UNESCO_SOURCE_ID, decidedBy: null,
  };
}

/** A list of stays as the change record and the log file it: the dates and ends, not who stated them. */
const filed = (stays: readonly HeritagePeriod[]) => stays.map(({ from, ended, until }) => ({ from, ended, until }));

/**
 * Write the stays an act leaves under the place's lock, one stated by nobody
 * yet as the curator's, and claim them; or why they are no list of stays. They
 * hold apart as a place's standing periods do (`periodsFault`), which the
 * schema's `periods_hold_apart` holds the table to as well.
 */
export async function writeStays(
  client: PoolClient, lock: LockedExperience, periods: readonly SourcedPeriod[], curatorId: number, { id }: FactKind,
): Promise<{ fault: string } | { moved: Record<string, unknown> }> {
  const stays = periods
    .map(({ from, ended, until, by }): StoredStay => ({ from, ended, until, ...(by ?? { sourceId: CURATOR_SOURCE_ID, decidedBy: curatorId }) }))
    .sort(startOrder);
  const fault = periodsFault(PLACE_STOOD, stays, latestDayOnEarth(new Date()));
  if (fault) return { fault };
  const { stays: before } = await heritageOf(client, id);
  await setRecordClaims(client, lock, id, [HERITAGE_FIELDS.danger], 'add');
  await writeDangerStays(client, lock, id, stays);
  return { moved: { [HERITAGE_FIELDS.danger]: { old: filed(before), new: filed(stays) } } };
}
