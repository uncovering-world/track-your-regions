/**
 * How sure it is which decision each part of a World Heritage site came with
 * (#3562, ADR-0322), from what Jev read of each part and from the order of the
 * parts' numbers.
 *
 * UNESCO numbers the parts of an extended site in the order they came, mostly:
 * the first inscription's, then the first extension's, then the next. So the
 * list is cut once per decision, and a part the articles say little of is told
 * by its neighbours. Mostly is not always: the Andrefana Dry Forests number
 * their one part of 1990 fourth. So each part may stand out of the order, at a
 * small chance (`OUT_OF_ORDER`), and one the articles speak of clearly does.
 *
 * A site was inscribed with something, so where no part of it has left the
 * list, the ways that leave it no part of its first inscription are taken out
 * of the weighing. That makes a year read of a part surer, and never speaks
 * against one: where all the parts are said to have come later, the articles
 * are wrong of one of them and nothing says of which.
 *
 * All the ways to cut the list are weighed, not the likeliest alone, by the
 * forward and backward sums over the parts, and each part's answer is the
 * share of the weight its likeliest year holds. It is taken only from
 * `YEAR_TAKEN_AT` up: below it the year is not known. And a part the articles
 * say nothing of takes a year from the order only between two parts dated the
 * same (`datedYears`): at an end of the list it has one neighbour, and that one
 * may be the part that stands out of the order.
 */

/** The chance a part stands out of the order of the numbers. Measured with `YEAR_TAKEN_AT` (ADR-0322). */
export const OUT_OF_ORDER = 0.05;

/** How sure a part's year has to be to be written. Measured on the sites of `db/world-heritage-extensions/` (ADR-0322). */
export const YEAR_TAKEN_AT = 0.9;

/** The least chance an answer leaves each decision, since Jev's word for certain is sometimes wrong. */
const FLOOR = 0.01;

/** What was read of one part. */
export interface PartEvidence {
  /** The years it may have joined in (`numbering.ts`, and what the runs saw of the list). */
  years: readonly number[];
  /** The share the articles give each year; the years it does not name have none. Null where nothing was read. */
  said: Readonly<Record<number, number>> | null;
  /** The share given to a decision UNESCO's years do not name. */
  other?: number;
}

/** A part's likeliest year, null for a decision UNESCO's years do not name, and how sure it is. */
export interface YearRead {
  year: number | null;
  sure: number;
}

export interface CutOptions {
  /** The numbers speak of a decision UNESCO's years do not name (`NumberReading.unnamed`). */
  unnamed: boolean;
  /** The parts stand in the order of their numbers; false where two share one number. */
  ordered: boolean;
  /** Every part the site was inscribed with is among those read: none has left the list. */
  whole: boolean;
  outOfOrder?: number;
}

const sum = (row: readonly number[]): number => row.reduce((total, one) => total + one, 0);

/** The logarithm of the sum of what `logs` are the logarithms of: a long list's weights are too small to be added as they are. */
function logSum(logs: readonly number[]): number {
  const most = Math.max(...logs);
  if (most === -Infinity) return most;
  return most + Math.log(sum(logs.map((one) => Math.exp(one - most))));
}

/** What one part's evidence gives each decision, adding up to one: `null` among `decisions` is one UNESCO's years do not name. */
function shares({ years, said, other = 0 }: PartEvidence, decisions: readonly (number | null)[]): number[] {
  const unnamed = decisions.filter((year) => year === null).length;
  const given = decisions.map((year) => (year === null ? other / unnamed : said?.[year] ?? 0));
  const unsaid = Math.max(0, 1 - sum(given));
  const total = sum(given) + unsaid;
  const possible = decisions.map((year) => year === null ? years.length > 1 : years.includes(year));
  const raw = given.map((share, at) => (possible[at]
    ? (1 - FLOOR) * (share + unsaid / decisions.length) / total + FLOOR / decisions.length : 0));
  const kept = sum(raw);
  return kept > 0 ? raw.map((share) => share / kept) : decisions.map(() => 1 / decisions.length);
}

interface Weighed {
  /** By part and decision, the weight of every cut that gives the part to it, adding up to one a part. */
  byPart: number[][];
  /** The logarithm of the weight of all the cuts. */
  weight: number;
}

