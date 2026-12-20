/**
 * What a place was used as, and when, as its item states it (#3133, ADR-0217
 * decision 2): its named uses, read from every dated class (`P31`) and use
 * (`P366`) statement not deprecated, whatever its rank (`datedUses`), where
 * they bear on the kind the run fills. Hagia Sophia's item states a mosque
 * from 1453 until 1931, a museum from 1935 until 2020 (normal rank, under its
 * preferred classes), a mosque since 2020 and a museum since 2024. A run
 * reports them on its record beside the unnamed end of use it reads
 * (`places/lifetime.ts`), and a curator says yes or no to each: no run writes
 * one onto the place (`lifetimeWrites.ts`). A use moves no list: Places of
 * worship offers Hagia Sophia in every year it stood.
 *
 * **A use bears on the kind or it is left alone.** Each class is read through
 * the kind's own type rule (`UsesKind`: Places of worship's `TYPE_ROOTS` and
 * `TYPE_OVERRIDES`, a declared kind's `typeClasses`), and a use says that
 * type, `what`: Hagia Sophia a *mosque*, the Ponte Vecchio a *bridge*. On
 * Places of worship alone a use of no class of worship, a museum or a
 * warehouse, is a span not in worship (`NOT_IN_WORSHIP`) where no use of
 * worship the item dates overlaps it: Hagia Sophia from 1935 until 2020, and
 * not the museum since 2024, which the mosque since 2020 overlaps. Spans that
 * follow one another with no use of worship between them are one
 * (`joinedSpans`): the Tykocin Synagogue's warehouse and museum are one span
 * not in worship since 1941: there, any class of no worship, a prison or a
 * hospital as much as a museum, is such a span. A span is no use but a
 * condition of the place (#3254, ADR-0274), which its run reports apart from
 * the uses (`places/lifetime.ts`); one read from use statements (`P366`)
 * alone says so (`fromUseOnly`), and is asked rather than set: I Gesuiti in
 * Venice, a working church, is stated as a hospital since 1154. On every other kind a use
 * outside the kind's types, a lighthouse or a museum on a bridge, is left
 * alone, and so is a use of worship that names no type, which only stands
 * against a span not in worship and between two spans, so a religious
 * building from 1940 until 1950 keeps a museum before it apart from one after
 * it.
 *
 * **A list is reported only where it says something.** One whose every use
 * is the type the run files the place under (`type`), a railway bridge that
 * was always a bridge, says nothing the place's type does not, and is not
 * reported. A type that changes, or a span not in worship, is.
 *
 * A use is left alone where its class says something else than what the place
 * was used as (`LEFT_ALONE_ROOTS` with their trees, `LEFT_ALONE_CLASSES` by
 * themselves):
 *
 * - **a church's title or rank**: Hagia Sophia's *minor basilica*, a
 *   *cathedral*, a *co-cathedral*, a *collegiate church*, a *patriarchal
 *   basilica*, a *parish church* or a *filial church* (St. Valentin, a parish
 *   church until 2014), a *sanctuary*, an *international shrine* or a
 *   *pilgrimage site* (Christ the Redeemer, since 2006);
 * - **a designation or a status**: the roots a place's beginning is read
 *   against (`DESIGNATION_ROOTS`, `places/lifetime.ts`), with the United States
 *   national memorials, monuments and historical parks, Spain's *Monumento*,
 *   the Italian *Istituto museale*, a *heritage site* (Zollverein, an
 *   *industrial heritage site* since 1986), an *archaeological site* (Fort
 *   Charlotte, since its dig of 1967), a *monument* by itself (Santes Creus,
 *   listed in 1921), a *national museum* (the National Museum of Indonesia,
 *   a museum since 1868 and a national one since 1962), and the programmes a
 *   protected area is listed under;
 * - **a settlement or an administrative unit**: Königsberg a *city* until 1945,
 *   Holašovice a *cadastral area*;
 * - **ruins**, which are ADR-0267's (`places/ruins.ts`), and a *ruinous* state;
 * - **a phase of works**: a *construction site*; and a class that names no
 *   use at all, a *building* or a *built structure*;
 * - **a former, secularized, desecrated or destroyed class**, which says an
 *   end, the gone rules' and the ruins': Hagia Sophia's *secularized mosque*
 *   from 1931 until 2020 is the museum's other side.
 *
 * And where its dates say something else:
 *
 * - **it ended before 1900**, before the first year a visit is recorded in
 *   (`FIRST_VISIT_YEAR`): Gloucester Cathedral's abbey until 1540 is history,
 *   and no trip is dated then, while a use that ended in 1900 held in it. A
 *   use that ended on a day not known is kept only where it began in 1900 or
 *   later;
 * - **it ended before the place began**: the use was an earlier building's,
 *   as an end before the beginning is (`places/lifetime.ts`);
 * - **it ended with the place**: a class dated until the day the place itself
 *   ended says the place went, not that a use did (Nelson's Pillar, a
 *   *victory column* until March 1966);
 * - **it holds today and began with the place**, no later than its beginning
 *   or on a day its item says it was begun (`P571`): the Trenčín Synagogue,
 *   built in 1913 and a *synagogue* since 1913, says what the place is, which
 *   its beginning says already; Lala Mustafa Pasha Mosque, built in 1298 and a
 *   *mosque* since 1571, is a use. An official opening is not one of those
 *   days, since it as often opens the use: Castel Sant'Angelo opened as a
 *   *museum* on 13 February 1906;
 * - **it holds today and its start is not known**, as where a statement
 *   that ended on a day not known meets one that holds: the Granada
 *   Charterhouse, a *monastery*, says what the place is;
 * - **it holds today on a place in ruins, and began before 1901**: one whose
 *   item says it is a ruin or was destroyed (`remains`), or that the run reads
 *   in ruins (`inRuins`, `places/ruins.ts`). St. Augustine's Abbey, *monastery
 *   ruins*, is no *hospital* today, whatever a start of 1165 says, and
 *   Titchfield Abbey, in ruins since 1537, no *country house*; the
 *   Aegidienkirche in Hanover, a ruin since 1943, is a *memorial* since 1952;
 * - **it is dated ahead**, states a date that cannot be read, ends before it
 *   begins, or names no date at all: one entry error leaves that statement
 *   alone, and the place's other uses stand.
 *
 * Two statements of one type that meet or overlap are one use, from the
 * first start to the last end, before any rule above weighs it: an item that
 * states the museum by `P31` and by `P366` alike, or a mosque from 1453 until
 * 1700 and again from 1700, proposes it once, a mosque since 1453.
 *
 * Writes nothing.
 */

