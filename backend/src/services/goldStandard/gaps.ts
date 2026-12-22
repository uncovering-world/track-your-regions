/**
 * The gap register tallied by class (#3294, ADR-0270 decision 5): what the model lacks, counted by how many cities
 * met it and how many facts, so the model's changes are chosen by what recurs rather than by one city.
 *
 * The facts are the subjects' own (`unmodelled`), each under a class of `gold/gap-classes.yaml`; `gold:check` holds
 * the two to each other, and this module only counts.
 */
import { table } from './compare/report.js';
import type { GapClass } from './fileSchema.js';
import { WORLD } from './validate.js';

export interface Gap { fact: string; subject: string; class: string }

export interface GapRow {
  class: string;
  /** what the review settled: the issues that ask the model for it, or that prose says it */
  verdict: string;
  definition: string;
  facts: number;
  /** the cities the class was met in, by name, sorted */
  cities: string[];
  subjects: number;
  /** the first fact of the class, in the order the files are read */
  example: string;
}

/** A subject's city: the folder its key names (`rome/pantheon` is Rome's), or null for `world/`, which holds no city's. */
function cityOf(subject: string): string | null {
  const folder = subject.slice(0, subject.indexOf('/'));
  return folder === WORLD ? null : folder;
}

/** Each defined class with its gaps, the classes met in most cities first, then those with most facts. */
export function tallyGaps(gaps: Gap[], classes: GapClass[]): GapRow[] {
  return classes.map((gapClass) => {
    const { class: name, definition } = gapClass;
    const own = gaps.filter((gap) => gap.class === name);
    return {
      class: name,
      verdict: gapClass.verdict === 'asked' ? `asked in #${gapClass.issues.join(', #')}` : 'prose',
      definition,
      facts: own.length,
      cities: [...new Set(own.map((gap) => cityOf(gap.subject)).filter((city) => city !== null))].sort(),
      subjects: new Set(own.map((gap) => gap.subject)).size,
      example: own[0]?.fact ?? '',
    };
  }).sort((a, b) => b.cities.length - a.cities.length || b.facts - a.facts || a.class.localeCompare(b.class));
}

/** The tally in Markdown: one row a class, then each class's definition. */
export function renderGaps(rows: GapRow[]): string {
  const facts = rows.reduce((sum, row) => sum + row.facts, 0);
  const cities = new Set(rows.flatMap((row) => row.cities));
  return [
    '# What the model cannot hold',
    '',
    `${facts} facts in ${rows.length} ${rows.length === 1 ? 'class' : 'classes'}, met in ${cities.size} ${cities.size === 1 ? 'city' : 'cities'}: ${[...cities].sort().join(', ')}.`,
    '',
    table(['class', 'verdict', 'cities', 'facts', 'subjects', 'met in', 'example'],
      rows.map((row) => [row.class, row.verdict, String(row.cities.length), String(row.facts), String(row.subjects), row.cities.join(', '), row.example])),
    '',
    '## The classes',
    '',
    ...rows.map((row) => `- **${row.class}**: ${row.definition}`),
    '',
  ].join('\n');
}
