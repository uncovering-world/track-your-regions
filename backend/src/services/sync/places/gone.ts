/**
 * How each kind reads that a place ended, from the item's own statements,
 * never from an event its article tells of (#2259, #2280, #2649). A place
 * that ended is not refused: its last standing period ends, and it is gone
 * (`places/lifetime.ts`). No rule of any kind refuses a place only because it
 * is gone; only a place never built is refused (`refuseNeverBuilt`).
 *
 * No single statement says *gone*, and what an end of existence (`P576`) or
 * an official closure (`P3999`) ends depends on what the place is, measured on
 * the admitted memberships of 2026-11-29 (#2649, the calibration in its pull
 * request):
 *
 * - **A structure** — a tower, a bridge, a dam, a square — houses nothing, so
 *   an end is the structure's (`structureEnd`): Watkin's Tower in 1907, the
 *   Kakhovka Dam on 6 June 2023, the Francis Scott Key Bridge on 26 March
 *   2024. Sixteen of the nineteen read were right; the Goethe Tower, the
 *   Dharahara and Longteng Bridge are ruins or rebuilt, and a curator answers
 *   them on the card.
 * - **A building** — a place of worship — is where an end is as often the
 *   parish's or the order's as the building's: Bath Abbey's monastery was
 *   dissolved and the church stands (`buildingEnd`). Fifty-two of the
 *   sixty-seven read stand. So an end ends the building only where the item
 *   agrees it went: a state of use that closed it, or a state of conservation
 *   of *demolished or destroyed*. An end with nothing that says either way is
 *   asked of a curator on a place readers see (St. Nicholas Church in
 *   Hamburg, ended in 1943, the year it was bombed, while its tower and ruin
 *   stand as a memorial), never decided. A destroyed class says it went: the
 *   Babri Masjid, a *destroyed mosque*, ends on 6 December 1992.
 * - **A work** — a statue, a column, a temporary installation — houses
 *   nothing, so its end of existence is its removal unless the item says it
 *   stands again (`workEnd`, #2280).
 * - **An archaeological site** is often abandoned and visited as a ruin, so
 *   only a destroyed class or a demolished state ends it (`siteEnd`), and not
 *   on an item that names itself an archaeological site: its destroyed class
 *   ends the building, and the remains Archaeology offers stand (#3093).
 * - **A museum's venue** is a building, read as one (`venueEnd`), save that a
 *   museum's own item ends the museum and not the building: the Rodin Gallery
 *   closed on 31 August 2016 and its building stands. A venue whose item is
 *   of another kind ends as a building: the World Trade Center ends
 *   destroyed on the day its item gives the demolition's end (31 May 2002,
 *   when the clearing of the site ended), while Bamberg Cathedral's 1081, the
 *   fire of the church before it, ends nothing that a designation that holds
 *   still lists.
 *
 * Every kind reads a state of use of *demolished or destroyed*, a work out of
 * service in ruins (the Teton Dam, which failed), and a destroyed class
 * (`Q19860854`) as gone, unless a heritage designation that holds or a state
 * of conservation says what is there to see (Fountains Abbey). An end that a
 * start follows is not the end of the place (`places/lifetime.ts`): it stands
 * again.
 *
 * **A ruin is a state, not an end** (#2683). A class under *ruins*
 * (`Q109607`), or a state of use or conservation of *ruinous* or *ruins*,
 * never ends a place on its own, and a class under *ruins* is no destroyed
 * class though Wikidata files it under one: the Church of Hvalsey, a *church
 * ruin*, and Lembecksburg, a *deserted castle site*, are walked through today,
 * and Bury St Edmunds Abbey's dissolution of 1539 ends the monastery's use,
 * not its ruin. What destroyed a place still ends it with its remains in sight: a
 * destroyed class that is no ruin, a destruction event, a demolished state.
 *
 * **Remains told change what an end is** (#3135, ADR-0267 decision 4,
 * `endBesideRemains`). Remains are told by a class under *ruins*, a ruinous
 * state, or a ruins tag on the OpenStreetMap object that carries the item,
 * unless the item says the place was built again (`remainsTold`). Beside them,
 * an end a kind's rule reads from a statement that says nothing either way is
 * no end of the place: St. Nicholas Church in Hamburg, ended in 1943 and
 * tagged `ruins=yes`, stands, in ruins since 1943 (`places/ruins.ts`). Where
 * the item positively says the place was destroyed, the remains do not decide
 * alone, since about half the places so read on 2026-12-17 have nothing to
 * see (the Colossus of Rhodes): the end is asked, never written, and the
 * question offers the ruin. With no remains told, every rule reads as above.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { comparePlaceDates, latestDayOnEarth, type PlaceDate, type PlaceEnding } from '@tyr/shared/lifetime';
import type { FilteredEntity } from '../syncContract.js';
import { chunk, standing, values, type SparqlFn } from '../wikidataQueries.js';
import { extractQid, isQid, statementIdOf, type SparqlBinding } from '../wikidataUtils.js';
import { readsSubset } from '../subset/reader.js';
import {
  APPLIES_TO_PART, CANCELLED_EVENTS, CIRCA, CLASS_TIME_QUALIFIERS, DESTROYED_EVENTS, END_DATED_BY_QUALIFIER, EVENT_DATE_QUALIFIERS, EVENT_ENDINGS, eventWordOf,
  LIFETIME_PROPERTIES, MAKER_PROPERTIES, USE_PROPERTIES, earlierBound, subsetStandingFacts,
  type ClassTime, type ClassTimeQualifier, type DatedEvent, type DatedStatement, type DatedUse, type EventDateQualifier, type LifetimeProperty,
  type QualifierTime, type StandingFacts, type StatedCoordinate, type StatedTime, type UseProperty,
} from '../subset/standing.js';
import { dateOfStatement } from '../statedDate.js';
import { liveTimeOf } from '../wikidataYears.js';

export type { StandingFacts };

/** What a kind's rule reads beside the item's statements: whether a class it carries says the place went. */
export interface EndFacts extends StandingFacts {
  /** A class under *destroyed building or structure* (`Q19860854`) and not under *ruins* (`Q109607`): on a ruin, one below the bare root. */
  destroyedClass: boolean;
  /** A class under *ruins* (`Q109607`): the Church of Hvalsey's *church ruin*. */
  ruinClass: boolean;
  /** A class under *lost artwork* (`Q4140840`), on a work whose remains are not on show. */
  lostClass: boolean;
  /**
   * The item names itself an *archaeological site* (`Q839954`) among its own
   * classes: what Archaeology offers of it is its remains (#3093).
   */
  archaeologicalSite?: boolean;
  /**
   * The item is itself the house a kind's membership is of, a museum's own
   * item (`LifetimeReading.membership`): its end statement closes the
   * membership, not the building.
   */
  house?: boolean;
  /**
   * An OpenStreetMap object that carries the item is tagged a ruin
   * (`osm/ruinsTagged.ts`, #3135); absent or null where no layer was read.
   */
  ruinTagged?: boolean | null;
}

