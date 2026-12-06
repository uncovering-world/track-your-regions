/**
 * Where a reader finds a place (ADR-0232 decision 3): the rules of
 * `placePins.ts` as SQL, which `placePins.db.test.ts` holds to real rows.
 */

import { describe, expect, it } from 'vitest';
import {
  PLACE_PIN_ARMS, overPlacePins, pinNameSql, pinsShownSql, placePinsSql, readerPositionSql, wholeFocusSql,
} from './placePins.js';
import { componentRecordSql } from './membership.js';
import { hasPinSql, hideLostSql, shownByPartsSql } from './readerPredicates.js';

describe('the pins a place shows', () => {
  it("reads the place's own pin and its leaves', never a stored point", () => {
    // A place holds one coordinate, so it is one pin whatever number of
    // sources gave it a point: no arm reads `experience_locations`.
    const sql = placePinsSql();
    expect(sql).not.toContain('experience_locations');
    expect(PLACE_PIN_ARMS.map(arm => arm.pin)).toEqual(['e', 'lf']);
    expect(PLACE_PIN_ARMS[0].where).toBe(hasPinSql('e'));
  });

  it("shows a whole's leaf only while a reader is shown it, and a curator its unread ones too", () => {
    const leaves = PLACE_PIN_ARMS[1];
    expect(leaves.from).toContain('whole_leaves wl');
    expect(leaves.where).toBe(`wl.offered AND ${hasPinSql('lf')}`);
    // Never a leaf gone from the world, or one whose every record in a whole is withdrawn or turned down (#2652).
    expect(leaves.pinned).toContain(`${hasPinSql('lf')} AND ${hideLostSql('lf')}`);
    expect(leaves.pinned).toContain("lf_rec.admission <> 'refused' AND lf_rec.source_membership = 'present'");
    expect(leaves.pinned).not.toContain('experience_locations');
    expect(leaves.wholes).toBe('SELECT whole_id FROM whole_leaves');
  });

  it('unions the arms, so each is planned on its own', () => {
    expect(overPlacePins(arm => `SELECT ${arm.placeId}`)).toBe('(SELECT e.id)\nUNION ALL\n(SELECT wl.whole_id)');
  });

  it("asks one place's pins by its id in both arms, offered leaves by default", () => {
    const sql = pinsShownSql('$1', 'p');
    expect(sql).toContain('WHERE p_own.id = $1 AND p_own.pin IS NOT NULL');
    expect(sql).toContain('WHERE p_wl.whole_id = $1 AND p_wl.offered AND p_leaf.pin IS NOT NULL');
    // A curator's leaves, as their list shows them: a reader's, and an unread
    // one too, never a lost or withdrawn one.
    const pinned = pinsShownSql('$1', 'p', 'pinned');
    expect(pinned).toContain('WHERE p_wl.whole_id = $1 AND (p_wl.offered AND p_leaf.pin IS NOT NULL OR p_leaf.pin IS NOT NULL AND');
    expect(pinned).toContain(`p_leaf.pin IS NOT NULL AND ${hideLostSql('p_leaf')}`);
    expect(pinned).toContain("p_leaf_rec.admission <> 'refused' AND p_leaf_rec.source_membership = 'present'");
  });
});

describe("a pin's name", () => {
  it("leaves out a component named only for its site, which the web labels by the reference", () => {
    // Via Appia's sections are "Via Appia (1708-003)" beside the site's other
    // places: a null, labelled "1708-003" (`locationLabel`).
    const sql = pinNameSql('lf', 'e');
    expect(sql).toContain("lf.id <> e.id AND starts_with(lf.name, e.name || ' (')");
    // That name exactly, under the part's own reference: "Via Appia (Northern
    // section)" and "Białowieża Forest (Poland)" are names of their own.
    expect(sql).toContain(`name_rec.experience_id = lf.id AND ${componentRecordSql('name_rec')}`);
    expect(sql).toContain("AND lf.name = e.name || ' (' || name_rec.external_id || ')') THEN NULL");
    expect(sql).toContain('WHEN names_nothing(lf.name) THEN NULL');
    expect(sql).toMatch(/ELSE lf\.name END$/);
  });
});

describe('readerPositionSql', () => {
  it('places a place at its pin, with no nearest-point search', () => {
    const sql = readerPositionSql('x');
    expect(sql).toContain('ST_X(x.pin) as longitude');
    expect(sql).toContain('ST_Y(x.pin) as latitude');
    expect(sql).not.toContain('experience_locations');
    expect(sql).not.toContain('<->');
  });

  it("frames only a record shown by its parts, by its leaves' pins (#2122)", () => {
    const sql = readerPositionSql('x');
    expect(sql).toContain(`CASE WHEN ${shownByPartsSql('x')} THEN ${wholeFocusSql('x.id')} END as focus`);
    expect(wholeFocusSql('x.id')).toContain('FROM geometry_focus((SELECT ST_Collect(wf_pin.pin)');
  });

  it('frames a curator in scope by the unread leaves too, and every other caller by the offered ones', () => {
    const relaxed = readerPositionSql('e', '$2');
    expect(relaxed).toContain(`CASE WHEN $2::boolean THEN ${wholeFocusSql('e.id', 'pinned')} ELSE ${wholeFocusSql('e.id')} END`);
    expect(readerPositionSql('e')).not.toContain('::boolean');
    // The two branches frame by different leaves: the curator's by the unread
    // ones still given in their whole too, the reader's by the offered alone.
    const [curator, reader] = relaxed.split(' ELSE ');
    expect(curator).toContain(`${hasPinSql('wf_pin_leaf')} AND ${hideLostSql('wf_pin_leaf')}`);
    expect(reader).toContain('wf_pin_wl.offered AND wf_pin_leaf.pin IS NOT NULL');
    expect(reader).not.toContain('wf_pin_leaf_rec');
  });
});
