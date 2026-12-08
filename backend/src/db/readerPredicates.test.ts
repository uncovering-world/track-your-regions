/**
 * Tests for the lifecycle fragments the read paths share.
 *
 * The behaviour worth pinning is the asymmetry: `former` changes nothing about
 * who sees what, `lost` leaves everywhere except a visit, and neither happens
 * to an object a run merely flagged.
 */

import { describe, it, expect } from 'vitest';
import { membershipCrowdedSql, placeAdmittedSql, placeOfferedSql, placeVisibleSql } from './membership.js';
import {
  FIRST_VISIT_DAY_SQL,
  placeOrPartOfferedSql,
  placeClaimableSql,
  hasPinSql,
  pinGroundSql,
  hideLostSql,
  lifecycleSelectSql,
  offeredLinkSql,
  placedLinkSql,
  linkStoodOnSql,
  linkHeldSinceFirstVisitDaySql,
  linkSeenOnVisitSql,
  linkedForReaderSql,
  partOfferedSql,
  publishedContentSql,
  readerRegionMembershipSql,
  readableByIdSql,
  shownByPartsSql,
  listedOnDaysSql,
  noLongerOnDaySql,
  notYetListedSql,
  offeredOnDaySql,
  shownOnDaySql,
  standsOnDaysSql,
  yearDaysSql,
} from './readerPredicates.js';

describe('hideLostSql', () => {
  it('hides only what no longer exists', () => {
    const sql = hideLostSql();

    expect(sql).toContain('stands_today');
    // `former` is a claim about the source's catalogue, not about the world:
    // the place is still there and still worth going to
    expect(sql).not.toContain('source_membership');
    // A run's flag is an observation, not a verdict — nothing public may hang
    // on it, or a source outage would empty the map
    expect(sql).not.toContain('missing_since');
  });

  it('qualifies the column, so it can join a query with more than one table', () => {
    expect(hideLostSql('ex')).toBe('ex.stands_today');
  });

  it('hides a place whose periods say it does not stand today, a curator\'s lost among them (#1719, #2584)', () => {
    expect(hideLostSql('e')).toBe('e.stands_today');
  });
});

describe('the place that is gone', () => {
  it('comes bare, since some callers push it into a conditions array', () => {
    expect(hideLostSql().trimStart()).not.toMatch(/^AND/);
  });
});

describe('lifecycleSelectSql', () => {
  it('carries both axes, since a card labels one and history needs the other', () => {
    const sql = lifecycleSelectSql();

    expect(sql).toContain('source_membership');
    expect(sql).toContain('e.gone');
  });

  it('carries the flag, so a correction can send the row as it was seen', () => {
    // `POST /:id/state` compares `expected` against the locked row, flag
    // included. Inferring it from the verdict would be an assumption where the
    // truth is one column away.
    expect(lifecycleSelectSql()).toContain('missing_since');
  });
});

describe('publishedContentSql', () => {
  it('gates a content row on its own state, not on its container', () => {
    expect(publishedContentSql('el')).toBe("el.curation_state <> 'pending'");
    expect(publishedContentSql('et')).toBe("et.curation_state <> 'pending'");
    expect(publishedContentSql('t')).toBe("t.curation_state <> 'pending'");
  });
});

describe('offeredLinkSql', () => {
  it('hides a link the source stopped placing here, and asks nothing else', () => {
    // A link has the one axis a point's first term is: the mark a run leaves
    // (ADR-0044). No existence term, because nobody declares a work gone from
    // the world through its link — the work is global, the link says "here".
    expect(placedLinkSql('et')).toBe('et.missing_since IS NULL');
  });

  it('offers what hangs there today: placed, and not a work that left on a stated day (#2622)', () => {
    expect(offeredLinkSql('et')).toBe('et.missing_since IS NULL AND et.here_today');
  });

  it('defaults to the alias the link queries use', () => {
    expect(offeredLinkSql()).toBe('et.missing_since IS NULL AND et.here_today');
  });
});

