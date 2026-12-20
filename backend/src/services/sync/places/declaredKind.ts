/**
 * A place kind declared as data (#2318): its roots, its types in the order
 * they are read, what makes a candidate no place to visit or another kind's,
 * and its exceptions. One module builds the kind's class trees, its verdict
 * and the adapters the place pass and the surroundings tier read from such a
 * declaration, so a kind of one-point places is its declaration and nothing
 * more: Squares & streets, Towers, Bridges & engineering marvels and the
 * proposed Parks & gardens (#2254).
 *
 * The verdict reads, in order, the same for every kind:
 * 1. what is no place to visit (`UNBUILT` and the kind's own `kills`);
 * 2. what another kind offers (`others`), unless a type of the kind's names it;
 * 3. a candidate no class of the kind names (`noClass`);
 * 4. what the kind shares with another kind, refused unless a class of the
 *    kind's own names it (`shared`);
 * 5. the kind's exceptions, in the order declared (`exceptions`);
 * 6. a candidate with no point on this planet.
 * Its type is the first of the kind's types whose classes it carries, the
 * kind's `fallback` where none does (`retype` aside).
 */

import { why, type AdmissionWhy } from '@tyr/shared/admission';
import { fetchClassTree, type QueryRunner, type SparqlFn } from '../wikidataQueries.js';
import { shareOf, type GatheredPlaces, type KindShare, type PlaceKind, type PoolRoot } from './gather.js';
import { classifyByWorldBars } from './worldTier.js';
import { WORLD_FRAME } from './admissionRegister.js';
import type { WorldRead } from './worldBars.js';
import type { WorldHistory } from './worldMemory.js';
import { surroundingsReader, type SurroundingsKind, type SurroundingsReader } from './surroundingsTier.js';
import type { PlaceClassifier } from '../landmarkSyncService.js';
import type { WikidataLandmark } from '../types.js';
import { fetchRootsOfClasses } from '../publicArt/streetArtQueries.js';
import type { UsesKind } from './uses.js';

/** Classes a declaration names: the trees under `roots`, and `classes` asked by themselves, never their trees. */
export interface ClassRef {
  roots?: readonly string[];
  classes?: readonly string[];
}

/** A tree whose classes refuse a candidate, and the code and the class the refusal reads (#2650). */
export interface Refusal {
  root: string;
  why: AdmissionWhy;
}

/** A refusal of a class that is no place of the kind: a lighthouse for Towers. `label` is the class in plain words. */
export const notThis = (root: string, label: string): Refusal => ({ root, why: why('not-this-kind', { class: root, label }) });
/** A refusal of a class another kind offers (`kindId`, the register's id): a square for Parks & gardens. */
export const anotherKind = (root: string, label: string, kindId: number): Refusal => ({ root, why: why('another-kind', { class: root, label, kindId }) });
/** A refusal of a class no kind has a model for yet: a canal. */
export const noKindYet = (root: string, label: string): Refusal => ({ root, why: why('no-kind-yet', { class: root, label }) });
/** A refusal of a class that is no place yet or any more: a proposal, a building under construction. */
export const notBuilt = (root: string, label: string): Refusal => ({ root, why: why('not-built', { class: root, label }) });

/**
 * The unbuilt, refused by every kind before anything else: a tower that is a
 * proposal is no tower to climb, and one under construction none yet.
 * Declared once (#2318); a kind adds what else is no place to visit for it
 * (ruins) in its own `kills`. A place that stood and went is not refused: a
 * destroyed class ends its periods (`places/gone.ts`, #2649).
 */
export const UNBUILT: Readonly<Record<string, Refusal>> = {
  proposed: notBuilt('Q811683', 'proposed'),
  underConstruction: notBuilt('Q12377751', 'under construction'),
};

/** A kind's exception, read after the classes of the kind named the candidate. */
export type KindException<Type extends string> =
  /**
   * Refused when it carries a class of `when` and no type of `unlessTyped` names it, any type
   * of the kind's where that is absent: Venice's Grand Canal is a canal and a bare thoroughfare.
   */
  | { refuse: 'untyped'; when: string; unlessTyped?: readonly Type[]; why: AdmissionWhy }
  /**
   * Refused when every class of the kind's own that names it is one of `only`, and, where
   * `when` is given, it carries a class of that tree too (outside the kind's classes where
   * `outsideKind`): Cœur Défense is a building complex only the plain `tower` names.
   */
  | { refuse: 'only'; only: string; when?: string; outsideKind?: boolean; why: AdmissionWhy };

