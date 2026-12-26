/**
 * The list's own count of an object's points.
 *
 * It sits beside the markers the map draws from
 * `getRegionExperienceLocations`, so the two have to be answering the same
 * question. A card reading "5 locations" over four pins is the kind of
 * disagreement nobody reports and everybody notices.
 */

import { describe, it, expect } from 'vitest';
import { membershipAdmittedSql, placeShownInKindSql } from '../../db/membership.js';
import { TODAY } from '../../db/readDays.js';
import { placedInReaderRegionsSql } from '../../db/readerPredicates.js';
import { buildRegionQueries, notRejectedInSql } from './experienceRegionQuery.js';

/**
 * The `(SELECT COUNT(*) ... ) as location_count` subquery, whole. A single
 * line stopped being enough once the count gained a second predicate
 * (ADR-0025's `curation_state`) that a reader-facing card must agree with:
 * the subquery now spans the line offering `missing_since` and the line
 * gating `curation_state`, so pinning either alone would let the other drift.
 */
function locationCountSql(includeChildren: boolean): string {
  const { query } = buildRegionQueries({
    regionId: 7,
    includeChildren,
    showRejected: false,
   
    limit: 20,
    offset: 0,
  });
  const match = query.match(/\(SELECT COUNT\(\*\)::int FROM \(SELECT lc_pin_own\.\* FROM experiences lc_pin_own WHERE lc_pin_own\.id = e\.id[\s\S]*?as location_count,/);
  expect(match).not.toBeNull();
  return (match as RegExpMatchArray)[0];
}

describe('location_count', () => {
  it('counts the pins a reader is shown: the place\'s own, and its offered leaves\'', () => {
    // A place is one pin whatever number of sources placed it (ADR-0232
    // decision 3): the Prado counts 1, and Seville's site its three components.
    for (const includeChildren of [true, false]) {
      const sql = locationCountSql(includeChildren);
      expect(sql).toContain('lc_pin_own.pin IS NOT NULL');
      expect(sql).toContain('lc_pin_wl.offered AND lc_pin_leaf.pin IS NOT NULL');
    }
  });

  it('counts the same for every caller, with no curator relaxation', () => {
    // A region list has no "show me the unread ones too" toggle (ADR-0025):
    // the count reads the same for every caller, while `/:id/locations` is
    // relaxed for a curator whose scope reaches the place.
    expect(locationCountSql(true)).not.toMatch(/::boolean/);
  });
});

/**
 * What a reader can look at inside: the offered, published treasures a place
 * holds (#753). A church admitted for its own fame counts zero; one admitted
 * for its Pietà counts it.
 */
describe('treasure_count', () => {
  it('counts the treasures a place offers, in a region that includes its children', () => {
    const { query } = buildRegionQueries({
      regionId: 7,
      includeChildren: true,
      showRejected: false,
     
      limit: 20,
      offset: 0,
    });
    expect(query).toContain('(SELECT COUNT(*)::int FROM experience_treasures et');
    expect(query).toContain('JOIN treasures t ON t.id = et.treasure_id');
    expect(query).toContain('et.missing_since IS NULL');
    expect(query).toContain(') as treasure_count');
  });

  it('counts them the same way when the region does not include its children', () => {
    const { query } = buildRegionQueries({
      regionId: 7,
      includeChildren: false,
      showRejected: false,
     
      limit: 20,
      offset: 0,
    });
    expect(query).toContain('(SELECT COUNT(*)::int FROM experience_treasures et');
    expect(query).toContain('JOIN treasures t ON t.id = et.treasure_id');
    expect(query).toContain('et.missing_since IS NULL');
    expect(query).toContain(') as treasure_count');
  });
});

/**
 * The count statements answer a different question — how many experiences
 * a region holds, gated by the lifecycle rule alone — and never carry a
 * per-object column. Both per-object counts belong to the list only; a
 * future addition beside either one, made to the wrong statement, should
 * fail here rather than ship an unused column on the aggregate read.
 */
describe('person_known_worldwide (ADR-0277)', () => {
  it('is read off the place\'s record in Famous people\'s places, while it admits the place, whatever kind the row is under', () => {
    for (const includeChildren of [true, false]) {
      const { query, countQuery } = buildRegionQueries({ regionId: 7, includeChildren, showRejected: false, limit: 20, offset: 0 });
      expect(query).toContain(
        `lm.kind_id = 11 AND ${membershipAdmittedSql('lm')}
              AND lm.admission_code = 'famous-life' AND lm.admission_evidence->>'list' = 'world') AS person_known_worldwide`,
      );
      expect(countQuery).not.toContain('famous-life');
    }
  });
});

describe('the count statements carry no per-object columns', () => {
  it('has no location_count or treasure_count, with children included', () => {
    const { countQuery } = buildRegionQueries({
      regionId: 7,
      includeChildren: true,
      showRejected: false,
     
      limit: 20,
      offset: 0,
    });
    expect(countQuery).not.toContain('location_count');
    expect(countQuery).not.toContain('treasure_count');
  });

  it('has no location_count or treasure_count, without children', () => {
    const { countQuery } = buildRegionQueries({
      regionId: 7,
      includeChildren: false,
      showRejected: false,
     
      limit: 20,
      offset: 0,
    });
    expect(countQuery).not.toContain('location_count');
    expect(countQuery).not.toContain('treasure_count');
  });
});

describe('the type a row is shown with', () => {
  it('is its membership\'s', () => {
    // The type within a kind is the membership's (ADR-0084), read off the
    // row's own membership join.
    const { query } = buildRegionQueries({
      regionId: 7, includeChildren: true, showRejected: false, limit: 20, offset: 0,
    });
    expect(query).toContain('m.type,');
  });
});

describe('a region read with its children (#1766)', () => {
  const base = { regionId: 7, includeChildren: true, limit: 20, offset: 0 };
  const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

  it('deduplicates the places by id before it reads their columns', () => {
    // A place joins once per descendant region and once per rejection.
    // Grouping those joined rows with every selected column in the sort key
    // spilled the sort to disk for Europe, so the grouping holds ids only, and
    // the wide columns are joined to the grouped ids.
    for (const showRejected of [false, true]) {
      const sql = collapse(buildRegionQueries({ ...base, showRejected }).query);
      expect(sql).toMatch(/places AS \( SELECT e\.id.*? FROM experiences e JOIN experience_regions er .*? GROUP BY e\.id \)/);
      expect(sql).toContain('FROM standing p JOIN experiences e ON e.id = p.id');
      // The places by id, and how each stands by id: no wide column is grouped.
      expect(sql.match(/GROUP BY [\w.]+/g)).toEqual(['GROUP BY e.id', 'GROUP BY ranked.id']);
    }
  });

  it('keeps a rejection\'s columns with the grouping that sees the rejections', () => {
    const sql = collapse(buildRegionQueries({ ...base, showRejected: true }).query);
    expect(sql).toContain('SELECT e.id, bool_or(rej.id IS NOT NULL) as is_rejected, MAX(rej.reason) as rejection_reason FROM experiences e');
    expect(sql).toContain(', p.is_rejected, p.rejection_reason');
  });

  it('counts one row per place, the membership asked of the place (#2283)', () => {
    // Joined from its region rows, a place's lifecycle was asked once per row,
    // and a large region's rows are mostly places waiting for a curator.
    const regions = 'SELECT id FROM read_regions';
    const reader = collapse(buildRegionQueries({ ...base, showRejected: false }).countQuery);
    expect(reader).toContain(collapse(`FROM experiences e WHERE ${placedInReaderRegionsSql(regions)}`));
    expect(reader).toContain(collapse(notRejectedInSql(regions)));
    expect(reader).not.toContain('JOIN experience_regions');
    // A curator's count holds what was rejected, as the curator's list does.
    const curator = collapse(buildRegionQueries({ ...base, showRejected: true }).countQuery);
    expect(curator).toContain(collapse(placedInReaderRegionsSql(regions)));
    expect(curator).not.toContain('experience_rejections');
  });

  it('orders places standing alike in two kinds by the kind and the id, with children and without', () => {
    for (const includeChildren of [true, false]) {
      const { query } = buildRegionQueries({ ...base, includeChildren, showRejected: false });
      expect(query).toContain('ORDER BY p.rank, k.display_priority, e.id');
    }
  });
});

describe('whether the caller may curate each row (#613)', () => {
  const base = { regionId: 7, showRejected: true, limit: 20, offset: 0 };

  it('says yes to every row for an admin, without asking the assignments', () => {
    for (const includeChildren of [true, false]) {
      const { query } = buildRegionQueries({ ...base, includeChildren, userId: 3, curateAs: 'admin' });
      expect(query).toContain('TRUE AS can_curate');
      expect(query).not.toContain('ca_up');
    }
  });

  it("asks a curator's assignments of each row, with the caller bound as $4", () => {
    for (const includeChildren of [true, false]) {
      const { query, params } = buildRegionQueries({ ...base, includeChildren, userId: 3, curateAs: 'curator' });
      expect(query).toMatch(/ca_up\.user_id = \$4 AND ca_up\.scope_type = 'region'[\s\S]*\) AS can_curate/);
      expect(query).toContain('ca.user_id = $4');
      expect(params[3]).toBe(3);
    }
  });

  it('carries no answer for a caller who curates nothing', () => {
    for (const includeChildren of [true, false]) {
      const { query } = buildRegionQueries({ ...base, showRejected: false, includeChildren, userId: 3 });
      expect(query).not.toContain('can_curate');
    }
  });
});

describe('one kind\'s list (#3410)', () => {
  const kind = { regionId: 7, showRejected: false, limit: 5000, offset: 0, kindId: 1 };
  const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

  it('asks the kind in the list and its count, before the limit, bound last in each', () => {
    for (const includeChildren of [true, false]) {
      const plain = buildRegionQueries({ ...kind, includeChildren });
      expect(plain.params).toEqual([7, 5000, 0, 1]);
      expect(plain.countParams).toEqual([7, 1]);
      expect(collapse(plain.query)).toContain(collapse(placeShownInKindSql('e', '$4', TODAY)));
      expect(collapse(plain.countQuery)).toContain(collapse(placeShownInKindSql('e', '$2', TODAY)));
      expect(plain.query.indexOf('km.kind_id = $4')).toBeLessThan(plain.query.indexOf('LIMIT $2'));
    }
  });

  it('binds after the reader and the year, whose places keep theirs', () => {
    const { query, countQuery, params, countParams } = buildRegionQueries({
      ...kind, includeChildren: true, userId: 3, year: 1980,
    });
    expect(params).toEqual([7, 5000, 0, 3, 1980, 1]);
    expect(countParams).toEqual([7, 1980, 1]);
    expect(query).toContain('km.kind_id = $6');
    expect(countQuery).toContain('km.kind_id = $3');
  });

  it('asks no kind of a list of every kind', () => {
    const { query, countQuery, params, countParams } = buildRegionQueries({ ...kind, kindId: undefined, includeChildren: true });
    expect(params).toEqual([7, 5000, 0]);
    expect(countParams).toEqual([7]);
    expect(query + countQuery).not.toMatch(/km\.kind_id = \$/);
  });
});

describe('the places in one view (#3658)', () => {
  const view = { regionId: 7, includeChildren: false, showRejected: false, limit: 5000, offset: 0, bbox: { west: 26, south: 45, east: 31, north: 49 } };

  it('asks the box in the list, before its limit, and in its count, bound last in each', () => {
    const { query, countQuery, params, countParams } = buildRegionQueries({ ...view, userId: 3, year: 1980, kindId: 1 });
    expect(params).toEqual([7, 5000, 0, 3, 1980, 1, 26, 45, 31, 49]);
    expect(countParams).toEqual([7, 1980, 1, 26, 45, 31, 49]);
    expect(query).toContain('ST_Intersects(vp.pin, ST_MakeEnvelope($7, $8, $9, $10, 4326))');
    expect(query.indexOf('$7, $8, $9, $10')).toBeLessThan(query.indexOf('LIMIT $2'));
    expect(countQuery).toContain('ST_Intersects(vp.pin, ST_MakeEnvelope($4, $5, $6, $7, 4326))');
  });

  it('cuts a view over the antimeridian in two', () => {
    const { query } = buildRegionQueries({ ...view, bbox: { west: 170, south: -20, east: -170, north: 0 } });
    expect(query).toContain('ST_MakeEnvelope($4, $5, 180, $7, 4326)');
    expect(query).toContain('ST_MakeEnvelope(-180, $5, $6, $7, 4326)');
  });

  it('asks no box of a whole region', () => {
    const { query, countQuery } = buildRegionQueries({ ...view, bbox: undefined });
    expect(query + countQuery).not.toContain('ST_MakeEnvelope');
  });
});