/** How a kind reads that a place ended: told how where the item says, or asked of a curator. */
export interface EndReading {
  ending: PlaceEnding | null;
  /** The rule cannot settle whether the place went: the end is asked, never written. */
  asked: boolean;
}

/** A kind's reading of whether a place ended; null for a place it reads as standing. */
export type EndRule = (facts: EndFacts) => EndReading | null;

/** The state of use and of conservation that say nothing is left. */
const DEMOLISHED_STATE = 'Q56556915';
const DEMOLISHED: Readonly<Record<string, string>> = { [DEMOLISHED_STATE]: 'demolished or destroyed' };

/** A state of use that says the place was never built. */
const NEVER_BUILT: Readonly<Record<string, string>> = {
  Q811683: 'proposed building or structure',
  Q30108381: 'cancelled',
  Q21514702: 'abandoned project',
};

/** A state of use that agrees with an end of existence: closed, for good or since. */
const CLOSED: Readonly<Record<string, string>> = {
  Q55653430: 'temporarily closed',
  Q104664889: 'permanently closed',
  Q56651571: 'out of service',
  Q11639308: 'decommissioned',
  Q63065035: 'abandoned',
};

/** A work no longer in service, as a dam or a bridge is out of service. */
const OUT_OF_SERVICE: ReadonlySet<string> = new Set(['Q56651571', 'Q11639308']);

/** A state of conservation that says what stands to be seen. */
const STANDS: Readonly<Record<string, string>> = {
  Q56557591: 'preserved',
  Q60539160: 'partially destroyed',
};

const RUINOUS = 'Q56557159';

/** A state of use or of conservation that says the place is a ruin: a state, never an end. */
const RUIN_STATES: Readonly<Record<string, string>> = {
  [RUINOUS]: 'ruinous',
  Q109607: 'ruins',
};

const named = (ids: readonly string[], words: Readonly<Record<string, string>>) => ids.filter((id) => words[id]).map((id) => words[id]);

/** The statements that say a place was begun or opened: a start after a cancellation says it was built after all. */
const BUILT_STARTS: ReadonlySet<string> = new Set(['P571', 'P1619', 'P580']);

/**
 * The word of the cancellation that says the place's own project was given up
 * before it was built (#3173), or null. A dated whole-place event of
 * `CANCELLED_EVENTS` says so (India Tower, cancelled in 2011), unless the item
 * says the place was built all the same: an opening (`P1619`) at any date up
 * to today, since a place that opened stood whatever was cancelled later, or
 * a start (`P571`, `P1619`, `P580`) wholly after every such cancellation, the
 * project taken up again and built (S-PARK Kaposvár, an abandoned project from
 * 2010 to 2016, begun in 2021). An inception before the cancellation is the
 * project's own start, as the Academy of Sciences headquarters in Moscow
 * states 1939, the year of its groundbreaking, before its cancellation of 1941.
 * A place the item says stands (`holds`: a designation that still holds, a
 * state of conservation) keeps it: what was cancelled was a later project of a
 * building that is there, a church of 1150 whose 2011 extension was given up.
 */
function cancelledProject(facts: StandingFacts, now: Date): string | null {
  const cancelled = facts.datedEvents.filter((event) => CANCELLED_EVENTS[event.event]);
  if (!cancelled.length || holds(facts)) return null;
  const latestYear = latestDayOnEarth(now).year;
  const cancelledAt = cancelled.map((event) => dateOfStatement(event, latestYear)).filter((date): date is PlaceDate => date !== null);
  const builtAfter = facts.dated.some((statement) => {
    if (!BUILT_STARTS.has(statement.property)) return false;
    const start = dateOfStatement(statement, latestYear);
    return start !== null && (statement.property === 'P1619' || cancelledAt.every((at) => comparePlaceDates(start, at) > 0));
  });
  return builtAfter ? null : CANCELLED_EVENTS[cancelled[0].event];
}

/**
 * Why the place was never built, or null: the one reading a kind refuses for
 * (`refuseNeverBuilt`). Its state of use says so, or a significant event says
 * its project was cancelled and nothing says it was built after
 * (`cancelledProject`).
 */
export function neverBuiltReason(facts: StandingFacts, now: Date = new Date()): AdmissionWhy | null {
  const unbuilt = named(facts.use, NEVER_BUILT)[0] ?? cancelledProject(facts, now);
  return unbuilt ? why('not-built', { state: unbuilt }) : null;
}

/** A designation that still holds, or a state of conservation, says what is there to see. */
const holds = (facts: StandingFacts): boolean => facts.heritage || named(facts.conservation, STANDS).length > 0;

