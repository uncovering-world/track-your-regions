/**
 * What a run does about another source's view of the place it is writing
 * (ADR-0084, #1246).
 *
 * The upsert records the run's own view on its membership whatever happens to
 * the place, and asks here which of the fields it brings another source of the
 * same place contradicts, and which it reports empty where another source
 * reports a value. Those it writes as the place already holds them: the
 * place keeps its value and the run proposes nothing about the field, so
 * neither source overwrites the other; the two views stand on the memberships
 * until the sources agree. A field no other source contradicts follows the gate
 * and the claims exactly as before.
 *
 * Kept as the place holds it rather than guarded in the statement, so the
 * statement's arms, the diff and the held proposal all see one record: a
 * contested field is no difference at all, and so it is neither written, nor
 * held, nor filed as a refused claim.
 */

import type { PoolClient } from 'pg';
import { LOCATION_UNCHANGED_METERS } from '@tyr/shared/moves';
import {
  membershipViewSql, otherViewsSql, viewDisagreementsSql, viewSilencesSql, VIEW_FIELDS, type ViewField,
} from '../../db/sourceViews.js';

/**
 * The part of a run's record a view is read from, as `ExperienceUpsertParams`
 * carries it (declared here rather than imported, since the upsert imports this
 * module).
 */
export interface ViewRecord {
  sourceId: number;
  externalId: string;
  name: string;
  subtitle: string | null;
  imageUrl: string | null;
  /** Both null on a record that reports no coordinate (#3068). */
  lon: number | null;
  lat: number | null;
  /** `lon`/`lat` is a place of several points' anchor, which no other view contests (ADR-0095). */
  locationIsAnchor?: boolean;
  metadata: Record<string, unknown>;
  /** Every picture the item carries at its best rank, as `pictureUrl` writes them (#1778). */
  itemPictures?: readonly string[];
}

/**
 * The stored columns `keptAsStored` puts back, as the upsert's snapshot read them. The
 * coordinate is null on a place that holds none: an area or a line standing on its own
 * outline or line, and a record of shape none (ADR-0218 decision 5).
 */
export interface StoredView {
  name: string;
  subtitle: string | null;
  image_url: string | null;
  metadata: Record<string, unknown> | null;
  lon: number | string | null;
  lat: number | string | null;
}

/** The Wikipedia article the run's record reports, as `reported_wikipedia_url` stores it (#1975). */
export function reportedArticle(params: Pick<ViewRecord, 'metadata'>): string | null {
  const article = params.metadata.wikipediaUrl;
  return typeof article === 'string' && article !== '' ? article : null;
}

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

/**
 * The fields of the run's record that some other standing view of the place
 * contradicts, or that the run leaves empty where another view reports a value
 * (`viewSilencesSql`): either way the run's value is not the place's to take.
 *
 * Only views under another id ask (ADR-0085). Two sources that know the place by one
 * Wikidata item read one item: every reader keeps one picture of it
 * (`preferredPicture`), and a run writing the place chooses among the item's
 * coordinates by one rule over the same evidence (`withChosenCoordinate`,
 * `itemCoordinate.ts`, ADR-0204), so where their views differ one of them
 * read the item before an edit the other has seen:
 * the newer reading is written, and nobody is asked (#1246). The question is
 * for sources that are different data — a World Heritage id beside a Wikidata
 * item, or a serial site's component beside the item its point is tied to
 * (`otherViewsSql`, #2061).
 * `placeId` is the place the run's lock found; a place the run is creating has
 * no other view and is not asked.
 */
