/**
 * How well the year an article says a place was finished agrees with the gold
 * standard of the reference cities (#3477, ADR-0362). Nothing is asked here:
 * the answers are read once and judged.
 *
 * The cities are split in two, every other one of their alphabet, and a
 * question is chosen on the first half and judged on the second, so it is
 * never judged by what it was chosen on.
 */

import { yearFinished, type NamedYear, type YearAnswer } from '../../jev/articleYearQuestion.js';
import { endsAgree } from '../../goldStandard/edtf.js';
import { statementsOf } from '../../goldStandard/fileSchema.js';
import type { GoldSubject } from '../../goldStandard/validate.js';
import { contradicted, supersedes } from './rule.js';

/** What the gold says of one place: the year it stands from, and its other dates of building. */
export interface GoldPlace {
  item: string;
  city: string;
  /** As the gold writes a date: `1617`, `161X`, `-0250`. */
  from: string;
  /** When its works ended, and its other standings, uses and foundings began. */
  stages: string[];
  /** When its works began. */
  began: string[];
}

/**
 * How an answer stands to the gold: its year, within two years of it, another
 * stage of the building the gold dates, the year its works began, or none.
 */
export type Verdict = 'right' | 'near' | 'stage' | 'began' | 'wrong';
export type Verdicts = Record<Verdict, number>;

/** How far from the gold's year an answer is still near it. */
const NEAR = 2;

/** One end of a dated statement, where it gives one. */
const endsOf = (statements: readonly unknown[], end: 'from' | 'until'): string[] => statements.flatMap((one) => {
  const date = typeof one === 'object' && one !== null ? (one as Record<string, unknown>)[end] : undefined;
  return date === undefined || date === null || date === '' ? [] : [String(date)];
});

/** The start the gold gives the place as it stands: of its period not ended, else of its first. */
function standingFrom(stood: readonly unknown[]): string | undefined {
  const open = stood.find((one) => endsOf([one], 'from').length > 0 && (one as Record<string, unknown>).until === undefined);
  return endsOf([open ?? stood[0]], 'from')[0];
}

/** The gold's places with an item and a start, each item once. */
export function goldPlaces(subjects: Iterable<GoldSubject>): GoldPlace[] {
  const out = new Map<string, GoldPlace>();
  for (const { city, data } of subjects) {
    if (data.subject !== 'place') continue;
    const said = (field: string) => statementsOf((data.statements as Record<string, unknown> | undefined)?.[field]);
    const [id] = statementsOf((data.ids as Record<string, unknown> | undefined)?.wikidata);
    const item = typeof id === 'object' && id !== null ? (id as Record<string, unknown>).value : id;
    const from = standingFrom(said('stood'));
    if (typeof item !== 'string' || from === undefined || out.has(item)) continue;
    const founded = said('founded').flatMap((one) => endsOf([one], 'from').concat(typeof one === 'object' && one !== null && 'value' in one ? [String(one.value)] : []));
    out.set(item, {
      item, city, from, began: endsOf(said('construction'), 'from'),
      stages: [...endsOf(said('construction'), 'until'), ...endsOf(said('stood'), 'from'), ...endsOf(said('use'), 'from'), ...founded],
    });
  }
  return [...out.values()];
}

/** A year as the gold writes a date. */
function written({ year, decade }: NamedYear): string {
  const digits = String(Math.abs(year)).padStart(4, '0');
  return (year < 0 ? '-' : '') + (decade ? `${digits.slice(0, 3)}X` : digits);
}

/** The year a written date is counted by: a decade's middle, a century's too. */
const counted = (date: string): number => Number(date.replace(/X/g, '5').slice(0, date.startsWith('-') ? 5 : 4));

/** How a year stands to what the gold says of the place. */
export function verdictOn(gold: GoldPlace, said: NamedYear): Verdict {
  const date = written(said);
  if (endsAgree(gold.from, date)) return 'right';
  if (Math.abs(counted(date) - counted(gold.from)) <= NEAR) return 'near';
  if (gold.stages.some((stage) => endsAgree(stage, date))) return 'stage';
  return gold.began.some((start) => endsAgree(start, date)) ? 'began' : 'wrong';
}

/** An answer, and the years the article's categories name, where they are known (`yearsFiled`). */
export interface MeasuredAnswer extends YearAnswer {
  filed?: readonly number[];
}

/** The start the source gives each item's place: absent for a place it does not hold, null for one with no start. */
export type SourceStarts = ReadonlyMap<string, number | null>;

/** The answers sure enough to count, and what they would change, each judged by the gold. */
export interface Measured {
  /** Places asked about. */
  asked: number;
  all: Verdicts;
  /** Of them, where the source gives no start. */
  noStart: Verdicts;
  /** And where it gives one the article's takes the place of: as the source has it, and as the article does. */
  earlier: { source: Verdicts; article: Verdicts };
}

const none = (): Verdicts => ({ right: 0, near: 0, stage: 0, began: 0, wrong: 0 });

/** Judge the answers of `places` at `line`. */
export function measure(places: readonly GoldPlace[], answers: ReadonlyMap<string, MeasuredAnswer>, starts: SourceStarts, line?: number): Measured {
  const out: Measured = { asked: 0, all: none(), noStart: none(), earlier: { source: none(), article: none() } };
  for (const gold of places) {
    const answer = answers.get(gold.item);
    if (!answer) continue;
    out.asked += 1;
    const said = yearFinished(answer, line);
    if (!said || contradicted(said, answer.filed ?? [])) continue;
    const verdict = verdictOn(gold, said);
    out.all[verdict] += 1;
    const start = starts.get(gold.item);
    if (start === null) out.noStart[verdict] += 1;
    if (typeof start !== 'number' || !supersedes(said, start)) continue;
    out.earlier.article[verdict] += 1;
    out.earlier.source[verdictOn(gold, { year: start, decade: false })] += 1;
  }
  return out;
}

/** The places of every other city of the alphabet, from its first (`chosen`) or its second (`judged`), among those with an answer. */
export function halves(places: readonly GoldPlace[], answered: (item: string) => boolean): { chosen: GoldPlace[]; judged: GoldPlace[] } {
  const asked = places.filter(({ item }) => answered(item));
  const cities = [...new Set(asked.map(({ city }) => city))].sort();
  const half = (odd: number) => asked.filter(({ city }) => cities.indexOf(city) % 2 === odd);
  return { chosen: half(0), judged: half(1) };
}
