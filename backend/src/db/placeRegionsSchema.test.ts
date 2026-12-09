import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { repoFile } from '../testSupport/repoFile.js';
import { membershipAdmittedSql, membershipVisibleSql, kindRecordSql, partRecordListedSql } from './membership.js';

/**
 * A place's regions are written by the database (ADR-0197, ADR-0232 decision
 * 5): `refresh_place_shape_regions()` writes where each place's ground lies,
 * and `refresh_place_regions()` writes the rows from there, offered where a
 * reader is shown the place or a leaf of it. Whether a reader is shown a place
 * is the TypeScript side's rule too (`placeOfferedSql`), so a change to one
 * that missed the other would list a place where no reader is shown it, or
 * hide one where they are.
 *
 * No database in this suite, so this is a text-level guard in the shape of
 * `regionGeomPieces.test.ts`: the terms the functions turn on and the triggers
 * being per statement. What rows they write is `placeRegions.db.test.ts`'s.
 */

/** Comments first, then whitespace, so an assertion cannot be met by a comment. */
const collapse = (text: string) => text.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ');

const schema = collapse(readFileSync(repoFile('db', 'init', '01-schema.sql'), 'utf8'));
const placement = collapse(readFileSync(repoFile('db', 'init', '09-placement.sql'), 'utf8'));
const migration = collapse(readFileSync(repoFile('db', 'migrations', '290-a-place-is-placed-by-its-ground.sql'), 'utf8'));
const leavesMigration = collapse(
  readFileSync(repoFile('db', 'migrations', '293-the-runs-write-the-place.sql'), 'utf8'),
);
const time = collapse(readFileSync(repoFile('db', 'init', '05-time.sql'), 'utf8'));
/** The newest migration that declares the leaf trigger, which the schema's copy is held to. */
const keyOrderMigration = collapse(
  readFileSync(repoFile('db', 'migrations', '303-a-leaf-is-shown-by-a-whole-a-kind-offers.sql'), 'utf8'),
);

/** The body of one function, from its CREATE to the end of its dollar quote. */
function functionBody(sql: string, name: string): string {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
  expect(start, `${name} is declared`).toBeGreaterThanOrEqual(0);
  const open = sql.indexOf('$$', start);
  const close = sql.indexOf('$$', open + 2);
  return sql.slice(start, close + 2);
}

