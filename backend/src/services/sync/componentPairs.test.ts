/**
 * The pairs the World Heritage list answers two places (#3162, ADR-0272),
 * pinned clause by clause. Which rows they select is
 * `controllers/experience/mergeProposalComponents.db.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import { partRecordSql } from '../../db/membership.js';
import { ENTITIES_HELD_SQL } from '../dumps/wikidata/subsetTables.js';
import { componentsApartSql } from './componentPairs.js';

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('the pairs the World Heritage list answers two places', () => {
  const sql = collapse(componentsApartSql('p.place_a = ANY($1::int[])'));

  it('reads the open pairs of the scope a near rule found by names, never one taken back', () => {
    expect(sql).toContain(
      'WITH asked AS MATERIALIZED ( SELECT p.id, p.place_a, p.place_b FROM experience_merge_proposals p '
      + "WHERE p.answer IS NULL AND p.taken_back_at IS NULL AND p.found_by IN ('similar', 'words') AND p.place_a = ANY($1::int[]) )",
    );
    expect(sql).toContain(' FROM asked p JOIN experience_parts ca ');
  });

  it('asks both places to be components of one site, each by its own record there, under distinct references', () => {
    expect(sql).toContain("JOIN experience_parts ca ON ca.part_id = p.place_a AND ca.reason = 'component'");
    expect(sql).toContain("JOIN experience_parts cb ON cb.part_id = p.place_b AND cb.whole_id = ca.whole_id AND cb.reason = 'component'");
    expect(sql).toContain(`JOIN source_records ra ON ra.experience_id = p.place_a AND ra.whole_id = ca.whole_id AND ${partRecordSql('ra')}`);
    expect(sql).toContain(`JOIN source_records rb ON rb.experience_id = p.place_b AND rb.whole_id = ca.whole_id AND ${partRecordSql('rb')}`);
    expect(sql).toContain('WHERE ra.external_id <> rb.external_id ORDER BY p.id, ca.whole_id )');
  });

  it('leaves out two places holding one Wikidata item', () => {
    expect(sql).toContain(
      'WHERE NOT EXISTS (SELECT 1 FROM place_identifiers sia JOIN place_identifiers sib ON sib.scheme = sia.scheme AND sib.value = sia.value '
      + "WHERE sia.experience_id = c.place_a AND sib.experience_id = c.place_b AND sia.scheme = 'wikidata')",
    );
  });

  it('leaves out two places a part statement ties, either way, at any rank but deprecated', () => {
    expect(sql).toContain(
      "AND NOT EXISTS (SELECT 1 FROM place_identifiers psa JOIN place_identifiers psb ON psb.experience_id = c.place_b AND psb.scheme = 'wikidata' "
      + "JOIN wikidata_claims psc ON psc.property IN ('P361', 'P527') AND psc.rank >= 0 "
      + 'AND ((psc.subject = psa.value AND psc.value_item = psb.value) OR (psc.subject = psb.value AND psc.value_item = psa.value)) '
      + "WHERE psa.experience_id = c.place_a AND psa.scheme = 'wikidata')",
    );
  });

  it('answers nothing while the local subset holds no build, or one a database crash emptied', () => {
    expect(sql).toContain(`AND EXISTS (SELECT 1 FROM wikidata_subset_builds) AND ${ENTITIES_HELD_SQL}`);
  });

  it('answers each pair once, with its places, the site, its name and both references', () => {
    expect(sql).toContain(
      'components AS MATERIALIZED ( SELECT DISTINCT ON (p.id) p.id, p.place_a, p.place_b, ca.whole_id AS site_id, '
      + 'ra.external_id AS ref_a, rb.external_id AS ref_b FROM asked p ',
    );
    expect(sql).toContain(
      ') SELECT c.id, c.place_a, c.place_b, c.site_id, site.name AS site_name, c.ref_a, c.ref_b FROM components c JOIN experiences site ON site.id = c.site_id WHERE ',
    );
  });
});