/** A place kind, as data. `Type` is its vocabulary (`@tyr/shared/placeTypes`). */
export interface PlaceKindDeclaration<Type extends string> {
  /** Named in a phase message and a log line. */
  name: string;
  /** What one of its places is, for the phase messages: "a tower". */
  what: string;
  logPrefix: string;
  tag: string;
  /** Its types in the order they are read (`typeValues` of its vocabulary). */
  types: readonly Type[];
  /** Whether its surroundings tier reads the cafés, restaurants and bars around a place (`SurroundingsKind.venues`, ADR-0192). */
  venues?: boolean;
  /** The types whose places that test reads along their lines where the layer keeps them, not at their points (`SurroundingsKind.venueLineTypes`, ADR-0194). */
  venueLines?: readonly Type[];
  /** The type of a place none of its types' classes name: a bare thoroughfare is a street. */
  fallback: Type;
  /** The roots the candidates are asked by, in fame bands on the live service. */
  pool: readonly PoolRoot[];
  /** What names a candidate of the kind. */
  place: ClassRef;
  /** The classes each type is read from; a type absent here has none of its own (the last). */
  typeClasses: Readonly<Partial<Record<Type, ClassRef & { minus?: ClassRef }>>>;
  /** What else is no place to visit for this kind, after `UNBUILT`. */
  kills?: Readonly<Record<string, Refusal>>;
  /** What another kind offers, unless a type of `unlessTyped` names it. */
  others: Readonly<Record<string, Refusal & { unlessTyped?: readonly Type[] }>>;
  /** The refusal of a candidate no class of the kind names, and the trees that name a better reason for it. */
  noClass: { why: AdmissionWhy; unless?: readonly Refusal[] };
  /** What the kind's tree also holds that is another kind's, refused unless a class of the kind's own names it. */
  shared?: Readonly<Record<string, Refusal>>;
  /** Further trees the exceptions name, by name. */
  trees?: Readonly<Record<string, ClassRef>>;
  /** Trees of `trees` whose classes, like `shared`'s, are not the kind's own. */
  notOwn?: readonly string[];
  /** The exceptions, in the order they are read. */
  exceptions?: readonly KindException<Type>[];
  /** A type read over the first one named: a lock that is also a power station's dam is a dam. */
  retype?: { to: Type; from: readonly Type[]; whenTree: string; whenType: Type };
}

/** The class trees a declared kind's rule reads, built from its declaration. */
export interface DeclaredTrees<Type extends string> {
  place: ReadonlySet<string>;
  types: Readonly<Partial<Record<Type, ReadonlySet<string>>>>;
  kills: Readonly<Record<string, ReadonlySet<string>>>;
  others: Readonly<Record<string, ReadonlySet<string>>>;
  noClass: Readonly<Record<string, ReadonlySet<string>>>;
  shared: Readonly<Record<string, ReadonlySet<string>>>;
  named: Readonly<Record<string, ReadonlySet<string>>>;
}

export interface PlaceFacts {
  classes: readonly string[];
  onEarth: boolean;
  lat: number | null;
  lon: number | null;
}

export type DeclaredVerdict<Type extends string> =
  | { pass: true; type: Type }
  | { pass: false; why: AdmissionWhy };

const EMPTY: ReadonlySet<string> = new Set();
const carries = (classes: readonly string[], set: ReadonlySet<string> | undefined) => !!set && classes.some((c) => set.has(c));

/** Every refusal before the kind's classes are read: the unbuilt, then the kind's own kills. */
const killsOf = <Type extends string>(decl: PlaceKindDeclaration<Type>) => ({ ...UNBUILT, ...decl.kills });

/**
 * When a refusal of the declaration does not hold: `types` where a type of
 * `types` names the place (a skyscraper is a tower when an observation-tower
 * class names it), `anyType` where any type of the kind does, `ownClass` where
 * a class of the kind's own names it too, `anotherClass` where a class of the
 * kind's own other than the one the refusal reads names it (Cœur Défense is a
 * building complex only the plain `tower` names); null where it always holds.
 */
export type KeptOutUnless = 'types' | 'anyType' | 'ownClass' | 'anotherClass';

/** One refusal of a declaration, as a code and the class it reads, with when it does not hold. */
export interface KeptOut {
  why: AdmissionWhy;
  unless: KeptOutUnless | null;
  /** The types that lift it, where `unless` is `types`. */
  unlessTypes: readonly string[];
}

const always = (why: AdmissionWhy): KeptOut => ({ why, unless: null, unlessTypes: [] });
const unlessTyped = (why: AdmissionWhy, types: readonly string[] | undefined): KeptOut =>
  (types ? { why, unless: 'types', unlessTypes: types } : { why, unless: 'anyType', unlessTypes: [] });

