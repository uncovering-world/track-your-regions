/**
 * Tests for what a list read says about a site being in danger.
 *
 * The badge was drawn from a flag that was false on all 1272 UNESCO rows
 * (#600). What it draws from now is the site's open stay on the List of World
 * Heritage in Danger, held on its World Heritage membership while that stands
 * (#2648), and the year beside it is that stay's start.
 */

import { describe, it, expect } from 'vitest';
import { TODAY } from '../../db/readDays.js';
import { dangerSelectSql, withDangerFields } from './experienceDanger.js';

describe('dangerSelectSql', () => {
  it('reads the open stay of the World Heritage membership a reader is shown', () => {
    const sql = dangerSelectSql('e', TODAY);

    expect(sql).toContain('wh.experience_id = e.id AND wh.kind_id = 1');
    expect(sql).toContain("wh.admission <> 'refused'");
    expect(sql).toContain("wh.source_membership = 'present'");
    expect(sql).toContain('JOIN record_danger_periods d ON d.record_id = wh.id');
    expect(sql).toContain('NOT d.ended');
    // A run that merely missed the site changes nothing a reader sees.
    expect(sql).not.toContain('missing_since');
    expect(sql).toMatch(/AS in_danger, [\s\S]* AS danger_since$/);
    expect(sql).not.toContain('facts');
  });

  it('takes an alias like the select fragments beside it', () => {
    expect(dangerSelectSql('exp', TODAY)).toContain('wh.experience_id = exp.id');
  });
});

describe('withDangerFields', () => {
  it('sends the flag as a boolean and the year as a number', () => {
    // Ancient City of Aleppo: on the List of World Heritage in Danger since 2013.
    expect(withDangerFields({ id: 775, name: 'Ancient City of Aleppo', in_danger: true, danger_since: 2013 }))
      .toEqual({ id: 775, name: 'Ancient City of Aleppo', in_danger: true, danger_since: 2013 });
  });

  it('dates nothing for a site that is not in danger', () => {
    // Belize Barrier Reef Reserve System, taken off the danger list in 2018:
    // a year on a false flag would be a date with nothing to date.
    expect(withDangerFields({ id: 851, in_danger: false, danger_since: 2009 }))
      .toEqual({ id: 851, in_danger: false, danger_since: null });
  });

  it('still says a site is in danger when its stay carries no year', () => {
    expect(withDangerFields({ id: 2, in_danger: true, danger_since: null }))
      .toEqual({ id: 2, in_danger: true, danger_since: null });
  });

  it('draws no badge on a row whose select list did not ask', () => {
    expect(withDangerFields({ id: 4 })).toEqual({ id: 4, in_danger: false, danger_since: null });
  });

  it('leaves every other field of the row alone', () => {
    const row = withDangerFields({ id: 3, name: 'Tyre', kind_name: 'World Heritage Sites', in_danger: true, danger_since: 2026 });

    expect(row.name).toBe('Tyre');
    expect(row.kind_name).toBe('World Heritage Sites');
  });
});
