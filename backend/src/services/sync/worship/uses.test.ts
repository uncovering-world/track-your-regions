/**
 * #3133: what Places of worship reads a place's uses as, and Bridges &
 * engineering marvels as a declared kind does. Each class stands on a stubbed
 * service with the roots it is a kind of; a class under Q9733000 is not an
 * item, and stands for the class its name says.
 */

import { describe, expect, it, vi } from 'vitest';
import type { SparqlBinding } from '../wikidataUtils.js';
import { BRIDGES_DECLARATION } from '../bridges/classes.js';
import { declaredUses } from '../places/declaredKind.js';
import { worshipUses } from './uses.js';

const MOSQUE = 'Q32815';
const CHURCH = 'Q16970';
const EASTERN_ORTHODOX_CHURCH = 'Q2031836';
const CHAPEL = 'Q108325';
const FILIAL_CHURCH = 'Q1129743';
const JESUIT_CHURCH = 'Q56395672';
const WAT = 'Q427287';
const RELIGIOUS_BUILDING = 'Q24398318';
const BELL_TOWER = 'Q200334';
const MUSEUM = 'Q33506';
const WAREHOUSE = 'Q181623';
const STRUCTURE_OF_WORSHIP = 'Q1370598';
const RAILWAY_BRIDGE = 'Q1210334';
const BRIDGE = 'Q12280';
const AQUEDUCT = 'Q474';
const LIGHTHOUSE = 'Q39715';
const LOCK = 'Q105731';
const DAM = 'Q12323';
const POWER_STATION = 'Q159719';
/** Not an item: a class under lock, dam and power station, as a lock that is a power station's dam is. */
const POWER_STATION_LOCK = 'Q9733101';

/** Each class with the roots it is a kind of, itself among them; a class not named is a kind of itself alone. */
const TREE: Record<string, string[]> = {
  [MOSQUE]: [MOSQUE, STRUCTURE_OF_WORSHIP],
  [CHURCH]: [CHURCH, STRUCTURE_OF_WORSHIP],
  [EASTERN_ORTHODOX_CHURCH]: [EASTERN_ORTHODOX_CHURCH, CHURCH, STRUCTURE_OF_WORSHIP],
  [JESUIT_CHURCH]: [JESUIT_CHURCH, FILIAL_CHURCH, CHAPEL, CHURCH, STRUCTURE_OF_WORSHIP],
  [WAT]: [WAT, STRUCTURE_OF_WORSHIP],
  [RELIGIOUS_BUILDING]: [RELIGIOUS_BUILDING, STRUCTURE_OF_WORSHIP],
  [RAILWAY_BRIDGE]: [RAILWAY_BRIDGE, BRIDGE],
  [POWER_STATION_LOCK]: [POWER_STATION_LOCK, LOCK, DAM, POWER_STATION],
};
const VALUES: Record<string, RegExp> = { c: /VALUES \?c \{([^}]*)\}/, root: /VALUES \?root \{([^}]*)\}/ };
const valuesOf = (query: string, name: 'c' | 'root') => [...(VALUES[name].exec(query)?.[1] ?? '').matchAll(/wd:(Q\d+)/g)].map(([, qid]) => qid);
const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
const service = () => vi.fn(async (query: string): Promise<SparqlBinding[]> => {
  const roots = new Set(valuesOf(query, 'root'));
  return valuesOf(query, 'c').flatMap((cls) => (TREE[cls] ?? [cls]).filter((root) => roots.has(root)).map((root) => ({ c: e(cls), root: e(root) })));
});

describe('worshipUses: what Places of worship reads a use as (#3133)', () => {
  it('reads each class\'s type by the kind\'s rule, and which classes are of worship', async () => {
    const read = await worshipUses(service(), [MOSQUE, EASTERN_ORTHODOX_CHURCH, WAT, RELIGIOUS_BUILDING, BELL_TOWER, MUSEUM, WAREHOUSE]);
    // A church of a confession is a church; a wat is a temple, by the kind's one override.
    expect(Object.fromEntries(read.types)).toEqual({ [MOSQUE]: 'mosque', [EASTERN_ORTHODOX_CHURCH]: 'church', [WAT]: 'temple' });
    // A religious building is worship of no type, and a bell tower a part: neither is a span not in worship.
    expect([...(read.worship ?? [])].sort()).toEqual([MOSQUE, EASTERN_ORTHODOX_CHURCH, WAT, RELIGIOUS_BUILDING, BELL_TOWER].sort());
    expect(read.worship?.has(MUSEUM)).toBe(false);
    expect(read.worship?.has(WAREHOUSE)).toBe(false);
  });

  it('reads a Jesuit church as a church, as the kind reads a place of it (#3375)', async () => {
    expect((await worshipUses(service(), [JESUIT_CHURCH])).types.get(JESUIT_CHURCH)).toBe('church');
  });

  it('asks only the classes it is given, against the kind\'s roots', async () => {
    const sparql = service();
    await worshipUses(sparql, [MUSEUM]);
    expect(sparql).toHaveBeenCalledTimes(1);
    expect(valuesOf(sparql.mock.calls[0][0], 'c')).toEqual([MUSEUM]);
    expect(valuesOf(sparql.mock.calls[0][0], 'root')).toEqual(expect.arrayContaining([STRUCTURE_OF_WORSHIP, MOSQUE, CHURCH]));
  });
});

describe('declaredUses: what a declared kind reads a use as (#3133)', () => {
  it('reads a railway bridge a bridge and an aqueduct an aqueduct, and leaves a lighthouse and a museum alone', async () => {
    const read = await declaredUses(BRIDGES_DECLARATION)(service(), [RAILWAY_BRIDGE, AQUEDUCT, LIGHTHOUSE, MUSEUM]);
    expect(Object.fromEntries(read.types)).toEqual({ [RAILWAY_BRIDGE]: 'bridge', [AQUEDUCT]: 'aqueduct' });
    expect(read.worship).toBeNull();
  });

  it('reads a lock that is a power station\'s dam a dam, by the kind\'s retype', async () => {
    const read = await declaredUses(BRIDGES_DECLARATION)(service(), [POWER_STATION_LOCK]);
    expect(Object.fromEntries(read.types)).toEqual({ [POWER_STATION_LOCK]: 'dam' });
  });
});