/**
 * Everything the declaration keeps out, in its own words, each with the
 * condition the verdict reads it under (`refusedByItsClasses`,
 * `refusedByTheKind`), in the order the verdict tries them: the unbuilt and the
 * kind's kills, the other kinds' classes, the classes it shares with another
 * kind, its exceptions, and what it tells apart from having no class of its
 * own. A curator reads it behind ⓘ on an arrival's card (#2185), so a refusal
 * an exception lifts is never shown as one that always holds; the bare "no
 * tower class" is the question itself, so it is not repeated.
 */
export function keptOutOf<Type extends string>(decl: PlaceKindDeclaration<Type>): KeptOut[] {
  const refusals: KeptOut[] = [
    ...Object.values(killsOf(decl)).map((refusal) => always(refusal.why)),
    ...Object.values(decl.others).map(({ why, unlessTyped: types }) => (types ? unlessTyped(why, types) : always(why))),
    ...Object.values(decl.shared ?? {}).map(({ why }): KeptOut => ({ why, unless: 'ownClass', unlessTypes: [] })),
    ...(decl.exceptions ?? []).map((exception): KeptOut => (exception.refuse === 'untyped'
      ? unlessTyped(exception.why, exception.unlessTyped)
      : { why: exception.why, unless: 'anotherClass', unlessTypes: [] })),
    // Read only of a candidate no class of the kind names (`refusedByItsClasses`): a flight of
    // locks Wikidata files under canal is a flight.
    ...(decl.noClass.unless ?? []).map(({ why }): KeptOut => ({ why, unless: 'ownClass', unlessTypes: [] })),
  ];
  const seen = new Set<string>();
  // One refusal per code and class: two entries that read the same class say the same thing.
  const keyOf = ({ why }: KeptOut) => `${why.code} ${String(why.evidence.class ?? '')}`;
  return refusals.filter((refusal) => !seen.has(keyOf(refusal)) && seen.add(keyOf(refusal)));
}

/** Walk every tree the declaration names, each root asked once, each its own step. */
export async function fetchDeclaredTrees<Type extends string>(decl: PlaceKindDeclaration<Type>, run: QueryRunner): Promise<DeclaredTrees<Type>> {
  const asked = new Map<string, Set<string>>();
  const tree = async (root: string, label: string): Promise<Set<string>> => {
    const known = asked.get(root);
    if (known) return known;
    await run.step();
    const classes = await fetchClassTree(run.sparql, root, label);
    asked.set(root, classes);
    return classes;
  };
  const classesOf = async (ref: ClassRef, label: string): Promise<Set<string>> => {
    const out = new Set<string>(ref.classes ?? []);
    for (const root of ref.roots ?? []) for (const cls of await tree(root, label)) out.add(cls);
    return out;
  };
  const byKey = async (refusals: Readonly<Record<string, Refusal>>) => {
    const out: Record<string, ReadonlySet<string>> = {};
    for (const [key, { root }] of Object.entries(refusals)) out[key] = await tree(root, `${key} classes`);
    return out;
  };
  run.phase(`Reading what ${decl.what} is...`);
  const types: Partial<Record<Type, ReadonlySet<string>>> = {};
  for (const type of decl.types) {
    const ref = decl.typeClasses[type];
    if (!ref) continue;
    const classes = await classesOf(ref, `${type} classes`);
    if (ref.minus) for (const cls of await classesOf(ref.minus, `${type} classes`)) classes.delete(cls);
    types[type] = classes;
  }
  const place = await classesOf(decl.place, `${decl.name} classes`);
  run.phase(`Reading what ${decl.what} is not...`);
  const kills = await byKey(killsOf(decl));
  const others = await byKey(decl.others);
  const noClass: Record<string, ReadonlySet<string>> = {};
  for (const { root } of decl.noClass.unless ?? []) noClass[root] = await tree(root, 'classes');
  const shared = await byKey(decl.shared ?? {});
  const named: Record<string, ReadonlySet<string>> = {};
  for (const [name, ref] of Object.entries(decl.trees ?? {})) named[name] = await classesOf(ref, name);
  return { place, types, kills, others, noClass, shared, named };
}

