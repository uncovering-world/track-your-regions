

/**
 * #2259, #2649: how each kind reads that a place ended, from its own
 * statements, on the places the rules were measured on (development subset,
 * 2026-11-02): what each item states of its end, its state of use, its state
 * of conservation and its heritage designation. A place that stood and went
 * is never refused: its periods end. Only a place never built is refused.
 */

import { why } from '@tyr/shared/admission';
import { describe, it, expect } from 'vitest';
import type { SparqlBinding } from '../wikidataUtils.js';
import {
  buildingEnd, fetchStandingFacts, neverBuiltReason, refuseNeverBuilt, siteEnd, structureEnd, venueEnd, workEnd,
  type EndFacts, type EndRule, type StandingFacts,
} from './gone.js';
import { standingFactsOf } from '../subset/standing.js';
import type { CompactStatement } from '../../dumps/wikidata/compactEntity.js';

const DEMOLISHED = 'Q56556915';
const PERMANENTLY_CLOSED = 'Q104664889';
const TEMPORARILY_CLOSED = 'Q55653430';
const OUT_OF_SERVICE = 'Q56651571';
const OPEN_TO_THE_PUBLIC = 'Q55570821';
const RUINOUS = 'Q56557159';
const RUINS = 'Q109607';
const DESTRUCTION = 'Q17781833';
const PRESERVED = 'Q56557591';
const PROPOSED = 'Q811683';

const facts = (over: Partial<EndFacts>): EndFacts => ({
  ended: false, endedYear: null, endedAt: null, use: [], conservation: [], heritage: false, classes: [], standingClasses: [], classTimes: [],
  designatedSince: [], inceptions: [], placedSince: [], events: [], made: false, dated: [], datedEvents: [], coordinates: [], datedUses: [],
  destroyedClass: false, ruinClass: false, lostClass: false, ...over,
});
const RULES: readonly [string, EndRule][] = [
  ['structureEnd', structureEnd], ['buildingEnd', buildingEnd], ['siteEnd', siteEnd], ['workEnd', workEnd], ['venueEnd', venueEnd],
];

