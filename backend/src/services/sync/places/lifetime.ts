/**
 * A place's periods as its Wikidata item states them (#2578, ADR-0217
 * decision 3; #1719): the view a run reports as its source's, read from the
 * same statements the gone rules read (`fetchStandingFacts`). Its beginning,
 * every end and every start after one are read, and written as the periods in
 * which the place stood and the end of what it was used for.
 *
 * - **The beginning**: the earliest inception (`P571`) or official opening
 *   (`P1619`). The earliest, because an opening is as often a reopening:
 *   Notre-Dame de Paris was begun in 1163 and states an opening of
 *   7 December 2024.
 * - **A designation's item has no beginning** (#2850): where the item is a
 *   protected area, a national park, a nature reserve, a cultural landscape
 *   or a World Heritage Site (`DESIGNATION_ROOTS`), its inception, opening or
 *   start time is the day the ground was declared one, not the day it began to
 *   stand. The Historic Sanctuary of Machu Picchu states 1981, Grand Canyon
 *   National Park 1919 and the Upper Middle Rhine Valley a start time of 2002:
 *   each reports no beginning, so no standing period unless an end or a gap
 *   gives one, and its ends and gaps are read as for any place. So does a
 *   United States national monument, a nation's listing (#2855): Devils Tower
 *   was there before its proclamation of 1906. A building keeps its
 *   beginning, a building listed as a site of its own among them: the Sydney
 *   Opera House stands from 1973 and the Centennial Hall in Wrocław from
 *   1911, whose items name the listing as a heritage designation (`P1435`),
 *   and the Church of the Ascension in Kolomenskoye from 1528, whose item
 *   names it as a class beside an architectural landmark. An item is a
 *   designation's only where no class of its own outside those trees is a
 *   built structure (`BUILT_ROOT`): the Lincoln Memorial, a National Memorial
 *   of the United States and a memorial, stands from 1922. A designation's
 *   class that is a built structure's too, as that one is, keeps the
 *   beginning of an item that names who made it (`MAKER_PROPERTIES`): the
 *   Jefferson Memorial, whose item names only that class and its architect,
 *   stands from 1943, and the Coronado National Memorial, ground set aside in
 *   1952, names nobody and reports no beginning.
 * - **An institution's beginning is its founding** (#3105, `institutionsOf`):
 *   where the item is a museum's and names no place of its own, its beginning
 *   is the day the museum was founded, wherever it stood then, and is reported
 *   as that founding (`founded`) beside the standing it bounds. The
 *   Gemäldegalerie was founded in 1830 and stands at the Kulturforum since
 *   1998; the Uffizi, a palace, keeps its building's 1560 as a beginning only.
 *   An opening before anything opened (`couldOpen`) is its building's where it
 *   states an inception too (`withoutBuildingsOpening`, #3355): the Albertinum
 *   in Dresden states 1887, and 1563, the arsenal's.
 * - **A beginning on the day of a listing** is the listing's (#2855): where
 *   an item that is no built structure states its beginning on the day one of
 *   its designations started (`designatedSince`), as the Danube Delta's
 *   inception and its World Heritage listing are both 1991, it reports no
 *   beginning, as a designation's item does.
 * - **Neither holds for an institution** (#3105): a museum's beginning is its
 *   founding, whether a class of it is a designation's or it was listed on the
 *   day it was founded.
 * - **A gap**: an end the place outlived, one after the beginning that a
 *   start follows, and the first start wholly after it (`gapsOf`). The place
 *   stood in one period more than its gaps: the Cathedral of Christ the
 *   Saviour in Moscow opened in 1883, was blown up on 5 December 1931, and
 *   states its inception as 2000, so it stood from 1883 until 5 December 1931
 *   and stands from 2000; Ponte Santa Trinita in Florence, with ends in 1557
 *   and 1944 and openings in 1569 and on 16 March 1958, stood in three.
 * - **A dated significant event** (`P793`) is an end or a start beside the
 *   statements (`EVENT_ENDINGS`, `REBUILT_EVENTS`): the Old Bridge in
 *   Mostar states no end of existence, a destruction on 9 November 1993 and a
 *   reconstruction that ended on 23 July 2004. A rebuilding is a start only
 *   after an end, since the same word is used of work on a building that never
 *   fell (Berlin Cathedral, 1975 to 1993), and never a beginning; an event
 *   with no date is no boundary; and a destruction that no start follows ends
 *   neither the place, which the gone rules decide, nor a use.
 * - **The end of the place**: only where the kind's rule reads the place as
 *   ended (`EndRule`, `places/gone.ts`): its last standing period ends at the
 *   latest stated end no start outlived (`P576` dissolved or demolished, `P3999`
 *   official closure), at the latest ending event where none stands, or at no
 *   date (#2666). An event dated on that end says how it ended (`endingAt`):
 *   the Francis Scott Key Bridge *collapsed*; otherwise the rule tells it. An end
 *   that a start follows wholly after it is not the end of the place: the
 *   Old Bridge in Mostar, destroyed in 1993 and rebuilt by 2004, stands. An
 *   end the rule cannot settle (a place of worship whose item ends its
 *   existence and says nothing of the building) is the view the record
 *   holds and the run asks, while the place it writes stands
 *   (`LifetimeView.asked`).
 * - **The end of a membership**: where the kind reads one (Art Museums), the
 *   latest end statement that no start follows on an item that is itself the
 *   museum ends the museum, not the building: the Rodin Gallery in Seoul
 *   closed on 31 August 2016, and its Art Museums membership's own standing
 *   ends then, *closed*. A venue whose item is of another kind takes no end
 *   of its membership from its building's dates: Bamberg Cathedral's 1081 is
 *   the fire of the church before it, and its building is read by the
 *   kind's rule (`venueEnd`) as any other place is.
 * - **The start of a membership** (#3133, `membershipStartOf`): where the kind
 *   reads one (`LifetimeReading.begins`), an opening or a dedication after
 *   1900 and a year or more after the place's beginning starts the
 *   membership's own standing, not the place's: the Valentin submarine pens
 *   in Bremen stand from 1943 and are a memorial since 2015.
 * - **An opening still ahead**: where nothing has begun yet, an official
 *   opening dated ahead begins the place's standing on that day, so it is
 *   offered from then. Beside a sign that it is open already (a
 *   consecration), that is asked, and the place stands meanwhile.
 * - **The end of a use**: the latest end statement not followed by a start, on
 *   a place the gone rules do not read as gone, as a use that ended then and
 *   began at a date not known. Göbekli Tepe was abandoned about 7000 BC and
 *   stands; the Registan's 1420 ends a role. An end before the beginning is
 *   the end of an earlier building, not of this one: Bath Abbey's monastery
 *   was dissolved in 1539, and the church stands built from 1572.
 * - **The named uses** (#3133, `usesOf`): every dated class and use the item
 *   states whatever its rank, but a title, a designation, a ruin or a former
 *   class, read through the kind's own type rule, beside that end, each with
 *   its class and the type it says: Hagia Sophia a mosque from 1453 until
 *   1931 and a mosque since 2020. They are the record's, asked of a curator,
 *   and never written onto the place by a run (`lifetimeWrites.ts`).
 * - **Not in worship** (#3254, ADR-0274, `withSpans`): on Places of worship,
 *   the spans the same reader reads of no worship are a condition of the
 *   place, Hagia Sophia's from 1935 until 2020, which the run sets where a
 *   dated class states it and asks where only a use statement does. Where it
 *   reads none, an undated sign among the classes that hold today
 *   (`places/secularSignals.ts`), Sainte-Chapelle's *secularized church*, is
 *   asked as one period, open and with no start, and never set.
 *
 * A place with a beginning or an end stood in one period, or in one more than
 * its gaps; an item that states neither reports no standing period.
 *
 * **A date still ahead has not come** (`latestDayOnEarth`): a demolition
 * announced for next month, or for next year, is no end yet, and an opening
 * announced is no beginning of a place that has begun (a museum reopening
 * after its works). Such a statement is read as nothing, so the place keeps
 * its beginning and its standing period stays open. Where no end has
 * come, an end still ahead also overrules the gone rules, which read the
 * item's state and not its dates: an item marked demolished whose only end is
 * dated ahead stands until that day, and the run after it reads the end. The
 * other way round would take a standing place off today's lists on an
 * announcement. An end that has come keeps the place gone, whatever is dated
 * after it. A list the shared rule refuses all the same (`periodsFault`) is
 * not reported.
 *
 * An item that states no inception, opening, end or closure, whether or not it can be
 * read, is read by its start time (`P580`) and end time (`P582`) instead: Mohenjo-daro ends about 1700 BC. Where it
 * states any of them, a start or end time is the time of something else, the
 * Dohány Street Synagogue's building (1854 to 1859) among them.
 *
 * A time becomes a date as precisely as the item states it, by the rule a
 * work's made date is read by too (`dateOfStatement`, `../statedDate.ts`): a
 * time no date can hold is skipped. Two
 * dates are ordered by the one order of dates (`comparePlaceDates`,
 * `@tyr/shared/lifetime`): one follows another only where the periods they may
 * be do not overlap. Where a start besides the beginning shares the period of
 * the last end, the item leaves unsaid which came first: no end of use is read
 * from that end, and it opens a gap only for a start wholly after it. The Arch of
 * Neutrality, taken down and set up again in 2010, both stated to the year,
 * and standing, reads neither; so does an end in the 1950s beside an opening
 * in 1955; a place begun in 1800, ended in 1900 and started again in 1950
 * reads its rebuild of 1950 whatever an end and a start in 2010 leave unsaid.
 */

