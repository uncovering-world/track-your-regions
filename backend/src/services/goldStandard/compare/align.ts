/**
 * The comparison's second step (#3249, ADR-0270 decision 5): which catalogue
 * subject each gold subject is. A subject is found by an identifier first, a
 * Wikidata item, a World Heritage reference or an OpenStreetMap object, then by
 * its name beside its point, in a kind both hold: a café named for the church
 * beside it is not the church. One the catalogue does not hold as itself is held
 * in another shape when the catalogue holds only its whole or only its parts:
 * the Vatican Pinacoteca only as the Vatican Museums, the Colosseum
 * Archaeological Park only as its monuments. The rest are missing, each with
 * the catalogue's places that stand near it, for the reader to adjudicate.
 */
import { foldLabel } from '@tyr/shared/labels';
import { isOpenEnd } from '../edtf.js';
import { statementsOf, statementValue } from '../fileSchema.js';
import type { GoldSubject } from '../validate.js';
import { catalogueKey, type CatalogueSubject, type Point } from './types.js';

/** How far from the gold's point a place found by its name may stand, and how far a near place is looked for. */
export const NEAR_METRES = 250;
/** How alike two names must be to be one place's (trigram similarity, as pg_trgm's). */
export const SAME_NAME = 0.5;

export type FoundBy = 'wikidata' | 'whc' | 'osm' | 'name and point';

export interface Found { gold: GoldSubject; catalogue: CatalogueSubject; by: FoundBy }
export interface OtherShape { gold: GoldSubject; why: string }
export interface Near { catalogue: CatalogueSubject; metres: number }
export interface Missing { gold: GoldSubject; near: Near[] }
/** Gold subjects whose identifiers one catalogue subject holds: the catalogue holds them as one. */
export interface Shared { gold: GoldSubject; with: GoldSubject; catalogue: CatalogueSubject }

export interface Alignment {
  found: Found[];
  otherShape: OtherShape[];
  missing: Missing[];
  /** gold subjects the catalogue holds as one subject another gold subject was found as; each is in `otherShape` too */
  shared: Shared[];
  /** a catalogue subject's key to the gold subject it was found as */
  goldOf: Map<string, string>;
}

const SCHEMES = ['wikidata', 'whc', 'osm'] as const;

/** A name folded for matching: its typesetting, case and accents removed, and St read as Saint. */
export function foldName(name: string): string {
  // "St Peter's" and "Saint Peter's" are one name
  return foldLabel(name).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/(^| )st(?= |$)/gu, '$1saint');
}

function trigrams(name: string): Set<string> {
  const grams = new Set<string>();
  for (const word of foldName(name).split(' ').filter(Boolean)) {
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i += 1) grams.add(padded.slice(i, i + 3));
  }
  return grams;
}

/** How alike two names are, 0 to 1: the share of their trigrams they have in common. */
export function nameSimilarity(a: string, b: string): number {
  const one = trigrams(a);
  const two = trigrams(b);
  if (one.size === 0 || two.size === 0) return 0;
  let shared = 0;
  for (const gram of one) if (two.has(gram)) shared += 1;
  return shared / (one.size + two.size - shared);
}