/** The place is a ruin, by a class under *ruins* or by its state of use or conservation (#2683). */
const isRuin = (facts: EndFacts): boolean =>
  facts.ruinClass || named(facts.use, RUIN_STATES).length > 0 || named(facts.conservation, RUIN_STATES).length > 0;

/** An end stated as one: an end of existence (`P576`) or an official closure (`P3999`). */
const endStated = (facts: StandingFacts): boolean => facts.ended || facts.dated.some((statement) => statement.property === 'P3999');

/** An end statement beside a state of conservation of *demolished or destroyed*: a destruction, a ruin's or not. */
const endedDemolished = (facts: StandingFacts): boolean => endStated(facts) && facts.conservation.includes(DEMOLISHED_STATE);

/** *Destroyed* where an event says so, or a destroyed class; no word otherwise. */
const destroyedWord = (facts: EndFacts): PlaceEnding | null =>
  (facts.destroyedClass || facts.events.some((event) => DESTROYED_EVENTS[event]) ? 'destroyed' : null);

const ended = (ending: PlaceEnding | null): EndReading => ({ ending, asked: false });

/**
 * What every kind reads as gone whatever else the item says: a state of use
 * of *demolished or destroyed* (the St. Francis Dam), and a work out of
 * service in ruins, which is how an item says the work failed and not a ruin
 * kept to be seen (the Teton Dam, whose item names no failure of its own).
 */
function plainlyGone(facts: EndFacts): EndReading | null {
  if (named(facts.use, DEMOLISHED).length) return ended(destroyedWord(facts));
  if (facts.use.some((id) => OUT_OF_SERVICE.has(id)) && facts.conservation.includes(RUINOUS)) return ended(destroyedWord(facts));
  return null;
}

/**
 * A structure's end (Towers, Bridges & engineering marvels, Squares &
 * streets): a destruction event or a destroyed class ends it, and so does an
 * end statement unless the structure is a ruin; what is there to see, said
 * by a designation or a state of conservation, keeps it standing (the Goethe
 * Tower's ruin is a curator's to answer).
 */
export function structureEnd(facts: EndFacts): EndReading | null {
  const plain = plainlyGone(facts);
  if (plain) return plain;
  if (holds(facts)) return null;
  if (facts.destroyedClass || facts.events.some((event) => DESTROYED_EVENTS[event]) || endedDemolished(facts)) {
    return ended(destroyedWord(facts));
  }
  if (isRuin(facts)) return null;
  return endStated(facts) ? ended(destroyedWord(facts)) : null;
}

/**
 * A building's end (Places of worship): a destroyed class ends it, and so
 * does an end statement where its state of conservation says *demolished or
 * destroyed* (Old St. Peter's Basilica, 1505; the Dura-Europos synagogue, a
 * synagogue ruin, 256) or, unless the building is a ruin, where its state of
 * use closed it; an end statement with nothing either way is asked, unless
 * the item tells remains, which make it no end (`endBesideRemains`: St.
 * Nicholas Church, Hamburg, tagged a ruin on the map, in ruins since 1943). A designation that holds, or a state of
 * conservation that says what stands, keeps it standing: the end is then a
 * use's, as a ruin's is (Bury St Edmunds Abbey, dissolved in 1539).
 */
export function buildingEnd(facts: EndFacts): EndReading | null {
  const plain = plainlyGone(facts);
  if (plain) return plain;
  if (holds(facts)) return null;
  if (facts.destroyedClass) return ended('destroyed');
  if (endedDemolished(facts)) return ended(destroyedWord(facts));
  if (isRuin(facts) || !endStated(facts)) return null;
  if (named(facts.use, CLOSED).length > 0) return ended(destroyedWord(facts));
  return { ending: null, asked: true };
}

/**
 * A museum venue's end (Art Museums): a building's (`buildingEnd`), save that
 * the end statement of a museum's own item is the museum's closing, read as
 * its membership's (`places/lifetime.ts`), and never the building's: the
 * Rodin Gallery's 2016 closes the museum, and the building stands. What says
 * the building went still ends it, and a venue of another kind, a cathedral
 * or a palace, ends as any building: the Berlin Palace, a destroyed building,
 * in 1950.
 */
export function venueEnd(facts: EndFacts): EndReading | null {
  if (!facts.house) return buildingEnd(facts);
  return buildingEnd({ ...facts, ended: false, dated: facts.dated.filter((statement) => statement.property !== 'P3999') });
}

/**
 * An archaeological site's end: only a destroyed class or a demolished state,
 * since a site is often visited as the ruin its end left. A destroyed class on
 * an item that names itself an archaeological site is the end of the building
 * whose remains the site is, and the site stands (#3093, the maintainer's
 * ruling of 2026-12-17 on the Roman Forum): the Temple of Antoninus and
 * Faustina, Basilica Aemilia and Basilica Julia, each a *destroyed building*
 * and an *archaeological site*, stand as their ruins. Read from the item's
 * classes alone, so the Temple of Divus Augustus, of which nothing is in
 * sight, reads so too, and a curator answers it. From when the remains stand
 * is the site's start as the item states it: whether a ruin is offered from
 * its building's end is open (#3093).
 */
export function siteEnd(facts: EndFacts): EndReading | null {
  const plain = plainlyGone(facts);
  if (plain) return plain;
  if (holds(facts)) return null;
  return facts.destroyedClass && !facts.archaeologicalSite ? ended('destroyed') : null;
}

/**
 * Whether `a` is earlier than `b`, as precisely as the coarser of the two is
 * stated: Running Fence's 1976-09-10 is earlier than its 1976-09-24, and the
 * Arch of Neutrality's 2010 is not earlier than its 2010. A time coarser than
 * a year compares its year.
 */
function isEarlier(a: StatedTime, b: StatedTime): boolean {
  const precision = Math.min(a.precision, b.precision);
  if (a.year !== b.year || precision < 10) return a.year < b.year;
  if (a.month !== b.month || precision < 11) return a.month < b.month;
  return a.day < b.day;
}

