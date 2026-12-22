/**
 * The inscribed and buffer area of each World Heritage component (#2811), read
 * from the local Wikidata subset (ADR-0101) onto the component's record in its
 * site (`record_heritage_inscriptions`, `db/heritageWriter.ts`).
 *
 * UNESCO's dataset gives a component its name, reference and coordinate and no
 * area. Wikidata's editors copied the areas from UNESCO's pages onto the
 * component's own item, the one whose World Heritage Site ID (`P757`) is the
 * reference: an area (`P2046`) that applies to the World Heritage Site
 * (`P518` = `Q9259`), and one that applies to its buffer zone
 * (`Q64364418`). The Roman Theatre of Orange, `163-001`, is 9.41 ha with a
 * buffer zone of 116 ha.
 *
 * **An area is evidence, not truth.** Monte Albán's item gives it 400,000 ha
 * of a property of 4,375. Every figure is written as stated, and whether a
 * site's areas add up is asked where they are read (`areaFaultsSql`,
 * `db/inscription.ts`).
 *
 * **Figures that contradict each other are none.** Where the items of one
 * reference, or one item, state two different areas (Ardashir's Palace, 3.5
 * and 5.9 ha), nothing says which is right: that figure is not written, and
 * the run logs the reference. A reference several lines of the list carry (`749quater-001`,
 * a park in three countries) names no one of them, and none takes its area.
 *
 * What a run may write goes through the gate (`gateVerdict`, ADR-0283): no
 * reader is shown the areas, so a new figure passes, and a curator's claim on a
 * record's area keeps both of its figures. A subset
 * that is not built says nothing, and the records keep what they hold; one
 * that no longer states an area takes it away.
 */

import type { PoolClient } from 'pg';
import { HERITAGE_FIELDS } from '@tyr/shared/heritage';
import { claimedSql } from '../../db/claims.js';
import { pool, rollbackQuietly } from '../../db/index.js';
import { lockExperience } from '../../db/experienceWriter.js';
import { writeComponentAreas, type ComponentAreas } from '../../db/heritageWriter.js';
import { componentRecordSql, MEMBERSHIPS } from '../../db/membership.js';
import type { CompactStatement } from '../dumps/wikidata/compactEntity.js';
import { gateVerdict, writes } from './gate.js';
import { WORLD_HERITAGE_SITE_ITEM } from './heritageStatements.js';
import { bestStatements, itemOf } from './subset/values.js';
import { comparableRef, listRef } from './unescoWikidata.js';

/** Wikidata's item for the buffer zone of a World Heritage property, verified 2026-12-22. */
export const BUFFER_ZONE_ITEM = 'Q64364418';

/** Wikidata's hectare, square kilometre and square metre, the units an area is read in, in hectares. */
const HECTARES: Readonly<Record<string, number>> = { Q35852: 1, Q712226: 100, Q25343: 0.0001 };

/** A statement's area in hectares, to the four places the schema keeps, or null for none: an area of 0 is none. */
function hectaresOf(statement: CompactStatement): number | null {
  const value = statement.value as { amount?: string; unit?: string } | null;
  const factor = HECTARES[String(value?.unit ?? '').split('/').pop() ?? ''];
  const hectares = Math.round(Number(value?.amount) * (factor ?? NaN) * 10_000) / 10_000;
  return Number.isFinite(hectares) && hectares > 0 ? hectares : null;
}

/**
 * The different areas (`P2046`) the statements give of `part` (`P518`), in
 * hectares. The rank is read among the statements about that part: Cockatoo
 * Island prefers the whole island's area, which says nothing of the 20 ha
 * inscribed.
 */
export function statedAreas(statements: readonly CompactStatement[] | undefined, part: string): number[] {
  const ofPart = (statements ?? []).filter(({ qualifiers }) => (qualifiers?.P518 ?? []).some((value) => itemOf(value) === part));
  return [...new Set(bestStatements(ofPart).map(hectaresOf).filter((area): area is number => area !== null))];
}

/** The one area of several readings, or null where none states one or they contradict each other. */
export const agreedArea = (areas: readonly number[]): number | null => {
  const different = new Set(areas);
  return different.size === 1 ? areas[0] : null;
};

/** What Wikidata states of the components' areas, by the reference as compared (`comparableRef`). */
export type StatedComponentAreas = Map<string, ComponentAreas>;

/** One item naming a component, with its areas as stated. */
interface ComponentReading { item: string; inscribed: number[]; buffer: number[] }

/**
 * What the items of one reference state together, and whether they contradict
 * each other. Both figures come from one item, the one the record then names: a
 * buffer zone only another item states is not written beside its area.
 */
function areasOfReference(readings: readonly ComponentReading[]): { areas: ComponentAreas | null; contradicted: boolean } {
  const inscribed = readings.flatMap((one) => one.inscribed);
  const buffer = readings.flatMap((one) => one.buffer);
  const areaHa = agreedArea(inscribed);
  const bufferHa = agreedArea(buffer);
  const contradicted = (inscribed.length > 0 && areaHa === null) || (buffer.length > 0 && bufferHa === null);
  if (areaHa === null && bufferHa === null) return { areas: null, contradicted };
  const naming = readings.filter((one) => (areaHa === null ? one.buffer : one.inscribed).length > 0);
  const from = naming.find((one) => one.buffer.length > 0) ?? naming[0];
  return { areas: { areaHa, bufferHa: from.buffer.length > 0 ? bufferHa : null, item: from.item }, contradicted };
}

