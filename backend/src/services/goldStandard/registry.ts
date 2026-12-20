/**
 * The field registry a gold file is written against (#3176, #3249): the gold's
 * field table (`fieldTable.ts`) as the validator, the schema and the comparison
 * read it, and the JSON the gold folder holds for a reader outside the backend.
 */
import { GOLD_FIELDS, RETIRED_FIELDS, SEASON_WINDOW, type FieldLine } from './fieldTable.js';

export type GoldField = FieldLine;

export interface GoldRegistry {
  seasonWindow: string;
  fields: Record<string, GoldField>;
  /** a field the table renamed or removed, with what became of it */
  retired: Record<string, string>;
}

export const REGISTRY_FILE = 'registry.generated.json';

/** The registry, from the field table. */
export function goldRegistry(): GoldRegistry {
  for (const name of Object.keys(RETIRED_FIELDS)) {
    if (Object.hasOwn(GOLD_FIELDS, name)) throw new Error(`${name} is both a field of the table and retired`);
  }
  return { seasonWindow: SEASON_WINDOW, fields: GOLD_FIELDS, retired: RETIRED_FIELDS };
}

/** The registry as the gold folder holds it. */
export function renderRegistry(registry: GoldRegistry): string {
  const source = 'backend/src/services/goldStandard/fieldTable.ts';
  return `${JSON.stringify({ source, ...registry }, null, 2)}\n`;
}
