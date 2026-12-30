/**
 * What the pair card reads of a pair one Wikidata item proposes (#2126,
 * ADR-0218 decision 14): a kind's place, the card's own, and the place made of
 * parts that holds its item. Places of worship's Khajuraho Group of Monuments
 * (13685) and the World Heritage site of that name (170) share Q167298; the
 * card reads the item, how the place stands on the ground, the site, its parts
 * with their distances from the place's pin, and how many of them the place's
 * own kinds hold too, so a curator answers what the two are to each other.
 *
 * Read from the serving tables alone, as a curator's route must be
 * (ADR-0124 decision 4): the parts from their records, the place's outline
 * from the view it shows. The item's label is read beside the pair's other
 * items (`queryMergeProposals`).
 */

import {
  KINDS, MEMBERSHIPS, WORLD_HERITAGE_SOURCE_ID, componentRecordSql, kindRecordSql, membershipAdmittedInKindSql,
  membershipVisibleSql,
} from '../../db/membership.js';
import { hasPinSql } from '../../db/readerPredicates.js';

/** The object a place's shown outline was read from, `way/257071487`, or null. */
function outlineRefSql(e: string): string {
  return `(SELECT g.object_refs[1] FROM record_geometries g WHERE g.id = ${e}.boundary_view_id)`;
}

/** Every object a place's shown outline was read from, sorted, so two outlines compare whole. */
function outlineRefsSql(e: string): string {
  return `(SELECT array(SELECT r FROM unnest(g.object_refs) r ORDER BY r) FROM record_geometries g WHERE g.id = ${e}.boundary_view_id)`;
}

/**
 * The parts of the whole `b`, a part a curator has not read yet among them,
 * each with its line on the
 * whole's list (`441-001`), its distance from the pin of the place `e`,
 * whether its outline holds that pin and whether the two show one outline,
 * listed by their line, then by name.
 */
function partsSql(e: string, b: string): string {
  return `(SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', pp.id, 'name', pp.name,
             'ref', (SELECT rec.external_id FROM ${MEMBERSHIPS} rec
                      WHERE rec.experience_id = pp.id AND rec.whole_id = ${b}.id AND ${componentRecordSql('rec')}
                      ORDER BY rec.id LIMIT 1),
             'distanceM', round(ST_Distance(${e}.pin::geography, pp.pin::geography))::int,
             'holdsPin', COALESCE(ST_Covers(pp.boundary, ${e}.pin), false),
             'sameOutline', COALESCE(${outlineRefsSql('pp')} = ${outlineRefsSql(e)}, false),
             'imageUrl', pp.image_url, 'imageCredit', pp.metadata -> 'imageCredit')
             ORDER BY (SELECT rec.external_id FROM ${MEMBERSHIPS} rec
                        WHERE rec.experience_id = pp.id AND rec.whole_id = ${b}.id AND ${componentRecordSql('rec')}
                        ORDER BY rec.id LIMIT 1) NULLS LAST, pp.name, pp.id), '[]'::jsonb)
            FROM experience_parts x JOIN experiences pp ON pp.id = x.part_id
           WHERE x.whole_id = ${b}.id AND pp.merged_into_id IS NULL)`;
}

/**
 * The farthest two of the whole's parts stand apart, measured on the sphere
 * pair by pair, so a whole across the dateline is not read as its short side;
 * null for fewer than two parts with a pin.
 */
function partsSpreadSql(b: string): string {
  return `(WITH pins AS (SELECT sp.id, sp.pin FROM experience_parts sx JOIN experiences sp ON sp.id = sx.part_id
                          WHERE sx.whole_id = ${b}.id AND ${hasPinSql('sp')} AND sp.merged_into_id IS NULL)
           SELECT round(max(ST_Distance(one.pin::geography, other.pin::geography)))::int
             FROM pins one JOIN pins other ON other.id > one.id)`;
}

/** The whole's parts that hold a record a kind of the place `e` admits, and how many of those wait for a curator. */
function partsInKindSql(e: string, b: string, waiting: boolean): string {
  return `(SELECT count(DISTINCT x.part_id)::int
             FROM experience_parts x
             JOIN ${MEMBERSHIPS} pk ON pk.experience_id = x.part_id AND ${membershipAdmittedInKindSql('pk')}
            WHERE x.whole_id = ${b}.id
              ${waiting ? `AND NOT ${membershipVisibleSql('pk')}` : ''}
              AND pk.kind_id IN (SELECT ek.kind_id FROM ${MEMBERSHIPS} ek WHERE ek.experience_id = ${e}.id AND ${kindRecordSql('ek')}))`;
}

/**
 * The facts of the pair `p` whose kind's place is `e` and whose place made of
 * parts is `b`, as a jsonb object, or null for a pair no item proposed. The
 * item's label and description are filled in after (`termsOf`).
 */
export function sharedItemSql(p: string, e: string, b: string): string {
  return `CASE WHEN ${p}.found_by = 'shared_item' THEN jsonb_build_object(
    'item', ${p}.shared_item,
    'wholeId', ${b}.id, 'wholeName', ${b}.name,
    'wholeKinds', (SELECT COALESCE(jsonb_agg(k.name ORDER BY k.display_priority, k.id), '[]'::jsonb)
                     FROM ${MEMBERSHIPS} km JOIN ${KINDS} k ON k.id = km.kind_id WHERE km.experience_id = ${b}.id),
    'wholeRef', (SELECT s.external_id FROM ${MEMBERSHIPS} s
                  WHERE s.experience_id = ${b}.id AND s.source_id = ${WORLD_HERITAGE_SOURCE_ID} AND ${kindRecordSql('s')}
                  ORDER BY s.id LIMIT 1),
    'placeHasPin', ${hasPinSql(e)},
    'placeAreaKm2', ${e}.area_km2,
    'placeOutline', ${outlineRefSql(e)},
    'placeOutlineLicence', (SELECT g.licence FROM record_geometries g WHERE g.id = ${e}.boundary_view_id),
    'partsSpreadM', ${partsSpreadSql(b)},
    'parts', ${partsSql(e, b)},
    'partsInKind', ${partsInKindSql(e, b, false)},
    'partsInKindWaiting', ${partsInKindSql(e, b, true)}) END`;
}
