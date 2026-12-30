/**
 * Everything one traveller owns, read for the file they download (#591): their
 * account, their visits with the names of what they are on, and the regions
 * those visits paint. The traveller's own data: the caller asks it of its own
 * caller only, and no row of it is logged.
 *
 * Read as of one moment, in a transaction that sees one snapshot, so a tick
 * made while the file is put together is in all of it or in none. The number
 * of statements follows the number of world views and never the number of
 * visits.
 */

import type { PoolClient } from 'pg';
import type { CommonsOutline } from '@tyr/shared/outlineCredits';
import type { RegionVisitHow } from '@tyr/shared/visits';
import { inTransaction } from './index.js';
import { placeKindsSql } from './membership.js';
import { partOfNameSql, shownNameSql } from './placeWholes.js';
import { countedRegionSql, pinGroundSql } from './readerPredicates.js';
import { commonsGroundSql } from './shownOutline.js';
import { regionVisitStates, type RegionVisitStateRow } from './regionVisits.js';
import type { AuthProvider, TreasuresRow, UsersRow, UserVisitsRow, WorldViewsRow } from './schema.generated.js';
import { liveVisitSql, tripOrderSql, type TripDate } from './visits.js';

export type ExportAccountRow = Pick<UsersRow, 'display_name' | 'email' | 'created_at' | 'maps_app' | 'reading_languages'> & {
  /** Every way the account signs in, once each, and never the provider's own id for it. */
  providers: AuthProvider[];
};

/** Whose work a world view's names are, where its licence asks (ADR-0248). */
type ViewCreditColumns = Pick<WorldViewsRow, 'source_credit' | 'source_licence' | 'source_adapted'>;

/** One visit that counts, with the names of its referent: the columns of the other two are null. */
export type ExportVisitRow =
  Pick<UserVisitsRow, 'experience_id' | 'treasure_id' | 'region_id' | 'marked_at' | 'notes' | 'rating' | 'former_region_name'>
  & ViewCreditColumns & {
    name: string;
    part_of: string | null;
    kinds: { kind_name: string }[];
    longitude: number | null;
    latitude: number | null;
    pin_from: string | null;
    commons: CommonsOutline | null;
    wikidata: string | null;
    whc: string | null;
    makers: TreasuresRow['artists'] | null;
    makers_by_attribution: TreasuresRow['attributed_artists'] | null;
    world_view: string | null;
    how: RegionVisitHow | null;
    trips: (TripDate & { seen_at: string | null })[];
  };

export type ExportViewRow = Pick<WorldViewsRow, 'id' | 'name'> & ViewCreditColumns & { states: RegionVisitStateRow[] };

/** A region's name and the names above it, from the top of its view down. */
export interface ExportRegionRow { id: number; name: string; within: string[] }

export interface TravellerExportRows {
  account: ExportAccountRow | undefined;
  visits: ExportVisitRow[];
  views: ExportViewRow[];
  /** Every region a visit is on or paints, by id. */
  regions: Map<number, ExportRegionRow>;
}

const ACCOUNT_SQL = `
  SELECT u.display_name, u.email, u.created_at, u.maps_app, u.reading_languages,
         ARRAY(SELECT 'local'::auth_provider WHERE u.password_hash IS NOT NULL
               UNION SELECT u.auth_provider WHERE u.auth_provider IS NOT NULL
               UNION SELECT p.provider FROM user_auth_providers p WHERE p.user_id = u.id
               ORDER BY 1)::text[] AS providers
    FROM users u WHERE u.id = $1`;

/**
 * The value of `scheme` the registry holds as the place's own (ADR-0143): the
 * one that names it and no other place, before one another place claims too.
 */
const identifierSql = (scheme: 'wikidata' | 'whc') => `(
  SELECT pi.value FROM place_identifiers pi
   WHERE pi.experience_id = place.id AND pi.scheme = '${scheme}' AND pi.claims_identity
   ORDER BY pi.identifies DESC, pi.value LIMIT 1)`;

/**
 * The traveller's visits that count (`liveVisitSql`), newest tick first. A
 * place is named as a row of its own names it (`shownNameSql`), since the file
 * has no card beside it to say whose cast "London" is, and its coordinate is
 * its pin's, to the sixth decimal: a serial site, which has none, says so.
 */
