/**
 * The checks of objects and places no region holds, read as the panel reads
 * them (#469). The statements themselves run against PostgreSQL in
 * `unplacedAssertions.db.test.ts`.
 */

import { describe, it, expect } from 'vitest';
import { placeOfferedSql } from '../../../db/membership.js';
import { TODAY, placeStandsSql } from '../../../db/readDays.js';
import { unplacedAssertions } from './unplacedAssertions.js';

const byId = (id: string) => {
  const assertion = unplacedAssertions.find(a => a.id === id);
  if (!assertion) throw new Error(`no assertion ${id}`);
  return assertion;
};

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('an object no region holds', () => {
  const assertion = byId('held-by-no-region');
  const sql = collapse(assertion.sql);

  it('asks about the reader-facing object, whole', () => {
    expect(sql).toContain(collapse(placeOfferedSql()));
    expect(sql).toContain(collapse(placeStandsSql('e', TODAY)));
  });

  it('asks whether any row places the object, not whether a reader may see it there', () => {
    // `readerRegionMembershipSql` answers a question about one region, and needs
    // one to be about. An object held only by a row a reader cannot see is
    // `listed-with-nowhere-to-go`'s business; this one is about being held at all.
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM experience_regions er/);
    expect(sql).not.toMatch(/assignment_type/);
  });

  it('names the nearest region and the next, the distance in the unit a curator reads', () => {
    // #469: Ha Long Bay's point is 6.4 km from Hải Phòng and 10.1 km from
    // Quảng Ninh, the bay's own province. The next region is what makes the
    // first a question rather than an answer.
    expect(assertion.describe({
      experience_id: 821, experience_name: 'Ha Long Bay',
      suggestions: [{ view: 'Administrative', region: 'Hải Phòng', metres: 6425, next: 'Quảng Ninh', next_metres: 10124 }],
    })).toBe('Ha Long Bay: in no region; nearest Hải Phòng (Administrative) at 6.4 km, '
      + 'next Quảng Ninh at 10.1 km (experience 821)');
    expect(assertion.describe({
      experience_id: 1163, experience_name: 'Island of Gorée',
      suggestions: [{ view: 'Administrative', region: 'Dakar', metres: 14, next: null, next_metres: null }],
    })).toContain('nearest Dakar (Administrative) at 14 m, nothing else within 30 km');
  });

  it('says when no region is near enough to suggest', () => {
    expect(assertion.describe({
      experience_id: 496, experience_name: 'Malpelo', suggestions: null,
    })).toContain('in no region; no region within 30 km');
  });
});

