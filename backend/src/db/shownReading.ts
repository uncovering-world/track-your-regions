/**
 * What a place would show if what a run brings were accepted (ADR-0287), asked
 * of the database's own derivation (`shown_reading()`, `db/init/17-shown-values.sql`),
 * so the question a run asks a curator and the value the place takes afterwards
 * are one rule. The derivation also settles what a place in a kind shows of the
 * fields its sources' order decides, so a run writes no answer of its own. Two acts write the
 * place's column beside it: a curator's choice of a source (`applyChoice`,
 * `viewChoiceController.ts`), which the place keeps while that record waits,
 * and a picture repair (`writeFoundPicture`, `pictureRepair.ts`).
 */

import type { PoolClient } from 'pg';
import { makersOf, type Maker } from '@tyr/shared/makers';
import { claimedSql } from './claims.js';
import { MEMBERSHIPS, kindRecordSql } from './membership.js';
import { droppedLastSql } from './listingWriter.js';

/** One reading of the fields the sources' order decides (`SHOWN_FIELDS`): a source's, what is accepted of it, or what the place shows. */
export interface Reading {
  name: string | null;
  subtitle: string | null;
  imageUrl: string | null;
  imageCredit: unknown;
  wikipediaUrl: string | null;
  website: string | null;
  /** Who made the place, in one source's words; null from a source that reads no makers. */
  makers: Maker[] | null;
  lon: number | null;
  lat: number | null;
}

/** What a place would show, and whether its own outline decided its coordinate (`stands` of `place_stands_at()`). */
export interface ShownReading extends Reading {
  onOutline: boolean;
}

/** A run's record in a kind, named as the run knows it, with the reading it brings. */
export interface BroughtRecord {
  sourceId: number;
  externalId: string;
  reading: Reading;
  /** Whether a record the run is about to make waits for a curator; one there is keeps its state. */
  arrivesPending: boolean;
}

/**
 * The record a run brings to the place `$1`, as the run would leave it: the one
 * it holds, or a new one, with the reading accepted. A record the run writes is
 * listed again where its source had dropped it (`reopenDropped`), and admitted
 * again unless a curator refused it, since a run brings only what its rule admits.
 */
const BROUGHT = `jsonb_populate_record(
         (SELECT r FROM ${MEMBERSHIPS} r WHERE r.id = own.id),
         CASE WHEN own.id IS NULL
              THEN jsonb_build_object('experience_id', $1::int, 'source_id', $2::int, 'external_id', $3::text, 'kind_id', source.kind_id,
                                      'admission', 'admitted', 'source_membership', 'present',
                                      'curation_state', CASE WHEN $5::boolean THEN 'pending' ELSE 'auto' END)
              ELSE '{}'::jsonb END
         || CASE WHEN own.listed_again THEN '{"source_membership": "present"}'::jsonb ELSE '{}'::jsonb END
         || CASE WHEN own.refused_by_hand THEN '{}'::jsonb ELSE '{"admission": "admitted"}'::jsonb END
         || '{"missing_since": null}'::jsonb || $4::jsonb)`;

/** The coordinate a reading reports, under the column named, or nothing where it reports none. */
function at(column: string, { lon, lat }: Reading): Record<string, unknown> {
  return lon === null || lat === null ? {} : { [column]: `SRID=4326;POINT(${lon} ${lat})` };
}

/**
 * The columns of a record that reports `reading` and has it accepted: a value it reports no more is
 * emptied, not one that waits. A source that reports no coordinate leaves the accepted one (#3068), and so does one that
 * reads no makers.
 */
function readColumns(reading: Reading): Record<string, unknown> {
  return {
    reported_name: reading.name,
    reported_subtitle: reading.subtitle,
    reported_image_url: reading.imageUrl,
    reported_wikipedia_url: reading.wikipediaUrl,
    reported_website: reading.website,
    ...at('reported_location', reading),
    ...(reading.makers === null ? {} : { reported_makers: reading.makers, accepted_makers: reading.makers }),
    accepted_name: reading.name,
    accepted_subtitle: reading.subtitle,
    accepted_image_url: reading.imageUrl,
    accepted_image_credit: reading.imageCredit ?? null,
    accepted_wikipedia_url: reading.wikipediaUrl,
    accepted_website: reading.website,
    ...at('accepted_location', reading),
  };
}

/**
 * What the place `placeId` would show with what the run brings accepted, a
 * curator's claims left out, or null where no source would stand behind it: the
 * place then keeps what it shows.
 */
export async function shownIfAccepted(
  query: Pick<PoolClient, 'query'>, placeId: number, { sourceId, externalId, reading, arrivesPending }: BroughtRecord,
): Promise<ShownReading | null> {
  const { rows } = await query.query<{
    name: string; subtitle: string | null; image_url: string | null; image_credit: unknown; wikipedia_url: string | null;
    website: string | null; makers: unknown; lon: number | null; lat: number | null; on_outline: boolean;
  }>(
    `SELECT shown.name, shown.subtitle, shown.image_url, shown.image_credit, shown.wikipedia_url, shown.website, shown.makers, shown.on_outline,
            ST_X(shown.location) AS lon, ST_Y(shown.location) AS lat
       FROM experience_sources source
       LEFT JOIN LATERAL (
         SELECT r.id, r.admission = 'refused' AND ${claimedSql('r', 'admission')} AS refused_by_hand,
                EXISTS (SELECT 1 FROM record_listings l WHERE l.record_id = r.id AND ${droppedLastSql('l')}) AS listed_again
           FROM ${MEMBERSHIPS} r
          WHERE r.experience_id = $1 AND r.source_id = $2 AND r.external_id = $3 AND ${kindRecordSql('r')}) own ON true
      CROSS JOIN LATERAL shown_reading($1, ${BROUGHT}) shown
      WHERE source.id = $2`,
    [placeId, sourceId, externalId, JSON.stringify(readColumns(reading)), arrivesPending],
  );
  const shown = rows[0];
  if (!shown) return null;
  return {
    name: shown.name, subtitle: shown.subtitle, imageUrl: shown.image_url, imageCredit: shown.image_credit,
    wikipediaUrl: shown.wikipedia_url, website: shown.website, makers: makersOf(shown.makers), lon: shown.lon, lat: shown.lat, onOutline: shown.on_outline,
  };
}