/**
 * Whether the item says the work stands after its end: an inception after the
 * end (set up again: the Swedish lion in Narva, ended 1944 and set up in 2000;
 * the Catherine II Monument in Krasnodar, ended 1920 and restored in 2006), one
 * in the same period beside an earlier one (the Arch of Neutrality, 1998 and
 * 2010, ended 2010), a coordinate
 * placed there since the end (moved: the Arch of Neutrality, 2010), or a
 * heritage designation that holds and is not known to be older than the end —
 * a register that listed the work after it ended, or states no start, lists
 * what stands there now (both Moscow Triumphal Gates, ended 1936 and rebuilt).
 * A designation older than the end says only what stood then: the Empress
 * Joséphine was inscribed in 1992 and pulled down in 2020. With no time on the
 * end, only a designation can say so.
 */
function standsAfter(facts: StandingFacts): boolean {
  const end = facts.endedAt;
  const since = (time: StatedTime) => end !== null && !isEarlier(time, end);
  // An inception after the end is a rebuild. One in the same period as the end
  // is a rebuild only beside an earlier inception: alone, it is the work's own
  // first, set up and taken down within that period.
  const rebuilt = (time: StatedTime) => end !== null && since(time)
    && (isEarlier(end, time) || facts.inceptions.some((other) => isEarlier(other, time)));
  return facts.inceptions.some(rebuilt) || facts.placedSince.some(since)
    || facts.designatedSince.some((time) => time === null || end === null || since(time));
}

/**
 * #2280: how a work stopped being where its point is, from its own
 * statements, or null. A work houses nothing, so an end of existence is its
 * removal unless the item says it stands again (`standsAfter`): *destroyed*
 * where an event (`P793`) or the state of conservation says so (Nelson's
 * Pillar, the Arch of Reunification), *removed* otherwise, a temporary work
 * taken down among them (Running Fence, the Empress Joséphine, the Utah
 * monolith).
 *
 * Read from statements alone, so an item that describes the original and says
 * nothing of the replica standing today reads as ended: the Barmaley
 * Fountain's states only its end in 1951 and that it was destroyed, and a
 * curator's *it still stands* answers it once.
 */
function removedWorkEnd(facts: EndFacts): EndReading | null {
  if (!facts.ended || standsAfter(facts)) return null;
  const destroyed = facts.events.some((event) => DESTROYED_EVENTS[event]) || facts.conservation.some((state) => DEMOLISHED[state]);
  return ended(destroyed ? 'destroyed' : 'removed');
}

/**
 * Public art's and Monuments & memorials' reading of a work's end: what every
 * kind reads as gone, a destroyed or lost class unless the remains are what a
 * traveller stands in front of, then a work's removal (#2280). The Georgia
 * Guidestones, filed as destroyed and bombed on 6 July 2022, read *destroyed*.
 */
export function workEnd(facts: EndFacts): EndReading | null {
  const plain = plainlyGone(facts);
  if (plain) return plain;
  if (facts.destroyedClass && !holds(facts)) return ended('destroyed');
  if (facts.lostClass) return ended(destroyedWord(facts));
  return removedWorkEnd(facts);
}

/**
 * A state of conservation that says the place was built again since what
 * stood before (#3135): a ruins tag or a ruin class on its item may be what
 * was there then. The Church of Our Lady in Dresden is *restored*, since 2005.
 */
const REBUILT_STATES: Readonly<Record<string, string>> = {
  Q75505084: 'restored',
  Q1370468: 'architectural reconstruction',
  Q217102: 'restoration',
};

/**
 * Whether the item tells remains of the place to see (#3135, ADR-0267
 * decision 4): a class under *ruins*, a state of *ruinous* or *ruins*, or a
 * ruins tag on the OpenStreetMap object that carries it. None where the item
 * says the place was built again, by a state (`REBUILT_STATES`) or by a start
 * after its last end (`rebuilt`, `places/lifetime.ts`): a tag that outlived the
 * rebuild says nothing of what stands: the Odeon of Herodes Atticus, tagged a
 * ruin, was restored by 1953 as its item states.
 * Null where only the map could tell and no layer was read.
 */
export function remainsTold(facts: EndFacts, rebuilt: boolean): boolean | null {
  if (rebuilt || named(facts.conservation, REBUILT_STATES).length > 0) return false;
  if (isRuin(facts) || facts.ruinTagged) return true;
  return facts.ruinTagged === false ? false : null;
}

/**
 * The item says positively that the place was destroyed: a destroyed or lost
 * class that is no ruin's, an event that ended it, a state of *demolished or
 * destroyed*, or a work out of service in ruins (the Teton Dam).
 */
function saysDestroyed(facts: EndFacts): boolean {
  return facts.destroyedClass || facts.lostClass
    || facts.events.some((event) => EVENT_ENDINGS[event]) || facts.datedEvents.some((event) => EVENT_ENDINGS[event.event])
    || facts.use.includes(DEMOLISHED_STATE) || facts.conservation.includes(DEMOLISHED_STATE)
    || (facts.use.some((id) => OUT_OF_SERVICE.has(id)) && facts.conservation.includes(RUINOUS));
}

/**
 * A kind's reading of a place's end beside remains told (#3135, ADR-0267
 * decision 4). An end the rule reads from a statement that says nothing
 * either way is no end of the place where remains are told: it stands, and
 * its ruin starts there (`places/ruins.ts`). Where the item says positively
 * that the place was destroyed, the end is asked, never written, and the
 * question offers the ruin: the Colossus of Rhodes, a *destroyed building*
 * with nothing to see, beside Basilica Aemilia, whose ruin is walked through.
 * With no remains told, the rule's reading stands.
 */
