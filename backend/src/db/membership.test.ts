/**
 * The one spelling of the two questions a membership answers (ADR-0045
 * decision 4, #822): does a kind accept the place, has anyone looked at it.
 * Pinned as text, like the lifecycle fragments they feed: there is no database
 * in this suite, and the shape of an `EXISTS` is what the other tests compose.
 */
import { describe, it, expect } from 'vitest';
import {
  MEMBERSHIPS,
  admissionPinnedSql,
  membershipAdmittedSql,
  membershipCandidateSql,
  membershipOfferedSql,
  membershipCrowdedSql,
  shownSql,
  noLongerSql,
  membershipVisibleSql,
  placeAdmittedSql,
  placeOfferedSql,
  placeVisibleSql,
  componentRecordSql,
  kindRecordSql,
} from './membership.js';
import { TODAY, listKeptOutsideSql, listedSql, standsSql } from './readDays.js';

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('the membership-level predicates', () => {
  it('ask one column each, of the membership alias they are given', () => {
    expect(membershipAdmittedSql()).toBe("m.admission <> 'refused'");
    expect(membershipAdmittedSql('x')).toBe("x.admission <> 'refused'");
    expect(membershipVisibleSql()).toBe("m.curation_state <> 'pending'");
    expect(membershipVisibleSql('x')).toBe("x.curation_state <> 'pending'");
  });

  it('show a membership only while it stands in its kind, and still offer it (#1719)', () => {
    // Frick Madison's Art Museums membership ended in 2024: out of the kind's lists and counts, its card still open.
    expect(membershipCandidateSql('x')).toBe(`${membershipAdmittedSql('x')} AND x.stands_today`);
    expect(shownSql('x', TODAY)).toContain('x.stands_today');
    expect(membershipOfferedSql('x')).not.toContain('stands_today');
  });

  it('show a membership only while it is listed, and keep in a section only what is gone or delisted from a list kept outside (ADR-0217 d6, d7)', () => {
    // Liverpool, delisted on 21 July 2021: out of World Heritage Sites' list and count, under "No longer listed".
    expect(shownSql('x', TODAY)).toContain(listedSql('x', TODAY));
    const section = collapse(noLongerSql('x', TODAY));
    expect(section).toContain(collapse(membershipOfferedSql('x')));
    expect(section).toContain("AND (x.gone OR NOT x.source_membership = 'present')");
    // A membership the kind's own rule stopped listing is in no section (ADR-0224 d1).
    expect(section).toContain(`AND (x.source_membership = 'present' OR ${listKeptOutsideSql('x')})`);
  });

  it('show a membership on past days as offered, standing and listed then, and not crowded out today', () => {
    const days = { first: 'd1', last: 'd2' };
    const sql = shownSql('x', days);
    for (const term of [membershipOfferedSql('x'), standsSql('x', days), listedSql('x', days), `NOT ${membershipCrowdedSql('x')}`]) {
      expect(sql).toContain(term);
    }
    expect(sql).not.toContain('stands_today');
  });

  it('compose the offered one from the two, on the same alias, in a kind', () => {
    expect(membershipOfferedSql('x')).toBe(`${membershipAdmittedSql('x')} AND ${membershipVisibleSql('x')} AND ${kindRecordSql('x')}`);
  });

  it('leave a record in a whole out of the offered one only, since a reader negates the other two (ADR-0198)', () => {
    // NOT admitted reads as refused and NOT visible as unread: a part's record
    // of World Heritage components is neither, so neither may say it is.
    expect(membershipAdmittedSql('x')).not.toContain('kind_id');
    expect(membershipVisibleSql('x')).not.toContain('kind_id');
    expect(kindRecordSql('x')).toBe('x.kind_id IS NOT NULL');
    expect(componentRecordSql('x')).toBe('x.source_id = 10 AND x.whole_id IS NOT NULL');
  });
});

describe('the place-level predicates', () => {
  it('ask "some membership of this place" with one EXISTS over the membership table', () => {
    for (const fragment of [placeAdmittedSql('e'), placeVisibleSql('e'), placeOfferedSql('e')]) {
      const sql = collapse(fragment);
      expect(sql).toMatch(/^EXISTS \(SELECT 1 FROM source_records km WHERE km\.experience_id = e\.id AND /);
      expect(sql.match(/EXISTS/g)).toHaveLength(1);
    }
    expect(MEMBERSHIPS).toBe('source_records');
  });

  it('ask it of a real kind, once, so a part offers nothing by its record in World Heritage components (ADR-0156)', () => {
    for (const fragment of [placeAdmittedSql('e'), placeVisibleSql('e'), placeOfferedSql('e')]) {
      expect(collapse(fragment).split(kindRecordSql('km'))).toHaveLength(2);
    }
  });

  it('take the experiences alias, and give the membership one of its own', () => {
    // `km`, not `m`: the review queue and the waiting counts join the table as
    // `m` and carry a place-level fragment beside it, and an inner `m` would
    // shadow theirs without any error.
    expect(collapse(placeAdmittedSql('experiences'))).toContain('km.experience_id = experiences.id');
    expect(collapse(placeAdmittedSql('experiences'))).toContain("km.admission <> 'refused'");
    expect(placeAdmittedSql()).toContain('= e.id');
  });

  it('ask each question on its own, so one can be relaxed without the other', () => {
    // ADR-0025's negative consequence: a predicate that answered two questions
    // could not be relaxed for one of them. The curator's by-id reads relax the
    // gate alone.
    expect(placeAdmittedSql()).not.toContain('curation_state');
    expect(placeVisibleSql()).not.toContain('admission');
  });

  it('ask both of one membership when a place is offered, not each of any', () => {
    // A place with one membership admitted and another passed satisfies each
    // fragment alone and is offered by no single kind (#755). One EXISTS with
    // both terms inside it is what keeps that place off a reader's screen.
    const sql = collapse(placeOfferedSql());
    expect(sql).toContain(`${membershipAdmittedSql('km')} AND ${membershipVisibleSql('km')}`);
    expect(sql.match(/EXISTS/g)).toHaveLength(1);
    expect(sql).not.toBe(`${placeAdmittedSql()} AND ${placeVisibleSql()}`);
  });
});

describe('the curator\'s pins', () => {
  it('read the membership\'s curated_fields, which is never null', () => {
    // No COALESCE, unlike the place's pins: the column is NOT NULL DEFAULT '[]',
    // so `?` answers false rather than NULL on a row nobody has curated.
    expect(admissionPinnedSql('m')).toBe("('admission' = ANY(m.curated_fields))");
    expect(admissionPinnedSql()).not.toContain('COALESCE');
  });
});