import {
  comparePlaceDates, periodOf, startOrder, statedAfter, type CalendarDay, type PlaceDate,
} from '@tyr/shared/lifetime';
import { FIRST_VISIT_YEAR } from '@tyr/shared/visits';
import type { SourcedDate, SourcedPeriod } from '../../../db/placePeriodsWriter.js';
import { dateOfStatement, statementId } from '../statedDate.js';
import type { DatedUse, QualifierTime, StandingFacts } from '../subset/standing.js';
import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import type { SparqlFn } from '../wikidataQueries.js';

/**
 * The roots of the classes no use is read from, each with its tree, by what
 * they say instead, beside those a place's lifetime is read against, which
 * its reader names (`usesReader`): the designations, *ruins* and *destroyed
 * building or structure*. Read from the subset of 2026-12-20: *former
 * cathedral* (Q97588309) is under neither *cathedral* nor *former entity*, and
 * is named.
 */
export const LEFT_ALONE_ROOTS: Readonly<Record<string, string>> = {
  // A church's title or rank.
  Q2977: 'cathedral',
  Q120560: 'minor basilica',
  Q2577114: 'co-cathedral',
  Q1509716: 'collegiate church',
  Q15487029: 'patriarchal basilica',
  Q317557: 'parish church',
  Q1129743: 'filial church',
  Q29553: 'sanctuary',
  Q25392016: 'international shrine',
  Q15135589: 'pilgrimage site',
  // A designation or a status, beside the roots a place's beginning is read against.
  Q158454: 'biosphere reserve',
  Q1967454: 'National Memorial of the United States',
  Q893775: 'National Monument of the United States',
  Q15836337: 'National Historical Park',
  Q121076356: 'Istituto museale ad autonomia speciale',
  Q907116: 'Monumento (Spain)',
  Q358: 'heritage site',
  Q14018439: 'Man and the Biosphere Programme',
  Q288142: 'European Diploma of Protected Areas',
  // A settlement or an administrative unit.
  Q486972: 'human settlement',
  // Not *administrative territorial entity*, under which Wikidata files a *military installation* too.
  Q1048835: 'political territorial entity',
  // A class that says an end.
  Q15893266: 'former entity',
  Q97588309: 'former cathedral',
};

/**
 * The classes no use is read from by themselves, whose trees hold uses: a
 * *memorial* is a *monument*, and a *history museum* a *museum*. A
 * *building* or a *built structure* says what the place is, never what it
 * was used as: the Monument to the Constitution of 1812 in Cádiz is a
 * *building* from 1912 until 1929, the years it was built in.
 */
