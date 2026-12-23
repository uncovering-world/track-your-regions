/**
 * Every row a reader is offered today, a place in each of its kinds and a work at its venues, with
 * the values a list or a card shows of it (#3459): what the hand-made lists cannot see of a change.
 */
import type { PoolClient } from 'pg';
import { MEMBERSHIPS, siteLineRecordSql } from '../../../db/membership.js';
import { publishedContentSql } from '../../../db/readerPredicates.js';
import { TODAY } from '../../../db/readDays.js';
import { countedMembershipSql } from '../../experience/experienceCounts.js';
import { venuesShowingSql } from '../../experience/siteFinds.js';

export interface OfferedRow {
  /** The source and its own id of the thing: the same in every copy of the database, as a row's number need not be. */
  key: string;
  kind: string;
  name: string;
  /** How widely it is known, to name the best known first: its sitelinks, or the Wikipedia editions its kind's run counted. */
  known: number | null;
  /** Named by a survey or by a calibration list, of this kind or of another. */
  listed: boolean;
  type: string | null;
  point: string | null;
  picture: string | null;
  article: string | null;
  /** A digest each: what a reader is told is that it changed, and the record says from what to what. */
  regions: string | null;
  dates: string | null;
  wholes: string | null;
}

const digest = (rows: string) => `(SELECT left(md5(string_agg(v, ',' ORDER BY v)), 8) FROM (${rows}) AS said(v))`;

export const OFFERED_SQL = `
  WITH listed AS MATERIALIZED (
    SELECT wikidata_id AS id FROM coverage_expectations WHERE wikidata_id IS NOT NULL
    UNION SELECT unnest(same_as) FROM coverage_expectations
    UNION SELECT unesco_id FROM coverage_expectations WHERE unesco_id IS NOT NULL
    UNION SELECT wikidata_id FROM coverage_calibration_entries
  )
  SELECT m.source_id || ':' || m.external_id AS key, k.name AS kind, e.name, COALESCE(e.sitelinks_count, mf.wikipedia_editions) AS known,
         EXISTS (SELECT 1 FROM listed WHERE listed.id = m.external_id) AS listed,
         m.type,
         round(ST_Y(e.pin)::numeric, 4) || ', ' || round(ST_X(e.pin)::numeric, 4) AS point,
         e.image_url AS picture, e.wikipedia_url AS article,
         ${digest('SELECT er.region_id::text FROM experience_regions er WHERE er.experience_id = e.id')} AS regions,
         ${digest(`SELECT json_build_array(p.kind_id, p.says, p.ordinal, p.from_year, p.from_month, p.from_day, p.from_span, p.from_circa, p.from_property,
                                             p.ended, p.until_year, p.until_month, p.until_day, p.until_span, p.until_circa, p.ending, p.what, p.use_class, ST_AsText(p.location))::text
                     FROM place_periods p WHERE p.experience_id = e.id AND (p.kind_id IS NULL OR p.kind_id = m.kind_id)`)} AS dates,
         ${digest('SELECT ep.whole_id::text FROM experience_parts ep WHERE ep.part_id = e.id')} AS wholes
    FROM ${MEMBERSHIPS} m
    JOIN experiences e ON e.id = m.experience_id
    JOIN experience_kinds k ON k.id = m.kind_id
    LEFT JOIN membership_fame mf ON mf.membership_id = m.id
   WHERE NOT ${siteLineRecordSql('m')} AND ${countedMembershipSql('m', TODAY)}
  UNION ALL
  SELECT 'work:' || t.external_id, 'Works', t.name, t.sitelinks_count,
         EXISTS (SELECT 1 FROM listed WHERE listed.id = t.external_id),
         t.treasure_type, NULL, t.image_url, t.wikipedia_url, NULL,
         left(md5(json_build_array(t.made_year, t.made_month, t.made_day, t.made_span, t.made_circa,
                                   t.made_until_year, t.made_until_month, t.made_until_day, t.made_until_span, t.made_until_circa)::text), 8),
         ${digest(`SELECT sv.id::text ${venuesShowingSql('t')}`)}
    FROM treasures t
   WHERE ${publishedContentSql('t')} AND EXISTS (SELECT 1 ${venuesShowingSql('t')})
   ORDER BY key`;

export async function readOffered(client: PoolClient): Promise<OfferedRow[]> {
  return (await client.query<OfferedRow>(OFFERED_SQL)).rows;
}