export function endBesideRemains(reading: EndReading | null, facts: EndFacts, remains: boolean | null): EndReading | null {
  if (!reading || !remains) return reading;
  return saysDestroyed(facts) ? { ending: reading.ending, asked: true } : null;
}

const BATCH = 100;

/** The standing facts of each of `qids`, from the subset or the live service; an item neither answers has none. */
export async function fetchStandingFacts(sparql: SparqlFn, qids: readonly string[]): Promise<Map<string, StandingFacts>> {
  const asked = [...new Set(qids.filter(isQid))];
  const out = new Map<string, StandingFacts>();
  for (const batch of chunk(asked, BATCH)) {
    const answer = readsSubset(sparql) ? await subsetStandingFacts(batch) : await liveStandingFacts(sparql, batch);
    for (const [qid, facts] of answer) out.set(qid, facts);
  }
  return out;
}

/** One item's facts as the live answer's rows build them up. */
interface LiveFacts {
  ended: boolean;
  endedYear: number | null;
  endedAt: StatedTime | null;
  classes: Set<string>;
  standingClasses: Set<string>;
  use: Set<string>;
  conservation: Set<string>;
  /** By designation and start, so a designation the answer names twice counts once. */
  designations: Map<string, StatedTime | null>;
  inceptions: StatedTime[];
  placedSince: StatedTime[];
  events: Set<string>;
  made: boolean;
  /** By statement, so a statement the answer names twice counts once. */
  dated: Map<string, DatedStatement>;
  /** By statement, qualifier, time and precision, so a date the answer names twice counts once. */
  datedEvents: Map<string, DatedEvent>;
  /** By statement, so a coordinate the answer names twice counts once (#2893). */
  coordinates: Map<string, StatedCoordinate>;
  /** By statement, each dated by the qualifiers it carries (#3135), and whether it ended (#3133). */
  classTimes: Map<string, { cls: string; by: Partial<Record<ClassTimeQualifier, StatedTime>>; ended: boolean }>;
  /** By statement, so a dated class or use the answer names twice counts once (#3133). */
  datedUses: Map<string, DatedUse>;
}

/**
 * What one row of the live answer adds to its item's dated classes: one
 * qualifier's time of one class statement, and whether the statement ended.
 * Which qualifier dates it is read once every row is in
 * (`CLASS_TIME_QUALIFIERS`), as the subset reads it.
 */
function addClassTimeRow(facts: LiveFacts, row: SparqlBinding): void {
  const qualifier = (CLASS_TIME_QUALIFIERS as readonly string[]).includes(row.classQualifier?.value ?? '')
    ? row.classQualifier!.value as ClassTimeQualifier : null;
  const time = liveTimeOf(row.classAt, row.classAtPrecision);
  if (!qualifier || !time || !row.classStatement?.value || !row.timedClass?.value) return;
  const statement = statementIdOf(row.classStatement.value);
  const known = facts.classTimes.get(statement) ?? { cls: extractQid(row.timedClass.value), by: {}, ended: false };
  known.by[qualifier] ??= time;
  known.ended ||= row.classEnded?.value !== undefined;
  facts.classTimes.set(statement, known);
}

/** The dated classes as the subset reads them: each statement by the first qualifier it carries, never Julian. */
const classTimesOfLive = (times: LiveFacts['classTimes']): ClassTime[] => [...times].flatMap(([statement, { cls, by, ended }]) => {
  const time = CLASS_TIME_QUALIFIERS.map((qualifier) => by[qualifier]).find((one) => one !== undefined);
  return time ? [{ cls, time, julian: false, statement, ended }] : [];
});

/** The lifetime property a row's statement was read under, or null. */
const lifetimePropertyOf = (value: string | undefined): LifetimeProperty | null =>
  (LIFETIME_PROPERTIES as readonly string[]).includes(value ?? '') ? value as LifetimeProperty : null;

/** The qualifier a row's event date was read under, or null. */
const eventQualifierOf = (value: string | undefined): EventDateQualifier | null =>
  (EVENT_DATE_QUALIFIERS as readonly string[]).includes(value ?? '') ? value as EventDateQualifier : null;

/**
 * What one row of the live answer adds to its item's dated events: one date
 * of one event. The answer carries every dated event of the item, and the two
 * choices the subset makes are made here: only an event that says the place
 * was destroyed, stands again, was given up unbuilt or was dedicated, and none that names a part.
 */
function addEventRow(facts: LiveFacts, row: SparqlBinding): void {
  const qualifier = eventQualifierOf(row.eventQualifier?.value);
  const time = liveTimeOf(row.eventAt, row.eventAtPrecision);
  if (!qualifier || !time || !row.datedEvent?.value || !row.eventStatement?.value || row.eventPart?.value) return;
  const statement = statementIdOf(row.eventStatement.value);
  // The precision is part of what a date is: 1950 and 1 January 1950 are bound as one timestamp.
  const key = `${statement} ${qualifier} ${row.eventAt?.value ?? ''} ${row.eventAtPrecision?.value ?? ''}`;
  // Each of an event item's classes comes on a row of its own: the word is read from all the rows seen so far.
  const seen = facts.datedEvents.get(key)?.event;
  const classes = [...(seen ? [seen] : []), ...(row.eventClass?.value ? [extractQid(row.eventClass.value)] : [])];
  const event = eventWordOf(extractQid(row.datedEvent.value), classes);
  if (!event) return;
  // A date read here is never Julian, as for a dated statement.
  facts.datedEvents.set(key, {
    event, qualifier, time, julian: false, statement,
    circa: (facts.datedEvents.get(key)?.circa ?? false) || row.eventCirca?.value !== undefined,
  });
}

/** A time read twice for one statement, where both rows read the same: a statement that states two reads as stating neither (`onlyTime`). */
const oneTime = (a: QualifierTime | null, b: QualifierTime | null): QualifierTime | null => (JSON.stringify(a) === JSON.stringify(b) ? a : null);