export const LEFT_ALONE_CLASSES: Readonly<Record<string, string>> = {
  Q41176: 'building',
  Q811979: 'built structure',
  Q4989906: 'monument',
  Q839954: 'archaeological site',
  Q17431399: 'national museum',
  Q56557159: 'ruinous',
  Q360418: 'construction site',
};

/** What a kind reads of the classes its items' uses name (#3133). */
export interface UseTypes {
  /** Each class's type in the kind's vocabulary (`@tyr/shared/placeTypes`); a class of none has no entry. */
  types: ReadonlyMap<string, string>;
  /**
   * Places of worship: every class of worship, typed or not, its parts among
   * them, beside which a use of any other class is a span not in worship.
   * Null for any other kind, whose other uses are left alone.
   */
  worship: ReadonlySet<string> | null;
}

/** How a kind reads its uses: its type rule, asked of the classes its items' dated uses name. */
export type UsesKind = (sparql: SparqlFn, classes: readonly string[]) => Promise<UseTypes>;

/** What a run reads the uses of its items by. */
export interface UsesRead {
  /** The classes no use is read from (`LEFT_ALONE_ROOTS`, `LEFT_ALONE_CLASSES` and the lifetime's roots). */
  leftAlone: ReadonlySet<string>;
  /** Of the items' own classes, those that say the place is a ruin or was destroyed. */
  remains: ReadonlySet<string>;
  /** What the kind reads the uses' classes as. */
  kind: UseTypes;
}

/** A use of worship that names no type: it stands against a span not in worship, and is never reported. */
const WORSHIP_UNTYPED = 'worship';

/**
 * What a use of no worship says on Places of worship: a span not in worship,
 * which the run reports as a condition of the place, never as a use (#3254,
 * ADR-0274).
 */
export const NOT_IN_WORSHIP = 'not-in-worship';

/**
 * A use as the reader reads it: a span not in worship read from use
 * statements (`P366`) alone, none of them a dated class, says so
 * (`fromUseOnly`), since a run asks such a span rather than sets it (#3254).
 */
export type UseRead = SourcedPeriod & { fromUseOnly?: true };

/** What a use of a class says in the kind: its type, a span not in worship, worship of no type, or nothing (undefined). */
function whatOf(cls: string, kind: UseTypes): string | undefined {
  const type = kind.types.get(cls);
  if (type) return type;
  if (!kind.worship) return undefined;
  return kind.worship.has(cls) ? WORSHIP_UNTYPED : NOT_IN_WORSHIP;
}

/** The first year a visit is recorded in, `FIRST_VISIT_YEAR`, whole. */
const FIRST_VISIT_YEAR_DATE: PlaceDate = { year: FIRST_VISIT_YEAR, month: null, day: null, span: null, circa: false };

/** The first day a visit is recorded on: a use must reach it. */
const FIRST_VISIT_DAY = periodOf(FIRST_VISIT_YEAR_DATE).first;

/** A qualifier's time as a date the record holds, cited by the statement it was read from. */
function dateOf(time: QualifierTime | null, use: DatedUse, today: CalendarDay): SourcedDate | null {
  const at = time ? dateOfStatement({ time: time.time, julian: time.julian, circa: false }, today.year) : null;
  return at ? { ...at, property: use.property, statement: statementId(use.statement) } : null;
}

/** Whether a date has come: it begins no later than today. */
const hasCome = (date: PlaceDate, today: CalendarDay): boolean =>
  periodOf(date).first <= periodOf({ ...today, span: null, circa: false }).first;

/**
 * Whether a use's dates leave it before the days a visit is recorded on: its
 * end's last possible day before 1 January 1900, or ended on a day not known
 * and its start's first possible day before then. A use that ended on
 * 1 July 1900 held on a day a visit may be recorded on.
 */
const beforeVisits = (from: PlaceDate | null, until: PlaceDate | null, ended: boolean): boolean =>
  (until ? periodOf(until).last < FIRST_VISIT_DAY : ended && (!from || periodOf(from).first < FIRST_VISIT_DAY));

/** Each day the item says the place was begun (`P571`), which a use that holds today is told against. */
const beginningsOf = (facts: StandingFacts, today: CalendarDay): PlaceDate[] => facts.dated
  .filter((statement) => statement.property === 'P571')
  .flatMap((statement) => dateOfStatement(statement, today.year) ?? []);

/** Whether a use that holds today began with the place: no later than its standing, or on a day it was begun. */
const beganWithThePlace = (from: PlaceDate, stood: readonly SourcedPeriod[], beginnings: readonly PlaceDate[]): boolean => {
  const began = stood[0]?.from;
  return (!!began && !statedAfter(from, began))
    || beginnings.some((day) => !statedAfter(from, day) && !statedAfter(day, from));
};

