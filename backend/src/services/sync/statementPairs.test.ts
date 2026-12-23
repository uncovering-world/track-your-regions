/**
 * The pairs a Wikidata part statement proposes (#3073, ADR-0259), pinned
 * clause by clause against the fragments the builder composes. Which rows
 * they select is `statementPairs.db.test.ts`'s.
 */
import { describe, expect, it } from 'vitest';
import { placeOrPartOfferedSql } from '../../db/readerPredicates.js';
import { TODAY, placeStandsSql } from '../../db/readDays.js';
import { componentsOfOneSiteSql, ownPartSql } from '../../db/placeWholes.js';
import { WIDEST_REACH_M } from './mergeProposalFinder.js';
import { STATEMENT_ANSWER_REACH_M, partItemSql, statementPairsSql, waitsOnTwinSql } from './statementPairs.js';

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('the pairs a part statement proposes', () => {
  const sql = collapse(statementPairsSql('$1::int[]'));

  it('reads every place\'s statements when no places are named, as a new subset build asks', () => {
    expect(sql.match(/pi\.experience_id = ANY\(\$1::int\[\]\)/g)).toHaveLength(4);
    expect(collapse(statementPairsSql(null))).not.toContain('pi.experience_id = ANY(');
  });

  it('reads P361 from the part\'s item and P527 from the whole\'s, from whichever side is due', () => {
    expect(sql).toContain("JOIN wikidata_claims c ON c.subject = pa.item AND c.property = 'P361'");
    expect(sql).toContain("JOIN wikidata_claims c ON c.property = 'P361' AND c.value_item = wh.item");
    expect(sql).toContain("JOIN wikidata_claims c ON c.subject = wh.item AND c.property = 'P527'");
    expect(sql).toContain("JOIN wikidata_claims c ON c.property = 'P527' AND c.value_item = pa.item");
    expect(sql.match(/AND pi\.experience_id = ANY\(\$1::int\[\]\)/g)).toHaveLength(4);
  });

  it('reads only best-ranked statements, never a deprecated one, whose id can key the part\'s record', () => {
    expect(sql).toContain('c.rank >= 0 AND NOT EXISTS ( SELECT 1 FROM wikidata_claims h WHERE h.subject = c.subject');
    expect(sql).toContain("source_id_fits_scheme('wikidata-statement', regexp_replace(c.statement_id, '^q', 'Q'))");
  });

  it('reads a part by the items it claims, or a serial object by its own kind records\' item (ADR-0259 decision 3)', () => {
    expect(partItemSql('pi')).toBe("(pi.claims_identity OR 'membership' = ANY(pi.basis))");
    expect(sql).toContain(`WHERE pi.scheme = 'wikidata' AND ${partItemSql('pi')}`);
  });

  it('asks only toward a whole that has a part, both places offered, standing and not folded', () => {
    expect(sql).toContain('EXISTS (SELECT 1 FROM experience_parts wp WHERE wp.whole_id = s0.whole_id)');
    for (const e of ['a', 'w']) {
      expect(sql).toContain(`${e}.merged_into_id IS NULL AND ${collapse(placeOrPartOfferedSql(e))} AND ${placeStandsSql(e, TODAY)}`);
    }
  });

  it('leaves out a place already below the other, two components of one site and two places a curator separated', () => {
    expect(sql).toContain(`AND NOT ${collapse(ownPartSql('a.id', 'w.id'))}`);
    // Two components of one site only, never two places below one whole (ADR-0263): a section may hold its site's components.
    expect(sql).toContain(`AND NOT ${collapse(componentsOfOneSiteSql('w.id', 'a.id'))}`);
    // The walks are read once a pair, as arrays, never once for every two components of every site.
    expect(collapse(componentsOfOneSiteSql('w.id', 'a.id'))).toContain(
      'comp_up.part_id = ANY (ARRAY[(w.id)::int] || ARRAY(SELECT place_ancestors(ARRAY[(w.id)::int])))',
    );
    expect(sql).toContain('(sep.original_id = a.id AND sep.separated_id = w.id)');
    expect(sql).toContain('(sep.original_id = w.id AND sep.separated_id = a.id)');
  });

  it('measures between the nearest pins of the two, each a place\'s own or its offered leaves\'', () => {
    expect(sql).toContain('round(ST_Distance(g.part_ground::geography, g.whole_ground::geography))::int AS distance_m');
    expect(sql).toContain('gl.whole_id = a.id AND gl.offered');
    expect(sql).toContain('g.part_ground IS NOT NULL AND g.whole_ground IS NOT NULL');
  });

  it('keeps one row a pair, in id order, with the statement and the 10 km bound as its reach', () => {
    expect(STATEMENT_ANSWER_REACH_M).toBe(10000);
    // The bound the pass answers within is not the near rules' widest reach (ADR-0259 decision 2).
    expect(WIDEST_REACH_M).toBe(3000);
    expect(sql).toContain('SELECT DISTINCT ON (LEAST(s.part_id, s.whole_id), GREATEST(s.part_id, s.whole_id))');
    expect(sql).toContain(`${STATEMENT_ANSWER_REACH_M} AS reach_m`);
    expect(sql).toContain("false AS shared_kind, 'statement' AS found_by");
    expect(sql).toContain("jsonb_build_object('property', s.property, 'subject', s.subject, 'value', s.value, 'partId', s.part_id) AS found_statement");
  });
});

describe('a statement pair waiting on its part\'s twin question (ADR-0259 decision 4)', () => {
  const sql = collapse(waitsOnTwinSql('sp', '$1::int[]'));

  it('waits on a near pair of its part with a place below its whole, found now or standing open beyond the batch', () => {
    expect(sql).toContain("FROM found tw WHERE NOT tw.shared_kind AND tw.found_by NOT IN ('shared_item', 'statement')");
    expect(sql).toContain("FROM experience_merge_proposals tq WHERE tq.answer IS NULL AND tq.found_by NOT IN ('shared_item', 'statement')");
    expect(sql).toContain('tq.place_a <> ALL($1::int[]) AND tq.place_b <> ALL($1::int[])');
    // A twin pair the rules find again that a curator answered no longer holds the statement back.
    expect(sql).toContain('WHERE ta.place_a = tw.place_a AND ta.place_b = tw.place_b AND ta.answer IS NOT NULL');
    expect(sql).toContain("(sp.place_a + sp.place_b - (sp.found_statement->>'partId')::int) IN (SELECT place_ancestors(ARRAY[tw.place_a + tw.place_b - (sp.found_statement->>'partId')::int]))");
  });
});
