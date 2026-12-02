/**
 * A place another kind's museum holds is that museum's work, not a place of its
 * own (#2721, ADR-0102). The Pergamon Altar has stood in the Pergamon Museum
 * since 1930 and the Temple of Dendur in the Metropolitan Museum since 1978: a
 * traveller sees each as an exhibit, never as a site. Archaeology and Places of
 * worship refuse such an item after their rules and tiers have decided, by
 * what Wikidata says holds it, and record the hand-over, so the museum's works
 * run places it (`recordHandOvers`, `museum/venueSide.ts`).
 *
 * Held means a best-ranked `P276` (located in) or `P195` (in the collection of)
 * with no end that names a museum the catalogue admits. A collection holds a
 * building whatever its location says, unlike a statue's in Public art
 * (`ownedElsewhere`): a museum collects a building it has taken in. The Temple
 * of Ellesyia is in the Museo Egizio's collection and located in a room of it,
 * and the Ishtar Gate in the Vorderasiatisches Museum's, with no location at all.
 * Not held is a place in situ: neither statement names a museum (Akrotiri,
 * located in the village of Akrotiri), or the museum was built around it — the
 * item is part of (`P361`) the museum, or the museum is located in or part of
 * the item. St George's Chapel stands in Windsor Castle, which Wikidata types a
 * historic house museum, and is part of it: it is the chapel a traveller
 * visits, built where it stands.
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { pool } from '../../../db/index.js';
import { MEMBERSHIPS, kindRecordSql, membershipAdmittedSql } from '../../../db/membership.js';
import { chunk, type SparqlFn } from '../wikidataQueries.js';
import { fetchEntityFacts } from '../publicArt/queries.js';
import { ART_MUSEUMS_SOURCE_ID } from '../passes.js';
import type { FilteredEntity } from '../syncContract.js';

/** Archaeology, whose museums are its rows of type `museum`. */
const ARCHAEOLOGY_SOURCE_ID = 5;
const FACT_BATCH = 50;

/** What an item states of where it stands, whose it is and what it is part of: best rank, no end. */
export interface HeldStatements {
  /** `P276`. */
  locations: readonly string[];
  /** `P195`. */
  collections: readonly string[];
  /** `P361`. */
  parents: readonly string[];
}

/** Reads `HeldStatements` for a set of items. */
export type StatementsReader = (qids: string[]) => Promise<ReadonlyMap<string, HeldStatements>>;

/**
 * What the pass's gather already read of an item (`known`, its share's facts),
 * and the rest through the run's door to Wikidata, the subset or the live
 * service, in batches with the run's `pause` between them: a place admitted
 * for what it holds, and the museums named, which no place pool asked about.
 */
export function statementsThrough(
  sparql: SparqlFn, known: ReadonlyMap<string, HeldStatements>, pause?: () => Promise<void>,
): StatementsReader {
  return async (qids) => {
    const asked = [...new Set(qids)];
    const out = new Map<string, HeldStatements>(asked.flatMap((qid) => {
      const facts = known.get(qid);
      return facts ? [[qid, facts] as const] : [];
    }));
    for (const batch of chunk(asked.filter((qid) => !out.has(qid)), FACT_BATCH)) {
      if (pause) await pause();
      for (const [qid, facts] of await fetchEntityFacts(sparql, batch)) out.set(qid, facts);
    }
    return out;
  };
}

/**
 * The museums the catalogue admits, by item id, with the name it shows them
 * by: Art Museums' places and Archaeology's museums, a pending arrival
 * included, since its works run places what is handed to it.
 */
export async function readAdmittedMuseums(): Promise<Map<string, string>> {
  const result = await pool.query<{ external_id: string; name: string }>(
    `SELECT DISTINCT ON (m.external_id) m.external_id, e.name
       FROM ${MEMBERSHIPS} m
       JOIN experiences e ON e.id = m.experience_id
      WHERE ${membershipAdmittedSql('m')} AND ${kindRecordSql('m')}
        AND (m.source_id = $1 OR (m.source_id = $2 AND m.type = 'museum'))
      ORDER BY m.external_id, m.source_id`,
    [ART_MUSEUMS_SOURCE_ID, ARCHAEOLOGY_SOURCE_ID],
  );
  return new Map(result.rows.map((row) => [row.external_id, row.name]));
}

/**
 * The museums that hold the item, located-in first, then in the collection
 * of, with the reason the refusal gives; or nothing for an item no admitted
 * museum holds, or only one built around it.
 *
 * `museums` names the admitted museums; `around` gives each named museum's
 * own `P276` and `P361`, which say it was built over or inside the item.
 */
export function heldInMuseum(
  qid: string,
  own: HeldStatements,
  museums: ReadonlyMap<string, string>,
  around: ReadonlyMap<string, Pick<HeldStatements, 'locations' | 'parents'>>,
): { why: AdmissionWhy; heldIn: string[] } | null {
  const builtAround = (museum: string): boolean => own.parents.includes(museum)
    || [...(around.get(museum)?.locations ?? []), ...(around.get(museum)?.parents ?? [])].includes(qid);
  const holding = (named: readonly string[]) => [...new Set(named)].filter((museum) => museums.has(museum) && !builtAround(museum));
  const located = holding(own.locations);
  const collected = holding(own.collections).filter((museum) => !located.includes(museum));
  const [first] = located.length ? located : collected;
  if (!first) return null;
  const label = museums.get(first) ?? first;
  return {
    why: located.length
      ? why('inside-a-venue', { container: first, containerLabel: label, holder: 'museum' })
      : why('held-by', { owner: first, ownerLabel: label, holder: 'museum', how: 'in the collection of' }),
    heldIn: [...located, ...collected],
  };
}

/**
 * Refuse every item the run would write that an admitted museum holds
 * (`heldInMuseum`), after the kind's rule and its tiers have decided: the items
 * leave `items` and join `filtered` with the museums that hold them, which the
 * orchestrator records as hand-overs. A place the catalogue already offers is
 * refused as any refusal of it is, held for a curator and never deleted.
 * `judged` leaves out what the rule is not asked of, Archaeology's own museums.
 * Returns how many it refused, for the run's log.
 */
export async function refuseHeldInMuseums<T>(
  items: T[], filtered: FilteredEntity[], read: StatementsReader, museums: ReadonlyMap<string, string>,
  of: { id: (item: T) => string; name: (item: T) => string; type?: (item: T) => string | null | undefined; judged?: (item: T) => boolean },
  logPrefix: string,
): Promise<number> {
  const judged = items.filter((item) => of.judged?.(item) ?? true);
  if (!judged.length || !museums.size) return 0;
  const statements = await read(judged.map(of.id));
  const named = [...statements.values()].flatMap((s) => [...s.locations, ...s.collections]).filter((qid) => museums.has(qid));
  const around = named.length ? await read(named) : new Map<string, HeldStatements>();
  const refused = new Set<T>();
  for (const item of judged) {
    const own = statements.get(of.id(item));
    const held = own ? heldInMuseum(of.id(item), own, museums, around) : null;
    if (!held) continue;
    const type = of.type?.(item);
    filtered.push({ externalId: of.id(item), name: of.name(item), why: held.why, heldIn: held.heldIn, ...(type ? { type } : {}) });
    refused.add(item);
  }
  if (!refused.size) return 0;
  items.splice(0, items.length, ...items.filter((item) => !refused.has(item)));
  console.log(`${logPrefix} Refused as held in a museum: ${[...refused].map(of.name).join(', ')}`);
  return refused.size;
}