describe('the ground that places a place (ADR-0232 decision 5)', () => {
  it('places a coordinate in the leaves through their pieces, and the whole leaf only on a cut', () => {
    const body = functionBody(placement, 'point_regions');
    expect(body).toContain('JOIN region_geom_pieces p ON p.geom && a.location AND ST_Intersects(p.geom, a.location)');
    expect(body).toContain('WHERE ST_Contains(p.geom, a.location) OR (SELECT ST_Contains(whole.geom, a.location)');
    // Another region only for a point no leaf holds, and among those a leaf before any region above it.
    expect(body).toContain('a.id NOT IN (SELECT h.point_id FROM leaf_hits h)');
    expect(body).toContain('WHERE w.is_leaf OR NOT EXISTS (SELECT 1 FROM whole_hits l WHERE l.point_id = w.point_id AND l.is_leaf)');
    expect(functionBody(placement, 'place_point_regions')).toContain('point_regions(own.ids, own.points, world_view)');
  });

  it('asks an outline whether it is the place\'s own before it places anything', () => {
    const body = functionBody(placement, 'place_drawn_shares');
    expect(body).toContain('coalesce(e.location, e.pin) AS location');
    expect(body).toContain('outline_reaches_place(s.boundary, s.location)');
  });

  it('asks the nearest leaf only of a place its coordinate, outline, line and sources put nowhere', () => {
    expect(functionBody(placement, 'place_nearest_regions')).toContain('e.id NOT IN (SELECT unnest(placed))');
    expect(functionBody(placement, 'place_shape_regions_expected')).toContain(
      'place_nearest_regions(places, world_view, ARRAY(SELECT d.experience_id FROM direct d UNION SELECT s.experience_id FROM sourced s))',
    );
  });

  it('reads the countries a place\'s sources name off the records a rule admits, as a record\'s point places it (ADR-0251)', () => {
    expect(functionBody(placement, 'place_named_countries'))
      .toContain(`${kindRecordSql('m')} AND ${membershipAdmittedSql('m')} AND m.reported_countries IS NOT NULL`);
    // Only sources that agree place a place in a country; a minority share is held to any source's word.
    expect(functionBody(placement, 'place_source_regions')).toContain('place_named_countries(places) n ON n.experience_id = e.id AND n.agreed');
    expect(functionBody(placement, 'place_drawn_regions')).toContain('place_named_countries(ARRAY(SELECT DISTINCT shares.experience_id FROM shares))');
  });

  it('places by a kind record\'s point only a record of shape none, by the terms a record is offered by', () => {
    const body = functionBody(placement, 'place_record_regions');
    expect(body).toContain(`${kindRecordSql('m')} AND ${membershipAdmittedSql('m')}`);
    expect(body).toContain('e.pin IS NULL');
  });

  it('is written under the places\' region keys, taken before it is computed', () => {
    const writer = functionBody(placement, 'refresh_place_shape_regions');
    expect(writer.indexOf('PERFORM lock_place_regions(places)')).toBeGreaterThan(0);
    expect(writer.indexOf('lock_place_regions')).toBeLessThan(writer.indexOf('place_shape_regions_expected'));
  });

  it('is read by the refresh, which reads no geometry', () => {
    const expected = functionBody(placement, 'place_regions_expected');
    expect(expected).toContain('experience_shape_regions');
    expect(expected).not.toMatch(/ST_|region_geom_pieces/);
    expect(functionBody(placement, 'place_region_holders')).not.toMatch(/ST_|region_geom_pieces/);
  });
});

describe('whether a reader is shown a place', () => {
  it('is placeOfferedSql\'s rule over the place\'s kind records', () => {
    expect(functionBody(placement, 'place_offered'))
      .toContain(`${kindRecordSql('m')} AND ${membershipAdmittedSql('m')} AND ${membershipVisibleSql('m')}`);
  });

  it('is its whole\'s word for a leaf, and a part a whole shows is shown (ADR-0211)', () => {
    const holders = functionBody(placement, 'place_region_holders');
    expect(holders).toContain('place_offered(e.id) OR EXISTS (SELECT 1 FROM whole_leaves shown WHERE shown.leaf_id = e.id AND shown.offered AND place_offered(shown.whole_id))');
    expect(holders).toContain('SELECT wl.whole_id, wl.leaf_id, wl.offered FROM whole_leaves wl');
  });
});

