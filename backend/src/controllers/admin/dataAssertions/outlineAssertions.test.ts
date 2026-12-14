/**
 * The checks of each source's outline of a place, read as the panel reads
 * them. The statements run against PostgreSQL in `outlineAssertions.db.test.ts`.
 */

import { describe, expect, it } from 'vitest';
import { outlineAssertions, UNDER_THE_PROPERTY } from './outlineAssertions.js';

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

describe('an outline under the inscribed area', () => {
  const assertion = byId('outline-under-the-inscribed-area');

  it('is a number to watch, since the outline is still ground the property holds (#3036)', () => {
    expect(assertion.kind).toBe('watch');
    expect(collapse(assertion.sql)).toContain(`ST_Area(g.geom::geography) / 10000 < ${UNDER_THE_PROPERTY} * i.area_ha`);
  });

  it('says both areas in hectares', () => {
    expect(assertion.describe({
      experience_id: 934, experience_name: 'Saint Catherine Area', source_name: 'UNESCO World Heritage Sites',
      outline_ha: '0.2562', inscribed_ha: '60100.0000', objects: 'way/115392340, way/115392350',
    })).toBe('Saint Catherine Area: the outline UNESCO World Heritage Sites gives it, way/115392340, way/115392350, covers 2562 m², '
      + 'the property was inscribed with 60100 ha (experience 934)');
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

  it('is a number to watch, of the site relations none of whose members is an area (ADR-0233 decision 2, #2742)', () => {
    expect(assertion.kind).toBe('watch');
    expect(collapse(assertion.sql)).toContain("o.osm_type = 'R' AND o.tags->>'type' = 'site'");
    expect(collapse(assertion.sql)).toContain("member.site_relations @> ARRAY['relation/' || o.osm_id]");
  });

  it('names the relation the number is on', () => {
    expect(assertion.describe({
      experience_id: 969, experience_name: 'Town Hall and Roland on the Marketplace of Bremen', relation_id: 16138006,
    })).toBe('Town Hall and Roland on the Marketplace of Bremen: OpenStreetMap carries its number only on '
      + 'relation/16138006, a site relation (experience 969)');
  });
});

describe('a part whose outline is held', () => {
  const assertion = byId('part-outline-held');

  it('is a number to watch, read off the statement the layer build holds by (ADR-0242)', () => {
    expect(assertion.kind).toBe('watch');
    expect(collapse(assertion.sql)).toContain('held AS (');
  });

  it('says which object it is held over, and why, in a curator\'s words', () => {
    expect(assertion.describe({ experience_id: 37816, experience_name: 'Pompeii', site_name: 'Archaeological Areas of Pompei, Herculaneum and Torre Annunziata', object: 'way/26707240', why: 'several' }))
      .toBe('Pompeii (Archaeological Areas of Pompei, Herculaneum and Torre Annunziata): way/26707240 holds another part of the site too (experience 37816)');
    expect(assertion.describe({ experience_id: 35149, experience_name: 'Cité de Rimbert', site_name: 'Nord-Pas de Calais Mining Basin', object: 'way/169651622', why: 'far' }))
      .toBe('Cité de Rimbert (Nord-Pas de Calais Mining Basin): way/169651622 carries one of its ids and lies over 1 km away (experience 35149)');
  });

  it('says how far a part\'s own outline lies from its pin, with both points, where it is too far to stand on (#2816)', () => {
    expect(collapse(assertion.sql)).toContain('part_stands_at(part.id, part.location, NULL) stood');
    expect(assertion.describe({
      experience_id: 36058, experience_name: 'Church of the Archangel Michael, Binarowa',
      site_name: 'Wooden Churches of Southern Małopolska', object: 'way/298800497', why: 'far', metres: 907,
      here: '49.75000, 21.23333', on_outline: '49.75731, 21.22747',
    })).toBe('Church of the Archangel Michael, Binarowa (Wooden Churches of Southern Małopolska): way/298800497 is its '
      + 'own outline and lies 907 m from its pin at 49.75000, 21.23333, which stays there. A point on the outline is '
      + '49.75731, 21.22747 (experience 36058)');
  });
});
