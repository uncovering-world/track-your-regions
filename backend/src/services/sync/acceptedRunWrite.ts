/**
 * What of a run's view is accepted as the run writes it (ADR-0287), written on
 * its record (`db/acceptedReadings.ts`), from which the database derives what
 * the place shows. `acceptedOnRun.ts` decides which fields; this module reads
 * what is stored for it, and asks what the place would show.
 */

import type { PoolClient } from 'pg';
import { makersOf } from '@tyr/shared/makers';
import { acceptReadings, takeAcceptedOfItem } from '../../db/acceptedReadings.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { shownIfAccepted, type Reading } from '../../db/shownReading.js';
import { acceptedOnRun } from './acceptedOnRun.js';
import type { ChangeSetResult, RefusedValues } from './changeSet.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';
import { asThePlaceWouldShow, reportedArticle, reportedReading, reportedWebsite, withItsAcceptedValues } from './sourceView.js';

type Row = Record<string, unknown>;

const textOf = (row: Row, column: string): string | null => (row[column] as string | null | undefined) ?? null;
const degreesOf = (row: Row, column: string): number | null => (row[column] == null ? null : Number(row[column]));

/** What the place shows, off the read under the lock. */
function heldBy(stored: Row): Reading {
  const metadata = (stored.metadata as Row | null | undefined) ?? {};
  return {
    name: textOf(stored, 'name'), subtitle: textOf(stored, 'subtitle'), imageUrl: textOf(stored, 'image_url'),
    imageCredit: metadata.imageCredit ?? null, wikipediaUrl: reportedArticle({ metadata }),
    website: reportedWebsite({ metadata }), makers: makersOf(stored.makers) ?? [],
    lon: degreesOf(stored, 'lon'), lat: degreesOf(stored, 'lat'),
  };
}

const claimsOn = (stored: Row | null): string[] => (stored?.curated_fields as string[] | null | undefined) ?? [];

/** The run's record as it reads its item: what was accepted of it before, while the item states it as equally good (`withItsAcceptedValues`). */
export function asItsSourceReads(params: ExperienceUpsertParams, stored: Row | null): ExperienceUpsertParams {
  if (stored === null) return params;
  const accepted = {
    imageUrl: textOf(stored, 'accepted_image_url'), imageCredit: stored.accepted_image_credit ?? null, website: textOf(stored, 'accepted_website'),
  };
  return withItsAcceptedValues(params, accepted, claimsOn(stored));
}

/**
 * The run's record as the stored place would show it with the reading accepted,
 * and whether its coordinate is then on the part's own outline, which passes
 * the gate (`named-object`, `place_stands_at()`): the record the diff, the gate
 * and the claims see.
 */
export async function asShown(
  query: Pick<PoolClient, 'query'>, params: ExperienceUpsertParams, stored: Row, arrivesPending: boolean,
): Promise<{ written: ExperienceUpsertParams; onNamedObject: boolean }> {
  const claims = claimsOn(stored);
  const shown = await shownIfAccepted(query, stored.id as number, {
    sourceId: params.sourceId, externalId: params.externalId, reading: reportedReading(params, claims), arrivesPending,
  });
  return {
    written: asThePlaceWouldShow(params, heldBy(stored), shown, claims),
    onNamedObject: shown !== null && shown.onOutline && !params.locationIsAnchor && !claims.includes('location'),
  };
}

/**
 * Accept what the run's view leaves nobody to ask about, onto the run's record
 * and those reading the same item, under the lock the upsert holds. `would` is
 * the run's record as the place would show it (`asShown`). An arrival let in
 * published starts from what is accepted of its item already.
 */
export async function acceptRunReadings(
  client: PoolClient,
  locked: LockedExperience | null,
  row: { id: number; membership_id: number; entered_gone: boolean },
  params: ExperienceUpsertParams,
  { stored, held, heldFields, would }: {
    stored: Row | null; held: boolean; heldFields: ChangeSetResult['heldFields']; would: ExperienceUpsertParams;
  },
): Promise<void> {
  const lock = locked ?? (await lockExperience(client, row.id))?.lock;
  if (!lock) throw new Error(`The place of ${params.externalId} is not where its upsert wrote it`);
  if (row.entered_gone) await takeAcceptedOfItem(client, lock, row.membership_id);
  const claims = claimsOn(stored);
  await acceptReadings(client, lock, row.membership_id, acceptedOnRun({
    held, heldFields, claims,
    reported: reportedReading(params, claims),
    accepted: { lon: degreesOf(stored ?? {}, 'accepted_lon'), lat: degreesOf(stored ?? {}, 'accepted_lat') },
    holds: heldBy(stored ?? {}), would: reportedReading(would, []),
    refused: (stored?.refused as RefusedValues | null | undefined) ?? null,
  }));
}
