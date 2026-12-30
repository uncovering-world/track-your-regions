/**
 * Whether a place stands and whether its source lists it, on the days a read
 * asks about: today, or a past span (ADR-0217 decisions 4 to 7, ADR-0283
 * decision 2.4). One question each, and the days are an argument every caller
 * hands over, so a list, its count, its sections and its marks answer for the
 * same date.
 *
 * | question | a place | its membership in a kind |
 * |---|---|---|
 * | does it stand? | `placeStandsSql` | `standsSql` |
 * | does its source list it? | | `listedSql` |
 *
 * What a list, a count or a section holds is made of these in `membership.ts`
 * (`shownSql`, `placeShownSql`, `noLongerSql`).
 *
 * Today reads what the schema derives from the periods and keeps on the row:
 * `stands_today`, `gone` and `source_membership`. They are not the past rule
 * asked of today's date: a period that ended this year may cover any day of
 * the year, and the place it was of does not stand today. A past span reads
 * the periods by their outer days, so a date that does not settle the question
 * offers the place, and a place with no period stood, and was listed, at every
 * date.
 *
 * **Spelled here alone**: `stands_today`, a read of a standing period
 * (`says = 'stood'`) and a read of `record_listings` in any other module fail
 * the backend lint, but for the modules `eslint.config.mjs` names with a
 * reason.
 */

/** The days of a read of today's catalogue. */
export const TODAY = 'today';

/**
 * The days a read as of a past date asks about (ADR-0217 decision 6, #2653):
 * two int expressions, the first and the last day the date may be, in the
 * count `date_first` and `date_last` order days by. A traveller's year is
 * every day of it (`yearDaysSql`, `readerPredicates.ts`).
 */
export interface PastDays {
  first: string;
  last: string;
}

/** The days a read asks about. */
export type ReadDays = typeof TODAY | PastDays;

/**
 * A period that says the place, or its membership in a kind, stood (ADR-0217
 * decision 5): the only periods a place's end is read from, and what a card's
 * dates line says it was built and rebuilt by. `alias` is the `place_periods`
 * alias.
 */
export function stoodPeriodSql(alias: string): string {
  return `${alias}.says = 'stood'`;
}

/** Whose standing is asked: a place, by an expression of its id, and the kind it is asked in, or the place's own. */
interface Standing {
  place: string;
  kind: string | null;
}

const placeOf = (membership: string): Standing => ({ place: `${membership}.experience_id`, kind: null });
const inKindOf = (membership: string): Standing => ({ place: `${membership}.experience_id`, kind: `${membership}.kind_id` });

/** The stood periods of one standing, as the FROM item `p`: those that name no kind, or the kind's own. */
function stoodAtSql({ place, kind }: Standing, p: string): string {
  const ofLevel = kind === null ? `${p}.kind_id IS NULL` : `${p}.kind_id = ${kind}`;
  return `place_periods ${p} WHERE ${p}.experience_id = ${place} AND ${ofLevel} AND ${stoodPeriodSql(p)}`;
}

/**
 * No stood period, or one that may meet the days by its outer days. Two
 * `EXISTS` rather than a function of the schema: one whose body holds a
 * subquery is never inlined, and called, it was asked of every place in the
 * catalogue (the United Kingdom's list as of 2015 took 245 ms, against 54 ms
 * spelled out).
 */
const mayHaveStoodSql = (standing: Standing, days: PastDays): string =>
  `(NOT EXISTS (SELECT 1 FROM ${stoodAtSql(standing, 'sp')})
    OR EXISTS (SELECT 1 FROM ${stoodAtSql(standing, 'sp')}
                 AND period_meets(sp.from_first, sp.ended, sp.until_last, ${days.first}, ${days.last})))`;

/** A stood period ended before the days. */
const endedBeforeSql = (standing: Standing, days: PastDays): string =>
  `EXISTS (SELECT 1 FROM ${stoodAtSql(standing, 'gp')} AND gp.ended AND gp.until_last < ${days.first})`;