describe("a place's region row its ground no longer gives", () => {
  const assertion = byId('place-regions-out-of-step');
  const sql = collapse(assertion.sql);

  it("compares the rows with the refresh's own, over every place it covers (ADR-0197)", () => {
    // The list in a subquery, made once: as the call itself, a plan makes it again for every row.
    expect(sql).toContain('FROM place_regions_expected((SELECT places_with_regions())) x');
    expect(sql).toContain('FULL JOIN experience_regions er');
  });

  it('starts from the ground: where every place lies in each world view, and the borders near it (#3351)', () => {
    expect(sql).toContain('CROSS JOIN LATERAL place_shape_regions_expected(NULL, v.id) x');
    expect(sql).toContain('FROM place_border_leaves_expected(NULL, border_ask_world_view()) x');
  });

  it.each([
    [{ about: 'ground', expected_ground: 'line,point', held_ground: null },
      'Glienicke Bridge in Berlin is not placed there, but where it lies puts it there by its line and by its coordinate (experience 7)'],
    [{ about: 'ground', expected_ground: null, held_ground: 'nearest' },
      'Glienicke Bridge in Berlin is placed there as the nearest region, but where it lies does not put it there (experience 7)'],
    [{ about: 'ground', expected_ground: 'area', held_ground: 'point' },
      'Glienicke Bridge in Berlin is placed there by its coordinate, but where it lies puts it there by its outline (experience 7)'],
    [{ about: 'border', expected_metres: 61, held_metres: null },
      'Glienicke Bridge and Berlin: is 61 m from the region, and is not kept as near its border (experience 7)'],
    [{ about: 'border', expected_metres: null, held_metres: 61 },
      'Glienicke Bridge and Berlin: is kept as 61 m from the region, but is not near its border (experience 7)'],
    [{ about: 'border', expected_metres: 61, held_metres: 90 },
      'Glienicke Bridge and Berlin: is kept as 90 m from the region, but is 61 m from it (experience 7)'],
  ])('says in words what is kept of where a place lies, and what is so: %o', (row, words) => {
    expect(assertion.describe({ experience_id: 7, experience_name: 'Glienicke Bridge', region_name: 'Berlin', ...row })).toBe(words);
  });

  it('says a place waits where regions of its world view changed and nothing placed it since (#494)', () => {
    const row = { about: 'ground', expected_ground: null, held_ground: 'point', experience_id: 7, experience_name: 'Glienicke Bridge', region_name: 'Berlin' };
    expect(assertion.describe({ ...row, waits: true })).toBe(
      'Glienicke Bridge in Berlin is placed there by its coordinate, but where it lies does not put it there. '
      + 'It waits to be placed again, since regions of its world view changed (experience 7)');
    expect(assertion.describe({ ...row, waits: false })).not.toContain('waits');
  });

  it("never reports a curator's manual row", () => {
    expect(sql).toContain("er.assignment_type IS DISTINCT FROM 'manual'");
  });

  it('says in words who finds the place there now, and who its ground says should', () => {
    expect(assertion.describe({
      experience_id: 38881, experience_name: 'Park Güell', region_name: 'Catalonia',
      expected_listing: 'offered', held_listing: null,
    })).toBe('Park Güell in Catalonia is not listed, but where it lies lists it for readers (experience 38881)');
    expect(assertion.describe({
      experience_id: 9645, experience_name: 'A museum', region_name: 'Leaf A',
      expected_listing: 'offered', held_listing: 'scope',
    })).toBe('A museum in Leaf A is listed for curators only, but where it lies lists it for readers (experience 9645)');
    expect(assertion.describe({
      experience_id: 37452, experience_name: 'Monastery of Haghpat', region_name: 'Lori',
      expected_listing: null, held_listing: 'offered',
    })).toBe('Monastery of Haghpat in Lori is listed for readers, but where it lies does not put it there (experience 37452)');
  });
});

describe("a whole's leaf its parts no longer give", () => {
  const assertion = byId('whole-leaves-out-of-step');
  const sql = collapse(assertion.sql);

  it("compares the rows with the refresh's own, over every whole (ADR-0206)", () => {
    expect(sql).toContain('FROM whole_leaves_expected(NULL) x');
    expect(sql).toContain('FULL JOIN whole_leaves wl ON wl.whole_id = x.whole_id AND wl.leaf_id = x.leaf_id');
    expect(sql).toContain('x.offered IS DISTINCT FROM wl.offered');
  });

  it('says in words what the whole counts, and what its parts say it should', () => {
    expect(assertion.describe({
      whole_id: 847, whole_name: 'Struve Geodetic Arc', leaf_id: 9001, leaf_name: 'Tartu Observatory',
      expected_offered: true, held_offered: null,
    })).toBe('Struve Geodetic Arc does not count Tartu Observatory, a place of its parts shown to readers '
      + '(experience 847, place 9001)');
    expect(assertion.describe({
      whole_id: 847, whole_name: 'Struve Geodetic Arc', leaf_id: 9001, leaf_name: 'Tartu Observatory',
      expected_offered: null, held_offered: true,
    })).toBe('Struve Geodetic Arc counts Tartu Observatory, which is no longer a place of its parts '
      + '(experience 847, place 9001)');
    expect(assertion.describe({
      whole_id: 57, whole_name: 'Wudang Mountains', leaf_id: 9002, leaf_name: 'Golden Hall',
      expected_offered: false, held_offered: true,
    })).toBe('Wudang Mountains counts Golden Hall as shown to readers, but it is not shown to readers '
      + '(experience 57, place 9002)');
  });
});
