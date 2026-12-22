/**
 * What of a run's view is accepted as the run writes it (ADR-0287), read off
 * the upsert's own rows and written on its record (`db/acceptedReadings.ts`).
 * `acceptedOnRun.ts` decides which fields; this module gives it the four
 * readings it compares: the source's, the one accepted of it so far and what
 * the place shows after the write.
 */

import type { PoolClient } from 'pg';
import { acceptPublishedRecord, acceptReadings } from '../../db/acceptedReadings.js';
import { lockExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { acceptedOnRun, type Reading } from './acceptedOnRun.js';
import { passingColumns, type ChangeSetResult, type ExperienceSnapshot, type RefusedValues } from './changeSet.js';
import type { ExperienceUpsertParams } from './experienceUpsert.js';
import { shortMovePasses } from './shortMovePasses.js';
import { reportedArticle, reportedCreditOf } from './sourceView.js';

type Row = Record<string, unknown>;

const textOf = (row: Row, column: string): string | null => (row[column] as string | null | undefined) ?? null;
const degreesOf = (row: Row, column: string): number | null => (row[column] == null ? null : Number(row[column]));

/** What the place shows, off the upsert's returned row. */
function shownBy(row: Row): Reading {
  const metadata = (row.metadata as Row | null | undefined) ?? {};
  return {
    name: textOf(row, 'name'), subtitle: textOf(row, 'subtitle'), imageUrl: textOf(row, 'image_url'),
    imageCredit: metadata.imageCredit ?? null, wikipediaUrl: reportedArticle({ metadata }),
    lon: degreesOf(row, 'lon'), lat: degreesOf(row, 'lat'),
  };
}

/** What is accepted of the run's record so far, off the read under the lock; nothing on a new record. */
function acceptedSoFar(stored: Row): Reading {
  return {
    name: textOf(stored, 'accepted_name'), subtitle: textOf(stored, 'accepted_subtitle'), imageUrl: textOf(stored, 'accepted_image_url'),
    imageCredit: stored.accepted_image_credit ?? null, wikipediaUrl: textOf(stored, 'accepted_wikipedia_url'),
    lon: degreesOf(stored, 'accepted_lon'), lat: degreesOf(stored, 'accepted_lat'),
  };
}

function reportedBy(params: ExperienceUpsertParams, curatedFields: unknown): Reading {
  return {
    name: params.name, subtitle: params.subtitle, imageUrl: params.imageUrl,
    imageCredit: reportedCreditOf(params, curatedFields) === null ? null : params.metadata.imageCredit,
    wikipediaUrl: reportedArticle(params), lon: params.lon, lat: params.lat,
  };
}

/**
 * The fields whose rewrite of the accepted reading passes the gate, by the
 * rule that lets the place's own columns pass (`passingColumns`). A field
 * nothing is accepted of is no rewrite: a first subtitle is new to the source,
 * whatever the place holds.
 */
function rewritesThatPass(accepted: Reading, reported: Reading, shortMove: boolean): string[] {
  const snapshot = (name: string, subtitle: string | null, at: Reading): ExperienceSnapshot => ({
    name, subtitle, lon: at.lon, lat: at.lat, shortMovePasses: shortMove,
    nameLocal: null, description: null, type: null, tags: null, imageUrl: null, metadata: null, boundary: null,
  });
  const name = reported.name ?? '';
  return passingColumns(
    snapshot(accepted.name ?? name, accepted.subtitle ?? reported.subtitle, accepted), snapshot(name, reported.subtitle, reported), [],
  );
}

/**
 * Accept what the run's view leaves nobody to ask about, onto the run's record
 * and those reading the same item, under the lock the upsert holds. An arrival
 * let in published on a place readers see is accepted whole, as a curator's
 * publication of it would be.
 */
export async function acceptRunReadings(
  client: PoolClient,
  locked: LockedExperience | null,
  row: Row,
  params: ExperienceUpsertParams,
  { stored, held, heldFields, onNamedObject }: {
    stored: Row | null; held: boolean; heldFields: ChangeSetResult['heldFields']; onNamedObject: boolean;
  },
): Promise<void> {
  const lock = locked ?? (await lockExperience(client, row.id as number))?.lock;
  if (!lock) throw new Error(`The place of ${params.externalId} is not where its upsert wrote it`);
  const recordId = row.membership_id as number;
  if (held && row.entered_gone) return acceptPublishedRecord(client, lock, recordId);
  const accepted = acceptedSoFar(stored ?? {});
  const reported = reportedBy(params, stored?.curated_fields);
  const passes = rewritesThatPass(accepted, reported, await shortMovePasses(client, lock.id, accepted, params, held));
  // An anchor and a part's own object are where the place stands whatever the source's coordinate is.
  if (params.locationIsAnchor || onNamedObject) passes.push('location');
  await acceptReadings(client, lock, recordId, acceptedOnRun({
    held, reported, accepted, shown: shownBy(row), heldFields, passes, claims: row.curated_fields as string[] | null,
    refused: (stored?.refused as RefusedValues | null | undefined) ?? null,
  }));
}
