import { describe, expect, it } from 'vitest';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';
import { standingFactsOf } from '../subset/standing.js';
import type { SparqlBinding } from '../wikidataUtils.js';
import { secularReader, undatedSignOf } from './secularSignals.js';
import type { UsesRead } from './uses.js';

/**
 * A place of worship's undated signs of being out of worship (#3254, ADR-0274
 * decision 3), on the classes of named places, cut to what the rule reads.
 */

const FORMER = 'Q15893266';
const CHURCH = 'Q16970';
const MOSQUE = 'Q32815';
const SYNAGOGUE = 'Q34627';
const MUSEUM = 'Q33506';
const RUINS = 'Q109607';
const DESTROYED = 'Q19860854';
const REMAINS = [RUINS, DESTROYED];

// Each class with the roots it is under: a secularized church is a former church building.
const SECULARIZED_CHURCH = 'Q96371632';
const DESECRATED_SYNAGOGUE = 'Q96376777';
const CHURCH_RUIN = 'Q17485079';
const CHAPEL = 'Q108325';
const JEWISH_MUSEUM = 'Q1307560';
const CALIFORNIA_MISSION = 'Q1824509';
const UNDER = new Map<string, string[]>([
  [SECULARIZED_CHURCH, [FORMER, CHURCH]],
  [DESECRATED_SYNAGOGUE, [FORMER, SYNAGOGUE]],
  [CHURCH_RUIN, [FORMER, CHURCH, RUINS, DESTROYED]],
  [CHAPEL, [CHURCH]],
  [JEWISH_MUSEUM, [MUSEUM]],
]);
// The classes of worship: those of a type, and one of none, a Spanish mission in California.
const TYPED = new Set([CHAPEL, MOSQUE, SYNAGOGUE, CHURCH]);
const WORSHIP = new Set([...TYPED, CALIFORNIA_MISSION]);

describe('the undated sign a place of worship\'s classes give (#3254)', () => {
  it('reads a former class of the place\'s own faith: Sainte-Chapelle, a chapel and a secularized church', () => {
    expect(undatedSignOf([CHAPEL, SECULARIZED_CHURCH], UNDER, WORSHIP, REMAINS)).toEqual({ sign: 'former', cls: SECULARIZED_CHURCH });
    // A place of no faith's class takes a former class of any: the Klausen Synagogue, a desecrated synagogue alone.
    expect(undatedSignOf([DESECRATED_SYNAGOGUE], UNDER, WORSHIP, REMAINS)).toEqual({ sign: 'former', cls: DESECRATED_SYNAGOGUE });
  });

  it('reads no former class of another faith, which says a conversion: Hagia Sophia\'s former church beside its mosque', () => {
    expect(undatedSignOf([MOSQUE, SECULARIZED_CHURCH], UNDER, WORSHIP, REMAINS)).toBeNull();
  });

  it('reads nothing from a ruin: a church ruin is under former entity too', () => {
    expect(undatedSignOf([CHURCH_RUIN], UNDER, WORSHIP, REMAINS)).toBeNull();
    // A secularized church that is also a ruin, and a museum in one: a ruin, whichever class says so.
    expect(undatedSignOf([CHAPEL, SECULARIZED_CHURCH, RUINS], UNDER, WORSHIP, REMAINS)).toBeNull();
    expect(undatedSignOf([JEWISH_MUSEUM, RUINS], UNDER, WORSHIP, REMAINS)).toBeNull();
  });

  it('reads a museum class beside no class of worship, and none beside one, typed or not', () => {
    expect(undatedSignOf([JEWISH_MUSEUM], UNDER, WORSHIP, REMAINS)).toEqual({ sign: 'museum', cls: JEWISH_MUSEUM });
    // Florence Cathedral, a cathedral and a museum: about half of those hold services.
    expect(undatedSignOf([CHURCH, MUSEUM], UNDER, WORSHIP, REMAINS)).toBeNull();
    // Mission San Luis Obispo de Tolosa, a museum and a Spanish mission in California, a parish.
    expect(undatedSignOf([MUSEUM, CALIFORNIA_MISSION], UNDER, WORSHIP, REMAINS)).toBeNull();
    // A former class is no worship type beside a museum: the Old Synagogue in Essen.
    expect(undatedSignOf([DESECRATED_SYNAGOGUE, MUSEUM], UNDER, WORSHIP, REMAINS)).toEqual({ sign: 'former', cls: DESECRATED_SYNAGOGUE });
  });
});

describe('the undated signs a run reads (#3254)', () => {
  const uri = (qid: string) => ({ value: `http://www.wikidata.org/entity/${qid}` });
  // The live service as far as these questions go: the roots of each class asked, and the labels.
  const sparql = async (query: string): Promise<SparqlBinding[]> => {
    const asked = [...query.matchAll(/wd:(Q\d+)/g)].map((match) => match[1]);
    if (query.includes('rdfs:label')) {
      return Object.entries({ [SECULARIZED_CHURCH]: 'secularized church', Q16917: 'hospital', [MOSQUE]: 'mosque' })
        .filter(([cls]) => asked.includes(cls)).map(([cls, label]) => ({ c: uri(cls), label: { value: label } }));
    }
    return [...UNDER].filter(([cls]) => asked.includes(cls))
      .flatMap(([cls, roots]) => roots.filter((root) => asked.includes(root)).map((root) => ({ c: uri(cls), root: uri(root) })));
  };
  const kind = async () => ({ types: new Map([...TYPED].map((cls) => [cls, 'church'])), worship: WORSHIP });
  const uses: UsesRead = { leftAlone: new Set(), remains: new Set(), kind: { types: new Map([[MOSQUE, 'mosque']]), worship: new Set([MOSQUE]) } };
  const year = (y: number) => ({ time: `+${y}-00-00T00:00:00Z`, precision: 9 });
  const factsOf = (claims: Record<string, unknown[]>) => standingFactsOf(claims as Record<string, CompactStatement[]>);

  it('reads each item\'s sign with the labels of what signs and spans are read from, and none where a use of worship holds today', async () => {
    const facts = new Map([
      ['Q193193', factsOf({ P31: [{ id: 'Q193193$1', value: CHAPEL }, { id: 'Q193193$2', value: SECULARIZED_CHURCH }] })],
      // The Selimiye Mosque in Nicosia, cut to a former church and its use as a mosque since 1570.
      ['Q1476251', factsOf({
        P31: [{ id: 'Q1476251$1', value: SECULARIZED_CHURCH }], P366: [{ id: 'Q1476251$2', value: MOSQUE, qualifiers: { P580: [year(1570)] } }],
      })],
      ['Q46592', factsOf({ P366: [{ id: 'Q46592$h', value: 'Q16917', qualifiers: { P580: [year(1154)] } }] })],
    ]);
    const read = await secularReader(sparql, facts, uses, kind, REMAINS, { year: 2026, month: 12, day: 21 });
    expect([...read.undated]).toEqual([['Q193193', { sign: 'former', cls: SECULARIZED_CHURCH }]]);
    expect(read.labels).toEqual(new Map([[SECULARIZED_CHURCH, 'secularized church'], ['Q16917', 'hospital']]));
  });
});