/** Every way to cut the list weighed: the parts' decisions never go back along it, save for a part out of the order. */
function weigh(parts: readonly number[][], outOfOrder: number): Weighed {
  const decisions = parts[0].length;
  const stray = outOfOrder / decisions;
  // What a part says for the place in the order it stands at, itself perhaps out of it.
  const inPlace = parts.map((part) => part.map((share) => Math.log((1 - outOfOrder) * share + stray * sum(part))));
  const none = parts[0].map(() => 0);
  const before: number[][] = [];
  let reached = none;
  for (const row of inPlace) {
    before.push(reached);
    const here = reached.map((log, at) => log + row[at]);
    reached = here.map((_log, at) => logSum(here.slice(0, at + 1)));
  }
  const byPart: number[][] = [];
  let after = none;
  for (let part = parts.length - 1; part >= 0; part -= 1) {
    const place = before[part].map((log, at) => log + after[at]);
    const placed = logSum(place);
    const given = parts[part].map((share, at) => share * ((1 - outOfOrder) * Math.exp(place[at] - placed) + stray));
    const total = sum(given);
    byPart[part] = given.map((share) => share / total);
    const here = after.map((log, at) => log + inPlace[part][at]);
    after = here.map((_log, at) => logSum(here.slice(at)));
  }
  return { byPart, weight: reached[decisions - 1] };
}

/** The year the articles give a part the most of, null for a decision UNESCO's years do not name; undefined where they give none. */
function readMost({ said, other = 0 }: PartEvidence): number | null | undefined {
  const given = [{ year: null as number | null, share: other }, ...Object.entries(said ?? {}).map(([year, share]) => ({ year: Number(year), share }))];
  const most = Math.max(...given.map(({ share }) => share));
  return most > 0 ? given.find(({ share }) => share === most)?.year : undefined;
}

/** Each part weighed alone, where the numbers give no order. */
function weighAlone(parts: readonly number[][]): Weighed {
  return {
    byPart: parts.map((part) => part.map((share) => share / sum(part))),
    weight: parts.reduce((total, part) => total + Math.log(sum(part)), 0),
  };
}

/**
 * The weighing `all` without the ways that give no part to the first
 * inscription: what those weigh is taken off what all of them do.
 */
function withAnOriginal(parts: readonly number[][], all: Weighed, weighed: (some: readonly number[][]) => Weighed): number[][] {
  const later = parts.map(([_original, ...rest]) => [0, ...rest]);
  // A part that can only be of the first inscription settles it.
  if (later.some((part) => sum(part) === 0)) return all.byPart;
  const none = weighed(later);
  const share = Math.exp(none.weight - all.weight);
  if (share > 1 - 1e-9) return all.byPart;
  return all.byPart.map((row, part) => row.map((one, at) => Math.max(0, one - share * none.byPart[part][at]) / (1 - share)));
}

/**
 * Each part's likeliest year and how sure it is, for the parts in the order
 * their numbers give, of a site decided on in `years`.
 */
export function readCuts(parts: readonly PartEvidence[], years: readonly number[], options: CutOptions): YearRead[] {
  if (parts.length === 0) return [];
  // A decision UNESCO's years leave out may stand after any of them.
  const decisions = years.flatMap((year): (number | null)[] => (options.unnamed ? [year, null] : [year]));
  const evidence = parts.map((part) => shares(part, decisions));
  const weighed = options.ordered
    ? (some: readonly number[][]) => weigh(some, options.outOfOrder ?? OUT_OF_ORDER) : weighAlone;
  const all = weighed(evidence);
  const byPart = options.whole ? withAnOriginal(evidence, all, weighed) : all.byPart;
  return byPart.map((row, part) => {
    const own = readMost(parts[part]);
    const named = years.map((year) => {
      const at = decisions.indexOf(year);
      return { year: year as number | null, sure: own === undefined || own === year ? row[at] : Math.min(row[at], all.byPart[part][at]) };
    });
    const other = { year: null, sure: Math.max(0, 1 - sum(named.map((one) => one.sure))) };
    return named.reduce((best, one) => (one.sure > best.sure ? one : best), other);
  });
}

/** Whether the articles leave the part unsaid more likely than not. */
const isSilent = ({ said, other = 0 }: PartEvidence): boolean => sum(Object.values(said ?? {})) + other < 0.5;

/**
 * The year each part is given, from `takenAt` up, by its reading: null where
 * it is not sure enough, where it is a decision UNESCO's years do not name,
 * and for a part the articles say nothing of that does not stand between two
 * parts they date the same.
 */
export function datedYears(parts: readonly PartEvidence[], read: readonly YearRead[], takenAt = YEAR_TAKEN_AT): (number | null)[] {
  const taken = read.map(({ year, sure }) => (sure >= takenAt ? year : null));
  const spoken = parts.map((part, at) => ({ at, settled: part.years.length === 1 || !isSilent(part) })).filter(({ settled }) => settled);
  return taken.map((year, at) => {
    if (year === null || parts[at].years.length === 1 || !isSilent(parts[at])) return year;
    const before = spoken.filter((one) => one.at < at).at(-1);
    const after = spoken.find((one) => one.at > at);
    return before && after && taken[before.at] === year && taken[after.at] === year ? year : null;
  });
}