/** The most telling type its classes name: the first of the kind's types whose classes it carries, else the kind's fallback. */
export function declaredType<Type extends string>(decl: PlaceKindDeclaration<Type>, classes: readonly string[], trees: DeclaredTrees<Type>): Type {
  const type = decl.types.find((each) => carries(classes, trees.types[each])) ?? decl.fallback;
  const retype = decl.retype;
  if (retype && retype.from.includes(type) && carries(classes, trees.named[retype.whenTree]) && carries(classes, trees.types[retype.whenType])) {
    return retype.to;
  }
  return type;
}

/** Whether a type of `types`, every type of the kind's where absent, names a candidate of `classes`. */
function typed<Type extends string>(decl: PlaceKindDeclaration<Type>, classes: readonly string[], trees: DeclaredTrees<Type>, types?: readonly Type[]): boolean {
  return (types ?? decl.types).some((type) => carries(classes, trees.types[type]));
}

/** Why the classes a candidate carries refuse it before the kind's own are read: no place to visit, another kind's, no class of the kind. */
function refusedByItsClasses<Type extends string>(decl: PlaceKindDeclaration<Type>, classes: readonly string[], trees: DeclaredTrees<Type>): AdmissionWhy | null {
  const kill = Object.entries(killsOf(decl)).find(([key]) => carries(classes, trees.kills[key]));
  if (kill) return kill[1].why;
  const other = Object.entries(decl.others).find(([key, { unlessTyped }]) =>
    carries(classes, trees.others[key]) && !(unlessTyped && typed(decl, classes, trees, unlessTyped)));
  if (other) return other[1].why;
  if (carries(classes, trees.place)) return null;
  return (decl.noClass.unless ?? []).find(({ root }) => carries(classes, trees.noClass[root]))?.why ?? decl.noClass.why;
}

/** Whether an exception refuses a candidate whose own classes of the kind are `own`. */
function exceptionRefuses<Type extends string>(
  decl: PlaceKindDeclaration<Type>, exception: KindException<Type>, classes: readonly string[], own: readonly string[], trees: DeclaredTrees<Type>,
): boolean {
  if (exception.refuse === 'untyped') return carries(classes, trees.named[exception.when]) && !typed(decl, classes, trees, exception.unlessTyped);
  const when = exception.when ? trees.named[exception.when] ?? EMPTY : null;
  const met = when === null || classes.some((c) => when.has(c) && !(exception.outsideKind && trees.place.has(c)));
  const only = trees.named[exception.only] ?? EMPTY;
  return met && own.every((c) => only.has(c));
}

/** Why the kind refuses a candidate its classes name: what it shares with another kind, or one of its exceptions. */
function refusedByTheKind<Type extends string>(decl: PlaceKindDeclaration<Type>, classes: readonly string[], trees: DeclaredTrees<Type>): AdmissionWhy | null {
  const notOwn = [...Object.values(trees.shared), ...(decl.notOwn ?? []).map((name) => trees.named[name] ?? EMPTY)];
  const own = classes.filter((c) => trees.place.has(c) && !notOwn.some((set) => set.has(c)));
  const shared = Object.entries(decl.shared ?? {}).find(([key]) => carries(classes, trees.shared[key]));
  if (shared && own.length === 0) return shared[1].why;
  return (decl.exceptions ?? []).find((exception) => exceptionRefuses(decl, exception, classes, own, trees))?.why ?? null;
}

/**
 * What the kind reads a place's uses as (#3133, `UsesKind`): each dated
 * class's type by the kind's own rule (`declaredType`), its retype included,
 * where the class is of one of its types or of the kind at all, its fallback
 * then: a *railway bridge* is a bridge, and a lock that is a power station's
 * dam is a dam. Any other class bears on nothing. Asks only these classes,
 * never a whole tree.
 */
export function declaredUses<Type extends string>(decl: PlaceKindDeclaration<Type>): UsesKind {
  const retypeTree = decl.retype ? decl.trees?.[decl.retype.whenTree] : undefined;
  return async (sparql, classes) => {
    const refs: ClassRef[] = [decl.place, ...(retypeTree ? [retypeTree] : []), ...decl.types.flatMap((type) => {
      const ref = decl.typeClasses[type];
      return ref ? [ref, ...(ref.minus ? [ref.minus] : [])] : [];
    })];
    const under = await fetchRootsOfClasses(sparql, [...classes], refs.flatMap((ref) => ref.roots ?? []));
    const setOf = (ref: ClassRef | undefined): Set<string> => new Set(ref
      ? classes.filter((cls) => (ref.classes ?? []).includes(cls) || (ref.roots ?? []).some((root) => under.get(cls)?.includes(root)))
      : []);
    const types: Partial<Record<Type, ReadonlySet<string>>> = {};
    for (const type of decl.types) {
      const ref = decl.typeClasses[type];
      if (!ref) continue;
      const minus = setOf(ref.minus);
      types[type] = new Set([...setOf(ref)].filter((cls) => !minus.has(cls)));
    }
    const named = decl.retype && retypeTree ? { [decl.retype.whenTree]: setOf(retypeTree) } : {};
    const trees: DeclaredTrees<Type> = { place: setOf(decl.place), types, kills: {}, others: {}, noClass: {}, shared: {}, named };
    const out = new Map<string, string>();
    for (const cls of classes) {
      if (trees.place.has(cls) || decl.types.some((type) => trees.types[type]?.has(cls))) out.set(cls, declaredType(decl, [cls], trees));
    }
    return { types: out, worship: null };
  };
}