/**
 * Read the areas of every component a World Heritage Site ID names, or null
 * where the subset holds none of those ids: it is not built. An id with no
 * component number (Shulgan-Tash's one line is 1743) names the property, whose
 * area its membership holds. The areas are in the entities only:
 * `wikidata_claims` holds no `P2046` row. A deprecated id names nothing
 * (ADR-0088).
 */
export async function readComponentAreas(): Promise<StatedComponentAreas | null> {
  const { rows } = await pool.query<{ ref: string; item: string; p2046: CompactStatement[] | null }>(
    `SELECT c.value #>> '{}' AS ref, c.subject AS item, e.entity->'claims'->'P2046' AS p2046
       FROM wikidata_claims c
       JOIN wikidata_entities e ON e.id = c.subject
      WHERE c.property = 'P757' AND c.rank >= 0 AND jsonb_typeof(c.value) = 'string'
        AND c.value #>> '{}' ~ '^[0-9]+[A-Za-z]*[-[:space:]]'
      ORDER BY c.subject`,
  );
  if (rows.length === 0) return null;
  const byRef = new Map<string, ComponentReading[]>();
  for (const { ref, item, p2046 } of rows) {
    const reading = {
      item, inscribed: statedAreas(p2046 ?? undefined, WORLD_HERITAGE_SITE_ITEM), buffer: statedAreas(p2046 ?? undefined, BUFFER_ZONE_ITEM),
    };
    byRef.set(comparableRef(ref), [...byRef.get(comparableRef(ref)) ?? [], reading]);
  }
  const stated: StatedComponentAreas = new Map();
  const contradicted: string[] = [];
  for (const [ref, readings] of byRef) {
    const said = areasOfReference(readings);
    if (said.contradicted) contradicted.push(ref);
    if (said.areas) stated.set(ref, said.areas);
  }
  if (contradicted.length > 0) {
    console.warn(`[UNESCO Sync] Wikidata gives ${contradicted.length} components two different areas, so that figure is not written: ${contradicted.sort().join(', ')}`);
  }
  return stated;
}

/** One component the list still gives: its record in the site, and what that holds. */
interface HeldComponent extends ComponentAreas {
  recordId: number;
  /** Its reference as compared (`comparableRef`). */
  ref: string;
  /** A curator's word stands on its area. */
  claimed: boolean;
}

/** The components of the site `siteId` the list still gives, read under the site's lock. */
async function heldComponents(client: PoolClient, siteId: number): Promise<HeldComponent[]> {
  const { rows } = await client.query<HeldComponent>(
    `SELECT rec.id AS "recordId", rec.external_id AS ref, ${claimedSql('rec', HERITAGE_FIELDS.area)} AS claimed,
            i.area_ha::float8 AS "areaHa", i.buffer_ha::float8 AS "bufferHa", i.areas_item AS item
       FROM ${MEMBERSHIPS} rec LEFT JOIN record_heritage_inscriptions i ON i.record_id = rec.id
      WHERE rec.whole_id = $1 AND ${componentRecordSql('rec')} AND rec.missing_since IS NULL
      ORDER BY rec.id`,
    [siteId],
  );
  return rows.map((row) => ({ ...row, ref: comparableRef(listRef(row.ref)) }));
}

const NO_AREAS: ComponentAreas = { areaHa: null, bufferHa: null, item: null };
const sameAreas = (a: ComponentAreas, b: ComponentAreas): boolean =>
  a.areaHa === b.areaHa && a.bufferHa === b.bufferHa && a.item === b.item;

/**
 * Write what Wikidata states of the components a site's list names, under the
 * site's lock. `refs` are the references of the lines this run wrote: a line
 * it did not is not touched. A failure is logged and counted on the run's
 * report: the site and its lines are written already.
 */
export async function recordComponentAreas(
  stated: StatedComponentAreas, siteId: number, refs: readonly string[], report: { failedSites: number },
): Promise<void> {
  if (refs.length === 0) return;
  const wrote = new Set(refs.map((ref) => comparableRef(listRef(ref))));
  let unusable: Error | undefined;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const site = await lockExperience(client, siteId);
    const held = site ? await heldComponents(client, siteId) : [];
    for (const component of held.filter((one) => wrote.has(one.ref))) {
      const alone = held.filter((other) => other.ref === component.ref).length === 1;
      const areas = (alone && stated.get(component.ref)) || NO_AREAS;
      if (sameAreas(component, areas)) continue;
      if (site && writes(gateVerdict({ claimed: component.claimed, held: false, pass: 'unseen' }))) {
        await writeComponentAreas(client, site.lock, component.recordId, areas);
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    unusable = await rollbackQuietly(client);
    console.error('[UNESCO Sync] Could not record the areas of the components of place %s:', siteId, error);
    report.failedSites += 1;
  } finally {
    client.release(unusable);
  }
}
