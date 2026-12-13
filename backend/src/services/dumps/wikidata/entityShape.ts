/**
 * The shape of Wikidata's JSON dump the subset build relies on (#2077),
 * checked on the file's first records before anything is written
 * (`shapeChecked` in `../shapeCheck.ts`). Two readers lean on it:
 *
 * - the first pass scans a line's text rather than parsing it
 *   (`entityLine.ts`): an entity's `type` and `id` first, a statement's main
 *   snak written whole, with no `hash`. A dump that wrote either otherwise
 *   would scan as no entity or no statement, and the subset would keep
 *   nothing;
 * - the second pass parses a line and keeps it compact (`compactEntity.ts`):
 *   a statement's id, rank and main snak, a label's or a description's
 *   `value`, a sitelink's `title`.
 *
 * Each rule compares the scan with the parse of the same line, or reads a
 * field where the compact form takes it, so a rule fails where the dump's
 * layout changed, never where an item merely has no statement of a kind.
 */

import { SAMPLE_RECORDS, SHAPE_TOLERANCE, type DumpShape, type ShapeRule } from '../shapeCheck.js';
import type { DumpEntity } from './compactEntity.js';
import { entityJson, entityOf, forEachMainItemValue, hasMainValue } from './entityLine.js';

function parse(line: string): DumpEntity | null {
  if (!line.startsWith('{')) return null;
  try {
    const entity = JSON.parse(entityJson(line)) as DumpEntity;
    return entity && (entity.type === 'item' || entity.type === 'property') ? entity : null;
  } catch {
    return null;
  }
}

let lastLine: string | undefined;
let lastEntity: DumpEntity | null = null;

/**
 * A record's entity as the parse reads it, or null for a line that holds none
 * (the array's brackets). Every rule reads a record before the next record is
 * read (`shapeFindings`), so the last parse is kept for the rules after it.
 */
function parsed(line: string): DumpEntity | null {
  if (line !== lastLine) {
    lastEntity = parse(line);
    lastLine = line;
  }
  return lastEntity;
}

/** A rule over the entity a line holds, the line itself beside it. */
const onEntity = (missing: string, holds: (entity: DumpEntity, line: string) => boolean): ShapeRule => ({
  missing,
  holds: (line) => {
    const entity = parsed(line);
    return entity ? holds(entity, line) : null;
  },
});

const statementsOf = (entity: DumpEntity) => Object.values(entity.claims ?? {}).flat();

const isText = (value: unknown): value is string => typeof value === 'string';

const RANKS = new Set(['preferred', 'normal', 'deprecated']);

/** The (property, item) pairs the parse finds in the main snaks, as the scan spells them. */
function parsedItemValues(entity: DumpEntity): string[] {
  const values: string[] = [];
  for (const statement of statementsOf(entity)) {
    const snak = statement.mainsnak;
    const value = snak?.datavalue?.value as { 'entity-type'?: unknown; 'numeric-id'?: unknown } | undefined;
    if (snak?.snaktype === 'value' && value?.['entity-type'] === 'item' && typeof value['numeric-id'] === 'number') {
      values.push(`${snak.property}:${value['numeric-id']}`);
    }
  }
  return values.sort();
}

function scannedItemValues(line: string): string[] {
  const values: string[] = [];
  forEachMainItemValue(line, (property, item) => values.push(`P${property}:${item}`));
  return values.sort();
}

export const ENTITY_SHAPE: DumpShape = {
  sample: SAMPLE_RECORDS,
  tolerance: SHAPE_TOLERANCE,
  rules: [
    onEntity("the first pass's scan does not read the entity's type and id first", (entity, line) => {
      const head = entityOf(line);
      return head !== null && head.kind === entity.type && `${entity.type === 'item' ? 'Q' : 'P'}${head.id}` === entity.id;
    }),
    onEntity("a statement with a value is missed by the first pass's scan", (entity, line) => (
      Object.entries(entity.claims ?? {}).every(([property, statements]) => (
        !statements.some(statement => statement.mainsnak?.snaktype === 'value')
        || hasMainValue(line, Number(property.slice(1)))
      ))
    )),
    onEntity("a statement's item value is missed by the first pass's scan", (entity, line) => (
      parsedItemValues(entity).join() === scannedItemValues(line).join()
    )),
    onEntity("a statement's id, rank or main snak is not where the subset reads it", entity => statementsOf(entity).every(statement => (
      isText(statement.id) && RANKS.has(statement.rank) && isText(statement.mainsnak?.property)
      && (statement.mainsnak.snaktype !== 'value' || statement.mainsnak.datavalue !== undefined)
    ))),
    onEntity("a label's or a description's text is not where the subset reads it", entity => (
      [...Object.values(entity.labels ?? {}), ...Object.values(entity.descriptions ?? {})].every(term => isText(term?.value))
    )),
    onEntity("a sitelink's title is not where the subset reads it", entity => (
      Object.values(entity.sitelinks ?? {}).every(link => isText(link?.title))
    )),
  ],
};