/** No stood period, or one that may have begun by the last of the days: a start not known counts as begun. */
const begunSql = (standing: Standing, days: PastDays): string =>
  `(NOT EXISTS (SELECT 1 FROM ${stoodAtSql(standing, 'bp')})
           OR EXISTS (SELECT 1 FROM ${stoodAtSql(standing, 'bp')}
                        AND (bp.from_first IS NULL OR bp.from_first <= ${days.last})))`;

/**
 * The place stands on the days. `place` is the `experiences` alias. Hides one
 * that is gone (`experiences.gone`), whether its run read it so (Nelson's
 * Pillar, blown up in 1966) or a curator judged it lost (the Kakhovka Dam),
 * and one whose opening day is still ahead (the Jeddah Tower, which is not
 * gone). A dated trip is held to the same rule of a past span
 * (`trip_misfit()`, `db/init/12-visits.sql`), and `pastLists.db.test.ts`
 * holds the two to one answer.
 *
 * Written as a fragment rather than a boolean because it goes into queries
 * that build their WHERE by concatenation, and the one that forgets it is the
 * one that offers a demolished building as a destination. Returned bare,
 * without a leading `AND`: some callers push it into a conditions array and
 * some append it to a WHERE.
 */
export function placeStandsSql(place: string, days: ReadDays): string {
  return days === TODAY ? `${place}.stands_today` : mayHaveStoodSql({ place: `${place}.id`, kind: null }, days);
}

/**
 * The membership stands on the days in its kind: its place stands, and its
 * kind's own standing has not ended (ADR-0217 decision 5). The Rodin Gallery's
 * as an art museum ended on 31 August 2016, while the building stands. So a
 * read that asks a membership's standing never asks its place's beside it.
 * `membership` is the `source_records` alias.
 */
export function standsSql(membership: string, days: ReadDays): string {
  return days === TODAY ? `${membership}.stands_today`
    : `(${mayHaveStoodSql(placeOf(membership), days)} AND ${mayHaveStoodSql(inKindOf(membership), days)})`;
}

/**
 * The membership is gone as of the days: its place, or its standing in the
 * kind, had ended and does not stand on them. As of 1980 the Cathedral of
 * Christ the Saviour, destroyed in 1931 and rebuilt in 2000. A level whose
 * every standing begins after the days was not there yet, so the membership is
 * not gone, and is on no screen: the Sydney Opera House as of 1960, and the
 * Royal Castle in Warsaw as an art museum, which it is from 1984, both as of
 * 1950, after the castle was destroyed in 1944, and as of 1980, once it was
 * rebuilt. No art museum was lost in 1944.
 */
export function goneSql(membership: string, days: ReadDays): string {
  if (days === TODAY) return `${membership}.gone`;
  const [place, kind] = [placeOf(membership), inKindOf(membership)];
  return `(${begunSql(place, days)} AND ${begunSql(kind, days)}
          AND ((NOT ${mayHaveStoodSql(place, days)} AND ${endedBeforeSql(place, days)})
               OR (NOT ${mayHaveStoodSql(kind, days)} AND ${endedBeforeSql(kind, days)})))`;
}

/**
 * Whether the membership `alias` is of a kind whose list is kept outside the
 * catalogue (`experience_kinds.list_kept_outside`, ADR-0217 decision 4): World
 * Heritage, whose list UNESCO keeps. Such a list dates its listings, and a
 * place that left it is in the section of what is no longer listed (decision
 * 7): Liverpool, delisted on 21 July 2021, under "No longer listed" in the
 * United Kingdom's World Heritage Sites. A membership of a kind the catalogue
 * fills by its own rule leaves its list in no section when it is no longer
 * listed (ADR-0224 decision 1). Read where a reader, or the card that asks a
 * curator about it, says which of the two it is.
 */
