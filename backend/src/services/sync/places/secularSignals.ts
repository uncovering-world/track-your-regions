/**
 * A place of worship's undated signs of being out of worship (#3254, ADR-0274
 * decision 3), read from the classes its item holds today (`standingClasses`,
 * as a place's type is read, #3255), through the trees `fetchRootsOfClasses`
 * asks of those classes alone:
 *
 * - **a former class of the place's own faith**: one under *former entity*
 *   and under *church building*, *mosque* or *synagogue*, and under neither
 *   *ruins* nor *destroyed building or structure*. Sainte-Chapelle is a
 *   *secularized church*. A former class of another faith says a conversion
 *   and is no sign: Hagia Sophia's *former church*, beside its *mosque*. The
 *   place's faiths are those of its other classes, and a place of none takes a
 *   former class of any;
 * - **a museum class** beside no class of worship, typed or not, as the kind
 *   reads its classes (`UsesKind`): the Museo de Bellas Artes de Sevilla, in a
 *   convent. A museum class beside a worship class is no sign, since about
 *   half of those hold services (the cathedrals of Florence and Pisa, Melk),
 *   and so are the California missions, each a *museum* and a *Spanish
 *   mission*, most of them parishes (measured on the catalogue of
 *   2026-12-21).
 *
 * A sign is no reading where the item dates a use of worship that holds today:
 * the Selimiye Mosque in Nicosia, a mosque since 1570, keeps its *former
 * church*. Nor is one read from a ruin.
 *
 * A sign is never set: the run reports it on the record's view as one period,
 * open and with no start, which a curator is asked about, and readers see no
 * mark until they answer (`places/lifetime.ts`). Writes nothing.
 */

import { periodOf, type CalendarDay } from '@tyr/shared/lifetime';
import { dateOfStatement } from '../statedDate.js';
import type { StandingFacts } from '../subset/standing.js';
import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import { readsSubset } from '../subset/reader.js';
import { termsOf } from '../subset/entities.js';
import { extractQid, isQid } from '../wikidataUtils.js';
import { MUSEUM_ROOT, values, type SparqlFn } from '../wikidataQueries.js';
import type { UsesKind, UsesRead } from './uses.js';

/** Wikidata's *former entity*. */
const FORMER_ROOT = 'Q15893266';

/** The buildings a former class names a faith by: *church building*, *mosque*, *synagogue*. */
const FAITH_ROOTS: readonly string[] = ['Q16970', 'Q32815', 'Q34627'];

/** Which sign a class gives. */
export type SecularSign = 'former' | 'museum';

/** The sign an item gives, and the class it is read from. */
export interface UndatedSign {
  sign: SecularSign;
  cls: string;
}

/** What a run reads a place of worship's spans not in worship by, beside its uses (`UsesRead`). */
export interface SecularRead {
  /** Each item's undated sign, by its item. */
  undated: ReadonlyMap<string, UndatedSign>;
  /** The English label of each class a span or a sign is read from, as the curator asked reads it. */
  labels: ReadonlyMap<string, string>;
}

/** The roots of each class among `roots`, the class itself among them where it is one. */
const rootsOf = (under: ReadonlyMap<string, readonly string[]>, cls: string): readonly string[] => [
  ...(under.get(cls) ?? []), cls,
];

/**
 * The sign an item's classes give (the module's list), given the roots of
 * each class (`under`) and the classes of worship (`worship`); null where
 * none. `remains` are the roots of a ruin or a destruction.
 */
export function undatedSignOf(
  classes: readonly string[], under: ReadonlyMap<string, readonly string[]>, worship: ReadonlySet<string>, remains: readonly string[],
): UndatedSign | null {
  const isFormer = (cls: string) => rootsOf(under, cls).includes(FORMER_ROOT);
  const faithsOf = (cls: string) => FAITH_ROOTS.filter((root) => rootsOf(under, cls).includes(root));
  // An item that is a ruin gives no sign, whichever of its classes says so.
  if (classes.some((cls) => rootsOf(under, cls).some((root) => remains.includes(root)))) return null;
  const own = classes.filter((cls) => !isFormer(cls));
  const faiths = new Set(own.flatMap(faithsOf));
  const former = classes.find((cls) => isFormer(cls) && faithsOf(cls).some((faith) => faiths.size === 0 || faiths.has(faith)));
  if (former) return { sign: 'former', cls: former };
  const museum = classes.find((cls) => rootsOf(under, cls).includes(MUSEUM_ROOT));
  return museum && !own.some((cls) => worship.has(cls)) ? { sign: 'museum', cls: museum } : null;
}

/** Whether the item dates a use of worship (`UsesRead`) that holds today: a start that has come and no end. */
function worshipsToday(facts: StandingFacts, uses: UsesRead, today: CalendarDay): boolean {
  const day = periodOf({ ...today, span: null, circa: false }).first;
  return facts.datedUses.some((use) => {
    if (use.ended || !uses.kind.worship?.has(use.cls) || !use.from) return false;
    const from = dateOfStatement({ time: use.from.time, julian: use.from.julian, circa: false }, today.year);
    return !!from && periodOf(from).first <= day;
  });
}

/**
 * Each item's undated sign (`undatedSignOf`), on a kind that reads worship
 * (`UsesRead.kind.worship`), with the English labels of the classes a sign or
 * a span not in worship is read from: the classes the items' dated uses name
 * that are of no worship, beside the signs'. `remains` are the roots of a
 * ruin or a destruction.
 */
export async function secularReader(
  sparql: SparqlFn, facts: ReadonlyMap<string, StandingFacts>, uses: UsesRead, kind: UsesKind, remains: readonly string[],
  today: CalendarDay,
): Promise<SecularRead> {
  const classes = [...new Set([...facts.values()].flatMap((known) => known.standingClasses))];
  const under = await fetchRootsOfClasses(sparql, classes, [FORMER_ROOT, ...FAITH_ROOTS, MUSEUM_ROOT, ...remains]);
  const read = await kind(sparql, classes);
  const worship = read.worship ?? new Set(read.types.keys());
  const undated = new Map<string, UndatedSign>();
  for (const [qid, known] of facts) {
    const sign = worshipsToday(known, uses, today) ? null : undatedSignOf(known.standingClasses, under, worship, remains);
    if (sign) undated.set(qid, sign);
  }
  const spanClasses = [...facts.values()].flatMap((known) => known.datedUses.map((use) => use.cls))
    .filter((cls) => !uses.leftAlone.has(cls) && !uses.kind.worship?.has(cls) && !uses.kind.types.has(cls));
  const labels = await classLabelsOf(sparql, [...new Set([...spanClasses, ...[...undated.values()].map((sign) => sign.cls)])]);
  return { undated, labels };
}

/** The English label of each class, as the subset or the live service holds it; a class with none has no entry. */
async function classLabelsOf(sparql: SparqlFn, classes: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const asked = classes.filter(isQid);
  if (asked.length === 0) return out;
  if (readsSubset(sparql)) {
    for (const [cls, terms] of await termsOf(asked, ['en'])) if (terms.label) out.set(cls, terms.label);
    return out;
  }
  const rows = await sparql(
    `SELECT ?c ?label WHERE { VALUES ?c { ${values(asked)} } ?c rdfs:label ?label FILTER(LANG(?label) = "en") }`,
    { kind: 'classes', label: `the labels of ${asked.length} class(es)` },
  );
  for (const row of rows) {
    const cls = extractQid(row.c?.value ?? '');
    if (isQid(cls) && row.label?.value) out.set(cls, row.label.value);
  }
  return out;
}
