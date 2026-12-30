/**
 * A traveller's own data as a file (#591): GET /api/users/me/export, all of it
 * as JSON, and GET /api/users/me/export/csv, their visits as a table. What the
 * file holds and leaves out is `docs/tech/data-export.md`.
 *
 * Read for the caller alone (`travellerExportRows`). The answer is the
 * fullest record of a person the product gives out, so nothing of it is
 * logged: a failure is logged by its kind.
 */

import { exportFileName } from '@tyr/shared/accountExport';
import type { AuthProvider } from '@tyr/shared/auth';
import { commonsOutlineCredit, type CommonsOutline } from '@tyr/shared/outlineCredits';
import type { ExportedVisit, ExportedWorldView, MyExport } from '../../api/responses/myExport.js';
import type { RouteExchange } from '../../api/route.js';
import {
  travellerExportRows, type ExportRegionRow, type ExportViewRow, type ExportVisitRow, type TravellerExportRows,
} from '../../db/travellerExport.js';
import type { TripDate } from '../../db/visits.js';
import { notFound, readFailure } from '../../middleware/errorHandler.js';
import { visitsCsv } from './exportCsv.js';

const PROVIDER_WORDS: Record<AuthProvider, string> = { local: 'Email and password', google: 'Google', apple: 'Apple' };

const NOT_INCLUDED = [
  'What you did as a curator or an admin. It belongs to the catalogue\'s history.',
  'Your password and your sign-in sessions.',
  'The address of your profile picture and the time you were last here.',
  'Which places you were already shown as new.',
  'Questions about your visits that still wait for your answer.',
  'What only your browser keeps, such as the theme.',
];

const OSM_CREDIT = '© OpenStreetMap contributors';

/** Whose outline or line a place's point came from: a curator's file from Commons, else OpenStreetMap's. */
function groundCredit(commons: CommonsOutline | null): string {
  return commons ? commonsOutlineCredit(commons) : OSM_CREDIT;
}

/** A trip's date as precisely as it was given: 2015, 2019-03, 2022-08-14, or null for none. */
function dateOf({ year, month, day }: TripDate): string | null {
  if (year === null) return null;
  return [String(year), ...[month, day].flatMap(part => (part === null ? [] : [String(part).padStart(2, '0')]))].join('-');
}

/** A world view's credit in one line, as its screen words it (`ViewCreditLine`); null for a view of our own. */
function viewCreditOf(view: Pick<ExportViewRow, 'source_credit' | 'source_licence' | 'source_adapted'>): string | null {
  if (!view.source_credit) return null;
  const source = `${view.source_adapted ? 'Adapted from' : 'From'} ${view.source_credit}`;
  return [source, view.source_licence].filter(part => part !== null).join(' · ');
}

function visitOf(row: ExportVisitRow, regions: TravellerExportRows['regions']): ExportedVisit {
  const common = { name: row.name, markedAt: row.marked_at.toISOString(), notes: row.notes, rating: row.rating };
  const trips = row.trips.map(trip => ({ date: dateOf(trip) }));
  if (row.region_id !== null) {
    return {
      on: 'region', ...common, trips,
      within: regions.get(row.region_id)?.within ?? [], worldView: row.world_view as string,
      how: row.how as NonNullable<ExportVisitRow['how']>, movedFrom: row.former_region_name, credit: viewCreditOf(row),
    };
  }
  if (row.treasure_id !== null) {
    return {
      on: 'work', ...common, makers: row.makers ?? [], makersByAttribution: row.makers_by_attribution ?? [],
      wikidata: row.wikidata as string,
      trips: row.trips.map(trip => ({ date: dateOf(trip), seenAt: trip.seen_at })),
    };
  }
  return {
    on: 'place', ...common, trips,
    partOf: row.part_of, kinds: row.kinds.map(kind => kind.kind_name), latitude: row.latitude, longitude: row.longitude,
    wikidata: row.wikidata, worldHeritage: row.whc,
    credit: row.latitude !== null && row.pin_from !== null ? groundCredit(row.commons) : null,
  };
}

const pathOf = (region: Pick<ExportRegionRow, 'name' | 'within'>): string => [...region.within, region.name].join('\n');

/** The regions of one view the visits paint, in name order down its tree; a tick on a closed region paints none. */
function worldViewOf(view: ExportViewRow, regions: TravellerExportRows['regions']): ExportedWorldView {
  const painted = view.states.flatMap(({ region_id, how }) => {
    const region = regions.get(region_id);
    return region && how !== 'closed' ? [{ name: region.name, within: region.within, how }] : [];
  });
  return {
    worldView: view.name, credit: viewCreditOf(view),
    regions: painted.sort((a, b) => pathOf(a).localeCompare(pathOf(b), 'en')),
  };
}

/** The caller's rows, or a failure in words; the log gets the failure's kind and no row of the answer. */
async function rowsOf(caller: Express.User): Promise<TravellerExportRows & { account: NonNullable<TravellerExportRows['account']> }> {
  let rows: TravellerExportRows;
  try {
    rows = await travellerExportRows(caller.id, caller.role === 'admin');
  } catch (error) {
    const { name, code } = error as { name?: string; code?: string };
    console.error('Error reading a traveller\'s export:', name, code);
    throw readFailure(error, 'Your data could not be read just now. Try again in a moment.');
  }
  if (!rows.account) throw notFound('User not found');
  return { ...rows, account: rows.account };
}

export async function getMyExport({ caller }: { caller: Express.User }, { res }: Pick<RouteExchange, 'res'>): Promise<MyExport> {
  const { account, visits, views, regions } = await rowsOf(caller);
  const exportedAt = new Date();
  res.attachment(exportFileName(exportedAt, 'json'));
  return {
    format: 'track-your-regions-export',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    notIncluded: NOT_INCLUDED,
    account: {
      name: account.display_name,
      email: account.email,
      signsInWith: account.providers.map(provider => PROVIDER_WORDS[provider]),
      memberSince: account.created_at?.toISOString() ?? null,
      settings: { mapsApp: account.maps_app, readingLanguages: account.reading_languages },
    },
    visits: visits.map(row => visitOf(row, regions)),
    regionsVisited: views.map(view => worldViewOf(view, regions)).filter(view => view.regions.length > 0),
  };
}

export async function getMyExportCsv({ caller }: { caller: Express.User }, { res }: Pick<RouteExchange, 'res'>): Promise<string> {
  const { visits, regions } = await rowsOf(caller);
  res.attachment(exportFileName(new Date(), 'csv'));
  return visitsCsv(visits.map(row => visitOf(row, regions)));
}
