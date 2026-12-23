/**
 * The differences of every city's comparison read together, by cause (#3473, ADR-0270 decision 5): what the catalogue
 * has wrong in one city is one record, and what it has wrong in twelve is a cause that an issue owns.
 *
 * The causes are written by hand in `gold/findings.yaml`, each with the differences it takes. A difference goes to the
 * first cause that takes it, so the narrow causes stand above the wide ones. This module counts them, holds the counts
 * to those of the last reading, and names each group of differences no cause takes.
 */
import { isDeepStrictEqual } from 'node:util';
import { table, type CityReport } from './compare/report.js';
import type { DifferenceOutcome, Finding, FindingsRead, Selector } from './fileSchema.js';
import type { GoldSubject } from './validate.js';

/** A subject the catalogue lacks, or a field of one on which the two sides are not the same. */
export interface Difference {
  city: string;
  /** the gold subject's key */
  subject: string;
  sort: 'place' | 'work';
  /** the subject's kinds, or for a field of a kind that kind alone */
  kinds: string[];
  /** whether the product has one of the subject's kinds */
  live: boolean;
  /** the field, `kinds`, or `found` for a subject that is missing or held in another shape */
  field: string;
  outcome: DifferenceOutcome;
  gold: string;
  catalogue: string;
}

/** A group without a cause is owed one from this many differences, in this many cities; a smaller one is single records. */
export const GROUP_FACTS = 5;
export const GROUP_CITIES = 2;

/** A city's differences, out of its report. */
export function differencesOf(report: CityReport, subjects: Map<string, GoldSubject>): Difference[] {
  const { alignment, liveKinds, city } = report;
  const base = (subject: GoldSubject): Pick<Difference, 'city' | 'subject' | 'sort' | 'kinds' | 'live'> => {
    const kinds = Object.keys(subject.data.kinds ?? {});
    const sort = subject.data.subject;
    return { city, subject: subject.key, sort, kinds, live: kinds.some((kind) => liveKinds[sort].has(kind)) };
  };
  const out: Difference[] = [
    ...alignment.missing.map(({ gold, near }): Difference => ({
      ...base(gold), field: 'found', outcome: 'missing', gold: '', catalogue: near.map((held) => held.catalogue.name).join('; '),
    })),
    ...alignment.otherShape.map(({ gold, why }): Difference => ({ ...base(gold), field: 'found', outcome: 'other shape', gold: '', catalogue: why })),
  ];
  for (const field of [report.kinds, ...report.fields]) {
    for (const { gold, outcome, goldSays, catalogueSays } of field.cases) {
      if (outcome === 'agree') continue;
      // a kind's own field is recorded as "<subject> in <kind>"
      const [slug, kind] = gold.split(' in ') as [string, string | undefined];
      const own = base(subjects.get(`${city}/${slug}`)!);
      out.push({ ...own, ...(kind ? { kinds: [kind] } : {}), field: field.name, outcome, gold: goldSays, catalogue: catalogueSays });
    }
  }
  return out;
}

/** Whether each part the selector names holds; a part it leaves out holds always. */
function takes(selector: Selector, difference: Difference): boolean {
  const { field, outcome, kinds, live, sort, gold = '', catalogue = '', subjects } = selector;
  const parts = [
    field === difference.field,
    outcome.includes(difference.outcome),
    !kinds || kinds.some((kind) => difference.kinds.includes(kind)),
    live === undefined || live === difference.live,
    !sort || sort === difference.sort,
    difference.gold.includes(gold),
    difference.catalogue.includes(catalogue),
    !subjects || subjects.includes(difference.subject),
  ];
  return parts.every(Boolean);
}

export interface Group { name: string; differences: Difference[] }

export interface Review {
  /** each cause with what it takes, in the file's order */
  causes: { finding: Finding; differences: Difference[] }[];
  /** what no cause takes, by field and outcome, the groups met in most cities first */
  without: Group[];
}

const citiesOf = (differences: Difference[]): string[] => [...new Set(differences.map((one) => one.city))].sort();