/**
 * What one row of the live answer adds to its item's dated uses (#3133): one
 * class or use statement not deprecated, with the times it states, read as
 * the subset reads them (`datedUsesOf`). A time read here is never Julian.
 */
function addUseRow(facts: LiveFacts, row: SparqlBinding): void {
  const property = (USE_PROPERTIES as readonly string[]).includes(row.useProperty?.value ?? '') ? row.useProperty!.value as UseProperty : null;
  const cls = extractQid(row.usedAs?.value ?? '');
  if (!property || !row.useStatement?.value || !isQid(cls)) return;
  const statement = statementIdOf(row.useStatement.value);
  const timed = (time: StatedTime | null) => (time ? { time, julian: false } : null);
  const read: DatedUse = {
    property, cls, statement,
    from: timed(liveTimeOf(row.useFrom, row.useFromPrecision)),
    ended: row.useEnded?.value !== undefined,
    until: timed(liveTimeOf(row.useUntil, row.useUntilPrecision)),
  };
  const before = facts.datedUses.get(statement);
  facts.datedUses.set(statement, before
    ? { ...read, ended: read.ended || before.ended, from: oneTime(before.from, read.from), until: oneTime(before.until, read.until) }
    : read);
}

/** What one row of the live answer adds to its item's facts: one statement. */
function addRow(facts: LiveFacts, row: SparqlBinding): void {
  if (row.end?.value) {
    facts.ended = true;
    const endedAt = liveTimeOf(row.end, row.endPrecision);
    if (endedAt && facts.endedYear === null) facts.endedYear = endedAt.year;
    facts.endedAt ??= endedAt;
  }
  if (row.class?.value) facts.classes.add(extractQid(row.class.value));
  if (row.standingClass?.value) facts.standingClasses.add(extractQid(row.standingClass.value));
  if (row.use?.value) facts.use.add(extractQid(row.use.value));
  if (row.cons?.value) facts.conservation.add(extractQid(row.cons.value));
  if (row.herit?.value) facts.designations.set(`${row.herit.value} ${row.heritSince?.value ?? ''}`, liveTimeOf(row.heritSince, row.heritSincePrecision));
  const inception = liveTimeOf(row.inception, row.inceptionPrecision);
  if (inception) facts.inceptions.push(inception);
  const placed = liveTimeOf(row.placedSince, row.placedSincePrecision);
  if (placed) facts.placedSince.push(placed);
  if (row.event?.value) facts.events.add(extractQid(row.event.value));
  if (row.maker?.value) facts.made = true;
  addDatedRow(facts, row);
  addEventRow(facts, row);
  addCoordinateRow(facts, row);
  addClassTimeRow(facts, row);
  addUseRow(facts, row);
}

/** The globe the service names for a coordinate on this planet. */
const EARTH_GLOBE = 'http://www.wikidata.org/entity/Q2';

/**
 * What one row of the live answer adds to its item's coordinates: one
 * statement not deprecated, with the times it held. The service writes a
 * Julian date as the Gregorian day it is, so no time read here is Julian. A
 * statement with two start or end times comes back as a row for each; it is
 * read as stating neither, as the subset reads it (`onlyTime`), whatever order
 * the rows come in.
 */
function addCoordinateRow(facts: LiveFacts, row: SparqlBinding): void {
  if (!row.coordStatement?.value || row.coordGlobe?.value !== EARTH_GLOBE) return;
  const lat = Number(row.coordLat?.value);
  const lon = Number(row.coordLon?.value);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const statement = statementIdOf(row.coordStatement.value);
  const timed = (time: StatedTime | null) => (time ? { time, julian: false } : null);
  const read = {
    lat, lon, statement,
    from: timed(liveTimeOf(row.coordFrom, row.coordFromPrecision)),
    ended: row.coordEnded?.value !== undefined,
    until: timed(liveTimeOf(row.coordUntil, row.coordUntilPrecision)),
  };
  const before = facts.coordinates.get(statement);
  facts.coordinates.set(statement, before
    ? { ...read, ended: read.ended || before.ended, from: oneTime(before.from, read.from), until: oneTime(before.until, read.until) }
    : read);
}

/** What one row of the live answer adds to a lifetime statement: its time, circa, and an inception's earliest date. */
function addDatedRow(facts: LiveFacts, row: SparqlBinding): void {
  const property = lifetimePropertyOf(row.datedProperty?.value);
  const dated = liveTimeOf(row.dated, row.datedPrecision);
  if (!property || !dated || !row.datedStatement?.value) return;
  const statement = statementIdOf(row.datedStatement.value);
  const known = facts.dated.get(statement);
  // An inception's earliest dates arrive a row each, and the one it is read from is kept (`earlierBound`).
  const bound = property === 'P571' ? liveTimeOf(row.datedEarliest, row.datedEarliestPrecision) : null;
  const earliest = earlierBound(known?.earliest ?? null, bound);
  // The service writes a Julian date to the day as the Gregorian day it is,
  // so a time read here is never Julian.
  facts.dated.set(statement, {
    property, time: dated, julian: false, statement,
    circa: (known?.circa ?? false) || row.datedCirca?.value !== undefined,
    earliest,
  });
}

/**
 * One branch per qualifier that dates an event, each from the item to its own
 * event statements by fixed predicates. A branch that names the events or the
 * qualifier as `VALUES`, or filters the part out with `NOT EXISTS`, ran past
 * the service's deadline on eight items where this shape answers in a second,
 * so which events count and which name a part is decided on the rows.
 */