describe('the refresh', () => {
  const body = functionBody(placement, 'refresh_place_regions');

  it('walks up to every whole above the places, as far as a whole\'s leaves reach down (ADR-0211)', () => {
    // A pond's point rewrites the mountain two levels up, under the keys the
    // leaf refresh took for the same change.
    const reach = functionBody(placement, 'place_regions_reach');
    expect(reach).toContain('UNION SELECT place_ancestors(places)) END');
    expect(functionBody(schema, 'refresh_whole_leaves')).toContain('UNION SELECT place_ancestors(places)');
  });

  it("refreshes a gated place's leaves with it, the leaf trigger first taking every key in one order (#2862)", () => {
    // A kind record's gate decides its whole's leaves' rows, so the region
    // refresh reaches down; the leaf refresh, which fires first and reaches
    // only up, takes those keys before its own, so none is taken out of order.
    for (const trigger of ['place_regions_follow_new_records', 'place_regions_follow_old_records',
      'place_regions_follow_changed_records']) {
      expect(functionBody(placement, trigger)).toContain('PERFORM refresh_place_regions(with_leaves(places))');
    }
    const leaves = functionBody(schema, 'whole_leaves_follow_records');
    const locked = leaves.indexOf('PERFORM lock_place_regions(with_leaves(gated) || places)');
    expect(locked).toBeGreaterThan(0);
    expect(locked).toBeLessThan(leaves.indexOf('PERFORM refresh_whole_leaves(places)'));
    // A gated place that is no part takes them too, so its region refresh reads
    // its leaves after a concurrent writer of one under it commits.
    expect(leaves).toMatch(/IF cardinality\(gated\) > 0 THEN\s+PERFORM lock_place_regions\(with_leaves\(gated\) \|\| places\)/);
  });

  it('never writes over a curator\'s manual row', () => {
    expect(body).toContain("er.assignment_type IS DISTINCT FROM 'manual' AND r.id = er.region_id");
    expect(body).toContain("WHERE er.assignment_type IS DISTINCT FROM 'manual' AND er.listing IS DISTINCT FROM EXCLUDED.listing");
  });

  it('locks the places it rewrites, in key order, before it computes their rows', () => {
    // A place with no rows yet has none to lock: two parts of a new whole
    // placed at once would each compute the whole without the other.
    const lock = functionBody(placement, 'lock_place_regions');
    expect(lock).toContain('WHERE NOT (p % 1024) = ANY(held) ORDER BY 1)');
    expect(lock).toContain('PERFORM pg_advisory_xact_lock(1197, place_key)');
    expect(body).toContain('affected := lock_place_regions(places)');
    expect(body.indexOf('lock_place_regions')).toBeLessThan(body.indexOf('place_regions_expected'));
  });

  it('reads the reach again once its keys are held, and takes what a wait added', () => {
    // A part relation committed while it waited may add a whole to the reach.
    const lock = functionBody(placement, 'lock_place_regions');
    const loop = lock.slice(lock.indexOf('LOOP'));
    expect(loop).toContain('affected := place_regions_reach(places)');
    expect(loop).toContain('EXIT WHEN cardinality(wanted) = 0');
    expect(loop.indexOf('place_regions_reach')).toBeLessThan(loop.indexOf('pg_advisory_xact_lock'));
  });
});

