/**
 * What Wikidata says of the listed people themselves: the buildings their own
 * statements name as where they were born, died, lived or worked (ADR-0293
 * decision 2), and what each person is called in the languages their houses'
 * articles are written in. The statements are read from the local subset, which
 * keeps every listed person it finds in the dump (`dumps/wikidata/askedItems.ts`),
 * and asked live of those it was built without. The names are asked live, since
 * the subset keeps labels in eight languages and the articles are in thirty.
 * Whether an answer is a building with a point is read from the subset.
 *
 * A place of study (P69) is not asked: a university is no home (#3349).
 */

import type { LifeAct } from '@tyr/shared/commemorates';
import { pool } from '../../../db/index.js';
import { onEarthSql } from '../subset/kit.js';
import { chunk, type QueryRunner } from '../wikidataQueries.js';
import { extractQid, statementIdOf } from '../wikidataUtils.js';

const ACT_OF = { P19: 'born', P20: 'died', P551: 'lived', P937: 'worked' } as const satisfies Record<string, LifeAct>;
type LifeProperty = keyof typeof ACT_OF;

/** Of the class of buildings: a house, a palace, a hospital, a castle. */
const BUILDING = 'Q41176';
/**
 * What Wikidata's classes put among buildings and nobody stands in front of as
 * a person's house: a resort, which is a whole town (Eastbourne, Sochi), and a
 * station, by which it means airports and ports too, Saint-Tropez being one. A
 * settlement cannot be the test: Wikidata counts monasteries among settlements.
 */
const NO_HOUSE = ['Q875157', 'Q12819564'];
/** Of the class of resorts and a building all the same: a hotel, a sanatorium. */
const HOUSE_ALL_THE_SAME = ['Q27686', 'Q7415541'];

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

/** Which of the items are buildings with a point on earth: one class of a building is enough, whatever the others are. */
async function buildingsAmong(items: readonly string[]): Promise<Set<string>> {
  const { rows } = await pool.query<{ item: string }>(
    `SELECT asked.item FROM unnest($1::text[]) AS asked(item)
      WHERE EXISTS (SELECT 1 FROM wikidata_claims c JOIN wikidata_class_closure k ON k.class = c.value_item
                     WHERE c.subject = asked.item AND c.property = 'P31' AND c.rank >= 0 AND k.ancestor = $2
                       AND (NOT EXISTS (SELECT 1 FROM wikidata_class_closure n WHERE n.class = k.class AND n.ancestor = ANY($3::text[]))
                         OR EXISTS (SELECT 1 FROM wikidata_class_closure h WHERE h.class = k.class AND h.ancestor = ANY($4::text[]))))
        AND EXISTS (SELECT 1 FROM wikidata_claims p
                     WHERE p.subject = asked.item AND p.property = 'P625' AND p.rank >= 0 AND ${onEarthSql('p')})`,
    [items, BUILDING, NO_HOUSE, HOUSE_ALL_THE_SAME],
  );
  return new Set(rows.map(({ item }) => item));
}

/** A statement of a listed person's life, and the item it names. */
interface LifeClaim extends LifeStatement { place: string }

/** The statements the subset holds of the people, and which of them it holds at all. */
async function heldClaims(people: readonly string[]): Promise<{ claims: LifeClaim[]; held: Set<string> }> {
  const { rows } = await pool.query<{ person: string; property: LifeProperty | null; statement: string; place: string }>(
    `SELECT e.id AS person, c.property, c.statement, c.place
       FROM wikidata_entities e
       LEFT JOIN LATERAL (
         SELECT p.property, s->>'id' AS statement, s->>'value' AS place
           FROM unnest($2::text[]) AS p(property)
           CROSS JOIN LATERAL jsonb_array_elements(e.entity->'claims'->p.property) AS s
          WHERE COALESCE(s->>'rank', 'normal') <> 'deprecated' AND s->>'value' ~ '^Q[1-9][0-9]*$'
       ) c ON true
      WHERE e.id = ANY($1::text[])`,
    [people, Object.keys(ACT_OF)],
  );
  return {
    claims: rows.flatMap(({ person, property, statement, place }) => (property ? [{ person, act: ACT_OF[property], statement, place }] : [])),
    held: new Set(rows.map(({ person }) => person)),
  };
}

/** The same asked of the live service, for the people the subset was built without. */
async function askedClaims(run: QueryRunner, people: readonly string[]): Promise<LifeClaim[]> {
  const claims: LifeClaim[] = [];
  for (const [i, batch] of chunk([...people], PEOPLE_AN_ASK).entries()) {
    run.phase(`Asking where the listed people missing from the Wikidata copy lived: ${i * PEOPLE_AN_ASK} of ${people.length}`);
    await run.step();
    for (const row of await run.sparql(STATEMENTS(batch))) {
      const [person, place] = [extractQid(row.person?.value ?? ''), extractQid(row.place?.value ?? '')];
      const act = ACT_OF[row.property?.value as LifeProperty];
      if (person && place && act && row.statement) claims.push({ person, act, statement: statementIdOf(row.statement.value), place });
    }
  }
  return claims;
}

/** The buildings the people's own statements name, each with those statements. */
export async function buildingsOfLives(run: QueryRunner, people: readonly string[]): Promise<Map<string, LifeStatement[]>> {
  const byPlace = new Map<string, LifeStatement[]>();
  const { claims, held } = await heldClaims(people);
  for (const { place, ...statement } of [...claims, ...await askedClaims(run, people.filter(person => !held.has(person)))]) {
    byPlace.set(place, [...(byPlace.get(place) ?? []), statement]);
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