/** Whether a candidate is a place of the kind a traveller visits, and the type it is filed under (the order is the module's). */
export function declaredVerdict<Type extends string>(decl: PlaceKindDeclaration<Type>, facts: PlaceFacts, trees: DeclaredTrees<Type>): DeclaredVerdict<Type> {
  const refused = refusedByItsClasses(decl, facts.classes, trees) ?? refusedByTheKind(decl, facts.classes, trees);
  if (refused) return { pass: false, why: refused };
  if (!facts.onEarth || facts.lat === null || facts.lon === null) return { pass: false, why: facts.onEarth ? why('no-coordinate') : why('off-earth') };
  return { pass: true, type: declaredType(decl, facts.classes, trees) };
}

/** A declared kind with what the place pass, the surroundings tier and the coverage report read of it. */
export interface DeclaredKind<Type extends string> {
  kind: PlaceKind<DeclaredTrees<Type>>;
  verdict(facts: PlaceFacts, trees: DeclaredTrees<Type>): DeclaredVerdict<Type>;
  typeOf(classes: readonly string[], trees: DeclaredTrees<Type>): Type;
  /** Decide from the kind's share: the rule, then the world bars (`classifyByWorldBars`). */
  classify(share: KindShare<DeclaredTrees<Type>>, admitted: ReadonlySet<string>, sparql: SparqlFn, read?: WorldRead, history?: WorldHistory):
    ReturnType<typeof classifyByWorldBars>;
  /** The kind in the surroundings tier (ADR-0171): every place-class item measured against its surroundings, the rule over the survivors. */
  surroundings: SurroundingsKind<DeclaredTrees<Type>>;
  /** The kind's classifier as a source of the place pass reads it (`placeSource`). */
  classifier: PlaceClassifier & { surroundings: SurroundingsReader };
}

/** Build a kind's trees, verdict and adapters from its declaration. */
export function declaredKind<Type extends WikidataLandmark['type']>(decl: PlaceKindDeclaration<Type>): DeclaredKind<Type> {
  const kind: PlaceKind<DeclaredTrees<Type>> = {
    name: decl.name,
    trees: (run) => fetchDeclaredTrees(decl, run),
    poolClasses: (trees) => ({ broad: decl.pool, narrow: trees.place }),
    readsContainers: false,
    admissionPool: WORLD_FRAME.poolSitelinks,
  };
  const verdict = (facts: PlaceFacts, trees: DeclaredTrees<Type>) => declaredVerdict(decl, facts, trees);
  const typeOf = (classes: readonly string[], trees: DeclaredTrees<Type>) => declaredType(decl, classes, trees);
  const classify: DeclaredKind<Type>['classify'] = (share, admitted, sparql, read, history) =>
    classifyByWorldBars(share, admitted, { verdict, logPrefix: decl.logPrefix }, sparql, read, history);
  const surroundings: SurroundingsKind<DeclaredTrees<Type>> = {
    kind,
    classesOf: (trees) => trees.place,
    typeOf,
    verdict: (entity, share) => verdict({ classes: share.facts.get(entity.qid)?.classes ?? [], onEarth: entity.onEarth, lat: entity.lat, lon: entity.lon }, share.trees),
    ...(decl.venues ? { venues: true } : {}),
    ...(decl.venueLines ? { venueLineTypes: decl.venueLines } : {}),
    logPrefix: decl.logPrefix,
  };
  const classifier = {
    classify: (gathered: GatheredPlaces, admitted: ReadonlySet<string>, sparql: SparqlFn, history?: WorldHistory) =>
      classify(shareOf(gathered, kind), admitted, sparql, undefined, history),
    types: decl.types,
    tag: decl.tag,
    surroundings: surroundingsReader(surroundings),
    uses: declaredUses(decl),
  };
  return { kind, verdict, typeOf, classify, surroundings, classifier };
}