/** The great-circle distance between two points, in metres. */
export function metresBetween(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** A gold subject's names: its name statements and its aliases. */
export function goldNames(subject: GoldSubject): string[] {
  const statements = subject.data.statements as Record<string, unknown>;
  return [...statementsOf(statements.name), ...statementsOf(statements.alias)]
    .map(statementValue).filter((value): value is string => typeof value === 'string');
}

/** A gold place's point today: its location statement whose period is open, a withdrawn one left out. */
export function goldPoint(subject: GoldSubject): Point | null {
  const locations = statementsOf((subject.data.statements as Record<string, unknown>).location);
  for (const location of locations) {
    const whole = location as { value?: Point; until?: string; lat?: number; withdrawn?: true };
    if (whole.lat !== undefined) return location as Point;
    if (whole.value && !whole.withdrawn && isOpenEnd(whole.until)) return whole.value;
  }
  return null;
}

/** The gold subjects a subject is `part_of`, as keys, a withdrawn statement left out; one role's alone where it is given. */
export function wholesOf(subject: GoldSubject, role?: string): string[] {
  return statementsOf((subject.data.statements as Record<string, unknown>).part_of)
    .filter((statement) => !(statement as { withdrawn?: true }).withdrawn)
    .filter((statement) => role === undefined || (statement as { role?: string } | null)?.role === role).map(statementValue).filter((value): value is string => typeof value === 'string')
    .map((reference) => (reference.includes('/') ? reference : `${subject.city}/${reference}`));
}

function idsOf(subject: GoldSubject, scheme: (typeof SCHEMES)[number]): string[] {
  return statementsOf(subject.data.ids?.[scheme]).map(String);
}

function byIdentifier(gold: GoldSubject, index: Map<string, CatalogueSubject[]>): { catalogue: CatalogueSubject; by: FoundBy } | null {
  for (const scheme of SCHEMES) {
    for (const id of idsOf(gold, scheme)) {
      const held = (index.get(`${scheme}:${id}`) ?? []).filter((candidate) => candidate.sort === gold.data.subject);
      if (held[0]) return { catalogue: held[0], by: scheme };
    }
  }
  return null;
}

function heldAsOtherSort(gold: GoldSubject, index: Map<string, CatalogueSubject[]>): CatalogueSubject | null {
  for (const scheme of SCHEMES) {
    for (const id of idsOf(gold, scheme)) {
      const other = (index.get(`${scheme}:${id}`) ?? []).find((candidate) => candidate.sort !== gold.data.subject);
      if (other) return other;
    }
  }
  return null;
}

function near(point: Point, places: CatalogueSubject[]): Near[] {
  return places.flatMap((place) => {
    if (!place.point) return [];
    const metres = metresBetween(point, place.point);
    return metres <= NEAR_METRES ? [{ catalogue: place, metres }] : [];
  }).sort((a, b) => a.metres - b.metres);
}

function byNameAndPoint(gold: GoldSubject, unclaimed: CatalogueSubject[]): CatalogueSubject | null {
  const point = goldPoint(gold);
  if (!point || gold.data.subject !== 'place') return null;
  const names = goldNames(gold);
  const kinds = Object.keys(gold.data.kinds ?? {});
  let best: { place: CatalogueSubject; score: number } | null = null;
  for (const { catalogue } of near(point, unclaimed).filter((entry) => Object.keys(entry.catalogue.kinds).some((kind) => kinds.includes(kind)))) {
    const score = Math.max(...names.flatMap((name) => catalogue.names.map((other) => nameSimilarity(name, other))));
    if (score >= SAME_NAME && (!best || score > best.score)) best = { place: catalogue, score };
  }
  return best?.place ?? null;
}

/**
 * Align a city's gold subjects with the catalogue. `subjects` is every gold subject, so a whole in another city or in
 * world/ is known; only the city's own are aligned.
 */
export function align(city: string, subjects: Map<string, GoldSubject>, catalogue: CatalogueSubject[]): Alignment {
  const index = identifierIndex(catalogue);
  const own = [...subjects.values()].filter((subject) => subject.city === city);
  const found: Found[] = [];
  const goldOf = new Map<string, string>();
  const record = (gold: GoldSubject, held: CatalogueSubject, by: FoundBy): void => {
    found.push({ gold, catalogue: held, by });
    goldOf.set(catalogueKey(held.sort, held.id), gold.key);
  };
  const left: GoldSubject[] = [];
  const shared: Shared[] = [];
  for (const gold of own) {
    const hit = byIdentifier(gold, index);
    const first = hit ? goldOf.get(catalogueKey(hit.catalogue.sort, hit.catalogue.id)) : undefined;
    if (hit && first) shared.push({ gold, with: subjects.get(first)!, catalogue: hit.catalogue });
    else if (hit) record(gold, hit.catalogue, hit.by);
    else left.push(gold);
  }
  const unclaimed = (): CatalogueSubject[] => catalogue.filter((held) => held.sort === 'place' && !goldOf.has(catalogueKey(held.sort, held.id)));
  const stillLeft: GoldSubject[] = [];
  for (const gold of left) {
    const hit = byNameAndPoint(gold, unclaimed());
    if (hit) record(gold, hit, 'name and point');
    else stillLeft.push(gold);
  }
  knowElsewhere(city, subjects, index, goldOf);
  const rest = notFound(stillLeft, own, found, index, unclaimed());
  const sharedShapes = shared.map(({ gold, with: first }) => ({ gold, why: `held as one place with ${first.slug}` }));
  return { found, goldOf, shared, ...rest, otherShape: [...sharedShapes, ...rest.otherShape] };
}

/** A relation may name a subject of world/ or of another city: its catalogue subject is known by it, and not counted. */
function knowElsewhere(city: string, subjects: Map<string, GoldSubject>, index: Map<string, CatalogueSubject[]>, goldOf: Map<string, string>): void {
  for (const gold of [...subjects.values()].filter((subject) => subject.city !== city)) {
    const hit = byIdentifier(gold, index);
    const key = hit ? catalogueKey(hit.catalogue.sort, hit.catalogue.id) : null;
    if (key && !goldOf.has(key)) goldOf.set(key, gold.key);
  }
}

/** Each catalogue subject under every identifier it holds, `scheme:value`. */
function identifierIndex(catalogue: CatalogueSubject[]): Map<string, CatalogueSubject[]> {
  const index = new Map<string, CatalogueSubject[]>();
  for (const held of catalogue) {
    for (const id of SCHEMES.flatMap((scheme) => held.ids[scheme].map((value) => `${scheme}:${value}`))) {
      index.set(id, [...(index.get(id) ?? []), held]);
    }
  }
  return index;
}

/** The gold subjects found neither by identifier nor by name: held in another shape, or missing with what stands near. */
function notFound(
  left: GoldSubject[], own: GoldSubject[], found: Found[], index: Map<string, CatalogueSubject[]>, unclaimed: CatalogueSubject[],
): Pick<Alignment, 'otherShape' | 'missing'> {
  const foundKeys = new Map(found.map((entry) => [entry.gold.key, entry]));
  const otherShape: OtherShape[] = [];
  const missing: Missing[] = [];
  for (const gold of left) {
    const why = otherShapeOf(gold, own, foundKeys, index);
    const point = goldPoint(gold);
    if (why) otherShape.push({ gold, why });
    else missing.push({ gold, near: point ? near(point, unclaimed).slice(0, 3) : [] });
  }
  return { otherShape, missing };
}

/** Why a gold subject the catalogue does not hold as itself is held in another shape, or null. */
function otherShapeOf(
  gold: GoldSubject, own: GoldSubject[], foundKeys: Map<string, Found>, index: Map<string, CatalogueSubject[]>,
): string | null {
  const otherSort = heldAsOtherSort(gold, index);
  if (otherSort) return `held as a ${otherSort.sort}, ${otherSort.name}`;
  const wholes = wholesOf(gold).map((key) => foundKeys.get(key)).filter((entry): entry is Found => entry !== undefined);
  if (wholes.length > 0) return `held only as its whole, ${wholes.map((entry) => entry.catalogue.name).join(', ')}`;
  const parts = own.filter((subject) => wholesOf(subject).includes(gold.key)).map((subject) => foundKeys.get(subject.key))
    .filter((entry): entry is Found => entry !== undefined);
  if (parts.length > 0) return `held only as its parts, ${parts.map((entry) => entry.catalogue.name).join(', ')}`;
  return null;
}
