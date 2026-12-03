/**
 * The checks of each source's outline of a place, read as the panel reads
 * them. The statements run against PostgreSQL in `outlineAssertions.db.test.ts`.
 */

import { describe, expect, it } from 'vitest';
import { outlineAssertions } from './outlineAssertions.js';

const byId = (id: string) => {
  const assertion = outlineAssertions.find(a => a.id === id);
  if (!assertion) throw new Error(`no assertion ${id}`);
  return assertion;
};

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('an outline away from its place', () => {
  const assertion = byId('outline-away-from-its-place');

  it('asks every source\'s outline the question placement asks of one, so the two cannot disagree (ADR-0207)', () => {
    expect(collapse(assertion.sql)).toContain('FROM record_geometries g');
    expect(collapse(assertion.sql)).toContain('NOT outline_reaches_place(g.geom, here.point)');
  });

  it('says whose outline lies how far, in the unit a curator reads', () => {
    expect(assertion.describe({ experience_id: 22747, experience_name: 'Pergamon Altar', source_name: 'Archaeology', metres: 1_826_900 }))
      .toBe('Pergamon Altar: the outline Archaeology gives it lies 1826.9 km from its point (experience 22747)');
  });
});

describe('an outline over the inscribed area', () => {
  const assertion = byId('outline-over-the-inscribed-area');

  it("compares every source's outline with the area its World Heritage record was inscribed with", () => {
    const sql = collapse(assertion.sql);
    expect(sql).toContain('FROM record_geometries g');
    expect(sql).toContain("WHERE g.role = 'outline' AND outline_over_the_property(g.geom, i.area_ha)");
  });

  it('says both areas in hectares', () => {
    expect(assertion.describe({
      experience_id: 177, experience_name: 'Sites of Human Evolution at Mount Carmel', source_name: 'Archaeology',
      outline_ha: '1978.04', inscribed_ha: '54.0000',
    })).toBe('Sites of Human Evolution at Mount Carmel: the outline Archaeology gives it covers 1978 ha, '
      + 'the property was inscribed with 54 ha (experience 177)');
  });
});

describe('two outlines that disagree', () => {
  const assertion = byId('outlines-disagree');

  it('is a number to watch, since no question asks about the outline a place does not show (ADR-0232 decision 2)', () => {
    expect(assertion.kind).toBe('watch');
  });

  it('says which two sources share how much', () => {
    expect(assertion.describe({
      experience_id: 9790, experience_name: 'Copan', first_source: 'UNESCO World Heritage Sites',
      second_source: 'Archaeology', shared_percent: 31,
    })).toBe('Copan: the outlines UNESCO World Heritage Sites and Archaeology give it share 31% of their land (experience 9790)');
  });
});

describe('a site OpenStreetMap only groups', () => {
  const assertion = byId('outline-only-in-a-site-relation');

  it('is a number to watch until the layer keeps a site relation\'s members whole (ADR-0233 decision 2)', () => {
    expect(assertion.kind).toBe('watch');
    expect(collapse(assertion.sql)).toContain("o.osm_type = 'R' AND o.tags->>'type' = 'site'");
  });

  it('names the relation the number is on', () => {
    expect(assertion.describe({
      experience_id: 969, experience_name: 'Town Hall and Roland on the Marketplace of Bremen', relation_id: 16138006,
    })).toBe('Town Hall and Roland on the Marketplace of Bremen: OpenStreetMap carries its number only on '
      + 'relation/16138006, a site relation (experience 969)');
  });
});
