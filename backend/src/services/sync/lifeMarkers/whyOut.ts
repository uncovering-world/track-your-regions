/**
 * Why a marker the source holds is out, for the sweep to write (#3887): what
 * the choice left it out for, or what became of the object on the map where
 * the layer names it as a marker of a famous person no more.
 */

import { distanceMeters } from '@tyr/shared/moves';
import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { isIdentifier } from '@tyr/shared/identifiers';
import { LIFE_HOMES_SOURCE_ID, LIFE_MARKERS_SOURCE_ID } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { membershipAdmittedSql, sourcePlacesSql } from '../../../db/membership.js';
import type { UnnamedRow } from '../syncContract.js';
import { reasonThatStands } from '../unnamedPlaces.js';
import { MARKER_KINDS, type LifeMarker } from './candidates.js';
import type { LeftFor, Placed } from './choice.js';
import type { Studied } from './studies.js';

/** What a run read and chose, as the reasons read it. */
export interface MarkersRead {
  markers: readonly LifeMarker[];
  left: ReadonlyMap<string, LeftFor>;
  studied: Studied;
}

/** The place of the same person that is offered instead, or that a curator keeps out. */
export function besideTheirPlace(at: Pick<Placed, 'lon' | 'lat'>, place: Placed, known: { name: string; offered: boolean } | undefined): AdmissionWhy {
  return why('beside-their-place', {
    into: place.ref, intoLabel: known?.name ?? null, metres: Math.round(distanceMeters(at.lon, at.lat, place.lon, place.lat)), offered: known?.offered ?? true,
  });
}

/** What each of the records is called and whether it is offered, once the run has written them. */
export async function knownPlaces(refs: readonly string[]): Promise<Map<string, { name: string; offered: boolean }>> {
  if (refs.length === 0) return new Map();
  const { rows } = await pool.query<{ ref: string; name: string; offered: boolean }>(
    `SELECT m.external_id AS ref, e.name, ${membershipAdmittedSql('m')} AS offered
       FROM ${sourcePlacesSql('e', 'm')} WHERE m.source_id = ANY($1::int[]) AND m.external_id = ANY($2::text[])`,
    [[LIFE_MARKERS_SOURCE_ID, LIFE_HOMES_SOURCE_ID], [...refs]],
  );
  return new Map(rows.map(({ ref, ...known }) => [ref, known]));
}

/** What the layer holds of objects it no longer names as markers of somebody listed: nothing, another kind of object, or a marker of nobody listed. */
async function whatBecameOf(refs: readonly string[]): Promise<Map<string, AdmissionWhy>> {
  if (refs.length === 0) return new Map();
  const { rows } = await pool.query<{ ref: string; held: boolean; marker: boolean }>(
    `SELECT asked.ref, o.osm_id IS NOT NULL AS held,
            COALESCE(o.tags->>'historic' = 'memorial' AND o.tags->>'memorial' = ANY($2::text[]), false) AS marker
       FROM unnest($1::text[]) AS asked(ref)
       LEFT JOIN osm_objects o ON o.osm_type = upper(left(asked.ref, 1)) AND o.osm_id = split_part(asked.ref, '/', 2)::bigint`,
    [[...refs], [...MARKER_KINDS]],
  );
  const what = (row: { held: boolean; marker: boolean }) => {
    if (!row.held) return 'object';
    return row.marker ? 'people' : 'marker';
  };
  return new Map(rows.map((row) => [row.ref, why('gone-from-source', { source: 'osm', what: what(row) })]));
}

const namesOf = (people: ReadonlyArray<{ name: string }>): string[] => people.map(({ name }) => name);

/** What the choice left one marker out for; null for one whose words went unread. */
function whyLeft(marker: LifeMarker, { left, studied }: MarkersRead, known: ReadonlyMap<string, { name: string; offered: boolean }>): AdmissionWhy | null {
  const school = studied.get(marker.ref);
  if (school) return why('only-studied', { people: school });
  const cause = left.get(marker.ref);
  if (!cause) return null;
  if (cause.why === 'beside') return besideTheirPlace(marker, cause.place, known.get(cause.place.ref));
  return why('no-part-of-life', { people: namesOf(marker.people), readFrom: cause.why === 'no-words' ? 'photo' : 'marker' });
}

/** Why each of the rows is out, by its object: one a curator added names none, and nothing is said of it. One whose words this run could not read keeps the reason it was refused for. */
export async function whyMarkersOut(rows: readonly UnnamedRow[], read: MarkersRead): Promise<Map<string, AdmissionWhy>> {
  const markers = new Map(read.markers.map((marker) => [marker.ref, marker]));
  const beside = rows.flatMap(({ externalId }) => {
    const cause = read.left.get(externalId);
    return cause?.why === 'beside' ? [cause.place.ref] : [];
  });
  const known = await knownPlaces(beside);
  const gone = await whatBecameOf(rows.map(({ externalId }) => externalId).filter((ref) => isIdentifier('osm', ref) && !markers.has(ref)));
  return new Map(rows.flatMap((row) => {
    const marker = markers.get(row.externalId);
    const reason = marker ? whyLeft(marker, read, known) ?? reasonThatStands(row) : gone.get(row.externalId);
    return reason ? [[row.externalId, reason] as const] : [];
  }));
}
