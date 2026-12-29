/**
 * What a place's card says of what lies within what (#2125, ADR-0232
 * decision 6): the places it stands in, the smallest first, and the places
 * that stand in it, read from `experience_lies_within`, which
 * `refresh_lies_within()` derives. The Alexander Column "stands on Palace
 * Square"; Palace Square lists the column; Museum Island lists its museums.
 *
 * A place is named only where a reader is shown it (`placeOrPartOfferedSql`),
 * so a card never names a place still waiting for a curator. Each carries what
 * a link to it is built from (ADR-0042): the kind it is shown under and the
 * regions it is placed in.
 */

import { KINDS, MEMBERSHIPS, kindRecordSql, membershipOfferedSql } from '../../db/membership.js';
import { placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { readerRegionsJsonSql } from './readerRegions.js';

/** Whether the place `place` (an int expression) is a square by one of its kinds' types: what a traveller stands on. */
export function squareSql(place: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} sq WHERE sq.experience_id = ${place} AND ${kindRecordSql('sq')} AND sq.type = 'square')`;
}

/** The kind a link to the place `place` names: its first kind in display order that offers it, or null. */
export function linkKindSql(place: string): string {
  return `(SELECT lk.kind_id FROM ${MEMBERSHIPS} lk JOIN ${KINDS} lkk ON lkk.id = lk.kind_id
            WHERE lk.experience_id = ${place} AND ${membershipOfferedSql('lk')}
            ORDER BY lkk.display_priority, lkk.id LIMIT 1)`;
}

/**
 * The places the place `e` lies within, as a JSON array, the smallest first
 * (the one its card names): id, name, whether it is a square, how it lies in
 * it (point, outline or line), and what a link to it needs.
 */
export function liesWithinJsonSql(e: string): string {
  return `COALESCE((
      SELECT json_agg(json_build_object(
               'id', lwo.id, 'name', lwo.name, 'square', ${squareSql('lwo.id')}, 'basis', lw.basis,
               'kind_id', ${linkKindSql('lwo.id')}, 'regions', ${readerRegionsJsonSql('lwo.id')})
             ORDER BY ST_Area(lwo.boundary::geography), lwo.id)
        FROM experience_lies_within lw
        JOIN experiences lwo ON lwo.id = lw.outer_id
       WHERE lw.inner_id = ${e}.id AND ${placeOrPartOfferedSql('lwo')}), '[]'::json)`;
}

/** The places that lie within the place `e`, as a JSON array by name: id, name and what a link to it needs. */
export function holdsWithinJsonSql(e: string): string {
  return `COALESCE((
      SELECT json_agg(json_build_object(
               'id', lwi.id, 'name', lwi.name,
               'kind_id', ${linkKindSql('lwi.id')}, 'regions', ${readerRegionsJsonSql('lwi.id')})
             ORDER BY lwi.name, lwi.id)
        FROM experience_lies_within lw
        JOIN experiences lwi ON lwi.id = lw.inner_id
       WHERE lw.outer_id = ${e}.id AND ${placeOrPartOfferedSql('lwi')}), '[]'::json)`;
}
