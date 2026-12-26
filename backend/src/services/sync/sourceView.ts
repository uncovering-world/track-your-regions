/**
 * What a run's reading makes of the place it writes (ADR-0287).
 *
 * A place in a kind shows what the database derives from the accepted readings
 * of its sources (`shown_reading()`, `db/shownReading.ts`), and no run writes a
 * name, a subtitle, a picture, a coordinate, an article, a website or a maker over it. A run asks
 * instead what the place would show if what it brings were accepted, and that
 * record is what the diff, the gate and the claims see: a reading a source
 * before it in the order outranks is no difference at all, so it is neither
 * held nor asked about, and one that empties the value shown is asked about
 * with the value that would take its place. The run's own view stands on its
 * membership whatever becomes of the place (ADR-0084).
 */

import { MAKERS_FIELD, type Maker } from '@tyr/shared/makers';
import { LOCATION_UNCHANGED_METERS, distanceMeters } from '@tyr/shared/moves';
import type { Reading, ShownReading } from '../../db/shownReading.js';
import { SHOWN_FIELDS, type ShownField } from '../../db/sourceViews.js';
import { sameMakers } from './makerWrites.js';

/**
 * The part of a run's record a view is read from, as `ExperienceUpsertParams`
 * carries it (declared here rather than imported, since the upsert imports this
 * module).
 */
export interface ViewRecord {
  name: string;
  subtitle: string | null;
  imageUrl: string | null;
  /** Both null on a record that reports no coordinate (#3068). */
  lon: number | null;
  lat: number | null;
  metadata: Record<string, unknown>;
  /** Absent from a source that reads no makers. */
  makers?: Maker[];
  /** Every picture the item carries at its best rank, as `commonsPictureUrl` writes them (#1778). */
  itemPictures?: readonly string[];
}

/** The claim that holds each shown field on the place. */
export const CLAIM_OF: Readonly<Record<ShownField, string>> = {
  name: 'name', subtitle: 'subtitle', imageUrl: 'image_url', location: 'location', wikipediaUrl: 'metadata.wikipediaUrl',
  website: 'metadata.website', makers: MAKERS_FIELD,
};

/** The text a run's record holds under a metadata key, or null where it holds none. */
function textUnder({ metadata }: Pick<ViewRecord, 'metadata'>, key: 'wikipediaUrl' | 'website'): string | null {
  const value = metadata[key];
  return typeof value === 'string' && value !== '' ? value : null;
}

/** The Wikipedia article the run's record reports, as `reported_wikipedia_url` stores it (#1975). */
export const reportedArticle = (params: Pick<ViewRecord, 'metadata'>): string | null => textUnder(params, 'wikipediaUrl');

/** The place's own website the run's record reports, as `reported_website` stores it (#3549). */
export const reportedWebsite = (params: Pick<ViewRecord, 'metadata'>): string | null => textUnder(params, 'website');

/**
 * The credit of the picture a run reports, as its view records it: the run's
 * credit where it is that picture's, and none where a curator claims the
 * place's picture, since the run then carries the curator's photograph's
 * credit (`creditToWrite`) and naming that photographer under the source's
 * picture would credit the wrong person.
 */
export function reportedCreditOf(params: Pick<ViewRecord, 'imageUrl' | 'metadata'>, curatedFields: unknown): string | null {
  const claimed = Array.isArray(curatedFields) && curatedFields.includes('image_url');
  if (claimed || !params.imageUrl || !params.metadata.imageCredit) return null;
  return JSON.stringify(params.metadata.imageCredit);
}

/** What the run reports of the shown fields, as its record takes it. */
export function reportedReading(params: ViewRecord, curatedFields: unknown): Reading {
  return {
    name: params.name, subtitle: params.subtitle, imageUrl: params.imageUrl,
    imageCredit: reportedCreditOf(params, curatedFields) === null ? null : params.metadata.imageCredit,
    wikipediaUrl: reportedArticle(params), website: reportedWebsite(params), makers: params.makers ?? null, lon: params.lon, lat: params.lat,
  };
}

/** The metadata with one key set, or without it where there is no value. */
function withKey(metadata: Record<string, unknown>, key: string, value: unknown): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(metadata).filter(([held]) => held !== key));
  return value === null || value === undefined ? rest : { ...rest, [key]: value };
}