describe('every kind\'s end rule', () => {
  it('ends what every kind reads as gone, with no word for how where the item gives none', () => {
    for (const [, rule] of RULES) {
      // The St. Francis Dam: its state of use says demolished or destroyed.
      expect(rule(facts({ use: [DEMOLISHED] }))).toEqual({ ending: null, asked: false });
      // The Teton Dam: out of service, and ruinous, which is how its item says it failed.
      expect(rule(facts({ use: [OUT_OF_SERVICE], conservation: [RUINOUS] }))).toEqual({ ending: null, asked: false });
    }
  });

  it('never ends a ruin on its own, by its class or its state: the Church of Hvalsey, Bury St Edmunds Abbey (#2683)', () => {
    for (const [name, rule] of RULES) {
      // The Church of Hvalsey: a church ruin, and nothing else.
      expect([name, rule(facts({ ruinClass: true }))]).toEqual([name, null]);
      // A ruin by its state of conservation, or of use.
      expect([name, rule(facts({ conservation: [RUINOUS] }))]).toEqual([name, null]);
      expect([name, rule(facts({ use: [RUINS] }))]).toEqual([name, null]);
    }
    // Bury St Edmunds Abbey: a ruin whose monastery was dissolved in 1539; the dissolution ends a use, not the ruin.
    for (const rule of [structureEnd, buildingEnd, siteEnd, venueEnd]) {
      expect(rule(facts({ ruinClass: true, ended: true, endedYear: 1539 }))).toBeNull();
      expect(rule(facts({ conservation: [RUINOUS], ended: true, endedYear: 1539, use: [PERMANENTLY_CLOSED] }))).toBeNull();
      expect(rule(facts({ use: [RUINS], ended: true, endedYear: 1539 }))).toBeNull();
    }
  });

  it('still ends a ruin that something destroyed: a destroyed class that is no ruin, a destruction event', () => {
    expect(buildingEnd(facts({ conservation: [RUINOUS], destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
    expect(siteEnd(facts({ ruinClass: true, destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
    expect(structureEnd(facts({ ruinClass: true, events: [DESTRUCTION] }))).toEqual({ ending: 'destroyed', asked: false });
    // The Dura-Europos synagogue: a synagogue ruin, demolished or destroyed, ended in 256.
    for (const rule of [structureEnd, buildingEnd]) {
      expect(rule(facts({ ruinClass: true, ended: true, endedYear: 256, conservation: [DEMOLISHED] }))).toEqual({ ending: null, asked: false });
    }
    expect(workEnd(facts({ conservation: [RUINOUS], destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
  });

  it('keeps standing a place rebuilt or a ruin worth seeing: the Frauenkirche, the Parthenon', () => {
    for (const [, rule] of RULES) {
      // The Frauenkirche in Dresden: preserved, designated; no end of its own.
      expect(rule(facts({ conservation: [PRESERVED], heritage: true }))).toBeNull();
      // The Parthenon: open to the public, designated.
      expect(rule(facts({ use: [OPEN_TO_THE_PUBLIC], heritage: true }))).toBeNull();
    }
  });

  it('reads no end where the item states none', () => {
    for (const [, rule] of RULES) expect(rule(facts({ use: [TEMPORARILY_CLOSED] }))).toBeNull();
  });
});

describe('structureEnd', () => {
  it('ends a structure on its end statement: the Francis Scott Key Bridge, with no word for how', () => {
    expect(structureEnd(facts({ ended: true, endedYear: 2024, use: [TEMPORARILY_CLOSED] }))).toEqual({ ending: null, asked: false });
  });

  it('says destroyed where a destroyed class says so', () => {
    expect(structureEnd(facts({ destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
  });
});

describe('buildingEnd', () => {
  it('ends a building whose state of use closed it with its end: Old St. Peter\'s Basilica, 1505', () => {
    expect(buildingEnd(facts({ ended: true, endedYear: 1505, use: [PERMANENTLY_CLOSED], conservation: [DEMOLISHED] })))
      .toEqual({ ending: null, asked: false });
  });

  it('never reads an end of existence alone as gone: the end of what a building housed is not the end of the building', () => {
    // Hagia Sophia: ended as a church, preserved, designated.
    expect(buildingEnd(facts({ ended: true, conservation: [PRESERVED], heritage: true }))).toBeNull();
    // The Registan and Coventry's bombed cathedral: ended, designated, no state of use.
    expect(buildingEnd(facts({ ended: true, heritage: true }))).toBeNull();
    // Fountains Abbey: dissolved, closed as a monastery, a demolished structure — and a designated ruin a visitor walks.
    expect(buildingEnd(facts({ ended: true, use: [PERMANENTLY_CLOSED], conservation: [DEMOLISHED], heritage: true }))).toBeNull();
  });

  it('asks an end statement with nothing either way: St. Nicholas Church, Hamburg', () => {
    expect(buildingEnd(facts({ ended: true, endedYear: 1943 }))).toEqual({ ending: null, asked: true });
  });

  it('ends a destroyed building unless the item calls it a ruin: the Babri Masjid, a destroyed mosque', () => {
    expect(buildingEnd(facts({ destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
  });
});

describe('venueEnd', () => {
  const P3999_ON = (year: number): EndFacts['dated'][number] => ({
    property: 'P3999', statement: 'Q9000001$aa01', julian: false, circa: false, time: { year, month: 0, day: 0, precision: 9 },
  });

  it('reads a museum\'s own end as its closing, never the building\'s: the Rodin Gallery, 2016', () => {
    expect(venueEnd(facts({ house: true, ended: true, endedYear: 2016 }))).toBeNull();
    expect(venueEnd(facts({ house: true, dated: [P3999_ON(2016)] }))).toBeNull();
    // The same item read as a building would be asked.
    expect(venueEnd(facts({ ended: true, endedYear: 2016 }))).toEqual({ ending: null, asked: true });
  });

  it('still ends a museum whose building went, by what says so', () => {
    expect(venueEnd(facts({ house: true, ended: true, destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
    expect(venueEnd(facts({ house: true, use: [DEMOLISHED] }))).toEqual({ ending: null, asked: false });
  });

  it('reads a venue of another kind as a building: the Berlin Palace ends, Bamberg Cathedral stands', () => {
    expect(venueEnd(facts({ ended: true, endedYear: 1950, destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
    expect(venueEnd(facts({ ended: true, endedYear: 1081, heritage: true }))).toBeNull();
  });
});

describe('siteEnd', () => {
  it('reads no end statement of a site as gone, since a site is visited as the ruin its end left', () => {
    expect(siteEnd(facts({ ended: true, endedYear: 79 }))).toBeNull();
    expect(siteEnd(facts({ destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
  });

  it('keeps standing the remains of a destroyed building its item names an archaeological site (#3093)', () => {
    // The Temple of Antoninus and Faustina: a destroyed building, an archaeological site, permanently closed.
    const temple = facts({ destroyedClass: true, archaeologicalSite: true, use: [PERMANENTLY_CLOSED], conservation: [DEMOLISHED] });
    expect(siteEnd(temple)).toBeNull();
    // Every other kind still reads the building as gone.
    expect(buildingEnd(temple)).toEqual({ ending: 'destroyed', asked: false });
    expect(structureEnd(temple)).toEqual({ ending: 'destroyed', asked: false });
    // A site whose state of use says demolished is gone whatever its classes.
    expect(siteEnd(facts({ archaeologicalSite: true, destroyedClass: true, use: [DEMOLISHED] }))).toEqual({ ending: 'destroyed', asked: false });
  });
});

describe('neverBuiltReason', () => {
  it('refuses a place never built, whatever else it states', () => {
    expect(neverBuiltReason(facts({ use: [PROPOSED], heritage: true })))
      .toEqual({ code: 'not-built', evidence: { state: 'proposed building or structure' } });
  });

  it('never refuses a place that stood and went: its periods end instead', () => {
    expect(neverBuiltReason(facts({ use: [DEMOLISHED] }))).toBeNull();
    expect(neverBuiltReason(facts({ ended: true, endedYear: 2024, use: [TEMPORARILY_CLOSED] }))).toBeNull();
  });
});

describe('neverBuiltReason: a project its item says was cancelled (#3173)', () => {
  // Not items: the shapes of India Tower, the Academy of Sciences headquarters in Moscow and S-PARK Kaposvár.
  const GREGORIAN = 'http://www.wikidata.org/entity/Q1985727';
  const at = (year: number) => ({ time: `+${year}-00-00T00:00:00Z`, precision: 9, calendarmodel: GREGORIAN });
  const event = (id: string, value: string, qualifiers: Record<string, unknown[]>) => ({ id, value, qualifiers });
  const dated = (id: string, year: number) => ({ id, value: at(year) });
  const START_OF_CONSTRUCTION = 'Q27136782';
  const CANCELLED = 'Q30108381';
  const ABANDONED_PROJECT = 'Q21514702';
  const read = (claims: Record<string, unknown[]>) => standingFactsOf(claims as Record<string, CompactStatement[]>);
  const NOW = new Date('2026-12-20T12:00:00Z');

  it('refuses a project cancelled after its start of construction, as never built', () => {
    const item = read({ P793: [
      event('Q1000000001$a', START_OF_CONSTRUCTION, { P585: [at(2010)] }),
      event('Q1000000001$b', CANCELLED, { P585: [at(2011)] }),
    ] });
    expect(neverBuiltReason(item, NOW)).toEqual(why('not-built', { state: 'cancelled' }));
    // An end after it is no start: what was cleared away was never the place.
    const cleared = read({ P576: [dated('Q1000000001$e', 2020)], P793: [event('Q1000000001$b', CANCELLED, { P585: [at(2011)] })] });
    expect(neverBuiltReason(cleared, NOW)).toEqual(why('not-built', { state: 'cancelled' }));
  });

  it('refuses it beside an inception before the cancellation: the project\'s own start', () => {
    const item = read({
      P571: [dated('Q1000000002$i', 1939)],
      P793: [event('Q1000000002$c', 'Q28846358', { P585: [at(1941)] })],
    });
    expect(neverBuiltReason(item, NOW)).toEqual(why('not-built', { state: 'project cancelled' }));
  });

  it('keeps a project taken up again and begun after the last date of its cancellation', () => {
    const abandoned = event('Q1000000003$a', ABANDONED_PROJECT, { P580: [at(2010)], P582: [at(2016)] });
    expect(neverBuiltReason(read({ P571: [dated('Q1000000003$i', 2021)], P793: [abandoned] }), NOW)).toBeNull();
    // Begun while it was still given up, it is not built after it.
    expect(neverBuiltReason(read({ P571: [dated('Q1000000003$i', 2015)], P793: [abandoned] }), NOW))
      .toEqual(why('not-built', { state: 'abandoned project' }));
  });

  it('keeps a place that opened, whatever was cancelled after: a standing building\'s later project', () => {
    const item = read({
      P1619: [dated('Q1000000004$o', 1975)],
      P793: [event('Q1000000004$c', CANCELLED, { P585: [at(2011)] })],
    });
    expect(neverBuiltReason(item, NOW)).toBeNull();
  });

  it('keeps a place its item says stands, whatever later project of it was cancelled', () => {
    const church = read({ P571: [dated('Q1000000009$i', 1150)], P793: [event('Q1000000009$c', CANCELLED, { P585: [at(2011)] })] });
    expect(neverBuiltReason(church, NOW)).toEqual(why('not-built', { state: 'cancelled' }));
    expect(neverBuiltReason({ ...church, heritage: true }, NOW)).toBeNull();
    expect(neverBuiltReason({ ...church, conservation: [PRESERVED] }, NOW)).toBeNull();
  });

  it('reads no opening yet to come as built: a date ahead says nothing of the place', () => {
    const item = read({
      P1619: [dated('Q1000000005$o', 2031)],
      P793: [event('Q1000000005$c', CANCELLED, { P585: [at(2011)] })],
    });
    expect(neverBuiltReason(item, NOW)).toEqual(why('not-built', { state: 'cancelled' }));
  });

  it('keeps a place whose cancellation names a part of it, or gives no date', () => {
    const part = read({ P793: [event('Q1000000006$c', CANCELLED, { P585: [at(2011)], P518: ['Q1000000099'] })] });
    expect(neverBuiltReason(part, NOW)).toBeNull();
    const undated = read({ P793: [event('Q1000000007$c', CANCELLED, {})] });
    expect(neverBuiltReason(undated, NOW)).toBeNull();
  });

  it('keeps a standing place where an event it held was cancelled, or that was abandoned after use', () => {
    // A cancellation of an appointment (an exhibition's, a competition's), and an abandonment of a facility.
    const held = read({ P793: [event('Q1000000009$c', 'Q54806642', { P585: [at(2020)] })] });
    expect(neverBuiltReason(held, NOW)).toBeNull();
    const left = read({ P793: [event('Q1000000010$a', 'Q57195384', { P585: [at(1561)] })] });
    expect(neverBuiltReason(left, NOW)).toBeNull();
  });

  it('reads the cancellation on the live service as the subset reads it', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const rows = [
      { e: e('Q1000000008'), event: e(CANCELLED) },
      {
        e: e('Q1000000008'), datedEvent: e(CANCELLED), eventStatement: { type: 'uri', value: 'http://www.wikidata.org/entity/statement/Q1000000008-b' },
        eventQualifier: lit('P585'), eventAt: lit('2011-01-01T00:00:00Z'), eventAtPrecision: lit('9'),
      },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q1000000008']);
    expect(answer.get('Q1000000008')?.datedEvents).toEqual([
      { event: CANCELLED, qualifier: 'P585', time: { year: 2011, month: 1, day: 1, precision: 9 }, julian: false, circa: false, statement: 'Q1000000008$b' },
    ]);
    expect(neverBuiltReason(answer.get('Q1000000008')!, NOW)).toEqual(why('not-built', { state: 'cancelled' }));
  });
});

/** The facts as the service reads them, before a kind's rule adds what a class says. */
const standing = (over: Partial<StandingFacts>): StandingFacts => ({
  ended: false, endedYear: null, endedAt: null, use: [], conservation: [], heritage: false, classes: [], standingClasses: [], classTimes: [],
  designatedSince: [], inceptions: [], placedSince: [], events: [], made: false, dated: [], datedEvents: [], coordinates: [], datedUses: [], ...over,
});

describe('fetchStandingFacts on the live service', () => {
  it('reads every statement of an item into one answer', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const rows: SparqlBinding[] = [
      { e: e('Q5482413'), end: { type: 'literal', value: '2024-03-26T00:00:00Z' }, use: e(TEMPORARILY_CLOSED) },
      { e: e('Q10288'), use: e(OPEN_TO_THE_PUBLIC), herit: e('Q29048715') },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q5482413', 'Q10288']);
    expect(answer.get('Q5482413')).toEqual(standing({
      ended: true, endedYear: 2024, endedAt: { year: 2024, month: 3, day: 26, precision: 9 }, use: [TEMPORARILY_CLOSED],
    }));
    expect(answer.get('Q10288')).toEqual(standing({ use: [OPEN_TO_THE_PUBLIC], heritage: true, designatedSince: [null] }));
  });

  it('reads the year of an end the service writes with its sign', async () => {
    const rows: SparqlBinding[] = [
      { e: { value: 'http://www.wikidata.org/entity/Q5482413' }, end: { value: '+2024-03-26T00:00:00Z' } },
    ];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q5482413']);
    expect(answer.get('Q5482413')?.endedYear).toBe(2024);
  });

  it('reads each time with its precision, one statement a row (#2280)', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    // The Arch of Neutrality: ended 2010, set up again 2010 and placed since 2010 at its new site.
    const rows: SparqlBinding[] = [
      { e: e('Q2564552'), end: lit('2010-01-01T00:00:00Z'), endPrecision: lit('9') },
      { e: e('Q2564552'), inception: lit('1998-01-01T00:00:00Z'), inceptionPrecision: lit('9') },
      { e: e('Q2564552'), inception: lit('2010-01-01T00:00:00Z'), inceptionPrecision: lit('9') },
      { e: e('Q2564552'), placedSince: lit('2010-01-01T00:00:00Z'), placedSincePrecision: lit('9') },
      // The Robert Edward Lee sculpture's designation, twice in the answer, counts once.
      { e: e('Q15272827'), herit: e('Q19558910'), heritSince: lit('1997-05-16T00:00:00Z'), heritSincePrecision: lit('11') },
      { e: e('Q15272827'), herit: e('Q19558910'), heritSince: lit('1997-05-16T00:00:00Z'), heritSincePrecision: lit('11') },
      { e: e('Q15272827'), event: e('Q331483') },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q2564552', 'Q15272827']);
    const y2010 = { year: 2010, month: 1, day: 1, precision: 9 };
    expect(answer.get('Q2564552')).toEqual(standing({
      ended: true, endedYear: 2010, endedAt: y2010,
      inceptions: [{ year: 1998, month: 1, day: 1, precision: 9 }, y2010], placedSince: [y2010],
    }));
    expect(answer.get('Q15272827')).toEqual(standing({
      heritage: true, designatedSince: [{ year: 1997, month: 5, day: 16, precision: 11 }], events: ['Q331483'],
    }));
  });
});

describe('a coordinate stated with two end times (#2893)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  const lit = (value: string) => ({ type: 'literal', value });
  // The Arch of Neutrality's central Ashgabat coordinate, were its statement to end in 2010 and in 2011.
  const row = (until: string): SparqlBinding => ({
    e: e('Q2564552'), coordStatement: lit('http://www.wikidata.org/entity/statement/Q2564552-A'),
    coordLat: lit('37.9369'), coordLon: lit('58.38'), coordGlobe: e('Q2'), coordEnded: lit('true'),
    coordUntil: lit(`${until}-01-01T00:00:00Z`), coordUntilPrecision: lit('9'),
  }) as SparqlBinding;

  it('reads it as ending on neither, whichever row the live service sends first', async () => {
    for (const rows of [[row('2010'), row('2011')], [row('2011'), row('2010')]]) {
      const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q2564552']);
      expect(answer.get('Q2564552')?.coordinates).toMatchObject([{ lat: 37.9369, ended: true, until: null }]);
    }
  });

  it('reads it as ending on neither in the subset too', () => {
    const time = (year: number) => ({ time: `+${year}-00-00T00:00:00Z`, precision: 9, calendarmodel: 'http://www.wikidata.org/entity/Q1985727' });
    const statement = [{
      id: 'Q2564552$A', value: { latitude: 37.9369, longitude: 58.38, globe: 'http://www.wikidata.org/entity/Q2' },
      qualifiers: { P582: [time(2010), time(2011)] },
    }] as unknown as CompactStatement[];
    expect(standingFactsOf({ P625: statement }).coordinates).toMatchObject([{ lat: 37.9369, until: null }]);
  });
});

describe('whether an item names who made it (#2855)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });

  it('reads it from an architect, a creator or a designer on the live service, and from none as not made', async () => {
    // The Jefferson Memorial names John Russell Pope as its architect and its creator, the United States Air Force
    // Memorial James Ingo Freed as its designer; the Coronado National Memorial names nobody.
    const rows: SparqlBinding[] = [
      { e: e('Q326183'), class: e('Q1967454') }, { e: e('Q326183'), maker: e('Q973881') }, { e: e('Q326183'), maker: e('Q973881') },
      { e: e('Q7889224'), maker: e('Q95330') },
      { e: e('Q788488'), class: e('Q1967454') },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q326183', 'Q7889224', 'Q788488']);
    expect([...answer].map(([qid, known]) => [qid, known.made])).toEqual([['Q326183', true], ['Q7889224', true], ['Q788488', false]]);
  });

  it('reads it from the best-rank statements of the subset, and a maker of no value as none', () => {
    const maker = (value: unknown, rank?: string) => [{ id: 'Q1$m', value, ...(rank ? { rank } : {}) }] as CompactStatement[];
    expect(standingFactsOf({ P84: maker('Q973881') }).made).toBe(true);
    expect(standingFactsOf({ P287: maker('Q95330') }).made).toBe(true);
    expect(standingFactsOf({ P170: maker({ somevalue: true }) }).made).toBe(true);
    expect(standingFactsOf({ P170: maker({ novalue: true }) }).made).toBe(false);
    expect(standingFactsOf({ P170: maker('Q973881', 'deprecated') }).made).toBe(false);
    expect(standingFactsOf({}).made).toBe(false);
  });
});

describe('the dated statements of a lifetime on the live service (#1719, #2564)', () => {
  it('reads each with its statement id, circa, and a BC year back in the item\'s own numbering', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const lit = (value: string) => ({ type: 'literal', value });
    const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
    // Tell es-Sultan states its inception to the century, -9600, which the
    // service leaves as it is; the Lion Capital of Ashoka's -0250 to the year,
    // which the service writes as -0249; Nelson's Pillar's end to the day,
    // under two properties; Cardiff Castle's inception to the 1080s, from 1081 (#2724).
    const rows: SparqlBinding[] = [
      { e: e('Q2402267'), datedProperty: lit('P571'), datedStatement: node('Q2402267-AAAA-1'), dated: lit('-9600-01-01T00:00:00Z'), datedPrecision: lit('7') },
      { e: e('Q3595955'), datedProperty: lit('P571'), datedStatement: node('Q3595955-BBBB-2'), dated: lit('-0249-01-01T00:00:00Z'), datedPrecision: lit('9'), datedCirca: e('Q5727902') },
      { e: e('Q2350741'), datedProperty: lit('P576'), datedStatement: node('Q2350741-CCCC-3'), dated: lit('1966-03-08T00:00:00Z'), datedPrecision: lit('11') },
      { e: e('Q2350741'), datedProperty: lit('P3999'), datedStatement: node('Q2350741-DDDD-4'), dated: lit('1966-03-08T00:00:00Z'), datedPrecision: lit('11') },
      { e: e('Q2350741'), datedProperty: lit('P3999'), datedStatement: node('Q2350741-DDDD-4'), dated: lit('1966-03-08T00:00:00Z'), datedPrecision: lit('11') },
      { e: e('Q1035742'), datedProperty: lit('P571'), datedStatement: node('Q1035742-EEEE-5'), dated: lit('1080-01-01T00:00:00Z'), datedPrecision: lit('8'), datedEarliest: lit('1081-01-01T00:00:00Z'), datedEarliestPrecision: lit('9') },
      // A coarser bound of the same statement, a row of its own, never wins over the year (`earlierBound`).
      { e: e('Q1035742'), datedProperty: lit('P571'), datedStatement: node('Q1035742-EEEE-5'), dated: lit('1080-01-01T00:00:00Z'), datedPrecision: lit('8'), datedEarliest: lit('1080-01-01T00:00:00Z'), datedEarliestPrecision: lit('8') },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q2402267', 'Q3595955', 'Q2350741', 'Q1035742']);
    expect(answer.get('Q2402267')?.dated).toEqual([
      { property: 'P571', time: { year: -9600, month: 1, day: 1, precision: 7 }, julian: false, circa: false, earliest: null, statement: 'Q2402267$AAAA-1' },
    ]);
    expect(answer.get('Q3595955')?.dated).toEqual([
      { property: 'P571', time: { year: -250, month: 1, day: 1, precision: 9 }, julian: false, circa: true, earliest: null, statement: 'Q3595955$BBBB-2' },
    ]);
    expect(answer.get('Q1035742')?.dated[0]?.earliest).toEqual({ year: 1081, month: 1, day: 1, precision: 9 });
    expect(answer.get('Q2350741')?.dated.map((d) => d.property)).toEqual(['P576', 'P3999']);
  });
});

describe('the dated events of a destruction or a rebuilding on the live service (#2578)', () => {
  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  const lit = (value: string) => ({ type: 'literal', value });
  const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
  const dated = (qid: string, event: string, statement: string, qualifier: string, at: string, precision: string) => ({
    e: e(qid), datedEvent: e(event), eventStatement: node(statement), eventQualifier: lit(qualifier), eventAt: lit(at), eventAtPrecision: lit(precision),
  });

  it('keeps each date of an event that says the place was destroyed or stands again, once, and no other event', async () => {
    const rows = [
      // The Kintai Bridge: its construction, its demolition, and two reconstructions.
      dated('Q1196460', 'Q3875186', 'Q1196460-6736075e', 'P585', '1673-01-01T00:00:00Z', '9'),
      dated('Q1196460', 'Q331483', 'Q1196460-1063075a', 'P585', '1950-09-14T00:00:00Z', '11'),
      dated('Q1196460', 'Q331483', 'Q1196460-1063075a', 'P585', '1950-09-14T00:00:00Z', '11'),
      dated('Q1196460', 'Q2478058', 'Q1196460-c619a92e', 'P585', '1953-01-01T00:00:00Z', '9'),
      { ...dated('Q1196460', 'Q2478058', 'Q1196460-dc7b359e', 'P585', '1674-11-30T00:00:00Z', '11'), eventCirca: e('Q5727902') },
      // St. Anne's Church in Warsaw states one rebuilding at three points in time.
      dated('Q1798910', 'Q52385658', 'Q1798910-AAAA', 'P585', '1533-01-01T00:00:00Z', '9'),
      dated('Q1798910', 'Q52385658', 'Q1798910-AAAA', 'P585', '1667-01-01T00:00:00Z', '9'),
      dated('Q1798910', 'Q52385658', 'Q1798910-AAAA', 'P585', '1962-01-01T00:00:00Z', '9'),
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q1196460', 'Q1798910']);
    expect(answer.get('Q1196460')?.datedEvents).toEqual([
      { event: 'Q331483', qualifier: 'P585', time: { year: 1950, month: 9, day: 14, precision: 11 }, julian: false, circa: false, statement: 'Q1196460$1063075a' },
      { event: 'Q2478058', qualifier: 'P585', time: { year: 1953, month: 1, day: 1, precision: 9 }, julian: false, circa: false, statement: 'Q1196460$c619a92e' },
      { event: 'Q2478058', qualifier: 'P585', time: { year: 1674, month: 11, day: 30, precision: 11 }, julian: false, circa: true, statement: 'Q1196460$dc7b359e' },
    ]);
    expect(answer.get('Q1798910')?.datedEvents.map((event) => event.time.year)).toEqual([1533, 1667, 1962]);
  });

  it('keeps two dates of one event that differ only in how precisely they are stated, as the subset does', async () => {
    // Not an item: one destruction stated at two points in time, 1950 and 1 January 1950, which the service binds as one timestamp.
    const rows = [
      dated('Q9719301', 'Q17781833', 'Q9719301-AAAA', 'P585', '1950-01-01T00:00:00Z', '9'),
      dated('Q9719301', 'Q17781833', 'Q9719301-AAAA', 'P585', '1950-01-01T00:00:00Z', '11'),
      dated('Q9719301', 'Q17781833', 'Q9719301-AAAA', 'P585', '1950-01-01T00:00:00Z', '11'),
    ] as SparqlBinding[];
    const forwards = await fetchStandingFacts(() => Promise.resolve(rows), ['Q9719301']);
    const backwards = await fetchStandingFacts(() => Promise.resolve([...rows].reverse()), ['Q9719301']);
    expect(forwards.get('Q9719301')?.datedEvents.map((event) => event.time.precision)).toEqual([9, 11]);
    expect(backwards.get('Q9719301')?.datedEvents.map((event) => event.time.precision).sort()).toEqual([11, 9]);
  });

  it('leaves out an event that names a part, as the subset does: Hirano Shrine\'s worship hall', async () => {
    const rows = [
      { ...dated('Q738971', 'Q17781833', 'Q738971-fd225362', 'P585', '2018-09-04T00:00:00Z', '11'), eventPart: e('Q3125745') },
      { ...dated('Q738971', 'Q1370468', 'Q738971-73ed2d85', 'P582', '2021-09-01T00:00:00Z', '10'), eventPart: e('Q3125745') },
    ] as SparqlBinding[];
    const answer = await fetchStandingFacts(() => Promise.resolve(rows), ['Q738971']);
    expect(answer.get('Q738971')).toEqual(standing({}));
  });
});

describe('workEnd: a work a dated or undated event says was destroyed', () => {
  it('reads a building implosion as a destruction, as a demolition is, and any other end as a removal', () => {
    const blownUp = { ended: true, endedYear: 1931, endedAt: { year: 1931, month: 12, day: 5, precision: 11 } };
    expect(workEnd(facts({ ...blownUp, events: ['Q1650581'] }))).toEqual({ ending: 'destroyed', asked: false });
    expect(workEnd(facts({ ...blownUp, events: ['Q678146'] }))).toEqual({ ending: 'removed', asked: false });
  });

  it('ends a lost work, and a destroyed one whose remains are not what a traveller sees', () => {
    expect(workEnd(facts({ lostClass: true }))).toEqual({ ending: null, asked: false });
    expect(workEnd(facts({ destroyedClass: true }))).toEqual({ ending: 'destroyed', asked: false });
    expect(workEnd(facts({ destroyedClass: true, heritage: true }))).toBeNull();
  });
});

describe('refuseNeverBuilt', () => {
  it('moves a place never built from the run\'s items to its refusals, and leaves a gone one to its periods', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const rows = [{ e: e('Q1'), use: e(PROPOSED) }, { e: e('Q381648'), use: e(DEMOLISHED) }] as SparqlBinding[];
    const items = [
      { qid: 'Q1', label: 'A proposed tower', type: 'tower' },
      { qid: 'Q381648', label: 'St. Francis Dam', type: 'dam' },
      { qid: 'Q204871', label: 'Charles Bridge', type: 'bridge' },
    ];
    const filtered = [{ externalId: 'Q3907993', name: 'Polcevera Viaduct', why: why('no-class') }];
    const refused = await refuseNeverBuilt(items, filtered, () => Promise.resolve(rows),
      { id: (i) => i.qid, name: (i) => i.label, type: (i) => i.type }, '[Bridges]');
    expect(refused).toBe(1);
    expect(items.map((i) => i.qid)).toEqual(['Q381648', 'Q204871']);
    expect(filtered).toContainEqual({
      externalId: 'Q1', name: 'A proposed tower', why: { code: 'not-built', evidence: { state: 'proposed building or structure' } }, type: 'tower',
    });
  });
});

describe('the dated classes and uses of an item, whatever their rank (#3133)', () => {
  const JULIAN = 'http://www.wikidata.org/entity/Q1985786';
  const year = (y: number, calendarmodel?: string) => ({ time: `+${y}-00-00T00:00:00Z`, precision: 9, ...(calendarmodel ? { calendarmodel } : {}) });
  const read = (claims: Record<string, unknown[]>) => standingFactsOf(claims as Record<string, CompactStatement[]>).datedUses;
  /** Each use as its property, class, statement, start year, whether it ended and its end year. */
  const brief = (uses: readonly StandingFacts['datedUses'][number][]) =>
    uses.map((one) => [one.property, one.cls, one.statement, one.from?.time.year ?? null, one.ended, one.until?.time.year ?? null]);

  // Hagia Sophia's dated classes and use, cut to what the rule reads: a mosque from 1453 until 1931, the museum
  // from 1935 until 2020 at normal rank by P31 and by P366, and the preferred mosque since 10 July 2020.
  const HAGIA_SOPHIA = {
    P31: [
      { id: 'Q12506$a', value: 'Q32815', qualifiers: { P580: [year(1453, JULIAN)], P582: [year(1931)] } },
      { id: 'Q12506$b', value: 'Q33506', qualifiers: { P580: [year(1935)], P582: [year(2020)] } },
      { id: 'Q12506$c', value: 'Q32815', rank: 'preferred', qualifiers: { P580: [{ time: '+2020-07-10T00:00:00Z', precision: 11 }] } },
      // Undated, deprecated, and dated by no value: none is a dated use.
      { id: 'Q12506$d', value: 'Q16970' },
      { id: 'Q12506$e', value: 'Q33506', rank: 'deprecated', qualifiers: { P580: [year(1934)] } },
      { id: 'Q12506$f', value: 'Q33506', qualifiers: { P580: [{ novalue: true }] } },
    ],
    P366: [{ id: 'Q12506$g', value: 'Q33506', qualifiers: { P580: [year(1935)], P582: [year(2020)] } }],
  };

  it('reads every dated class and use statement not deprecated from the subset, at normal rank too', () => {
    expect(brief(read(HAGIA_SOPHIA))).toEqual([
      ['P31', 'Q32815', 'Q12506$a', 1453, true, 1931],
      ['P31', 'Q33506', 'Q12506$b', 1935, true, 2020],
      ['P31', 'Q32815', 'Q12506$c', 2020, false, null],
      ['P366', 'Q33506', 'Q12506$g', 1935, true, 2020],
    ]);
    expect(read(HAGIA_SOPHIA)[0].from?.julian).toBe(true);
    expect(read(HAGIA_SOPHIA)[2].from?.time).toEqual({ year: 2020, month: 7, day: 10, precision: 11 });
  });

  it('reads an end of a value not known as ended on no day, two ends as neither, and an end of no value as none', () => {
    const one = (qualifiers: Record<string, unknown[]>) => read({ P31: [{ id: 'Q1$a', value: 'Q33506', qualifiers }] });
    expect(brief(one({ P580: [year(1950)], P582: [{ somevalue: true }] }))).toEqual([['P31', 'Q33506', 'Q1$a', 1950, true, null]]);
    expect(brief(one({ P580: [year(1950)], P582: [year(1960), year(1961)] }))).toEqual([['P31', 'Q33506', 'Q1$a', 1950, true, null]]);
    expect(brief(one({ P580: [year(1950)], P582: [{ novalue: true }] }))).toEqual([['P31', 'Q33506', 'Q1$a', 1950, false, null]]);
    // A class of no item is no use.
    expect(read({ P31: [{ id: 'Q1$b', value: { somevalue: true }, qualifiers: { P580: [year(1950)] } }] })).toEqual([]);
  });

  const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
  const lit = (value: string) => ({ type: 'literal', value });
  const node = (id: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/statement/${id}` });
  const row = (property: string, statement: string, cls: string, from: number | null, until: number | null | 'unknown') => ({
    e: e('Q12506'), useProperty: lit(property), useStatement: node(statement), usedAs: e(cls),
    ...(from !== null ? { useFrom: lit(`${from}-01-01T00:00:00Z`), useFromPrecision: lit('9') } : {}),
    ...(until !== null ? { useEnded: lit(until === 'unknown' ? 't1' : `${until}-01-01T00:00:00Z`) } : {}),
    ...(until !== null && until !== 'unknown' ? { useUntil: lit(`${until}-01-01T00:00:00Z`), useUntilPrecision: lit('9') } : {}),
  }) as SparqlBinding;

  it('reads them on the live service as the subset does', async () => {
    const rows = [
      row('P31', 'Q12506-a', 'Q32815', 1453, 1931), row('P31', 'Q12506-b', 'Q33506', 1935, 2020),
      row('P31', 'Q12506-c', 'Q32815', 2020, null), row('P366', 'Q12506-g', 'Q33506', 1935, 2020),
      // The same statement bound twice counts once.
      row('P31', 'Q12506-a', 'Q32815', 1453, 1931),
    ];
    const live = (await fetchStandingFacts(() => Promise.resolve(rows), ['Q12506'])).get('Q12506')!.datedUses;
    expect(brief(live)).toEqual(brief(read(HAGIA_SOPHIA)));
    expect(live.every((one) => [one.from, one.until].every((time) => time === null || time.julian === false))).toBe(true);
  });

  it('reads an end of a value not known, and a statement bound with two ends, as the subset does, whichever row comes first', async () => {
    const unknown = (await fetchStandingFacts(() => Promise.resolve([row('P31', 'Q1-a', 'Q33506', 1950, 'unknown')]), ['Q12506'])).get('Q12506');
    expect(brief(unknown!.datedUses)).toEqual([['P31', 'Q33506', 'Q1$a', 1950, true, null]]);
    const twice = [row('P31', 'Q1-a', 'Q33506', 1950, 1960), row('P31', 'Q1-a', 'Q33506', 1950, 1961)];
    for (const rows of [twice, [...twice].reverse()]) {
      const answer = (await fetchStandingFacts(() => Promise.resolve(rows), ['Q12506'])).get('Q12506');
      expect(brief(answer!.datedUses)).toEqual([['P31', 'Q33506', 'Q1$a', 1950, true, null]]);
    }
  });

  it('reads no use from a row of another property or of a class that is no item', async () => {
    const rows = [
      row('P279', 'Q1-a', 'Q33506', 1950, null),
      { ...row('P31', 'Q1-b', 'Q33506', 1950, null), usedAs: lit('a museum') } as SparqlBinding,
    ];
    expect((await fetchStandingFacts(() => Promise.resolve(rows), ['Q12506'])).get('Q12506')?.datedUses).toEqual([]);
  });
});

describe('the live question of an item\'s dated classes and uses (#3133)', () => {
  it('asks each use property by fixed predicates at every rank but deprecated, never the best rank alone', async () => {
    const queries: string[] = [];
    await fetchStandingFacts((query) => { queries.push(query.replace(/\s+/g, ' ')); return Promise.resolve([]); }, ['Q12506']);
    for (const property of ['P31', 'P366']) {
      expect(queries[0]).toContain(`UNION { VALUES ?e { wd:Q12506 } ?e p:${property} ?useStatement . ?useStatement wikibase:rank ?useRank ; ps:${property} ?usedAs .`);
    }
    expect(queries[0]).toContain('FILTER(?useRank != wikibase:DeprecatedRank');
    expect(queries[0]).not.toMatch(/\?useStatement a wikibase:BestRank/);
  });
});

describe('the live question of whether places still stand (#3099)', () => {
  it('names the items in every branch, since the service reads a branch that names none for the whole of Wikidata', async () => {
    const queries: string[] = [];
    await fetchStandingFacts((query) => { queries.push(query.replace(/\s+/g, ' ')); return Promise.resolve([]); }, ['Q12506', 'Q1431229']);
    const branches = queries[0].slice(queries[0].indexOf('WHERE {') + 'WHERE {'.length).split(' UNION ');
    expect(branches.length).toBeGreaterThan(10);
    for (const branch of branches) expect(branch.trim()).toMatch(/^\{ VALUES \?e \{ wd:Q12506 wd:Q1431229 \} /);
  });
});

describe('the classes of an item that hold today (#3255)', () => {
  // The Lala Mustafa Pasha Mosque (Q2047700), cut to its classes: a cathedral from 1328 until 1571, a mosque since 1571.
  const LALA_MUSTAFA = {
    P31: [
      { id: 'Q2047700$a', value: 'Q2977', qualifiers: { P580: [{ time: '+1328-00-00T00:00:00Z', precision: 9 }], P582: [{ time: '+1571-00-00T00:00:00Z', precision: 9 }] } },
      { id: 'Q2047700$b', value: 'Q32815', qualifiers: { P580: [{ time: '+1571-00-00T00:00:00Z', precision: 9 }] } },
    ],
  };

  it('leaves out of the subset\'s answer a best-rank class whose statement carries an end time', () => {
    const read = standingFactsOf(LALA_MUSTAFA as unknown as Record<string, CompactStatement[]>);
    expect(read.classes).toEqual(['Q2977', 'Q32815']);
    expect(read.standingClasses).toEqual(['Q32815']);
  });

  it('reads them on the live service as the subset does, by the best rank with no end time', async () => {
    const e = (qid: string) => ({ type: 'uri', value: `http://www.wikidata.org/entity/${qid}` });
    const rows = [
      { e: e('Q2047700'), class: e('Q2977') }, { e: e('Q2047700'), class: e('Q32815') }, { e: e('Q2047700'), standingClass: e('Q32815') },
    ] as SparqlBinding[];
    const queries: string[] = [];
    const answer = (await fetchStandingFacts((query) => { queries.push(query.replace(/\s+/g, ' ')); return Promise.resolve(rows); }, ['Q2047700'])).get('Q2047700');
    expect([answer?.classes, answer?.standingClasses]).toEqual([['Q2977', 'Q32815'], ['Q32815']]);
    expect(queries[0]).toContain('?e p:P31 ?st31 . ?st31 a wikibase:BestRank ; ps:P31 ?standingClass . FILTER NOT EXISTS { ?st31 pq:P582 ?ended }');
  });
});
