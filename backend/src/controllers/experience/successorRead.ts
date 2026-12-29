/**
 * What a place's card says of what stood where it stands, and of what stands
 * where it stood (#3022, ADR-0225 decision 21): "Replaced by the Spire of
 * Dublin (2003)" on Nelson's Pillar, "Stands where Nelson's Pillar stood
 * (1809–1966)" on the Spire. Read from the relations *replaced by* a curator
 * let stand.
 *
 * A place is named only where a reader is shown it (`placeOrPartOfferedSql`),
 * so a card never names a place still waiting for a curator, nor one a merge folded away.
 */

import { placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { stoodPeriodSql } from '../../db/readDays.js';
import { linkKindSql } from './liesWithinRead.js';
import { readerRegionsJsonSql } from './readerRegions.js';

/** One end of a standing period as `json`, or null where it is not known. */
const dayJsonSql = (side: 'from' | 'until'): string => `CASE WHEN p.${side}_year IS NULL THEN NULL ELSE json_build_object(
      'year', p.${side}_year, 'month', p.${side}_month, 'day', p.${side}_day, 'span', p.${side}_span, 'circa', p.${side}_circa) END`;

/** When the place `place` first stood, or when it last stopped, as `json`: null where it holds no period of its own or the day is not known. */
function stoodDaySql(place: string, side: 'from' | 'until'): string {
  return `(SELECT ${dayJsonSql(side)} FROM place_periods p
            WHERE p.experience_id = ${place} AND p.kind_id IS NULL AND ${stoodPeriodSql('p')}
            ORDER BY p.ordinal ${side === 'from' ? 'ASC' : 'DESC'} LIMIT 1)`;
}

/** The places on the other end of the place `e`'s *replaced by* relations, as a JSON array by name; a proposed one with the statement read. */
function replacementsJsonSql(
  e: string, own: 'from_id' | 'to_id', other: 'from_id' | 'to_id', state: 'standing' | 'proposed' = 'standing', only = 'TRUE',
): string {
  const statement = state === 'standing' ? '' : `
               'property', rel.statement_property, 'item', split_part(rel.statement_id, '$', 1),`;
  return `COALESCE((
      SELECT json_agg(json_build_object(${statement}
               'id', rp.id, 'name', rp.name, 'from', ${stoodDaySql('rp.id', 'from')}, 'until', ${stoodDaySql('rp.id', 'until')},
               'kind_id', ${linkKindSql('rp.id')}, 'regions', ${readerRegionsJsonSql('rp.id')})
             ORDER BY rp.name, rp.id)
        FROM experience_relations rel
        JOIN experiences rp ON rp.id = rel.${other}
       WHERE rel.${own} = ${e}.id AND rel.relation = 'replaced_by' AND rel.state = '${state}'
         AND ${placeOrPartOfferedSql('rp')} AND ${only}), '[]'::json)`;
}

/** What stands where the place `e` stood. */
export const replacedByJsonSql = (e: string): string => replacementsJsonSql(e, 'from_id', 'to_id');

/** What stood where the place `e` stands. */
export const replacesJsonSql = (e: string): string => replacementsJsonSql(e, 'to_id', 'from_id');

/** What Wikidata says stands where the place `e` stood and no curator has answered, each with the statement: those `askedOf` its id lets through. */
export const proposedSuccessorsJsonSql = (e: string, askedOf: (successorId: string) => string): string =>
  replacementsJsonSql(e, 'from_id', 'to_id', 'proposed', askedOf('rp.id'));