import {
  comparePlaceDates, conditionsFault, couldOpen, FURTHEST_YEARS_AHEAD, latestDayOnEarth, MEMBERSHIP_ENDING, periodOf,
  periodsFault, PLACE_FOUNDED, PLACE_SECULAR, startOrder, statedAfter,
  type CalendarDay, type PlaceEnding,
} from '@tyr/shared/lifetime';
import { dateOfStatement, statementId } from '../statedDate.js';
import type { RecordPeriods, SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import {
  EVENT_ENDINGS, LIFETIME_PROPERTIES, REBUILT_EVENTS, type EventEnding,
  type DatedEvent, type DatedStatement, type LifetimeProperty, type StandingFacts,
} from '../subset/standing.js';
import { fetchClassTree, type SparqlFn } from '../wikidataQueries.js';
import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import type { LifetimeView } from '../lifetimeWrites.js';
import { LOST_CLASSES } from '../publicArt/classes.js';
import { LOST_WORK_ROOT } from '../museum/worksGather.js';
import { REMAINS_ON_SHOW } from '../museum/worksCollector.js';
import { endBesideRemains, fetchStandingFacts, remainsTold, type EndFacts, type EndReading, type EndRule } from './gone.js';
import { institutionsOf } from './institutions.js';
import { membershipStartOf, type BeginsRead, type BuiltAsRead } from './membershipStart.js';
import { pastPositionsOf } from './pastPositions.js';
import { ruinClassStart, withRuins, type RemainsRead } from './ruins.js';
import { NOT_IN_WORSHIP, usesOf, usesReader, type UseRead, type UsesKind, type UsesRead } from './uses.js';
import { secularReader, type SecularRead, type UndatedSign } from './secularSignals.js';
import type { RuinsTaggedReader } from '../osm/ruinsTagged.js';

const STARTS: readonly string[] = ['P571', 'P1619'];
const ENDS: readonly string[] = ['P576', 'P3999'];

/**
 * The qualifier an event that ends a place is dated by, by how it ended
 * (#2666), each read only where the one before it is not stated. A
 * destruction or a collapse ends the place when it happens, so its start
 * time dates it before its end time, which is when what followed it ended. A
 * demolition ends it when the building is gone: the Polcevera Viaduct's,
 * from 8 February to 28 June 2019, on its last day.
 */
const ENDING_EVENT_DATES: Readonly<Record<EventEnding, readonly DatedEvent['qualifier'][]>> = {
  destroyed: ['P585', 'P580', 'P582'],
  collapsed: ['P585', 'P580', 'P582'],
  demolished: ['P585', 'P582', 'P580'],
};

/** A rebuilding is over at its end time, or at its point in time. */
const REBUILT_DATES: readonly DatedEvent['qualifier'][] = ['P582', 'P585'];

/** The property a significant event is stated under. */
const EVENT_PROPERTY = 'P793';

/** A dated statement or event read as a date, with the period it may be (`periodOf`, `@tyr/shared/lifetime`). */
interface Read {
  date: SourcedDate;
  property: LifetimeProperty | typeof EVENT_PROPERTY;
  first: number;
  last: number;
  /** How the place ended, where the read is an event that ends it (`EVENT_ENDINGS`). */
  ending?: PlaceEnding;
}

/** What is read as a date: a statement of a lifetime property, or an event's dated qualifier. */
type Stated = Pick<DatedStatement, 'time' | 'julian' | 'circa' | 'earliest' | 'statement'> & Pick<Read, 'property'>;

/** One statement as a date (`dateOfStatement`, the rule a work's made date is read by too), or null for a time no date can hold. */
function readStatement(statement: Stated, latestYear: number): Read | null {
  const at = dateOfStatement(statement, latestYear);
  if (!at) return null;
  const date: SourcedDate = { ...at, property: statement.property, statement: statementId(statement.statement) };
  return { date, property: statement.property, ...periodOf(date) };
}

/** The one order of dates (`comparePlaceDates`): nonzero only where the periods do not overlap. */
const compare = (a: Read, b: Read): number => comparePlaceDates(a.date, b.date);

/**
 * Of the dates no other is wholly before (`side` -1) or wholly after (`side`
 * 1), the one under the property read first (an inception before an opening,
 * a dissolution before a closure, a statement before an event), then the most
 * precisely stated: the Arch of Reunification's inception of 2001 begins it
 * beside its opening of August 2001, an inception of 1450 one of the 15th
 * century, which may be either earlier or later, and the Cathedral of Christ
 * the Saviour's end of 5 December 1931 is its end statement's beside the
 * implosion event of that day.
 */
function extreme(reads: readonly Read[], side: -1 | 1): Read | null {
  const order: readonly string[] = [...LIFETIME_PROPERTIES, EVENT_PROPERTY];
  const rank = (read: Read) => order.indexOf(read.property);
  const candidates = reads.filter((read) => !reads.some((other) => compare(other, read) === side));
  return candidates.reduce<Read | null>((best, read) => {
    if (!best) return read;
    if (rank(best) !== rank(read)) return rank(best) < rank(read) ? best : read;
    return best.last - best.first <= read.last - read.first ? best : read;
  }, null);
}

const earliest = (reads: readonly Read[]): Read | null => extreme(reads, -1);
const latest = (reads: readonly Read[]): Read | null => extreme(reads, 1);


/**
 * The item's dated statements as dates, apart by whether their day has come:
 * `ahead` holds those dated wholly after `today`, which say nothing of the
 * place yet.
 */
function readDated(facts: StandingFacts, today: CalendarDay): { reads: Read[]; ahead: Read[] } {
  const now = periodOf({ ...today, span: null, circa: false }).first;
  const all = facts.dated.flatMap((statement) => {
    const read = readStatement(statement, today.year + FURTHEST_YEARS_AHEAD);
    return read ? [read] : [];
  });
  return { reads: all.filter((read) => read.first <= now), ahead: all.filter((read) => read.first > now) };
}

/**
 * The dates of the item's events of `kind`, those whose day has come, each
 * with the ending its word says. An event is dated by one qualifier, the one
 * named first in `by` that it carries, so its day is told once: a destruction
 * happened at its point in time, or began at its start time
 * (`ENDING_EVENT_DATES`); a rebuilding was over at its end time, and the Old
 * Bridge in Mostar, rebuilt from 7 June 2001 to 23 July 2004, stands again
 * from the second. An event whose qualifiers `by` names none of gives no date.
 */
function readEvents(
  facts: StandingFacts,
  kind: Readonly<Record<string, string>>,
  by: (event: string) => readonly DatedEvent['qualifier'][],
  today: CalendarDay,
): Read[] {
  const now = periodOf({ ...today, span: null, circa: false }).first;
  const events = facts.datedEvents.filter((event) => kind[event.event]);
  return events.flatMap((event) => {
    const carried = by(event.event).find((qualifier) => events.some((other) => other.statement === event.statement && other.qualifier === qualifier));
    if (event.qualifier !== carried) return [];
    const read = readStatement({ ...event, property: EVENT_PROPERTY }, today.year);
    if (!read || read.first > now) return [];
    const ending = EVENT_ENDINGS[event.event];
    return [ending ? { ...read, ending } : read];
  });
}

/** A gap in a place's standing: the end it outlived, and the start it stands again from. */
interface Gap {
  outlived: Read;
  rebuilt: Read;
}

/**
 * Every gap the item states, in time order. An end is outlived where a start
 * follows wholly after it, and the place stands again from the first such
 * start; ends with no start between them are one gap, which opens at the
 * latest of them, so the place is offered for as long as the item lets it
 * stand. Ponte Santa Trinita's ends of 1557 and 1944 and its openings of 1569
 * and 16 March 1958 are two gaps.
 */
function gapsOf(ends: readonly Read[], starts: readonly Read[]): Gap[] {
  const byRestart = new Map<Read, Read[]>();
  for (const end of ends) {
    const rebuilt = earliest(starts.filter((start) => compare(start, end) > 0));
    if (rebuilt) byRestart.set(rebuilt, [...byRestart.get(rebuilt) ?? [], end]);
  }
  return [...byRestart]
    .map(([rebuilt, outlived]) => ({ rebuilt, outlived: latest(outlived) as Read }))
    .sort((a, b) => a.rebuilt.first - b.rebuilt.first || a.rebuilt.last - b.rebuilt.last);
}

/**
 * The gaps that leave every period the right way round. A date known to a
 * span may share its days with another, so a start can be paired with an end
 * stated before it: an end in 1900, a rebuilding in 1952, an end known to the
 * decade of 1950 and a rebuilding in 1970 would stand from 1952 until the
 * 1950s. The item leaves unsaid whether that end came after the rebuilding,
 * so the gap it would open is not read, and the place stands from 1952. The
 * same holds for the last start before the end of a place read as gone.
 */
function settled(gaps: readonly Gap[], finalEnd: Read | null): Gap[] {
  const kept: Gap[] = [];
  for (const gap of gaps) {
    const before = kept.at(-1);
    if (!before || !statedAfter(before.rebuilt.date, gap.outlived.date)) kept.push(gap);
  }
  while (finalEnd && kept.length > 0 && statedAfter((kept.at(-1) as Gap).rebuilt.date, finalEnd.date)) kept.pop();
  return kept;
}


/**
 * How the place ended where an event dated with its end says so (#2666): the
 * end itself where it is an event, or else the first event that ends the place
 * whose own date, read by its word's order (`ENDING_EVENT_DATES`), falls in the
 * end's period. The Francis Scott Key Bridge's end of existence of 26 March
 * 2024 is the day of its collapse, so it *collapsed*; the World Trade Center's
 * demolition is dated by its end, 31 May 2002, not by its end of existence of
 * 11 September 2001, so the rule's word stands, *destroyed*.
 */
function endingAt(finalEnd: Read | null, ends: readonly Read[]): PlaceEnding | null {
  // A period before a gap ends the same way: the Cathedral of Christ the Saviour's end of existence of
  // 5 December 1931 is the day of its implosion, so it was *demolished*.
  if (!finalEnd) return null;
  return finalEnd.ending ?? ends.find((end) => end.ending && compare(end, finalEnd) === 0)?.ending ?? null;
}

/**
 * The periods in which a place stood: one more than its gaps, one from its
 * beginning, or none for a place with no beginning and no gap that is not
 * read as gone. `last` is how the last of them ends, or that it is open.
 *
 * The first begins at the place's beginning unless that is stated later than
 * the period's own end, which a date known to a span allows: the Church of
 * St. Jaume in Alcúdia states its inception to the century of 1900, a
 * destruction on 18 February 1870 and a reconstruction that ended on 25 July
 * 1893. The century may be the first church's or the second's, so the church
 * stood from a date not known until 1870, and stands from 1893.
 */
function standingOf(
  began: Read | null,
  gaps: readonly Gap[],
  last: Pick<SourcedPeriod, 'ended' | 'until' | 'ending' | 'what'>,
  gone: boolean,
  ends: readonly Read[],
): SourcedPeriod[] {
  // A beginning stated later than the first end is the beginning of something else:
  // what stood until that end began at a date the item does not give.
  const firstEnd = gaps.at(0)?.outlived.date ?? last.until;
  const first = began && !(firstEnd && statedAfter(began.date, firstEnd)) ? began.date : null;
  if (gaps.length === 0) return began || gone ? [{ from: first, ...last }] : [];
  const froms = [first, ...gaps.map((gap) => gap.rebuilt.date)];
  return froms.map((from, index) => {
    const gap = gaps.at(index);
    return gap ? { from, ended: true, until: gap.outlived.date, ending: endingAt(gap.outlived, ends), what: null } : { from, ...last };
  });
}

/** The lists a view reports: each that holds a period and that the shared rule does not refuse. */
function reported(lists: Record<'stood' | 'used', SourcedPeriod[]>, today: CalendarDay): RecordPeriods {
  const out: RecordPeriods = {};
  for (const says of ['stood', 'used'] as const) {
    if (lists[says].length > 0 && periodsFault(says, lists[says], today) === null) out[says] = lists[says];
  }
  return out;
}

/**
 * An institution's facts without an opening from before anything opened
 * (`couldOpen`), which is its building's, where the item states an inception
 * after it (#3355): none of its dates starts from the Albertinum's 1563. A
 * later opening before the inception stays: the Belvedere opened as a gallery
 * in 1903, and its item's 1907 is another beginning of the same museum.
 */
function withoutBuildingsOpening(facts: StandingFacts, today: CalendarDay): StandingFacts {
  const inception = earliest(readDated(facts, today).reads.filter((read) => read.property === 'P571'));
  if (!inception) return facts;
  return {
    ...facts,
    dated: facts.dated.filter((statement) => {
      const opening = statement.property === 'P1619' ? readStatement(statement, today.year) : null;
      return !opening || couldOpen(opening.date) || compare(opening, inception) >= 0;
    }),
  };
}

/** The item's dates as a lifetime reads them. */
interface ItemDates {
  /** The earliest start whose day has come, or null. */
  began: Read | null;
  /** The beginning the place is reported from: `began`, and none on a designation's item, whose start is the designation's. */
  from: Read | null;
  /** Every start, a rebuilding event among them. */
  starts: Read[];
  /** The end statements since the beginning. */
  statedEnds: Read[];
  /** Those and the destruction events since the beginning. */
  ends: Read[];
  /** Where no end has come, one dated still ahead says the place stands until then, whatever its rule reads. */
  onlyEndAhead: boolean;
  /** The earliest official opening dated ahead, where nothing has begun and the item is no designation's. */
  opensAhead: Read | null;
}

function datesOf(facts: StandingFacts, today: CalendarDay, designation = false): ItemDates {
  const { reads, ahead } = readDated(facts, today);
  // Start and end times stand in only for an item that states no inception,
  // opening, end or closure, whether or not its date could be read.
  const lifetimeStated = facts.dated.some((statement) => STARTS.includes(statement.property) || ENDS.includes(statement.property));
  const [startProperties, endProperties] = lifetimeStated ? [STARTS, ENDS] : [['P580'], ['P582']];
  const stated = reads.filter((read) => startProperties.includes(read.property));
  // A rebuilding is no beginning: the place stood before what it says was rebuilt.
  const began = earliest(stated);
  const starts = [...stated, ...readEvents(facts, REBUILT_EVENTS, () => REBUILT_DATES, today)];
  // An end before the beginning ends an earlier building, not this place; one
  // in the same period may be either, and stays.
  const sinceItBegan = (end: Read) => !began || compare(end, began) >= 0;
  const statedEnds = reads.filter((read) => endProperties.includes(read.property)).filter(sinceItBegan);
  const ends = [...statedEnds, ...readEvents(facts, EVENT_ENDINGS, (event) => ENDING_EVENT_DATES[EVENT_ENDINGS[event]], today).filter(sinceItBegan)];
  return {
    began, from: designation ? null : began, starts, statedEnds, ends,
    onlyEndAhead: ends.length === 0 && ahead.some((read) => endProperties.includes(read.property)),
    opensAhead: designation || began || ends.length > 0 ? null : earliest(ahead.filter((read) => read.property === 'P1619')),
  };
}

/**
 * The item's facts as a kind's end rule reads them: without the end
 * statements dated wholly before the place's beginning, which end an earlier
 * building and not this one (#2683). Chioggia Cathedral burned on 26 December
 * 1623 and was built again from 1633, and a traveller stands in it today: its
 * rule reads no end of existence, so it neither ends nor asks. An item whose
 * ends of existence carry no date at all still ends, since nothing places them
 * before the beginning; one that also states a dated end before it is read by
 * its dates.
 */
export function endsSinceItBegan(facts: StandingFacts, today: CalendarDay = latestDayOnEarth(new Date())): StandingFacts {
  const { began } = datesOf(facts, today);
  if (!began) return facts;
  const earlier = new Set(facts.dated.filter((statement) => {
    if (!ENDS.includes(statement.property)) return false;
    const read = readStatement(statement, today.year + FURTHEST_YEARS_AHEAD);
    return read !== null && compare(read, began) < 0;
  }));
  if (earlier.size === 0) return facts;
  const dated = facts.dated.filter((statement) => !earlier.has(statement));
  const ends = dated.filter((statement) => statement.property === 'P576');
  // An item whose ends of existence state no date at all still ends.
  const undated = facts.ended && !facts.dated.some((statement) => statement.property === 'P576');
  const endedAt = ends.at(0)?.time ?? null;
  return { ...facts, dated, ended: ends.length > 0 || undated, endedAt, endedYear: endedAt?.year ?? null };
}

/** The standing and use lists of a place read as ended (`end`) or standing (null). */
function listsOf(dates: ItemDates, end: EndReading | null, today: CalendarDay): RecordPeriods {
  const { began, starts, statedEnds, ends } = dates;
  const gone = end !== null;
  // A place read as ended ended at its latest stated end (#2666): an event
  // after it is what followed, the World Trade Center's clean-up after its end
  // of existence on 11 September 2001. Where the item states none, at the
  // latest event that ends it.
  // A stated end a start follows wholly after was outlived, as `lifetimeOf` reads it: an item ended in
  // 1900, rebuilt in 1950 and destroyed in 1993 ended in 1993.
  const standingEnds = statedEnds.filter((stated) => !starts.some((start) => compare(start, stated) > 0));
  const endsOfThePlace = standingEnds.length > 0 ? standingEnds : ends;
  const finalEnd = gone ? latest(endsOfThePlace) : null;
  // A gap follows an end the place outlived, which a start follows wholly
  // after it: for a place that ended, an end before its last, and a start not
  // wholly after its last. An end whose order with a start is unsaid is
  // outlived only by a start wholly after it.
  const gaps = settled(finalEnd
    ? gapsOf(ends.filter((one) => compare(one, finalEnd) < 0), starts.filter((start) => compare(start, finalEnd) <= 0))
    : gapsOf(ends, starts), finalEnd);
  const last = gone
    ? { ended: true, until: finalEnd?.date ?? null, ending: endingAt(finalEnd, ends) ?? end.ending, what: null }
    : { ended: false, until: null, ending: null, what: null };
  const stood = standingOf(dates.from, gaps, last, gone, ends);
  if (!gone && stood.length === 0 && dates.opensAhead) {
    stood.push({ from: dates.opensAhead.date, ended: false, until: null, ending: null, what: null });
  }
  // The end of a use is the last end the item states that no start follows.
  // A start besides the beginning in the same period leaves unsaid which came
  // first, and a destruction event ends no use: Byōdō-in, destroyed in 1336 as
  // its item has it, is a temple today.
  const lastStated = gone ? null : latest(statedEnds);
  const useEnded = lastStated !== null && !starts.some((start) => start !== began && compare(start, lastStated) >= 0);
  const used: SourcedPeriod[] = useEnded ? [{ from: null, ended: true, until: lastStated.date, ending: null, what: null }] : [];
  return reported({ stood, used }, today);
}

/** Wikidata's item for a consecration (`P793`): a sign that a place under works is open, the Sagrada Família's of 7 November 2010. */
const CONSECRATION = 'Q125375';

/**
 * A membership's own standing as its item states it (`membershipStartOf` gives
 * its `start`, #3133). A museum's: the latest end statement that no start
 * follows closes the museum, not the building, from the membership's start
 * where it began before that, else from the beginning the item gives (the
 * Rodin Gallery, 1999 to 31 August 2016). No closing where the item is not the
 * museum itself (`house`): a cathedral's end is its building's, never a
 * museum's closing. Where nothing closed it, the membership stands from its
 * start (the Valentin submarine pens, a memorial since 2015), or reads none.
 */
function membershipOf(dates: ItemDates, house: boolean, start: SourcedDate | null, today: CalendarDay): SourcedPeriod[] {
  const latestEnd = house ? latest(dates.statedEnds) : null;
  const closed = latestEnd && !dates.starts.some((one) => compare(one, latestEnd) > 0) ? latestEnd : null;
  if (!closed) return start ? [{ from: start, ended: false, until: null, ending: null, what: null }] : [];
  const from = start && comparePlaceDates(start, closed.date) < 0 ? start : dates.from?.date ?? null;
  const list = [{ from, ended: true, until: closed.date, ending: MEMBERSHIP_ENDING, what: null }];
  return periodsFault('stood', list, today) === null ? list : [];
}

/** Whether a start follows the item's latest end wholly after it: the place stands again, rebuilt since. */
function outlivedItsEnd(dates: ItemDates): boolean {
  const finalEnd = latest(dates.ends);
  return finalEnd !== null && dates.starts.some((start) => compare(start, finalEnd) > 0);
}

/**
 * Whether the item states the place built again since its last end, by an
 * inception, an opening or a rebuilding wholly after it (#3135): a ruins tag
 * or a ruin class may be what stood before. The Church of Our Lady in Dresden,
 * ended in 1945, was rebuilt by 2005.
 */
export const rebuiltSinceItsEnd = (facts: StandingFacts, today: CalendarDay = latestDayOnEarth(new Date())): boolean =>
  outlivedItsEnd(datesOf(facts, today));

/**
 * A place's periods as its item states them, given how the kind's rule reads
 * its end (`EndRule`, null for a place it reads as standing), and the
 * membership's own standing where the kind reads one (`membership`, Art
 * Museums: `house` where the item is itself the museum), or reads its start
 * (`begins`, #3133: Monuments & memorials, and Art Museums on a building's
 * item). An end that a start follows wholly after it, or one whose day
 * has not come, is no end of the place. A designation's item (`designation`, `designationsOf`) reports no
 * beginning; an institution's (`institution`, `institutionsOf`) reports its beginning as its founding too,
 * whether or not it is a designation's as well. Its named uses are read
 * where `uses` says how (`usesOf`, #3133), with whether the place is in ruins
 * and the type the run files it under.
 * Writes nothing.
 */
export function lifetimeOf(
  facts: StandingFacts,
  end: EndReading | null,
  today: CalendarDay = latestDayOnEarth(new Date()),
  membership: 'house' | 'venue' | null = null,
  designation = false,
  institution = false,
  begins: BeginsRead | null = null,
  uses: UsesReading | null = null,
): LifetimeView {
  // An institution's beginning is its founding, even on the day it was listed: never a designation's.
  const dates = datesOf(facts, today, designation && !institution);
  const live = end && !dates.onlyEndAhead && !outlivedItsEnd(dates) ? end : null;
  const view: LifetimeView = { place: listsOf(dates, live && !live.asked ? live : null, today) };
  if (live?.asked) view.asked = listsOf(dates, { ...live, asked: false }, today).stood ?? [];
  // An opening ahead beside a sign that the place is open already is asked, and the place stands meanwhile.
  if (!live && dates.opensAhead && facts.events.includes(CONSECRATION)) {
    view.asked = view.place.stood ?? [];
    view.place = { ...view.place, stood: undefined };
  }
  if (uses) readUses(view, facts, uses, today);
  const start = begins ? membershipStartOf(facts, view.place.stood ?? [], begins, today) : null;
  // A kind that reads its membership's own standing reports it even where it reads none, so a view or a start
  // an earlier run read and no longer does is not left standing (`writeLifetime`).
  if (membership || begins) view.membership = membershipOf(dates, membership === 'house', start, today);
  const founded = institution ? foundingOf(dates, today) : [];
  if (founded.length > 0) view.place = { ...view.place, [PLACE_FOUNDED]: founded };
  const positions = pastPositionsOf(facts.coordinates, today);
  if (positions.length > 0) view.positions = positions;
  return view;
}

/**
 * How a run reads one item's uses: what it reads them by, whether the place
 * is in ruins, the type it files the place under, and on Places of worship
 * the item's undated sign of being out of worship with the labels of the
 * classes its spans are read from (`places/secularSignals.ts`, #3254).
 */
export interface UsesReading {
  read: UsesRead;
  inRuins: boolean;
  type?: string | null;
  secular?: { undated: UndatedSign | null; labels: ReadonlyMap<string, string> };
}

/**
 * The place's named uses on its view (#3133), and on Places of worship its
 * spans not in worship, a condition of the place (#3254): none read is a
 * reading too.
 */
function readUses(view: LifetimeView, facts: StandingFacts, uses: UsesReading, today: CalendarDay): void {
  const read = usesOf(facts, view.place.stood ?? [], uses.read, today, uses.inRuins, uses.type ?? null);
  view.place = withUses(view.place, read.filter((use) => use.what !== NOT_IN_WORSHIP), today);
  if (uses.read.kind.worship) {
    // Nothing is read from a ruin (ADR-0274 decision 3), whichever layer says it is one: no undated sign of one is asked.
    const secular = uses.inRuins && uses.secular ? { ...uses.secular, undated: null } : uses.secular;
    Object.assign(view, withSpans(view.place, read.filter((use) => use.what === NOT_IN_WORSHIP), today, secular));
  }
}

/**
 * The place's lists with its named uses beside the unnamed end of use, in
 * time order, the one whose start is not known first; without them where the
 * shared rule refuses the list they make (`periodsFault`).
 */
function withUses(place: RecordPeriods, named: readonly SourcedPeriod[], today: CalendarDay): RecordPeriods {
  if (named.length === 0) return place;
  const used = [...(place.used ?? []), ...named].sort(startOrder);
  return periodsFault('used', used, today) === null ? { ...place, used } : place;
}

/**
 * A place of worship's spans not in worship as a condition of the place
 * (#3254, ADR-0274 decision 3), each a period with no words: those read from
 * a dated class as the run sets them (`secular`), and, where one is read
 * from use statements alone, every span as the record reports it and a
 * curator is asked (`secularAsked`). I Gesuiti, a working church its item
 * states a hospital since 1154, is asked; the Old Synagogue in Kraków, a
 * museum since 1958 by its class, is set. Where no span is read, the item's
 * undated sign (`secular.undated`) is asked as one period, open and with no
 * start, and nothing is set: Sainte-Chapelle, a *secularized church*. An
 * asked period carries the label of the class it was read from, for the
 * curator. A list the place's standing cannot hold (`conditionsFault`) is no
 * reading: the record keeps the view it held.
 */
function withSpans(
  place: RecordPeriods, spans: readonly UseRead[], today: CalendarDay, secular?: UsesReading['secular'],
): Pick<LifetimeView, 'place' | 'secularAsked'> {
  const labelled = (cls: string | null | undefined) => {
    const label = cls ? secular?.labels.get(cls) : undefined;
    return label ? { classLabel: label } : {};
  };
  const condition = (span: UseRead): SourcedPeriod => ({ from: span.from, ended: span.ended, until: span.until, ending: null, what: null });
  const read = spans.map(condition);
  if (conditionsFault(PLACE_SECULAR, read, place.stood ?? [], today)) return { place };
  // Each span carries the label it was read from, so a set span a curator is later asked about names it too.
  const set = spans.filter((span) => !span.fromUseOnly).map((span) => ({ ...condition(span), ...labelled(span.useClass) }));
  const sign = read.length === 0 ? secular?.undated : null;
  const undated: SourcedPeriod[] = sign ? [{ from: null, ended: false, until: null, ending: null, what: null, ...labelled(sign.cls) }] : [];
  if (undated.length > 0 && !conditionsFault(PLACE_SECULAR, undated, place.stood ?? [], today)) {
    return { place: { ...place, [PLACE_SECULAR]: set }, secularAsked: undated };
  }
  const asked = spans.map((span) => ({ ...condition(span), ...labelled(span.useClass) }));
  return { place: { ...place, [PLACE_SECULAR]: set }, ...(set.length < read.length ? { secularAsked: asked } : {}) };
}

/** An institution's founding, from its beginning, as one open period; none where it states no beginning. */
function foundingOf(dates: ItemDates, today: CalendarDay): SourcedPeriod[] {
  const list = dates.began ? [{ from: dates.began.date, ended: false, until: null, ending: null, what: null }] : [];
  return periodsFault(PLACE_FOUNDED, list, today) === null ? list : [];
}

/** How a kind reads its places' time: the rule of their end, and whether it reads a membership's own standing. */
export interface LifetimeReading {
  end?: EndRule;
  /**
   * The kind reads a membership's own standing (Art Museums), closed by the
   * end statement of an item that is itself the house it is of: one of a class
   * under one of `houses` (the museum class roots, `MUSEUM_CLASS_ROOTS`, so a
   * historic house museum is the house it is). A venue of another kind takes no
   * end of its membership from its building's dates.
   */
  membership?: { houses: readonly string[] };
  /**
   * The kind reads its membership's own start (#3133, `membershipStartOf`):
   * an official opening, a dated dedication where `dedications`, and the
   * start of a dated class under `classRoots` that is no designation's
   * (`DESIGNATION_ROOTS`: the National Memorial of the United States is the
   * day of a listing). Where `buildingsOnly`, on no institution's item
   * (`institutionsOf`): an institution's opening dates its founding, wherever
   * the collection was kept then (#3105). Where `builtAs`, none on a place
   * plainly built as the kind's role (`BuiltAsReading`, ADR-0275).
   */
  begins?: { dedications: boolean; classRoots: readonly string[]; buildingsOnly: boolean; builtAs?: BuiltAsReading };
  /**
   * How the kind reads its places' named uses (#3133, `UsesKind`): its own
   * type rule over the uses' classes. A kind without one reads no named use.
   */
  uses?: UsesKind;
}

/**
 * What a kind reads a place plainly built as its role by (#3133, ADR-0275,
 * `BuiltAsRead`): the roots of the role's classes, the roots of another use's,
 * the classes of another use's roots that say no use by themselves (a plain
 * *building*), and the most years its start may follow its beginning.
 */
export interface BuiltAsReading {
  classRoots: readonly string[];
  otherUseRoots: readonly string[];
  plainClasses: readonly string[];
  years: number;
}

/**
 * The classes that say a place went: under destroyed building or structure
 * and not under ruins, and under lost artwork with its floor; and those that
 * say it is a ruin, which Wikidata files under destroyed building or
 * structure as well (a *church ruin* is a *religious building ruin*, under
 * both).
 */
async function goneClassesOf(sparql: SparqlFn): Promise<{
  destroyed: ReadonlySet<string>; ruins: ReadonlySet<string>; lost: ReadonlySet<string>;
}> {
  const ruins = await fetchClassTree(sparql, RUINS_CLASS_ROOT, 'ruins');
  const destroyed = await fetchClassTree(sparql, DESTROYED_CLASS_ROOT, 'destroyed buildings or structures');
  const lost = await fetchClassTree(sparql, LOST_WORK_ROOT, 'lost artworks');
  return { destroyed: new Set([...destroyed].filter((cls) => !ruins.has(cls))), ruins, lost: new Set([...lost, ...Object.keys(LOST_CLASSES)]) };
}

/**
 * Wikidata's *destroyed building or structure*: a class that says the place
 * went. On an item that also carries a ruin class the bare root says no more
 * than the ruin class does (Fountains Abbey, Urquhart Castle), so there it
 * counts for nothing; a class under it that is no ruin's, *destroyed mosque*,
 * still says the place went.
 */
const DESTROYED_CLASS_ROOT = 'Q19860854';

/** Wikidata's *ruins*: a class that says what is left of the place is there to see (#2683). */
const RUINS_CLASS_ROOT = 'Q109607';

/**
 * Wikidata's *archaeological site*, named among an item's own classes: the
 * item is the site, whose remains Archaeology offers (`siteEnd`, #3093). Its
 * own class and not its tree, as the rule was measured on the catalogue of
 * 2026-12-17: Basilica Aemilia names it beside *destroyed building or
 * structure*.
 */
const ARCHAEOLOGICAL_SITE = 'Q839954';

/** The classes under each of `roots`: a membership's houses, or the classes of a kind's role. */
async function classesUnder(sparql: SparqlFn, roots: readonly string[], label: string): Promise<Set<string>> {
  const classes = new Set<string>();
  for (const root of roots) for (const cls of await fetchClassTree(sparql, root, label)) classes.add(cls);
  return classes;
}

/** How a run reads an item's membership: not at all where the kind reads none, as the museum's own where the item is the house. */
function membershipReading(houses: ReadonlySet<string> | null, house: boolean): 'house' | 'venue' | null {
  if (!houses) return null;
  return house ? 'house' : 'venue';
}

/**
 * The roots of the classes that say an item is a designation of ground, not
 * the ground or what stands on it (#2850), each read with its tree. Read from
 * the subset of 2026-11-23: *national park* (Q46169), *nature reserve*
 * (Q179049), *biosphere reserve* (Q158454), *National Park of the United
 * States* (Q34918903) and *National Memorial of the United States* (Q1967454)
 * are under *protected area*; *World Heritage Site* (Q9259) is under *natural
 * heritage* and listed with its tree all the same. *Group of protected areas*
 * (the Canadian Rocky Mountain Parks) and *cultural landscape* (the Cultural
 * Landscape of Sintra) are under neither. Each tree is the size
 * `fetchClassTree` is for, walked best-rank on that subset: 1157 classes
 * under *protected area*, 758 under *natural heritage*, and 22, 11 and 2 under
 * the other three. *National monument* (Q893745, #2855) is an instance of
 * *heritage designation* (Q30634609) and a subclass of *monument*, and its
 * tree holds 2 classes: a United States national monument's item names it
 * beside *National Monument of the United States*, and its date is the
 * proclamation's, Devils Tower's 1906 among them.
 */
const DESIGNATION_ROOTS: Readonly<Record<string, string>> = {
  Q473972: 'protected area',
  Q28777651: 'group of protected areas',
  Q386426: 'natural heritage',
  Q1129474: 'cultural landscape',
  Q9259: 'World Heritage Site',
  Q893745: 'national monument',
};

/**
 * Places whose item is a designation's and whose inception is the day the
 * ground itself formed, kept by name with the reason (#2855). No class,
 * property or qualifier tells Surtsey's 1963 from the inception of Coiba
 * National Park or K'gari, both islands typed a protected area whose 1992 is
 * the designation's, so the exception is a name, as `REMAINS_ON_SHOW` is.
 */
const FORMED_ON_ITS_INCEPTION: Readonly<Record<string, string>> = {
  Q178124: 'Surtsey: an island that rose from the sea in an eruption from 14 November 1963',
};

/**
 * Wikidata's *built structure*: a class of an item's own under it says the
 * item is what was built, and keeps its beginning, unless the class is a
 * designation's too, as *National Memorial of the United States* is, and the
 * item names nobody who made it.
 */
const BUILT_ROOT = 'Q811979';

/**
 * Which of the items' classes are a built structure's, themselves or by a class
 * above them. Asked of the classes the items carry (`fetchRootsOfClasses`),
 * never of the whole tree, which holds 19 226 classes in the subset of
 * 2026-11-23.
 */
const builtAmong = async (sparql: SparqlFn, facts: ReadonlyMap<string, StandingFacts>): Promise<ReadonlySet<string>> =>
  new Set((await fetchRootsOfClasses(sparql, [...facts.values()].flatMap((known) => known.classes), [BUILT_ROOT])).keys());

/** The mark of a view whose article may say when the place was finished (#3477): a built structure's item, and no designation's. */
const builtMark = (known: StandingFacts, built: ReadonlySet<string>, designation: boolean): Pick<LifetimeView, 'built'> =>
  (!designation && known.classes.some((cls) => built.has(cls)) ? { built: true } : {});

/** Whether one date lies within the other: a year holds each of its days. */
const within = (a: Read, b: Read): boolean => (a.first <= b.first && b.last <= a.last) || (b.first <= a.first && a.last <= b.last);

/**
 * Whether the item's beginning is the day one of its designations started
 * (`designatedSince`), as precisely as the coarser of the two is stated: the
 * Danube Delta's inception of 1991 is its World Heritage listing of 1991. A
 * date known to no closer than a span is no listing's day.
 */
function beganWhenListed(facts: StandingFacts, today: CalendarDay): boolean {
  const { began } = datesOf(facts, today);
  if (!began || began.date.span !== null) return false;
  return facts.designatedSince.some((time) => {
    const listed = time ? readStatement({ time, julian: false, circa: false, statement: '', property: 'P580' }, today.year) : null;
    return listed !== null && listed.date.span === null && within(began, listed);
  });
}

/**
 * What a kind reads a membership's start from on each item (`LifetimeReading.begins`): nothing where the kind reads
 * none, nor on an institution's where `buildingsOnly`.
 */
async function beginsReader(
  sparql: SparqlFn, begins: LifetimeReading['begins'], facts: ReadonlyMap<string, StandingFacts>, designated: ReadonlySet<string>,
  institutions: ReadonlySet<string>,
): Promise<(qid: string) => BeginsRead | null> {
  if (!begins) return () => null;
  const classes = await roleClassesOf(sparql, begins.classRoots, designated);
  const builtAs = begins.builtAs ? await builtAsOf(sparql, begins.builtAs, facts) : null;
  return (qid) => (begins.buildingsOnly && institutions.has(qid) ? null : { dedications: begins.dedications, classes, builtAs });
}

/**
 * Which of the classes the items carry, best-rank or dated, are the role's and which another use's
 * (`BuiltAsReading`), asked of those classes only (`fetchRootsOfClasses`): the tree under *sculpture*
 * or *organisation* is too large to walk whole on the live service.
 */
async function builtAsOf(sparql: SparqlFn, reading: BuiltAsReading, facts: ReadonlyMap<string, StandingFacts>): Promise<BuiltAsRead> {
  const carried = [...facts.values()].flatMap((known) => [...known.classes, ...known.datedUses.filter((use) => use.property === 'P31').map((use) => use.cls)]);
  const roots = await fetchRootsOfClasses(sparql, carried, [...reading.classRoots, ...reading.otherUseRoots]);
  const under = (cls: string, of: readonly string[]) => (roots.get(cls) ?? []).some((root) => of.includes(root));
  const role = new Set([...roots.keys()].filter((cls) => under(cls, reading.classRoots)));
  const otherUse = new Set([...roots.keys()].filter((cls) => !role.has(cls) && !reading.plainClasses.includes(cls) && under(cls, reading.otherUseRoots)));
  return { role, otherUse, years: reading.years };
}

/** The classes under `DESIGNATION_ROOTS`, each root read with its tree. */
async function designationClassesOf(sparql: SparqlFn): Promise<ReadonlySet<string>> {
  const designated = new Set<string>();
  for (const [root, label] of Object.entries(DESIGNATION_ROOTS)) {
    for (const cls of await fetchClassTree(sparql, root, `${label} classes`)) designated.add(cls);
  }
  return designated;
}

/** The classes of a kind's role whose dated statement starts its membership (`LifetimeReading.begins`): none that is a designation's. */
async function roleClassesOf(sparql: SparqlFn, roots: readonly string[], designated: ReadonlySet<string>): Promise<ReadonlySet<string>> {
  const classes = await classesUnder(sparql, roots, 'classes of a role');
  return new Set([...classes].filter((cls) => !designated.has(cls)));
}

/**
 * The items among `facts` whose stated beginning is a designation's: one that
 * names a class of `DESIGNATION_ROOTS`, or one that began on the day it was
 * listed (`beganWhenListed`), and is no built structure. Grand Canyon National
 * Park and the Danube Delta are such items; the Lincoln Memorial, also a
 * *memorial*, and the Church of the Ascension in Kolomenskoye, also an
 * *architectural landmark*, are not, and neither is the Jefferson Memorial,
 * whose designation's class is a built structure's too and whose item names
 * its architect. `built` says which classes are a built structure's (`builtAmong`).
 */
function designationsOf(
  facts: ReadonlyMap<string, StandingFacts>, today: CalendarDay, designated: ReadonlySet<string>, built: ReadonlySet<string>,
): ReadonlySet<string> {
  const asked = [...facts].filter(([qid, known]) => !FORMED_ON_ITS_INCEPTION[qid]
    && (known.classes.some((cls) => designated.has(cls)) || beganWhenListed(known, today)));
  // What was built: a class of its own under built structure outside the designations,
  // or a designation's that is a built structure's too, on an item that names its maker.
  const isBuilt = (known: StandingFacts) => known.classes.some((cls) => built.has(cls) && (known.made || !designated.has(cls)));
  return new Set(asked.filter(([, known]) => !isBuilt(known)).map(([qid]) => qid));
}

/** On Places of worship, its places' undated signs and the labels of what their spans are read from (#3254); null elsewhere. */
async function secularOf(
  sparql: SparqlFn, facts: Map<string, StandingFacts>, uses: UsesRead | null, kind: UsesKind | undefined, today: CalendarDay,
): Promise<SecularRead | null> {
  if (!uses?.kind.worship || !kind) return null;
  return secularReader(sparql, facts, uses, kind, [RUINS_CLASS_ROOT, DESTROYED_CLASS_ROOT], today);
}

/** How one item's uses are read: by the run's reading, with its undated sign and the labels on Places of worship (#3254). */
function usesReadingOf(
  read: UsesRead, secular: SecularRead | null, qid: string, inRuins: boolean, type: string | null,
): UsesReading {
  return { read, inRuins, type, ...(secular ? { secular: { undated: secular.undated.get(qid) ?? null, labels: secular.labels } } : {}) };
}

/**
 * Each run item's place's lifetime as its source sees it, read in one pass
 * before the run writes (#1719): `items` names, for each item, the key the run
 * knows it by and the Wikidata item its dates are read from, and `reading` is
 * how the kind reads an end; a kind with no end rule derives no end of the
 * place. An item the door does not answer has no entry, and the run leaves its
 * record's view as it stands.
 *
 * A kind with an end rule reads the place's remains too (#3135, ADR-0267
 * decision 4): a ruin class, a ruinous state, or a ruins tag the map's layer
 * holds on the object that carries the item (`ruinsTagged`, none read where it
 * is not given), which change what an end is (`endBesideRemains`) and give the
 * place's ruins (`withRuins`).
 *
 * A kind that reads its membership's start reads it on every item but, where
 * `buildingsOnly`, an institution's (`LifetimeReading.begins`, #3133). A
 * kind with a use reading reads its items' named uses (`usesOf`, #3133),
 * against the type it files each item under (`type`).
 *
 * An item that is a built structure's (`BUILT_ROOT`) and no designation's is
 * marked `built`: its article may say when it was finished (#3477,
 * `articleYears/`), where a mountain's, a lake's or a park's may not.
 */
export async function readLifetimes(
  sparql: SparqlFn,
  items: readonly { key: string; qid: string; type?: string | null }[],
  reading: LifetimeReading = {},
  ruinsTagged: RuinsTaggedReader | null = null,
): Promise<Map<string, LifetimeView>> {
  const stated = await fetchStandingFacts(sparql, items.map((item) => item.qid));
  const classes = reading.end ? await goneClassesOf(sparql) : null;
  const tagged = reading.end && ruinsTagged ? await ruinsTagged(items.map((item) => item.qid)) : null;
  const today = latestDayOnEarth(new Date());
  const houses = reading.membership ? await classesUnder(sparql, reading.membership.houses, 'houses of a membership') : null;
  const designated = await designationClassesOf(sparql);
  const institutions = await institutionsOf(sparql, stated);
  const facts = new Map([...stated].map(([qid, known]) => [qid, institutions.has(qid) ? withoutBuildingsOpening(known, today) : known]));
  const built = await builtAmong(sparql, facts);
  const designations = designationsOf(facts, today, designated, built);
  const beginsOn = await beginsReader(sparql, reading.begins, facts, designated, institutions);
  const uses = reading.uses
    ? await usesReader(sparql, facts, { designations: Object.keys(DESIGNATION_ROOTS), remains: [RUINS_CLASS_ROOT, DESTROYED_CLASS_ROOT] }, reading.uses)
    : null;
  const secular = await secularOf(sparql, facts, uses, reading.uses, today);
  const out = new Map<string, LifetimeView>();
  for (const { key, qid, type } of items) {
    const known = facts.get(qid);
    if (!known) continue;
    const house = known.classes.some((cls) => houses?.has(cls));
    const endFacts = endFactsOf(known, qid, classes, house, tagged);
    const read = reading.end && classes ? endAndRemains(known, endFacts, reading.end, classes.ruins, today) : null;
    const view = lifetimeOf(
      known, read?.end ?? null, today, membershipReading(houses, house), designations.has(qid), institutions.has(qid), beginsOn(qid),
      uses ? usesReadingOf(uses, secular, qid, read?.remains.remains === true, type ?? null) : null,
    );
    out.set(key, { ...(read ? withRuins(view, read.remains, today) : view), ...builtMark(known, built, designations.has(qid)) });
  }
  return out;
}

/**
 * What a kind's end rule reads of one item (`EndFacts`): its ends since it
 * began, and which of the gone classes (`goneClassesOf`, none where the kind
 * reads no end), the houses of a membership and the map's ruins tags it is
 * of. A class under *destroyed* that is the root itself beside a ruin class
 * says nothing more than the ruin.
 */
function endFactsOf(
  known: StandingFacts, qid: string, classes: Awaited<ReturnType<typeof goneClassesOf>> | null, house: boolean,
  tagged: ReadonlySet<string> | null,
): EndFacts {
  const ruinClass = known.classes.some((cls) => classes?.ruins.has(cls));
  return {
    ...endsSinceItBegan(known),
    destroyedClass: known.classes.some((cls) => classes?.destroyed.has(cls) && !(ruinClass && cls === DESTROYED_CLASS_ROOT)),
    ruinClass,
    lostClass: !REMAINS_ON_SHOW[qid] && known.classes.some((cls) => classes?.lost.has(cls)),
    archaeologicalSite: known.classes.includes(ARCHAEOLOGICAL_SITE),
    house,
    ruinTagged: tagged ? tagged.has(qid) : null,
  };
}

/**
 * How a kind's rule reads a place's end beside the remains its item tells
 * (#3135, ADR-0267 decision 4), and what the run reads of its ruins
 * (`withRuins`): the one reading `readLifetimes` makes of each item, given
 * the classes under *ruins* (`ruinClasses`). Writes nothing.
 */
export function endAndRemains(
  known: StandingFacts, facts: EndFacts, rule: EndRule, ruinClasses: ReadonlySet<string>, today: CalendarDay,
): { end: EndReading | null; remains: RemainsRead } {
  const remains = remainsTold(facts, rebuiltSinceItsEnd(known, today));
  const end = endBesideRemains(rule(facts), facts, remains);
  return {
    end,
    remains: { remains, endAsked: end?.asked ?? false, classStart: ruinClassStart(known, ruinClasses, today), endStated: endStatedOf(known, today) },
  };
}

/**
 * The last end the item states that no start follows wholly after it, read
 * apart from the place's use (`listsOf`), which an opening in the same year
 * leaves unsaid: where remains are told and the end is not asked, it is no end
 * of the place, and its ruin starts there.
 */
function endStatedOf(known: StandingFacts, today: CalendarDay): SourcedDate | null {
  const dates = datesOf(known, today);
  const stated = latest(dates.statedEnds);
  return stated && !dates.starts.some((start) => compare(start, stated) > 0) ? stated.date : null;
}
