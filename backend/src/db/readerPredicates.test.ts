/**
 * Tests for the lifecycle fragments the read paths share.
 *
 * The behaviour worth pinning is the asymmetry: `former` changes nothing about
 * who sees what, `lost` leaves everywhere except a visit, and neither happens
 * to an object a run merely flagged.
 */

import { describe, it, expect } from 'vitest';
import { placeAdmittedSql, placeOfferedSql, placeVisibleSql } from './membership.js';
import {
  placeOrPartOfferedSql,
  placeClaimableSql,
  hasPinSql,
  pinGroundSql,
  hideLostSql,
  lifecycleSelectSql,
  offeredLocationSql,
  pointNotLostSql,
  offeredLinkSql,
  placedLinkSql,
  linkStoodOnSql,
  linkSeenOnVisitSql,
  linkedForReaderSql,
  partOfferedSql,
  publishedContentSql,
  readerRegionMembershipSql,
  readableByIdSql,
  shownByPartsSql,
} from './readerPredicates.js';

describe('offeredLocationSql', () => {
  it('hides a point the source stopped offering', () => {
    expect(offeredLocationSql()).toContain('missing_since IS NULL');
  });

  it('defaults to the alias the location queries use', () => {
    expect(offeredLocationSql()).toContain('el.missing_since');
    expect(offeredLocationSql('loc')).toContain('loc.missing_since');
  });

  it('comes bare, like its neighbour, since callers append it either way', () => {
    expect(offeredLocationSql().trimStart()).not.toMatch(/^AND/);
  });

  it('hides a point a curator declared gone from the world, whatever the source now lists', () => {
    // Without this the run's `returned` arm — which clears `missing_since` when the
    // source offers the point again — would put a demolished component back on the
    // map. Not hypothetical: the flapping point of #543 is the catalogue's only
    // withdrawal, and it left and came back.
    expect(offeredLocationSql()).toContain("el.existence <> 'lost'");
    expect(offeredLocationSql('loc')).toContain("loc.existence <> 'lost'");
  });

  it('does not hide a point on the membership axis, only the world one', () => {
    // `former` says the source stopped listing it, and a curator's reading of a list
    // must not remove a place that is still standing — what keeps such a point off the
    // map is its `missing_since`, which the verdict leaves standing. Same split an
    // experience has: `hideLostSql` exists, and there is no `hideFormerSql`.
    expect(offeredLocationSql()).not.toContain('source_membership');
  });
});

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
  it('keeps a point\'s own verdict apart from its place\'s standing', () => {
    expect(pointNotLostSql('el')).toBe("el.existence <> 'lost'");
    expect(offeredLocationSql('el')).toContain(pointNotLostSql('el'));
    expect(offeredLocationSql('el')).not.toContain('stands_today');
  });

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
    expect(sql).toContain('lp.until_last >= date_first(1900, NULL, NULL, NULL)');
    expect(sql).not.toContain('AND et.here_today');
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
    expect(sql).not.toContain('experience_locations');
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
