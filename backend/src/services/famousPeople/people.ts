/**
 * Whose life a marker may enter the catalogue on (ADR-0277): the people of
 * `db/famous-people/people.jsonl`, each on the world list or the local one.
 * The lists are committed data, computed outside the repository once a year,
 * so this reader is what refuses a wrong line: it collects every problem with
 * its line and throws them together, and a run that reads a refused file fails
 * by that name and removes nothing.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { findRepoRoot } from '../../db/repoRoot.js';

/** What every one of the three files says of a person: the item and the name a marker is named by. */
export const personSchema = z.strictObject({
  wikidata: z.string().regex(/^Q[1-9]\d*$/),
  name: z.string().min(1).refine(name => name === name.trim(), 'has spaces around it'),
});

/** `world`: read nearly everywhere. `local`: honoured at three or more places near their birthplace. */
export const listedPersonSchema = personSchema.extend({ list: z.enum(['world', 'local']) });
export type ListedPerson = z.infer<typeof listedPersonSchema>;

const FILE = join('db', 'famous-people', 'people.jsonl');

/** One line of the file as a person, or why it is none. */
function lineOf(text: string): { person: ListedPerson } | { refused: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { refused: 'is not JSON' };
  }
  const read = listedPersonSchema.safeParse(value);
  if (read.success) return { person: read.data };
  return { refused: read.error.issues.map(issue => `${issue.path.join('.')} ${issue.message}`.trim()).join('; ') };
}

/** The people of the file's text, or a throw naming every line it refuses. */
export function peopleOf(text: string): ListedPerson[] {
  const read = text.trimEnd().split('\n').map(lineOf);
  const refused = read.flatMap((line, i) => ('refused' in line ? [`line ${i + 1}: ${line.refused}`] : []));
  if (refused.length > 0) throw new Error(`${FILE} is not in its form: ${refused.slice(0, 20).join(' | ')}`);
  return read.flatMap(line => ('person' in line ? [line.person] : []));
}

/** Everyone listed, by their item. */
export function readFamousPeople(): Map<string, ListedPerson> {
  const people = peopleOf(readFileSync(join(findRepoRoot(), FILE), 'utf8'));
  return new Map(people.map(person => [person.wikidata, person]));
}
