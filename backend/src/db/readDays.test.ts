/**
 * The one question about a day, as text: today reads the derived columns, a
 * past span the periods. What the reads answer over real rows is
 * `pastLists.db.test.ts`, `placeGone.db.test.ts` and `crowding.db.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { TODAY, delistedBeforeSql, endedOnSql, goneSql, listedAfterSql, listedOnlyAfterSql, listedSql, placeStandsSql, standsSql } from './readDays.js';

const days = { first: 'd1', last: 'd2' };

describe('today', () => {
  it('reads what the schema derives from the periods, and no period', () => {
    expect(placeStandsSql('ex', TODAY)).toBe('ex.stands_today');
    expect(standsSql('m', TODAY)).toBe('m.stands_today');
    expect(goneSql('m', TODAY)).toBe('m.gone');
    expect(listedSql('m', TODAY)).toBe("m.source_membership = 'present'");
  });

  it('hides a place by its standing alone, never by its source\'s list or a run\'s flag', () => {
    // `former` is a claim about the source's catalogue, not about the world:
    // the place is still there and still worth going to. A run's flag is an
    // observation, and a source outage would empty the map by it.
    expect(placeStandsSql('e', TODAY)).not.toMatch(/source_membership|missing_since/);
  });

  it('names an end by the column of its level', () => {
    const of = { place: 'e', membership: 'm' };
    expect(endedOnSql('place', 'p', of, TODAY)).toBe('e.gone');
    expect(endedOnSql('kind', 'p', of, TODAY)).toBe('m.gone');
    expect(endedOnSql('listing', 'p', of, TODAY)).toBe("m.source_membership = 'former'");
  });
});

describe('a past span', () => {
  it('asks the place and its kind stood on the days by their outer days, no period standing at every date', () => {
    const sql = standsSql('m', days);
    expect(sql).toContain('sp.kind_id IS NULL');
    expect(sql).toContain('sp.kind_id = m.kind_id');
    expect(sql.match(/period_meets\(sp\.from_first, sp\.ended, sp\.until_last, d1, d2\)/g)).toHaveLength(2);
    expect(sql.match(/NOT EXISTS/g)).toHaveLength(2);
    expect(placeStandsSql('e', days)).toContain('sp.kind_id IS NULL');
    expect(placeStandsSql('e', days)).not.toContain('sp.kind_id = ');
  });

  it("reads a list kept outside the catalogue by its listing periods, and the catalogue's own kinds by today's listing", () => {
    const sql = listedSql('m', days);
    expect(sql).toContain('list_kept_outside');
    expect(sql).toContain('period_meets(rl.from_first, rl.ended, rl.until_last, d1, d2)');
    expect(sql).toContain("source_membership = 'present'");
  });

  it("reads a part's line as joined later where a listing begins after the days and none meets them", () => {
    const sql = listedOnlyAfterSql('line', days);
    expect(sql).toContain(`${listedAfterSql('line', days)} AND NOT EXISTS`);
    expect(sql).toContain('period_meets(rl.from_first, rl.ended, rl.until_last, d1, d2)');
    // A line is in no kind, so nothing of the kind is asked of it.
    expect(sql).not.toContain('kind_id');
  });

  it('reads the periods alone where a period decides, and never today\'s standing', () => {
    for (const sql of [placeStandsSql('e', days), standsSql('m', days), goneSql('m', days), listedSql('m', days)]) {
      expect(sql).not.toMatch(/stands_today|\.gone\b/);
    }
  });

  it('puts an end before the first of the days, and a later listing after the last', () => {
    expect(goneSql('m', days)).toContain('gp.until_last < d1');
    expect(delistedBeforeSql('m', days)).toContain('rl.until_last < d1');
    expect(listedAfterSql('m', days)).toContain('rl.from_first > d2');
    expect(endedOnSql('listing', 'p', { place: 'e', membership: 'm' }, days)).toBe(`p.until_last < d1 AND NOT ${listedSql('m', days)}`);
  });
});