/**
 * One use as a period, by its dates alone: null where it names none, where a
 * date it states cannot be read or lies ahead (a museum until next year still
 * holds, and no end of it is known), or where it ends before it begins.
 */
function periodOfUse(use: DatedUse, what: string, today: CalendarDay): UseRead | null {
  const from = dateOf(use.from, use, today);
  const until = use.ended ? dateOf(use.until, use, today) : null;
  if ((use.from && !from) || (use.ended && use.until && !until)) return null;
  if (!from && !until) return null;
  if ((from && !hasCome(from, today)) || (until && !hasCome(until, today))) return null;
  if (from && until && statedAfter(from, until)) return null;
  const byUse = what === NOT_IN_WORSHIP && use.property === 'P366' ? { fromUseOnly: true as const } : {};
  return { from, ended: use.ended, until, ending: null, what, useClass: use.cls, ...byUse };
}

/**
 * Whether a use, its statements of one class merged, is kept (the module's
 * list), given the place's standing, the days its item says it was begun,
 * and whether its item says it is a ruin or was destroyed (`remains`).
 */
function kept(
  use: SourcedPeriod, place: { stood: readonly SourcedPeriod[]; beginnings: readonly PlaceDate[]; remains: boolean },
): boolean {
  const { stood, beginnings, remains } = place;
  const { from, until } = use;
  if (beforeVisits(from, until, use.ended)) return false;
  // One that holds today from a day not known says what the place is, as an undated class does.
  if (!use.ended && !from) return false;
  const began = stood[0]?.from;
  const last = stood.at(-1);
  if (until && began && comparePlaceDates(until, began) < 0) return false;
  if (until && last?.ended && last.until && comparePlaceDates(until, last.until) === 0) return false;
  if (!use.ended && remains && (!from || comparePlaceDates(from, FIRST_VISIT_YEAR_DATE) <= 0)) return false;
  return !(!use.ended && from && beganWithThePlace(from, stood, beginnings));
}


/**
 * Whether a use of worship overlaps a span: it begins wholly before the span
 * ends and ends wholly after it begins. A start or an end not known reaches
 * as far as it may, so a span not in worship is kept only where no use of
 * worship can be shown to meet it: Hagia Sophia's mosque since 2020 does not
 * meet the museum until 2020, and overlaps the museum since 2024.
 */
function overlaps(worship: SourcedPeriod, span: SourcedPeriod): boolean {
  const beginsBefore = !worship.from || !span.ended || !span.until || comparePlaceDates(worship.from, span.until) < 0;
  const endsAfter = !worship.ended || !worship.until || !span.from || comparePlaceDates(worship.until, span.from) > 0;
  return beginsBefore && endsAfter;
}

/**
 * Whether two uses of one type meet or overlap: the later begins no later
 * than the earlier ends, or the earlier is open. One that ended on a day not
 * known meets a later one only where both begin on the same day as stated,
 * whichever of the two the list holds first.
 */
function meets(earlier: SourcedPeriod, later: SourcedPeriod): boolean {
  if (!earlier.ended) return true;
  if (!later.from) return false;
  if (!earlier.until) return !!earlier.from && comparePlaceDates(later.from, earlier.from) === 0;
  return comparePlaceDates(later.from, earlier.until) <= 0;
}

/**
 * The last of two ends: the one whose last possible day is later, so an end
 * stated to the year outlasts a day within it, the earlier use's on a tie;
 * either where the other is not known.
 */
function lastEndOf(earlier: SourcedDate | null, later: SourcedDate | null): SourcedDate | null {
  if (!earlier || !later) return earlier ?? later;
  return periodOf(later).last > periodOf(earlier).last ? later : earlier;
}

/**
 * Two uses of one type that meet as one, from the first start to the last
 * end, each cited as its statement gave it: read from use statements alone
 * only where both are.
 */
function merged(earlier: UseRead, later: UseRead): UseRead {
  const { fromUseOnly, ...first } = earlier;
  const both = fromUseOnly && later.fromUseOnly ? { fromUseOnly } : {};
  if (!earlier.ended || !later.ended) return { ...first, ended: false, until: null, ...both };
  return { ...first, until: lastEndOf(earlier.until, later.until), ...both };
}

/**
 * The place's named uses as its item states them, given its standing as the
 * run reports it (`stood`), whether the run reads it in ruins today
 * (`inRuins`), what the run reads uses by (`read`) and the type the run files
 * the place under (`type`), in time order: the one whose start is not known
 * first, its spans not in worship among them. None where every use is that
 * type and no span is read (the module's list).
 */