/**
 * The run's record reporting the picture already accepted of its item, with the
 * credit it was accepted under, while the item still carries it among its
 * best-ranked pictures (ADR-0130).
 *
 * An item often carries several pictures at one rank, and every reader keeps the first
 * by URL (`preferredPicture`, ADR-0085). A source that took another of them, under an
 * earlier rule, would otherwise be asked about on every run, one valid picture of the
 * item for another: the Art Institute of Chicago held one of its item's two pictures,
 * and Art Museums proposed the other from run 158 to 177. A picture that left the item
 * is a real change on Wikidata and is still proposed. A claimed picture's credit is the
 * curator's photograph's, and stays.
 */
export function withItsAcceptedPicture<T extends ViewRecord>(
  params: T, accepted: Pick<Reading, 'imageUrl' | 'imageCredit'>, curatedFields: readonly string[],
): T {
  if (accepted.imageUrl === null || accepted.imageUrl === params.imageUrl
    || !(params.itemPictures ?? []).includes(accepted.imageUrl)) return params;
  return {
    ...params, imageUrl: accepted.imageUrl,
    metadata: curatedFields.includes(CLAIM_OF.imageUrl) ? params.metadata : withKey(params.metadata, 'imageCredit', accepted.imageCredit),
  };
}

/** A reading's coordinate. */
export type Spot = Pick<Reading, 'lon' | 'lat'>;

/** Metres between two readings' coordinates, or null where one holds none. */
export function metresApart(a: Spot, b: Spot): number | null {
  if (a.lon === null || a.lat === null || b.lon === null || b.lat === null) return null;
  return distanceMeters(a.lon, a.lat, b.lon, b.lat);
}

/** Whether two readings give one value of the field; a coordinate read again within ten metres is one. */
export function sameValue(field: ShownField, a: Reading, b: Reading): boolean {
  if (field === 'makers') return sameMakers(a.makers ?? [], b.makers ?? []);
  if (field !== 'location') return (a[field] || null) === (b[field] || null);
  const apart = metresApart(a, b);
  return apart !== null && apart < LOCATION_UNCHANGED_METERS;
}

/** The run's record with one field of the reading `from` in it. A picture comes with its credit; a missing coordinate leaves the record's own, and a source that reads no makers brings none. */
function taking<T extends ViewRecord>(record: T, field: ShownField, from: Reading): T {
  switch (field) {
    case 'name': return { ...record, name: from.name ?? record.name };
    case 'subtitle': return { ...record, subtitle: from.subtitle };
    case 'location': return from.lon === null ? record : { ...record, lon: from.lon, lat: from.lat };
    case 'imageUrl':
      return { ...record, imageUrl: from.imageUrl, metadata: withKey(record.metadata, 'imageCredit', from.imageCredit) };
    case 'makers': return record.makers === undefined ? record : { ...record, makers: from.makers ?? [] };
    case 'wikipediaUrl':
    case 'website': return { ...record, metadata: withKey(record.metadata, field, from[field]) };
  }
}

/**
 * The run's record as the place would show it: each shown field as `shown`, the
 * derivation with the run's reading accepted, has it, and as the place `holds`
 * it where no source would stand behind the place. A field a curator claimed is
 * the run's own value where the run's source is the one the order would show,
 * which files it beside the claim, and else the place's: another source's value
 * is that source's to report.
 */
export function asThePlaceWouldShow<T extends ViewRecord>(
  params: T, holds: Reading, shown: ShownReading | null, curatedFields: readonly string[],
): T {
  const reported = reportedReading(params, []);
  return SHOWN_FIELDS.reduce((record, field) => {
    const claimed = curatedFields.includes(CLAIM_OF[field]);
    if (shown !== null && !claimed) return taking(record, field, shown);
    if (shown === null || !sameValue(field, shown, reported)) return taking(record, field, holds);
    // A claimed picture stays, and so does the name of whoever took it.
    return field === 'imageUrl' ? { ...record, metadata: withKey(record.metadata, 'imageCredit', holds.imageCredit) } : record;
  }, params);
}
