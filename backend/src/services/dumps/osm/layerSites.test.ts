import { describe, expect, it } from 'vitest';
import { siteMembersFile, siteMembersOf } from './layerSites.js';

/**
 * The members of the site relations carrying a World Heritage number, read
 * from the OPL `osmium tags-filter -R r/ref:whc -f opl` writes of the cut
 * (#2742). Bremen's Town Hall and Roland is relation 16138006, whose members
 * are the Roland (way 111389011) and the Town Hall (relation 2190791).
 */
describe('siteMembersOf', () => {
  it("lists Bremen's site relation's way and relation members under the relation, and leaves its node out", () => {
    const opl = 'r16138006 v4 dV c140000000 t2024-03-01T10:00:00Z i1 uMapper Ttype=site,ref:whc=1087,name=Rathaus%20%und%20%Roland%20%in%20%Bremen'
      + ' Mw111389011@,r2190791@,n2290911501@entrance\n';
    expect(siteMembersOf(opl)).toEqual(new Map([['w111389011', ['relation/16138006']], ['r2190791', ['relation/16138006']]]));
  });

  it('names every site relation a shared member belongs to, once each', () => {
    const opl = [
      'r1 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=site,ref:whc=10 Mw5@,w5@',
      'r2 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=site,ref:whc=10rev Mw5@outer',
    ].join('\n');
    expect(siteMembersOf(opl)).toEqual(new Map([['w5', ['relation/1', 'relation/2']]]));
  });

  it('reads a tag whose value OPL escapes, and lists nothing for a relation that is no site or carries no number', () => {
    const opl = [
      // `type=site` written with an escaped character still reads as site.
      'r3 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=%73%ite,ref:whc=11 Mw6@',
      'r4 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=multipolygon,ref:whc=12 Mw7@outer',
      'r5 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=site,name=Not%20%listed Mw8@',
      'r6 v1 dV c0 t2024-01-01T00:00:00Z i0 u Ttype=site,ref:whc=13 M',
      'w9 v1 dV c0 t2024-01-01T00:00:00Z i0 u Tref:whc=14 Nn1,n2',
    ].join('\n');
    expect(siteMembersOf(opl)).toEqual(new Map([['w6', ['relation/3']]]));
  });
});

describe('siteMembersFile', () => {
  it('writes one member a line, sorted, with its relations, as the style reads it', () => {
    expect(siteMembersFile(new Map([['w111389011', ['relation/16138006']], ['r2190791', ['relation/16138006', 'relation/2']]])))
      .toBe('r2190791\trelation/16138006,relation/2\nw111389011\trelation/16138006\n');
    expect(siteMembersFile(new Map())).toBe('');
  });
});