describe('a work that left (#2622)', () => {
  it('reads as of a day by the link\'s periods, a link with none standing at every date', () => {
    const sql = linkStoodOnSql('et', '$2').replace(/\s+/g, ' ');
    expect(sql).toContain('et.missing_since IS NULL');
    expect(sql).toContain('NOT EXISTS (SELECT 1 FROM experience_treasure_periods lp WHERE lp.link_id = et.id)');
    expect(sql).toContain('period_meets(lp.from_first, lp.ended, lp.until_last, $2, $2)');
  });

  it('lets a visit be recorded of a work that left, unless every period ended before 1900', () => {
    const sql = linkSeenOnVisitSql('e', 'et').replace(/\s+/g, ' ');
    expect(sql).toContain('et.here_today OR EXISTS');
    expect(sql).toContain(linkHeldSinceFirstVisitDaySql('et').replace(/\s+/g, ' '));
    expect(sql).not.toContain('AND et.here_today');
  });

  it('states a work\'s 1900 floor once: here today, or a period not ended before 1 January 1900', () => {
    const sql = linkHeldSinceFirstVisitDaySql('et').replace(/\s+/g, ' ');
    expect(FIRST_VISIT_DAY_SQL).toBe('date_first(1900, NULL, NULL, NULL)');
    expect(sql).toContain('et.here_today OR EXISTS');
    expect(sql).toContain('held.until_last IS NULL OR held.until_last >= date_first(1900, NULL, NULL, NULL)');
  });
});

describe('linkedForReaderSql', () => {
  it('asks the experience, the link, and whether the source still places the work here', () => {
    // Three things, and the third is new: a link a run has marked is one no
    // reader is shown, so a reader may not claim to have looked at the work
    // *here* through it, exactly as a visit is not offered on a withdrawn point.
    const sql = linkedForReaderSql();
    expect(sql).toContain(placeOfferedSql());
    expect(sql).toContain(publishedContentSql('et'));
    expect(sql).toContain(offeredLinkSql('et'));
  });

  it('takes the aliases it is given', () => {
    const sql = linkedForReaderSql('x', 'link');
    expect(sql).toContain('link.missing_since IS NULL');
    expect(sql).toContain("link.curation_state <> 'pending'");
    expect(sql).toContain(placeOfferedSql('x'));
  });
});


