/**
 * Whose outline a place shows, as every read that draws one or stands a pin on
 * one asks it, for its credit (ADR-0354 decision 4): OpenStreetMap's for all
 * but the map files of Wikimedia Commons a curator named, each of which is
 * credited by its own page and licence.
 */

import { pinGroundSql } from './readerPredicates.js';

/** The outline the place `e` shows, as `ShownOutline` answers it; NULL where it shows none. */
export function shownOutlineSql(e = 'e'): string {
  return `(SELECT json_build_object('origin', view.origin, 'objects', view.object_refs, 'licence', view.licence,
                                    'by_curator', view.record_id IS NULL)
             FROM record_geometries view WHERE view.id = ${e}.boundary_view_id)`;
}

/**
 * The Commons file the place `e` stands on, as `CommonsCredit` answers it: the
 * outline in place of a coordinate is one a curator took from Commons. NULL on
 * any other place, whose ground is OpenStreetMap's.
 */
export function commonsGroundSql(e = 'e'): string {
  return `(SELECT json_build_object('file', view.object_refs[1], 'licence', view.licence)
             FROM record_geometries view
            WHERE view.id = ${e}.boundary_view_id AND view.origin = 'commons' AND ${pinGroundSql(e)} = 'outline')`;
}