/** Each difference under the first cause that takes it. */
export function review(differences: Difference[], findings: Finding[]): Review {
  const causes = findings.map((finding) => ({ finding, differences: [] as Difference[] }));
  const groups = new Map<string, Difference[]>();
  for (const difference of differences) {
    const cause = causes.find(({ finding }) => finding.match.some((selector) => takes(selector, difference)));
    if (cause) cause.differences.push(difference);
    else {
      const name = `${difference.field}, ${difference.outcome}`;
      groups.set(name, [...groups.get(name) ?? [], difference]);
    }
  }
  const without = [...groups].map(([name, held]) => ({ name, differences: held }))
    .sort((a, b) => citiesOf(b.differences).length - citiesOf(a.differences).length || b.differences.length - a.differences.length || a.name.localeCompare(b.name));
  return { causes, without };
}

/** The groups that are no single records, so each is owed a cause. */
export function owedACause(read: Review): Group[] {
  return read.without.filter(({ differences }) => differences.length >= GROUP_FACTS && citiesOf(differences).length >= GROUP_CITIES);
}

/** The reading to keep: what each cause counts, city by city. A reading that counts the same keeps its day. */
export function readingOf(read: Review, cities: string[], when: string, last?: FindingsRead): FindingsRead {
  const reading: FindingsRead = {
    read: when,
    cities: [...cities].sort(),
    causes: Object.fromEntries(read.causes.map(({ finding, differences }) => [finding.cause, {
      facts: differences.length,
      subjects: new Set(differences.map((one) => one.subject)).size,
      cities: Object.fromEntries(citiesOf(differences).map((city) => [city, differences.filter((one) => one.city === city).length])),
    }])),
    without_cause: read.without.reduce((sum, group) => sum + group.differences.length, 0),
  };
  return last && isDeepStrictEqual({ ...reading, read: last.read }, last) ? last : reading;
}

const verdictOf = (finding: Finding): string => {
  if (finding.verdict === 'asked') return finding.issues.map((issue) => `#${issue}`).join(', ');
  return finding.verdict === 'kinds' ? 'the ranking of the kinds' : 'accepted';
};

const EXAMPLES = 5;

/** A few subjects of a group, one a city as far as they go. */
function examplesOf(differences: Difference[]): string {
  const byCity = citiesOf(differences).map((city) => [...new Set(differences.filter((one) => one.city === city).map((one) => one.subject))]);
  const picked: string[] = [];
  for (let at = 0; picked.length < EXAMPLES && byCity.some((held) => held.length > at); at += 1) {
    picked.push(...byCity.flatMap((held) => (held[at] === undefined ? [] : [held[at]!])));
  }
  return picked.slice(0, EXAMPLES).join(', ');
}

/** What moved since the last reading, in a cell. */
function movedSince(cause: string, facts: number, last?: FindingsRead): string {
  const before = last?.causes[cause]?.facts;
  if (before === undefined) return 'new';
  if (before === facts) return '—';
  return facts === 0 ? `closed, was ${before}` : `was ${before}`;
}

/** The review in Markdown: the causes and what moved, then what is owed a cause, then the single records. */
export function renderReview(read: Review, cities: string[], last?: FindingsRead): string {
  const owed = new Set(owedACause(read));
  const facts = (differences: Difference[]): string[] => [
    String(differences.length), String(new Set(differences.map((one) => one.subject)).size), String(citiesOf(differences).length),
  ];
  const cases = (group: Group): string => table(['gold', 'the gold says', 'the catalogue says'],
    group.differences.map((one) => [one.subject, one.gold || '—', one.catalogue || '—']));
  const single = read.without.filter((group) => !owed.has(group));
  return [
    `# The gold standard's findings, over ${cities.length} cities`,
    '',
    last ? `Held against the reading of ${last.read}. New cities: ${cities.filter((city) => !last.cities.includes(city)).join(', ') || 'none'}.` : 'No earlier reading.',
    '',
    table(['cause', 'owner', 'facts', 'since', 'subjects', 'cities', 'examples'], read.causes.map(({ finding, differences }) => [
      finding.cause, verdictOf(finding), String(differences.length), movedSince(finding.cause, differences.length, last), ...facts(differences).slice(1), examplesOf(differences),
    ])),
    '',
    `## Owed a cause (${GROUP_FACTS} differences or more, in ${GROUP_CITIES} cities or more)`,
    '',
    ...(owed.size === 0 ? ['None.', ''] : [...owed].flatMap((group) => [`### ${group.name}: ${group.differences.length}`, '', cases(group), ''])),
    '## Single records',
    '',
    ...(single.length === 0 ? ['None.', ''] : single.flatMap((group) => [`### ${group.name}: ${group.differences.length}`, '', cases(group), ''])),
  ].join('\n');
}