const VISITS_SQL = `
  SELECT v.experience_id, v.treasure_id, v.region_id, v.marked_at, v.notes, v.rating, v.former_region_name,
         COALESCE(${shownNameSql('place')}, work.name, region.name) AS name,
         ${partOfNameSql('place.id')} AS part_of,
         ${placeKindsSql('place')} AS kinds,
         round(ST_X(place.pin)::numeric, 6)::float8 AS longitude,
         round(ST_Y(place.pin)::numeric, 6)::float8 AS latitude,
         ${pinGroundSql('place')} AS pin_from,
         ${commonsGroundSql('place')} AS commons,
         COALESCE(${identifierSql('wikidata')}, work.external_id) AS wikidata,
         ${identifierSql('whc')} AS whc,
         work.artists AS makers, work.attributed_artists AS makers_by_attribution,
         view.name AS world_view, view.source_credit, view.source_licence, COALESCE(view.source_adapted, false) AS source_adapted,
         CASE WHEN region.id IS NULL THEN NULL WHEN region.ended THEN 'closed'
              WHEN ${countedRegionSql('region')} THEN 'counted' ELSE 'somewhere' END AS how,
         COALESCE((SELECT json_agg(json_build_object('year', tr.year, 'month', tr.month, 'day', tr.day,
                                                     'seen_at', ${shownNameSql('venue')})
                                   ORDER BY ${tripOrderSql('tr')})
                     FROM user_visit_trips tr
                     LEFT JOIN experience_treasures at_link ON at_link.id = tr.at_link_id
                     LEFT JOIN experiences venue ON venue.id = at_link.experience_id
                    WHERE tr.visit_id = v.id), '[]'::json) AS trips
    FROM user_visits v
    LEFT JOIN experiences place ON place.id = v.experience_id
    LEFT JOIN treasures work ON work.id = v.treasure_id
    LEFT JOIN regions region ON region.id = v.region_id
    LEFT JOIN world_views view ON view.id = region.world_view_id
   WHERE v.user_id = $1 AND ${liveVisitSql('v', 'place')}
   ORDER BY v.marked_at DESC, v.id DESC`;

/** The world views the traveller may open: an admin's include the hidden ones. */
const VIEWS_SQL = `
  SELECT w.id, w.name, w.source_credit, w.source_licence, w.source_adapted FROM world_views w
   WHERE w.is_active AND (w.is_public OR $1) ORDER BY w.name, w.id`;

const REGIONS_SQL = `
  WITH RECURSIVE above (id, ancestor, depth) AS (
    SELECT r.id, r.parent_region_id, 1 FROM regions r WHERE r.id = ANY($1::int[])
    UNION ALL
    SELECT above.id, r.parent_region_id, above.depth + 1 FROM above JOIN regions r ON r.id = above.ancestor)
  SELECT r.id, r.name,
         ARRAY(SELECT a.name::text FROM above JOIN regions a ON a.id = above.ancestor
                WHERE above.id = r.id ORDER BY above.depth DESC) AS within
    FROM regions r WHERE r.id = ANY($1::int[])`;

async function readRows(client: PoolClient, userId: number, admin: boolean): Promise<TravellerExportRows> {
  await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
  const [account] = (await client.query<ExportAccountRow>(ACCOUNT_SQL, [userId])).rows;
  const visits = (await client.query<ExportVisitRow>(VISITS_SQL, [userId])).rows;
  const views: ExportViewRow[] = [];
  for (const view of (await client.query<Omit<ExportViewRow, 'states'>>(VIEWS_SQL, [admin])).rows) {
    views.push({ ...view, states: await regionVisitStates(userId, view.id, client) });
  }
  const regionIds = new Set([
    ...visits.flatMap(visit => (visit.region_id === null ? [] : [visit.region_id])),
    ...views.flatMap(view => view.states.map(state => state.region_id)),
  ]);
  const regions = (await client.query<ExportRegionRow>(REGIONS_SQL, [[...regionIds]])).rows;
  return { account, visits, views, regions: new Map(regions.map(region => [region.id, region])) };
}

/** What the traveller `userId` owns; `admin` reads the regions their visits paint in hidden world views too. */
export function travellerExportRows(userId: number, admin: boolean): Promise<TravellerExportRows> {
  return inTransaction(client => readRows(client, userId, admin));
}
