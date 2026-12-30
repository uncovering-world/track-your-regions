/**
 * What a past read asks of a whole's places, and that today's asks nothing
 * (#3775). Which places the statement picks is `partsOfAPastYear.db.test.ts`'s.
 */

import { describe, expect, it } from 'vitest';
import { andHeldOnDaysSql, joinedLaterSql, laterLeavesCte, laterPartsSql } from './partsOnDays.js';
import { pinsShownSql, readerPositionSql, wholesOfPinSql } from './placePins.js';
import { TODAY, listedOnlyAfterSql, type PastDays } from './readDays.js';
import { leafCountSql } from './visits.js';

const DAYS: PastDays = { first: 'd1', last: 'd2' };

describe('the places a whole held on the days', () => {
  it('asks nothing today', () => {
    expect(andHeldOnDaysSql('wl', TODAY)).toBe('');
    for (const sql of [leafCountSql('e.id'), wholesOfPinSql('e', TODAY), pinsShownSql('e.id', 'p'), readerPositionSql('e')]) {
      expect(sql).not.toContain('later_leaves');
    }
  });

  it('is one set for the count, the wholes, the pins and the frame of a past read', () => {
    const reads = [
      [wholesOfPinSql('e', DAYS), 'wp'],
      [pinsShownSql('e.id', 'p', 'offered', DAYS), 'p_wl'], [readerPositionSql('e', undefined, DAYS), 'wf_pin_wl'],
    ];
    for (const [sql, link] of reads) expect(sql).toContain(andHeldOnDaysSql(link, DAYS));
    // The count asks it of the counted place as well as of its leaf.
    for (const [link, column] of [['lc_wl', 'leaf_id'], ['lc', 'place_id']] as const) {
      expect(leafCountSql('e.id', DAYS)).toContain(joinedLaterSql(link, column));
    }
    expect(laterPartsSql('e.id')).toContain('FROM later_leaves');
  });

  it('dates a part by its own line in the site, and a line that never joined later keeps it', () => {
    expect(laterLeavesCte(DAYS)).toContain(`HAVING bool_and(${listedOnlyAfterSql('line', DAYS)})`);
  });
});
