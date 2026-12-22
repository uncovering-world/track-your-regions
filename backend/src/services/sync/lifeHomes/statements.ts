/**
 * What Wikidata says of the listed people themselves: the buildings their own
 * statements name as where they were born, died, lived or worked (ADR-0293
 * decision 2), and what each person is called in the languages their houses'
 * articles are written in. Asked live, since the subset keeps places and no
 * people; whether an answer is a building with a point is read from the subset.
 *
 * A place of study (P69) is not asked: a university is no home (#3349).
 */

import type { LifeAct } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { onEarthSql } from '../subset/kit.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import { extractQid, isQid, statementIdOf } from '../wikidataUtils.js';

const ACT_OF = { P19: 'born', P20: 'died', P551: 'lived', P937: 'worked' } as const satisfies Record<string, LifeAct>;
type LifeProperty = keyof typeof ACT_OF;

/** Of the class of buildings: a house, a palace, a hospital, a castle. */
const BUILDING = 'Q41176';

const PEOPLE_AN_ASK = 400;

/** One statement of a listed person that names a building: Van Gogh died at the Auberge Ravoux. */
export interface LifeStatement {
  person: string;
  act: LifeAct;
  /** The statement's id on the person's item. */
  statement: string;
}

const STATEMENTS = (people: readonly string[]): string => `SELECT ?person ?property ?statement ?place WHERE {
  VALUES ?person { ${people.map(id => `wd:${id}`).join(' ')} }
  VALUES (?claim ?value ?property) { ${Object.keys(ACT_OF).map(p => `(p:${p} ps:${p} "${p}")`).join(' ')} }
  ?person ?claim ?statement . ?statement ?value ?place ; wikibase:rank ?rank .
  FILTER(?rank != wikibase:DeprecatedRank)
}`;

/** Which of the items are buildings with a point on earth. */
async function buildingsAmong(items: readonly string[]): Promise<Set<string>> {
  const { rows } = await pool.query<{ item: string }>(
    `SELECT asked.item FROM unnest($1::text[]) AS asked(item)
      WHERE EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                     WHERE c.subject = asked.item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = $2)
        AND EXISTS (SELECT 1 FROM wikidata_claims p
                     WHERE p.subject = asked.item AND p.property = 'P625' AND p.rank >= 0 AND ${onEarthSql('p')})`,
    [items, BUILDING],
  );
  return new Set(rows.map(({ item }) => item));
}

/** The buildings the people's own statements name, each with those statements. */
export async function buildingsOfLives(run: QueryRunner, people: readonly string[]): Promise<Map<string, LifeStatement[]>> {
  const byPlace = new Map<string, LifeStatement[]>();
  const batches = chunk([...people], PEOPLE_AN_ASK);
  for (const [i, batch] of batches.entries()) {
    run.phase(`Reading where the listed people lived: ${i * PEOPLE_AN_ASK} of ${people.length}`);
    await run.step();
    for (const row of await run.sparql(STATEMENTS(batch))) {
      const [person, place] = [extractQid(row.person?.value ?? ''), extractQid(row.place?.value ?? '')];
      const act = ACT_OF[row.property?.value as LifeProperty];
      if (!person || !place || !act || !row.statement) continue;
      byPlace.set(place, [...(byPlace.get(place) ?? []), { person, act, statement: statementIdOf(row.statement.value) }]);
    }
  }
  const buildings = await buildingsAmong([...byPlace.keys()]);
  return new Map([...byPlace].filter(([place]) => buildings.has(place)));
}

/** A language's names of the people, by item. */
export type NamesByLanguage = Map<string, Map<string, string>>;

const NAMES = (people: readonly string[], languages: readonly string[]): string => `SELECT ?person ?name (LANG(?name) AS ?language) WHERE {
  VALUES ?person { ${people.map(id => `wd:${id}`).join(' ')} }
  ?person rdfs:label ?name . FILTER(LANG(?name) IN (${languages.map(language => `"${language}"`).join(', ')}))
}`;

/**
 * What the people are called in each language: Гагарин is what the Russian
 * article of his house writes, and his English name finds nothing in it.
 */
export async function namesOfPeople(
  run: QueryRunner, people: readonly string[], languages: readonly string[],
): Promise<NamesByLanguage> {
  const names: NamesByLanguage = new Map();
  // Written into the question, so only what is a language's code.
  const codes = languages.filter(language => /^[a-z]{2,}(-[a-z]+)*$/.test(language));
  if (codes.length === 0) return names;
  for (const [i, batch] of chunk([...people], PEOPLE_AN_ASK).entries()) {
    run.phase(`Reading the listed people's names in ${codes.length} languages: ${i * PEOPLE_AN_ASK} of ${people.length}`);
    await run.step();
    for (const row of await run.sparql(NAMES(batch, codes))) {
      const person = extractQid(row.person?.value ?? '');
      const language = row.language?.value;
      if (!person || !language || !row.name) continue;
      names.set(language, (names.get(language) ?? new Map()).set(person, row.name.value));
    }
  }
  return names;
}

const LINKED_AN_ASK = 300;

/** Which of the items are people, each with their English name, else the one Wikidata gives for every language, else null. */
export async function peopleAmong(run: QueryRunner, items: readonly string[]): Promise<Map<string, string | null>> {
  const people = new Map<string, string | null>();
  // The ids come out of a wiki's answer, and only an id goes into the question.
  for (const [i, batch] of chunk(items.filter(isQid), LINKED_AN_ASK).entries()) {
    run.phase(`Reading which of the linked articles are of people: ${i * LINKED_AN_ASK} of ${items.length}`);
    await run.step();
    const rows = await run.sparql(`SELECT ?item ?en ?mul WHERE {
      VALUES ?item { ${batch.map(id => `wd:${id}`).join(' ')} }
      ?item wdt:P31 wd:Q5 .
      OPTIONAL { ?item rdfs:label ?en . FILTER(LANG(?en) = "en") }
      OPTIONAL { ?item rdfs:label ?mul . FILTER(LANG(?mul) = "mul") }
    }`);
    for (const row of rows) {
      const item = extractQid(row.item?.value ?? '');
      if (item) people.set(item, row.en?.value ?? row.mul?.value ?? null);
    }
  }
  return people;
}
