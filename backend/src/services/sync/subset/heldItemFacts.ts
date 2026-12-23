/**
 * What the question about an item a component holds by its number (ADR-0301)
 * reads of it from the local Wikidata subset beside its evidence
 * (`itemEvidence.ts`): the name the card shows, its names in every language,
 * and the countries it states. The candidates' question reads neither, so
 * they are no part of a candidate's evidence.
 */

import { pool } from '../../../db/index.js';
import { termsOf } from './entities.js';

export interface HeldItemFacts {
  /** Its English label, or its multilingual one; null where it has neither. */
  label: string | null;
  /** Its labels in every language the subset holds, each once, in one order whatever order the rows are read in. */
  names: string[];
  /** The countries it states (P17), former ones too, by their English label, the one it prefers first. */
  countries: string[];
}

export async function heldItemFactsOf(items: readonly string[]): Promise<Map<string, HeldItemFacts>> {
  const [labels, names, countries] = await Promise.all([
    termsOf([...items], ['en', 'mul']),
    pool.query<{ id: string; names: string[] }>(
      `SELECT id, array_agg(DISTINCT label ORDER BY label) AS names
         FROM wikidata_labels WHERE id = ANY($1::text[]) AND label IS NOT NULL GROUP BY id`,
      [items],
    ),
    pool.query<{ item: string; countries: string[] }>(
      `SELECT c.subject AS item, array_agg(l.label ORDER BY c.rank DESC, c.statement_id) AS countries
         FROM wikidata_claims c
         JOIN wikidata_labels l ON l.id = c.value_item AND l.language = 'en' AND l.label IS NOT NULL
        WHERE c.subject = ANY($1::text[]) AND c.property = 'P17' AND c.rank >= 0
        GROUP BY c.subject`,
      [items],
    ),
  ]);
  const namesOf = new Map(names.rows.map(row => [row.id, row.names]));
  const countriesOf = new Map(countries.rows.map(row => [row.item, row.countries]));
  return new Map(items.map(item => [item, {
    label: labels.get(item)?.label ?? null, names: namesOf.get(item) ?? [], countries: [...new Set(countriesOf.get(item) ?? [])],
  }]));
}
