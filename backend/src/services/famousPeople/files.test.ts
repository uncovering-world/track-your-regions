/**
 * The lists of famous people (`db/famous-people/`, ADR-0277) are computed outside the
 * repository and committed as data, so this spec is what stands between a wrong line and
 * the markers that enter the catalogue on it. A refused line is named by its item and field.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { repoFile } from '../../testSupport/repoFile.js';

/** The day the lists were computed: a new computation moves it with the files. */
const COMPUTED = '2026-12-22';
/** Two years before `COMPUTED`: whoever died on that day or earlier waits no longer (ADR-0277 decision 3). */
const WAITED_ENOUGH = `${Number(COMPUTED.slice(0, 4)) - 2}${COMPUTED.slice(4)}`;

const person = z.strictObject({
  wikidata: z.string().regex(/^Q[1-9]\d*$/),
  name: z.string().min(1).refine(name => name === name.trim(), 'has spaces around it'),
});
const listed = person.extend({ list: z.enum(['world', 'local']) });
const leftOutPerson = person.extend({ reason: z.enum(['crime', 'no-place-to-visit', 'honoured-nowhere']) });
const waitingPerson = person.extend({
  died: z.iso.date().refine(died => died > WAITED_ENOUGH && died <= COMPUTED, 'is not within the two years before the lists were computed'),
});

type Person = z.infer<typeof person>;

function rawLines(file: 'people' | 'left-out' | 'waiting'): unknown[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- one of three committed files, named by the type
  return readFileSync(repoFile('db', 'famous-people', `${file}.jsonl`), 'utf8').trimEnd().split('\n').map(line => JSON.parse(line) as unknown);
}

/** What the schema refuses in a file: each line's number with its reasons. */
function refused(schema: z.ZodType, lines: unknown[]): string[] {
  return lines.flatMap((line, i) => {
    const read = schema.safeParse(line);
    if (read.success) return [];
    const reasons = read.error.issues.map(issue => `${issue.path.join('.')} ${issue.message}`);
    return [`line ${i + 1}: ${reasons.join('; ')}`];
  });
}

const itemNumber = (line: Person) => Number(line.wikidata.slice(1));
const people = () => rawLines('people').map(line => listed.parse(line));
const items = (lines: Person[]) => new Set(lines.map(line => line.wikidata));

describe('the lists of famous people', () => {
  it.each([
    ['people', listed],
    ['left-out', leftOutPerson],
    ['waiting', waitingPerson],
  ] as const)('%s holds one well-formed line per person, in item order', (file, schema) => {
    const lines = rawLines(file);
    expect(refused(schema, lines)).toEqual([]);
    const persons = lines as Person[];
    expect(persons.filter((line, i) => i > 0 && itemNumber(line) <= itemNumber(persons[i - 1]))).toEqual([]);
  });

  it('names 500 people of the world', () => {
    expect(people().filter(line => line.list === 'world')).toHaveLength(500);
  });

  it('lists nobody who is left out', () => {
    const out = items(rawLines('left-out').map(line => leftOutPerson.parse(line)));
    expect(people().filter(line => out.has(line.wikidata))).toEqual([]);
  });

  it('keeps out of the world list whoever still waits two years after their death', () => {
    const world = items(people().filter(line => line.list === 'world'));
    expect(rawLines('waiting').map(line => waitingPerson.parse(line)).filter(line => world.has(line.wikidata))).toEqual([]);
  });
});
