/**
 * Which markers of a famous person stand at their house (ADR-0293 decision 6).
 * What is done about them is `controllers/experience/lifeHouseJoin.ts`, which a
 * run is handed (`JoinMarkers`): it writes memberships and folds places, and
 * a service reaches neither.
 */

import { distanceMeters } from '@tyr/shared/moves';
import { pool } from '../../../db/index.js';
import { admissionPinnedSql, membershipAdmittedSql, sourcePlacesSql } from '../../../db/membership.js';
import { hasPinSql } from '../../../db/readerPredicates.js';
import { ONE_PLACE_METERS } from './choice.js';

/** A place of the kind: the record its source knows it by, where it stands, and whose life it was part of. */
export interface LifePlace {
  placeId: number;
  externalId: string;
  lon: number;
  lat: number;
  people: string[];
  admitted: boolean;
  /** A curator said whether it is offered, and no run changes it. */
  pinned: boolean;
  /** The places a curator said this one is not: no run makes one of the two. */
  apartFrom: number[];
}

/** A house as it is joined with markers; one a run is about to write has no place yet. */
export type House = Pick<LifePlace, 'externalId' | 'lon' | 'lat' | 'people'>;

/**
 * The places a curator said the place of `e` is not, whichever way they said
 * it: the pair answered two places, one separated from the other, or a merge of
 * the two undone.
 */
const APART_FROM_SQL = `ARRAY(
              SELECT p.place_a + p.place_b - e.id FROM experience_merge_proposals p
               WHERE e.id IN (p.place_a, p.place_b) AND p.answer = 'two' AND NOT p.answered_by_catalogue
              UNION
              SELECT s.original_id + s.separated_id - e.id FROM experience_separations s
               WHERE e.id IN (s.original_id, s.separated_id) AND s.undone_at IS NULL
              UNION
              SELECT g.survivor_id + g.folded_id - e.id FROM experience_merges g
               WHERE e.id IN (g.survivor_id, g.folded_id) AND g.undone_at IS NOT NULL)`;

/** The places a source of the kind offers, and those a curator refused, which no neighbour answers. */
export async function placesOfSource(sourceId: number): Promise<LifePlace[]> {
  const { rows } = await pool.query<LifePlace>(
    `SELECT e.id AS "placeId", m.external_id AS "externalId", ST_X(e.pin) AS lon, ST_Y(e.pin) AS lat,
            ARRAY(SELECT s.item FROM experience_subjects s WHERE s.experience_id = e.id AND s.line = 'commemorates' ORDER BY s.ordinal) AS people,
            ${membershipAdmittedSql('m')} AS admitted, ${admissionPinnedSql('m')} AS pinned, ${APART_FROM_SQL} AS "apartFrom"
       FROM ${sourcePlacesSql('e', 'm')}
      WHERE m.source_id = $1 AND ${hasPinSql('e')} AND (${membershipAdmittedSql('m')} OR ${admissionPinnedSql('m')})
      ORDER BY m.external_id`,
    [sourceId],
  );
  return rows;
}

/** The markers that are the house: near it, and of nobody the house does not name; an offered one first, then the nearest. */
export function markersOfHouse(house: House, markers: readonly LifePlace[]): LifePlace[] {
  const people = new Set(house.people);
  const away = (marker: LifePlace) => distanceMeters(house.lon, house.lat, marker.lon, marker.lat);
  return markers
    .filter(marker => marker.people.length > 0 && marker.people.every(person => people.has(person)) && away(marker) <= ONE_PLACE_METERS)
    .sort((a, b) => Number(b.admitted) - Number(a.admitted) || away(a) - away(b));
}

/**
 * The markers still places of their own after a joining, those a curator set
 * apart from the house among them, and those whose house has to be written first.
 */
export interface JoinedMarkers {
  left: LifePlace[];
  waiting: LifePlace[];
}

/** Makes one place of each house and the markers that are it, in the run `syncLogId`. */
export type JoinMarkers = (houses: readonly House[], markers: readonly LifePlace[], syncLogId: number | null) => Promise<JoinedMarkers>;