const EVENT_BRANCHES = EVENT_DATE_QUALIFIERS.map((qualifier) => `?e p:P793 ?eventStatement . ?eventStatement a wikibase:BestRank ; ps:P793 ?datedEvent ;
          pqv:${qualifier} [ wikibase:timeValue ?eventAt ; wikibase:timePrecision ?eventAtPrecision ] . BIND("${qualifier}" AS ?eventQualifier)
        OPTIONAL { ?eventStatement pq:${APPLIES_TO_PART} ?eventPart }
        OPTIONAL { ?datedEvent wdt:P31 ?eventClass }
        OPTIONAL { ?eventStatement pq:P1480 ?eventCirca . FILTER(?eventCirca = wd:${CIRCA}) }`);

/**
 * One branch per qualifier that dates a class statement (#3135), each by
 * fixed predicates, as the event branches are: Coventry's old cathedral is
 * *ruins* since 1940. Each says whether the statement ended (#3133).
 */
const CLASS_TIME_BRANCHES = CLASS_TIME_QUALIFIERS.map((qualifier) => `?e p:P31 ?classStatement . ?classStatement a wikibase:BestRank ; ps:P31 ?timedClass ;
          pqv:${qualifier} [ wikibase:timeValue ?classAt ; wikibase:timePrecision ?classAtPrecision ] . BIND("${qualifier}" AS ?classQualifier)
        OPTIONAL { ?classStatement pq:P582 ?classEnded }`);

/**
 * One branch per use property (#3133), each by fixed predicates: every class
 * or use statement not deprecated that carries a start or an end time, with
 * the times it states. Hagia Sophia's museum from 1935 until 2020 is of
 * normal rank, which `wikibase:BestRank` would not bind.
 */
const USE_BRANCHES = USE_PROPERTIES.map((property) => `?e p:${property} ?useStatement . ?useStatement wikibase:rank ?useRank ; ps:${property} ?usedAs .
          FILTER(?useRank != wikibase:DeprecatedRank && (EXISTS { ?useStatement pq:P580 ?useStart } || EXISTS { ?useStatement pq:P582 ?useEnd }))
          BIND("${property}" AS ?useProperty)
        OPTIONAL { ?useStatement pqv:P580 [ wikibase:timeValue ?useFrom ; wikibase:timePrecision ?useFromPrecision ] }
        OPTIONAL { ?useStatement pq:P582 ?useEnded }
        OPTIONAL { ?useStatement pqv:P582 [ wikibase:timeValue ?useUntil ; wikibase:timePrecision ?useUntilPrecision ] }`);

/** The lifetime properties as the service's statement and value predicates, with each one's name. */
const LIFETIME_VALUES = LIFETIME_PROPERTIES.map((property) => `("${property}" p:${property} psv:${property})`).join(' ');

/** Who made the place, by any of its properties, as one path of truthy predicates. */
const MAKER_PATH = MAKER_PROPERTIES.map((property) => `wdt:${property}`).join('|');

/** The ends dated by their point in time where their value is unknown, as statement and value predicates. */
const UNKNOWN_END_VALUES = END_DATED_BY_QUALIFIER.map((property) => `("${property}" p:${property} ps:${property})`).join(' ');

/**
 * What is asked of an item, a branch of the union per fact, so a row carries
 * one statement and an item's facts do not multiply, each time read with its
 * precision. One branch asks only that the item exists (`wikibase:sitelinks`,
 * which every item has and a redirect or a deleted item has not), so an item
 * that states none of these facts is answered with none, as the subset answers
 * it, and its lifetime reads as empty rather than unread (#1719). An end whose
 * value is unknown is dated by its point in time (`END_DATED_BY_QUALIFIER`,
 * #2683): the service gives such a value as a node under `.well-known/genid/`,
 * the one IRI a date's value can be, and has no `wikibase:isSomeValue`. The
 * classes that hold today are a branch beside the classes (`standing`, #3255).
 */
const STANDING_BRANCHES: readonly string[] = [
  `?e p:P576 ?n . ?n a wikibase:BestRank ; ps:P576 ?end .
    OPTIONAL { ?n psv:P576 [ wikibase:timePrecision ?endPrecision ] }`,
  `?e wdt:P31 ?class`,
  standing('?e', 'P31', '?standingClass'),
  `?e wdt:P5817 ?use`,
  `?e wdt:P5816 ?cons`,
  `?e p:P1435 ?h . ?h a wikibase:BestRank ; ps:P1435 ?herit . FILTER NOT EXISTS { ?h pq:P582 ?hEnded }
    OPTIONAL { ?h pqv:P580 [ wikibase:timeValue ?heritSince ; wikibase:timePrecision ?heritSincePrecision ] }`,
  `?e p:P571 ?i . ?i a wikibase:BestRank ; psv:P571 [ wikibase:timeValue ?inception ; wikibase:timePrecision ?inceptionPrecision ]`,
  `?e p:P625 ?c . ?c a wikibase:BestRank ; pqv:P580 [ wikibase:timeValue ?placedSince ; wikibase:timePrecision ?placedSincePrecision ] .
    FILTER NOT EXISTS { ?c pq:P582 ?cEnded }`,
  `?e wdt:P793 ?event`,
  `?e ${MAKER_PATH} ?maker`,
  `?e wikibase:sitelinks ?known`,
  `VALUES (?datedProperty ?datedClaim ?datedValue) { ${LIFETIME_VALUES} }
    ?e ?datedClaim ?datedStatement . ?datedStatement a wikibase:BestRank ;
    ?datedValue [ wikibase:timeValue ?dated ; wikibase:timePrecision ?datedPrecision ] .
    OPTIONAL { ?datedStatement pq:P1480 ?datedCirca . FILTER(?datedCirca = wd:${CIRCA}) }
    OPTIONAL { ?datedStatement pqv:P1319 [ wikibase:timeValue ?datedEarliest ; wikibase:timePrecision ?datedEarliestPrecision ] }`,
  `VALUES (?datedProperty ?datedClaim ?datedMain) { ${UNKNOWN_END_VALUES} }
    ?e ?datedClaim ?datedStatement . ?datedStatement a wikibase:BestRank ; ?datedMain ?unknownEnd ;
    pqv:P585 [ wikibase:timeValue ?dated ; wikibase:timePrecision ?datedPrecision ] .
    FILTER(isIRI(?unknownEnd))
    OPTIONAL { ?datedStatement pq:P1480 ?datedCirca . FILTER(?datedCirca = wd:${CIRCA}) }`,
  ...EVENT_BRANCHES,
  `?e p:P625 ?coordStatement . ?coordStatement wikibase:rank ?coordRank . FILTER(?coordRank != wikibase:DeprecatedRank)
    ?coordStatement psv:P625 [ wikibase:geoLatitude ?coordLat ; wikibase:geoLongitude ?coordLon ; wikibase:geoGlobe ?coordGlobe ] .
    OPTIONAL { ?coordStatement pqv:P580 [ wikibase:timeValue ?coordFrom ; wikibase:timePrecision ?coordFromPrecision ] }
    OPTIONAL { ?coordStatement pq:P582 ?coordEnded }
    OPTIONAL { ?coordStatement pqv:P582 [ wikibase:timeValue ?coordUntil ; wikibase:timePrecision ?coordUntilPrecision ] }`,
  ...CLASS_TIME_BRANCHES,
  ...USE_BRANCHES,
];