describe('the triggers that call it', () => {
  const triggers = ['trg_place_regions_record_insert', 'trg_place_regions_record_update',
    'trg_place_regions_record_delete', 'trg_place_regions_leaf_insert', 'trg_place_regions_leaf_update',
    'trg_place_regions_leaf_delete'];

  it('fire once per statement, never per row', () => {
    for (const trigger of triggers) {
      const at = placement.indexOf(`CREATE TRIGGER ${trigger}`);
      expect(at, `${trigger} is declared`).toBeGreaterThanOrEqual(0);
      expect(placement.slice(at, placement.indexOf(';', at))).toContain('FOR EACH STATEMENT');
    }
  });

  it('follow a whole\'s leaves and a kind record, never a point or a part relation directly', () => {
    const declared = [...`${schema} ${placement}`.matchAll(/CREATE TRIGGER (trg_place_regions_\w+) AFTER [A-Z ]+? ON (\w+)/g)]
      .map(([, name, table]) => `${name} ON ${table}`);
    expect(declared.sort()).toEqual([
      'trg_place_regions_leaf_delete ON whole_leaves', 'trg_place_regions_leaf_insert ON whole_leaves',
      'trg_place_regions_leaf_update ON whole_leaves', 'trg_place_regions_record_delete ON source_records',
      'trg_place_regions_record_insert ON source_records', 'trg_place_regions_record_update ON source_records',
    ]);
  });

  it('refresh a leaf change\'s wholes and leaves in one call, so one key order holds', () => {
    for (const trigger of ['place_regions_follow_new_leaves', 'place_regions_follow_changed_leaves']) {
      const body = functionBody(placement, trigger);
      expect(body.match(/refresh_place_regions\(/g)).toHaveLength(1);
      expect(body).toContain('SELECT n.leaf_id FROM new_leaves n');
    }
  });

  it('follow every column of a kind record that decides whether its place is offered', () => {
    const body = functionBody(placement, 'place_regions_follow_changed_records');
    for (const column of ['experience_id', 'kind_id', 'curation_state', 'admission']) {
      expect(body).toContain(`o.${column}`);
      expect(body).toContain(`n.${column}`);
    }
  });
});

describe('the migration', () => {
  it('drops the placement tables and recreates them empty, moving no row', () => {
    for (const dropped of ['DROP TABLE IF EXISTS experience_regions', 'DROP TABLE IF EXISTS experience_shape_regions']) {
      expect(migration).toContain(dropped);
    }
    expect(migration).not.toMatch(/INSERT INTO|refresh_place_regions|refresh_place_shape_regions/);
  });
});

describe("a whole's leaves (ADR-0206)", () => {
  const expected = functionBody(placement, 'whole_leaves_expected');
  const refresh = functionBody(schema, 'refresh_whole_leaves');

  it('are offered by a standing leaf whose record in its whole a reader is shown (#2652)', () => {
    // A whole counting a place no reader is shown would read "1 of 34" where the list holds 33.
    expect(expected).toContain('leaf.stands_today');
    expect(expected).toContain(collapse(partRecordListedSql('rec')));
    // ...and only once some source's record of it is read, as a reader's read asks it (partReadSql).
    expect(expected).toContain("bool_or(read_rec.curation_state <> 'pending')");
    expect(expected).toContain('read_rec.source_id <> 11');
  });

  it('are written by a refresh of their own, which the region refresh never calls', () => {
    expect(refresh).not.toContain('refresh_place_regions');
    expect(functionBody(placement, 'refresh_place_regions')).not.toContain('refresh_whole_leaves');
  });

  it('lock every place they rewrite, on the region keys and in key order, before computing', () => {
    expect(refresh).toContain('WHERE NOT (p % 1024) = ANY(held) ORDER BY 1)');
    expect(refresh).toContain('PERFORM pg_advisory_xact_lock(1197, place_key)');
    expect(refresh).toContain('UNION SELECT place_ancestors(places)');
    expect(refresh.indexOf('pg_advisory_xact_lock')).toBeLessThan(refresh.indexOf('whole_leaves_expected'));
  });

  it('follow a part relation and a record in a whole by statement', () => {
    for (const suffix of ['part_insert', 'part_update', 'part_delete', 'record_insert', 'record_update', 'record_delete']) {
      const at = schema.indexOf(`CREATE TRIGGER trg_place_leaves_${suffix}`);
      expect(at, `trg_place_leaves_${suffix} is declared`).toBeGreaterThanOrEqual(0);
      expect(schema.slice(at, schema.indexOf(';', at))).toContain('FOR EACH STATEMENT');
    }
  });

  it('follow every column of a record that decides whether its leaf is offered', () => {
    const body = functionBody(schema, 'whole_leaves_follow_records');
    for (const column of ['experience_id', 'whole_id', 'admission', 'curation_state', 'source_membership']) {
      expect(body).toContain(`o.${column}`);
      expect(body).toContain(`n.${column}`);
    }
    // ...and whether the leaf stands, a row of the place itself.
    const at = time.indexOf('CREATE TRIGGER trg_place_leaves_standing');
    expect(time.slice(at, time.indexOf(';', at))).toContain('AFTER UPDATE OF stands_today ON experiences');
  });

  it('are declared by their migration as the schema declares them, and backfilled once', () => {
    expect(functionBody(leavesMigration, 'whole_leaves_expected')).toBe(expected);
    expect(functionBody(keyOrderMigration, 'whole_leaves_follow_records')).toBe(functionBody(schema, 'whole_leaves_follow_records'));
    expect(functionBody(keyOrderMigration, 'place_region_holders')).toBe(functionBody(placement, 'place_region_holders'));
    expect(functionBody(keyOrderMigration, 'with_leaves')).toBe(functionBody(placement, 'with_leaves'));
    expect(leavesMigration).toContain('SELECT refresh_whole_leaves(NULL)');
  });
});
