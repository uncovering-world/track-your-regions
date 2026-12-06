/**
 * What a part's point is called as the catalogue holds the part (#2283): a
 * part names itself by any kind of its own, read or not, as an edit of the
 * point and a run's record of it go. What a reader calls a part is its pin's
 * (`pinNameSql`), never a point's.
 */

import { describe, expect, it } from 'vitest';
import { placeHoldsKindSql, placeOfferedSql } from './membership.js';
import { pointClaimsAsHeldSql, pointNameAsHeldSql } from './placePoints.js';

describe("a part's point as held", () => {
  it('names it by any kind the part holds, read or not, where the catalogue is written', () => {
    expect(pointNameAsHeldSql('el')).toContain(placeHoldsKindSql('prt_name.id'));
    expect(pointNameAsHeldSql('el')).not.toContain(placeOfferedSql('prt_name'));
    expect(pointClaimsAsHeldSql('el')).toContain(placeHoldsKindSql('prt_own.id'));
  });
});