/**
 * The live twin of `subsetStandingFacts`: every branch of `STANDING_BRANCHES`,
 * each naming the items itself. Named once beside the union, they are joined to
 * it after the service has read each branch for the whole of Wikidata, and one
 * item runs past the deadline where a hundred answer in seconds (#3099).
 */
async function liveStandingFacts(sparql: SparqlFn, qids: string[]): Promise<Map<string, StandingFacts>> {
  const rows = await sparql(`
    SELECT ?e ?end ?endPrecision ?class ?standingClass ?use ?cons ?herit ?heritSince ?heritSincePrecision
           ?inception ?inceptionPrecision ?placedSince ?placedSincePrecision ?event ?maker
           ?datedProperty ?datedStatement ?dated ?datedPrecision ?datedCirca ?datedEarliest ?datedEarliestPrecision
           ?datedEvent ?eventClass ?eventStatement ?eventQualifier ?eventAt ?eventAtPrecision ?eventPart ?eventCirca
           ?coordStatement ?coordLat ?coordLon ?coordGlobe ?coordFrom ?coordFromPrecision ?coordEnded
           ?coordUntil ?coordUntilPrecision ?classStatement ?timedClass ?classQualifier ?classAt ?classAtPrecision ?classEnded
           ?useProperty ?useStatement ?usedAs ?useFrom ?useFromPrecision ?useEnded ?useUntil ?useUntilPrecision WHERE {
      ${STANDING_BRANCHES.map((branch) => `{ VALUES ?e { ${values(qids)} } ${branch} }`).join('\n      UNION ')}
    }`, { kind: 'entities', label: `whether ${qids.length} places still stand` });
  const out = new Map<string, LiveFacts>();
  for (const row of rows) {
    const qid = extractQid(row.e?.value ?? '');
    if (!isQid(qid)) continue;
    const facts = out.get(qid) ?? {
      ended: false, endedYear: null, endedAt: null, classes: new Set<string>(), standingClasses: new Set<string>(), use: new Set<string>(), conservation: new Set<string>(),
      designations: new Map<string, StatedTime | null>(), inceptions: [], placedSince: [], events: new Set<string>(), made: false,
      dated: new Map<string, DatedStatement>(), datedEvents: new Map<string, DatedEvent>(),
      coordinates: new Map<string, StatedCoordinate>(), classTimes: new Map(), datedUses: new Map<string, DatedUse>(),
    };
    addRow(facts, row);
    out.set(qid, facts);
  }
  return new Map([...out].map(([qid, { designations, dated, datedEvents, coordinates, classTimes, datedUses, ...f }]) => [qid, {
    ...f, classes: [...f.classes], standingClasses: [...f.standingClasses], classTimes: classTimesOfLive(classTimes), use: [...f.use], conservation: [...f.conservation], events: [...f.events],
    heritage: designations.size > 0, designatedSince: [...designations.values()], dated: [...dated.values()],
    datedEvents: [...datedEvents.values()], coordinates: [...coordinates.values()], datedUses: [...datedUses.values()],
  }]));
}

/**
 * Refuse, by name and with the reason, every item the run would write that
 * Wikidata says was never built (a proposal, a cancelled or abandoned
 * project), after the kind's rule and its tiers have decided: the items leave
 * `items` and join `filtered`, so a place the catalogue already offers is
 * refused as any refusal of it is — held for a curator, never deleted. A place
 * that stood and went is never refused here: its periods say it ended.
 * Returns how many it refused, for the run's log. The items' standing facts
 * are read through `read`, or are the ones its caller read already.
 */
export async function refuseNeverBuilt<T>(
  items: T[], filtered: FilteredEntity[], read: SparqlFn | ReadonlyMap<string, StandingFacts>,
  of: { id: (item: T) => string; name: (item: T) => string; type?: (item: T) => string | null | undefined },
  logPrefix: string,
): Promise<number> {
  const facts = typeof read === 'function' ? await fetchStandingFacts(read, items.map(of.id)) : read;
  const kept: T[] = [];
  const unbuilt: string[] = [];
  for (const item of items) {
    const known = facts.get(of.id(item));
    const reason = known ? neverBuiltReason(known) : null;
    if (!reason) { kept.push(item); continue; }
    const type = of.type?.(item);
    filtered.push({ externalId: of.id(item), name: of.name(item), why: reason, ...(type ? { type } : {}) });
    unbuilt.push(of.name(item));
  }
  items.splice(0, items.length, ...kept);
  if (unbuilt.length) console.log(`${logPrefix} Refused as never built: ${unbuilt.join(', ')}`);
  return unbuilt.length;
}
