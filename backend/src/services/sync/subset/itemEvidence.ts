/**
 * The evidence the component-item finder keeps on a proposal (#1944,
 * `componentItemEvidence.ts`), read from the local Wikidata subset: an item's
 * description and other-language names, and its standing best statements of
 * what it is (P31), what it is part of (P361), its heritage designations
 * (P1435), where it is (P131) and its World Heritage references (P757), each
 * named by the label of the item it points at.
 */

import { pool } from '../../../db/index.js';
import { EVIDENCE_LIST_MAX, EVIDENCE_NAMES_MAX, type ItemEvidence } from '../componentItemEvidence.js';
import { BEST, LANGUAGES, STANDING, termsOf } from './entities.js';

const PROPERTIES = { P31: 'kinds', P361: 'partOf', P1435: 'designations', P131: 'locatedIn' } as const;
type ListField = (typeof PROPERTIES)[keyof typeof PROPERTIES];

/** The first values of a list, each once, in the order the statements came. */
function firstDistinct(values: readonly string[], max: number): string[] {
  return [...new Set(values)].slice(0, max);
}

/**
 * Each item's evidence, keyed by item. `shownLabels` are the labels the card
 * shows, left out of the other-language names. An item the subset holds
 * nothing of gets empty evidence.
 */
export async function evidenceOf(items: readonly string[], shownLabels: ReadonlyMap<string, string>): Promise<Map<string, ItemEvidence>> {
  const out = new Map<string, ItemEvidence>();
  if (!items.length) return out;
  const [claims, names] = await Promise.all([
    pool.query<{ subject: string; property: string; value_item: string | null; text: string | null }>(
      `SELECT c.subject, c.property, c.value_item,
              CASE WHEN jsonb_typeof(c.value) = 'string' THEN btrim(c.value #>> '{}') END AS text
         FROM wikidata_claims c
        WHERE c.subject = ANY($1::text[]) AND c.property = ANY($2::text[]) AND ${STANDING('c')} AND ${BEST('c')}
        ORDER BY c.subject, c.property, c.statement_id`,
      [items, [...Object.keys(PROPERTIES), 'P757']],
    ),
    pool.query<{ id: string; language: string; label: string }>(
      `SELECT id, language, label FROM wikidata_labels
        WHERE id = ANY($1::text[]) AND label IS NOT NULL AND language = ANY($2::text[])`,
      [items, LANGUAGES],
    ),
  ]);
  const pointedAt = [...new Set(claims.rows.flatMap(row => (row.value_item ? [row.value_item] : [])))];
  const terms = await termsOf([...items, ...pointedAt]);
  for (const item of items) {
    out.set(item, {
      description: terms.get(item)?.description ?? null, names: [], kinds: [], partOf: [], designations: [], locatedIn: [], references: [],
    });
  }
  const lists = new Map<string, Record<ListField | 'references', string[]>>();
  for (const row of claims.rows) {
    const list = lists.get(row.subject) ?? { kinds: [], partOf: [], designations: [], locatedIn: [], references: [] };
    lists.set(row.subject, list);
    if (row.property === 'P757') {
      if (row.text) list.references.push(row.text);
    } else if (row.value_item) {
      // A value the subset holds no label of is named by its id, which still tells two items apart.
      list[PROPERTIES[row.property as keyof typeof PROPERTIES]].push(terms.get(row.value_item)?.label ?? row.value_item);
    }
  }
  for (const [item, list] of lists) {
    const evidence = out.get(item)!;
    evidence.kinds = firstDistinct(list.kinds, EVIDENCE_LIST_MAX);
    evidence.partOf = firstDistinct(list.partOf, EVIDENCE_LIST_MAX);
    evidence.designations = firstDistinct(list.designations, EVIDENCE_LIST_MAX);
    evidence.locatedIn = firstDistinct(list.locatedIn, EVIDENCE_LIST_MAX);
    evidence.references = firstDistinct(list.references, EVIDENCE_LIST_MAX);
  }
  const order = new Map(LANGUAGES.map((language, i) => [language, i]));
  const sorted = [...names.rows].sort((a, b) => a.id.localeCompare(b.id) || order.get(a.language)! - order.get(b.language)!);
  for (const row of sorted) {
    const evidence = out.get(row.id)!;
    const seen = new Set([shownLabels.get(row.id), ...evidence.names.map(([, label]) => label)]);
    if (!seen.has(row.label) && evidence.names.length < EVIDENCE_NAMES_MAX) evidence.names.push([row.language, row.label]);
  }
  return out;
}