export function listKeptOutsideSql(alias = 'm'): string {
  // Uncorrelated, so the planner reads the kinds once per statement (a hashed
  // subplan), not once per membership row of a page.
  return `${alias}.kind_id IN (SELECT id FROM experience_kinds WHERE list_kept_outside)`;
}

/** The listing periods of record `alias`, as the FROM item `rl`. */
const listingsOfSql = (alias: string) => `record_listings rl WHERE rl.record_id = ${alias}.id`;

/**
 * The membership's source lists it on the days (ADR-0217 decision 4): today by
 * `source_membership`, which the schema derives from its listing periods.
 * Liverpool – Maritime Mercantile City is not listed in World Heritage Sites
 * since 21 July 2021, while the place stands: it is listed as of 2015 and of
 * 2021, and not of 2022. As of a past span, a list kept outside the catalogue
 * is read by its listing periods' outer days, and a kind the catalogue fills
 * by its own rule by today's listing, since the catalogue's own curation is
 * not history (ADR-0224 decision 1): an art museum a run no longer finds was
 * not on a list in 1980 either. `membership` is the `source_records` alias.
 */
export function listedSql(membership: string, days: ReadDays): string {
  if (days === TODAY) return `${membership}.source_membership = 'present'`;
  return `((${listKeptOutsideSql(membership)}
           AND (NOT EXISTS (SELECT 1 FROM ${listingsOfSql(membership)})
                OR ${listingMeetsSql(membership, days)}))
          OR (NOT ${listKeptOutsideSql(membership)} AND ${listedSql(membership, TODAY)}))`;
}

/** A listing of record `alias` had ended before the past days: Liverpool's, read as of 2023. */
export function delistedBeforeSql(alias: string, days: PastDays): string {
  return `EXISTS (SELECT 1 FROM ${listingsOfSql(alias)} AND rl.ended AND rl.until_last < ${days.first})`;
}

/** A listing of record `alias` begins after the past days: Machu Picchu's of 1983, read as of 1980. */
export function listedAfterSql(alias: string, days: PastDays): string {
  return `EXISTS (SELECT 1 FROM ${listingsOfSql(alias)} AND rl.from_first > ${days.last})`;
}

/** A listing of record `alias` may meet the past days, by its outer days. */
const listingMeetsSql = (alias: string, days: PastDays): string =>
  `EXISTS (SELECT 1 FROM ${listingsOfSql(alias)}
                             AND period_meets(rl.from_first, rl.ended, rl.until_last, ${days.first}, ${days.last}))`;

/**
 * The line `line`, a part's record in its site, was not the site's on the past
 * days and joined it after them (#2662, #3775): the Church of Colònia Güell's
 * in Works of Antoni Gaudí, of 2005, read as of 1995. One with no listing, or
 * whose start is not known, never says so. `listedSql` does not answer for a
 * line: it asks the kind, and a line is in none.
 */
export function listedOnlyAfterSql(line: string, days: PastDays): string {
  return `(${listedAfterSql(line, days)} AND NOT ${listingMeetsSql(line, days)})`;
}

/**
 * The ended period `period` is one that left the place, its membership in the
 * kind, or the membership's listing (`what`) not standing or not listed on the
 * days: what a section's mark names the end by (`noLongerMarkSql`). Asked of a
 * period that has ended, which the caller's statement says.
 */
export function endedOnSql(
  what: 'place' | 'kind' | 'listing', period: string, { place, membership }: { place: string; membership: string }, days: ReadDays,
): string {
  if (days === TODAY) {
    return { place: `${place}.gone`, kind: `${membership}.gone`, listing: `${membership}.source_membership = 'former'` }[what];
  }
  const still = { place: placeStandsSql(place, days), kind: standsSql(membership, days), listing: listedSql(membership, days) }[what];
  return `${period}.until_last < ${days.first} AND NOT ${still}`;
}