export async function contestedFields(
  query: Pick<PoolClient, 'query'>,
  placeId: number,
  params: ViewRecord,
): Promise<ViewField[]> {
  const incoming = {
    name: '$3::text',
    subtitle: '$4::text',
    imageUrl: '$5::text',
    location: 'ST_SetSRID(ST_MakePoint($6::float8, $7::float8), 4326)',
    wikipediaUrl: '$8::text',
  };
  const result = await query.query<{ field: ViewField }>(
    `SELECT DISTINCT unnest(
              ${viewDisagreementsSql(incoming, membershipViewSql('m'), LOCATION_UNCHANGED_METERS)}
              || ${viewSilencesSql(incoming, membershipViewSql('m'))}) AS field
       FROM ${otherViewsSql('$1', '$2', '$9')}`,
    [placeId, params.externalId, params.name, params.subtitle, params.imageUrl, params.lon, params.lat,
      reportedArticle(params), params.sourceId],
  );
  const contested = new Set(result.rows.map(row => row.field));
  // An anchor is the run's, not the place's coordinate (ADR-0095): there is no
  // view of it to contest, and a choice keyed on it would expire at every move.
  return VIEW_FIELDS.filter(field => contested.has(field) && !(field === 'location' && params.locationIsAnchor));
}

/**
 * Whether the place keeps the picture it holds rather than take the one the run chose
 * (ADR-0130): yes while the held picture is still one of the item's best-ranked pictures.
 *
 * An item often carries several pictures at one rank, and every reader keeps the first
 * by URL (`preferredPicture`, ADR-0085). A place that took another of them, under an
 * earlier rule or from another source, would otherwise be asked on every run to swap one
 * valid picture of its item for another: the Art Institute of Chicago held one of its
 * item's two pictures, and Art Museums proposed the other from run 158 to 177. A picture
 * that left the item is a real change on Wikidata and is still proposed.
 */
export function keepsItsPicture(params: ViewRecord, stored: StoredView): boolean {
  return stored.image_url !== null && params.imageUrl !== stored.image_url
    && (params.itemPictures ?? []).includes(stored.image_url);
}

/**
 * The fields a run writes as the place stores them: those another source contradicts
 * (`contestedFields`), and the picture while the item still carries it
 * (`keepsItsPicture`). The run and its preview both ask this, so a dry run reports
 * what the run would write.
 */
export async function fieldsKeptAsStored(
  query: Pick<PoolClient, 'query'>,
  placeId: number,
  params: ViewRecord,
  stored: StoredView,
): Promise<ViewField[]> {
  return [
    ...await contestedFields(query, placeId, params),
    ...(keepsItsPicture(params, stored) ? ['imageUrl' as const] : []),
  ];
}

/** The run's metadata with one key as the place stores it, or without it where the place holds none. */
function keepStoredKey(metadata: Record<string, unknown>, stored: StoredView, key: string): void {
  const storedMetadata = stored.metadata ?? {};
  if (Object.hasOwn(storedMetadata, key)) metadata[key] = storedMetadata[key];
  else delete metadata[key];
}

/**
 * The run's record with each contested field as the place holds it. The
 * picture's credit goes with the picture: the place keeps the credit of the
 * photograph it keeps, or none where it holds none. The article is a key of
 * the metadata, kept the same way.
 *
 * A place that holds no coordinate has none to keep (#2766): the run's is
 * written, and `place_ground()` gives it up again for the place's own outline
 * or line, as it does for any run's coordinate there (`docs/tech/experiences.md`
 * § Location model). The missing coordinate is no number: read as one, it is
 * 0°, 0°, a point in the Gulf of Guinea.
 */
export function keptAsStored<T extends ViewRecord>(
  params: T,
  stored: StoredView,
  contested: readonly ViewField[],
): T {
  if (contested.length === 0) return params;
  const kept = { ...params, metadata: { ...params.metadata } };
  for (const field of contested) {
    if (field === 'name') kept.name = stored.name;
    if (field === 'subtitle') kept.subtitle = stored.subtitle;
    if (field === 'location' && stored.lon != null && stored.lat != null) {
      kept.lon = Number(stored.lon);
      kept.lat = Number(stored.lat);
    }
    if (field === 'imageUrl') {
      kept.imageUrl = stored.image_url;
      keepStoredKey(kept.metadata, stored, 'imageCredit');
    }
    if (field === 'wikipediaUrl') keepStoredKey(kept.metadata, stored, 'wikipediaUrl');
  }
  return kept;
}
