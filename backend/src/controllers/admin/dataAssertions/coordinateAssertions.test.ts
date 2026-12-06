/**
 * The checks on a place's coordinate, read as the panel reads them. The
 * statements run against PostgreSQL in `coordinateAssertions.db.test.ts`.
 */

import { describe, expect, it } from 'vitest';
import { SHORT_MOVE_METERS } from '@tyr/shared/moves';
import { claimedSql } from '../../../db/claims.js';
import { kindRecordSql, membershipAdmittedSql } from '../../../db/membership.js';
import { viewStandsSql } from '../../../db/sourceViews.js';
import { catalogueAssertions } from './catalogueAssertions.js';
import { coordinateAssertions } from './coordinateAssertions.js';

const byId = (id: string) => {
  const assertion = coordinateAssertions.find(a => a.id === id);
  if (!assertion) throw new Error(`no assertion ${id}`);
  return assertion;
};

const collapse = (sql: string) => sql.replace(/\s+/g, ' ');

describe('a source that puts a place far from where it stands', () => {
  const assertion = byId('coordinate-disagrees-with-a-source');
  const sql = collapse(assertion.sql);

  it('is on the panel, a number to watch about places', () => {
    expect(catalogueAssertions).toContain(assertion);
    expect(assertion.kind).toBe('watch');
    expect(assertion.area).toBe('places');
  });

  it("reads the views the sources card weighs: a kind's record, still listed and admitted", () => {
    expect(sql).toContain(`WHERE ${kindRecordSql('rec')} AND ${viewStandsSql('rec')} AND ${membershipAdmittedSql('rec')}`);
  });

  it('measures on the spheroid, at the distance below which two views are one spot (ADR-0140)', () => {
    expect(sql).toContain(
      `NOT ST_DWithin(e.location::geography, rec.reported_location::geography, ${SHORT_MOVE_METERS})`,
    );
  });

  it('leaves out a place a curator settled, by its pin or by choosing between its views', () => {
    expect(sql).toContain(`AND NOT (${claimedSql('e', 'location')})`);
    expect(sql).toContain("chosen.field = 'location' AND chosen.views ->> rec.id::text = ST_AsText(rec.reported_location)");
  });

  it('names the place, the kind whose record disagrees and how far, in the unit a person reads', () => {
    expect(assertion.describe({
      experience_id: 511, experience_name: 'Virunga National Park', kind_name: 'Places of worship', metres: 113_640,
    })).toBe('Virunga National Park (#511): the Places of worship record puts it 114 km from where the place stands');
    expect(assertion.describe({
      experience_id: 1420, experience_name: 'Cave of Altamira', kind_name: 'Archaeology', metres: 752,
    })).toBe('Cave of Altamira (#1420): the Archaeology record puts it 752 m from where the place stands');
    expect(assertion.describe({
      experience_id: 9621, experience_name: 'Seleucia on the Tigris', kind_name: 'Archaeology', metres: 4_160,
    })).toBe('Seleucia on the Tigris (#9621): the Archaeology record puts it 4.2 km from where the place stands');
  });
});