describe('readableByIdSql', () => {
  it('serves a curator in scope a place refused or unread (ADR-0222), and a reader only an offered one (#1275)', () => {
    const sql = readableByIdSql('$2::boolean', 'x');
    // A membership of any admission, or a whole that holds one, so the card has a kind to name.
    expect(sql).toMatch(/^\(\(\$2::boolean AND \(EXISTS \(SELECT 1 FROM source_records hm WHERE hm.experience_id = x.id AND hm.kind_id IS NOT NULL\)/);
    expect(sql).not.toContain(placeAdmittedSql('x'));
    // The reader's arm is the lists' rule, one membership both admitted and
    // passed, never the two one-sided fragments side by side, or a part
    // offered where its whole is (ADR-0100).
    expect(sql).toContain(`OR (${placeOfferedSql('x')} OR ${partOfferedSql('x')}))`);
    expect(sql).not.toContain(placeVisibleSql('x'));
  });
});

describe('partOfferedSql', () => {
  it('offers a part where its whole is offered and it has a pin, stands and is read, as a place readers claim', () => {
    const sql = partOfferedSql('x');
    expect(sql).toContain('WHERE po.part_id = x.id');
    expect(sql).toContain(placeOfferedSql('pw'));
    expect(sql).toContain(`${hasPinSql('x')} AND ${hideLostSql('x')}`);
    expect(sql).toContain("read_rec.curation_state <> 'pending'");
    expect(placeOrPartOfferedSql('x')).toBe(`(${placeOfferedSql('x')} OR ${sql})`);
  });

  it('is no part of the set every list composes: a part is reached through its whole', () => {
    expect(placeOfferedSql('x')).not.toContain('experience_parts');
  });
});

describe('placeClaimableSql', () => {
  it("claims a place shown on its own or as a part, and a leaf a whole shown lists, at any depth", () => {
    // An Oshino Hakkai pond on Fujisan's card, under an Oshino Hakkai no kind holds.
    const sql = placeClaimableSql('x');
    expect(sql).toContain(placeOrPartOfferedSql('x'));
    // As the card draws it: a leaf with no pin is on no card, so no tick reaches it.
    expect(sql).toContain('WHERE lo_wl.leaf_id = x.id AND lo_wl.offered AND x.pin IS NOT NULL AND');
    expect(sql).toContain(`AND ${placeOrPartOfferedSql('lo_w')})`);
  });
});

describe('the shape and the pin', () => {
  it('asks the shape and the pin of the alias it is given (ADR-0218)', () => {
    expect(shownByPartsSql('x')).toBe("x.shape = 'none'");
    expect(hasPinSql('x')).toBe('x.pin IS NOT NULL');
    expect(pinGroundSql('x'))
      .toBe("CASE WHEN x.location IS NULL THEN CASE x.shape WHEN 'area' THEN 'outline' WHEN 'line' THEN 'line' END END");
  });
});

describe('readerRegionMembershipSql', () => {
  // #521, ADR-0197. Placement writes a place's rows from its unread points too
  // (ADR-0025 decision 5), so a row alone answers "is this place here" with
  // rows no reader is shown; the refresh marks each with whether a point a
  // reader may see is what put the place there.
  it('asks the row whether a point a reader may see put the place here', () => {
    expect(readerRegionMembershipSql()).toBe("er.listing = 'offered'");
  });

  it('takes the alias it is given', () => {
    expect(readerRegionMembershipSql('m')).toBe("m.listing = 'offered'");
  });

  it('never lets a row only curators see through, whichever of the two it is', () => {
    // `fallback`: the place shows no point a reader may see anywhere (an
    // arrival); `scope`: only an unread point puts it here (a move). Equality
    // with `offered`, not inequality with one of them, so neither leaks.
    expect(readerRegionMembershipSql()).not.toMatch(/<>/);
  });
});

// A region's lists as of a past year (#2653): what they ask of a membership on the days of the year.
describe('the reads as of a past year', () => {
  const days = yearDaysSql('$4');

  it("takes the traveller's year as a bound parameter, every day of it", () => {
    expect(days).toEqual({ first: 'day_index($4::int, 1, 1)', last: 'day_index($4::int, 12, 31)' });
  });

  it('asks the place and its kind stood on the days by their outer days, no period standing at every date', () => {
    const sql = standsOnDaysSql('m', days);
    expect(sql).toContain('sp.kind_id IS NULL');
    expect(sql).toContain('sp.kind_id = m.kind_id');
    expect(sql.match(/period_meets\(sp\.from_first, sp\.ended, sp\.until_last, day_index\(\$4::int, 1, 1\), day_index\(\$4::int, 12, 31\)\)/g)).toHaveLength(2);
    expect(sql.match(/NOT EXISTS/g)).toHaveLength(2);
    // Not today's column: a past date is read off the periods.
    expect(sql).not.toContain('stands_today');
  });

  it("reads a list kept outside the catalogue by its listing periods, and the catalogue's own kinds by today's listing", () => {
    const sql = listedOnDaysSql('m', days);
    expect(sql).toContain('list_kept_outside');
    expect(sql).toContain('period_meets(rl.from_first, rl.ended, rl.until_last');
    expect(sql).toContain("source_membership = 'present'");
  });

  it('offers a membership on the days as admitted and passed, standing and listed then, and shows it only if not crowded out', () => {
    const offered = offeredOnDaySql('m', days);
    expect(offered).toContain(standsOnDaysSql('m', days));
    expect(offered).toContain(listedOnDaysSql('m', days));
    expect(offered).not.toContain('stands_today');
    expect(shownOnDaySql('m', days).startsWith(offered)).toBe(true);
    expect(shownOnDaySql('m', days)).toContain('NOT ');
  });

  it('puts a membership under no longer there or listed by what ended before the days, and under not yet by a listing after them', () => {
    const gone = noLongerOnDaySql('m', days);
    expect(gone).toContain('gp.until_last < day_index($4::int, 1, 1)');
    expect(gone).toContain('rl.until_last < day_index($4::int, 1, 1)');
    const notYet = notYetListedSql('m', days);
    expect(notYet).toContain('rl.from_first > day_index($4::int, 12, 31)');
    expect(notYet).toContain('list_kept_outside');
    // Struck off before the days is no longer listed, never not yet.
    expect(notYet).toContain('AND NOT EXISTS (SELECT 1 FROM record_listings rl WHERE rl.record_id = m.id AND rl.ended');
  });

  it('leaves out of both sections what a crowded city crowds out today, as the list does, whose pins the region holds none of', () => {
    for (const section of [noLongerOnDaySql('m', days), notYetListedSql('m', days)]) {
      expect(section).toContain(`NOT ${membershipCrowdedSql('m')}`);
    }
  });
});