export function usesOf(
  facts: StandingFacts, stood: readonly SourcedPeriod[], read: UsesRead, today: CalendarDay, inRuins = false, type: string | null = null,
): UseRead[] {
  const remains = inRuins || facts.classes.some((cls) => read.remains.has(cls));
  const place = { stood, beginnings: beginningsOf(facts, today), remains };
  const periods = facts.datedUses.flatMap((use) => {
    const what = read.leftAlone.has(use.cls) ? undefined : whatOf(use.cls, read.kind);
    const period = what === undefined ? null : periodOfUse(use, what, today);
    return period ? [period] : [];
  }).sort(startOrder);
  // Every use of worship the item dates stands against each statement not in worship, kept or not, before
  // those statements are joined: a museum the mosque since 1985 overlaps takes no warehouse before it along.
  const worship = mergedByType(periods.filter((use) => use.what !== NOT_IN_WORSHIP));
  const spans = mergedByType(periods.filter((use) => use.what === NOT_IN_WORSHIP && !worship.some((one) => overlaps(one, use))));
  // Every use of worship stands between two spans, kept or not and typed or not, and is dropped only once they are joined.
  const uses = joinedSpans([...worship, ...spans.filter((use) => kept(use, place))].sort(startOrder))
    .filter((use) => use.what === NOT_IN_WORSHIP || (use.what !== WORSHIP_UNTYPED && kept(use, place)));
  return uses.some((use) => use.what !== type) ? uses : [];
}

/**
 * A list of uses in time order with each run of spans not in worship that
 * follow one another, with no use of worship between them, one span from
 * the first's start, whatever gap lies between them, open where any of them
 * is and else to the last end (`merged`): the Tykocin Synagogue's warehouse
 * from 1941 until 1957 and museum since 1976 are one span since 1941.
 */
function joinedSpans(uses: readonly UseRead[]): UseRead[] {
  const out: UseRead[] = [];
  for (const use of uses) {
    const last = out.at(-1);
    if (last?.what === NOT_IN_WORSHIP && use.what === NOT_IN_WORSHIP) out[out.length - 1] = merged(last, use);
    else out.push(use);
  }
  return out;
}

/**
 * Statements of one type as one use before any rule weighs it, in time
 * order: a mosque from 1453 until 1700 and from 1700 is one since 1453.
 */
function mergedByType(periods: readonly UseRead[]): UseRead[] {
  const out: UseRead[] = [];
  for (const period of periods) {
    const index = out.map((one) => one.what).lastIndexOf(period.what);
    if (index >= 0 && meets(out[index], period)) out[index] = merged(out[index], period);
    else out.push(period);
  }
  return out;
}

/** The roots a place's lifetime is read against, which its reader names: those of a designation, and those that say it went. */
export interface LifetimeRoots {
  designations: readonly string[];
  /** *Ruins* and *destroyed building or structure*. */
  remains: readonly string[];
}

/**
 * What a run reads its items' uses by (`UsesRead`): of the classes their
 * dated uses name, those left alone (`fetchRootsOfClasses`, asked of these
 * few classes and never of the trees) and what the kind reads each other as
 * (`kind`); and of the own classes of the items with a use that holds today,
 * those under the roots of a ruin or a destruction.
 */
export async function usesReader(
  sparql: SparqlFn, facts: ReadonlyMap<string, StandingFacts>, roots: LifetimeRoots, kind: UsesKind,
): Promise<UsesRead> {
  const dated = [...facts.values()].filter((known) => known.datedUses.length > 0);
  const classes = [...new Set(dated.flatMap((known) => known.datedUses.map((use) => use.cls)))];
  // The kind is asked of no class all the same, so Places of worship still reads that no span is stated.
  if (classes.length === 0) return { leftAlone: new Set(), remains: new Set(), kind: await kind(sparql, []) };
  const under = await fetchRootsOfClasses(sparql, classes, [...Object.keys(LEFT_ALONE_ROOTS), ...roots.designations, ...roots.remains]);
  const leftAlone = new Set([...under.keys(), ...classes.filter((cls) => LEFT_ALONE_CLASSES[cls])]);
  const own = [...new Set(dated.filter((known) => known.datedUses.some((use) => !use.ended)).flatMap((known) => known.classes))];
  const remains = new Set((await fetchRootsOfClasses(sparql, own, roots.remains)).keys());
  return { leftAlone, remains, kind: await kind(sparql, classes.filter((cls) => !leftAlone.has(cls))) };
}
