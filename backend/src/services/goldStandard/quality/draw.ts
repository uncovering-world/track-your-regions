/**
 * The draw of a city's quality review (#3286, ADR-0270 decision 5, the fourth question): which places of the city's
 * region lists a reviewer judges. Every place on a first screen is reviewed, a census. The tails and the sections of
 * what no longer stands are sampled, stratified by section and kind, each stratum's sample sized so that its 95%
 * interval is no wider than ±15 points. A place the gold holds takes its verdicts from gold:compare and gold:view.
 *
 * The draw is seeded: the same lists and seed give the same sheet.
 */
import { commonsFile } from '../compare/catalogue.js';
import { metresBetween, type Alignment } from '../compare/align.js';
import type { Outcome } from '../compare/fields.js';
import type { CityReport } from '../compare/report.js';
import type { Point } from '../compare/types.js';
import type { ListRow, RegionList } from '../publicReads.js';
import type { ViewCheck, ViewOutcome } from '../view/check.js';
import { VIEW_CHECKS, type CardRead } from '../view/view.js';
import { CHECKS, HEAD, type CheckName, type Judgement, type SheetPlace, type SheetStratum, type Verdict } from './sheet.js';

/** The normal quantile of a 95% interval. */
export const Z_95 = 1.96;
/** The share whose interval is widest, which a sample sized for it holds for every share. */
const WORST_SHARE = 0.5;
/** The half-width a stratum's 95% interval is held to. */
const HALF_WIDTH = 0.15;

/**
 * The sample a stratum of `population` places needs: n0 = z²·p(1−p)/e² for an unbounded one, reduced by the finite
 * population correction, n = n0 / (1 + (n0 − 1)/N), rounded up. The correction never asks for more than N, so a
 * stratum no larger than its sample is drawn whole, and an empty one not at all.
 */
export function sampleSize(population: number): number {
  const unbounded = (Z_95 ** 2 * WORST_SHARE * (1 - WORST_SHARE)) / HALF_WIDTH ** 2;
  return Math.ceil(unbounded / (1 + (unbounded - 1) / population));
}

/** Mulberry32: a small seeded generator of numbers in [0, 1), the same sequence for the same seed. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a of a stratum's name, so each stratum draws from a sequence of its own. */
function hashName(name: string): number {
  let hash = 0x811c9dc5;
  for (const char of name) hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  return hash;
}

/** Draw `n` ids at random: the ids sorted, then a partial Fisher–Yates shuffle; the drawn ids come back sorted. */
export function drawIds(ids: number[], n: number, seed: number): number[] {
  const pool = [...ids].sort((a, b) => a - b);
  const random = mulberry32(seed);
  const count = Math.min(n, pool.length);
  for (let at = 0; at < count; at += 1) {
    const pick = at + Math.floor(random() * (pool.length - at));
    [pool[at], pool[pick]] = [pool[pick]!, pool[at]!];
  }
  return pool.slice(0, count).sort((a, b) => a - b);
}

export type Section = 'head' | 'tail' | 'noLonger';

/** The survey region's circle (db/catalogue-coverage/regions.jsonl). */
export interface Circle { lat: number; lon: number; radius_km: number }

/** A place of the lists read: its row in the first section that shows it, head before tail before "no longer there". */
export interface ListedPlace {
  row: ListRow;
  section: Section;
  region: string;
  stratum: string;
  /** the row's point, or null on a whole */
  point: Point | null;
  /** whether a list read shows it under "no longer there", in any kind */
  noLongerThere: boolean;
}

/** The stratum of a row: the head is one, a census; the rest are by section and kind. */
export function stratumOf(section: Section, kind: string): string {
  return section === 'head' ? HEAD : `${section}:${kind}`;
}

/** Where a row stands: its point, or for a whole the anchor of its places' frame, or nowhere. */
function placedAt(row: ListRow): Point | null {
  if (row.latitude !== null && row.longitude !== null) return { lat: row.latitude, lon: row.longitude };
  if (row.focus) return { lat: row.focus.anchorPoint[1], lon: row.focus.anchorPoint[0] };
  return null;
}

/**
 * The places of the lists that stand in the circle, each once. A whole stands where its places' frame is anchored; a
 * row with neither a point nor a frame is kept, since nothing places it outside, and is counted apart.
 */
export function listedPlaces(lists: RegionList[], circle: Circle): ListedPlace[] {
  const centre = { lat: circle.lat, lon: circle.lon };
  const inside = (row: ListRow): boolean => {
    const at = placedAt(row);
    return at === null || metresBetween(at, centre) <= circle.radius_km * 1000;
  };
  const byId = new Map<number, ListedPlace>();
  const sorted = [...lists].sort((a, b) => a.id - b.id);
  for (const section of ['head', 'tail', 'noLonger'] as const) {
    for (const list of sorted) {
      for (const row of list[section].filter(inside)) addListed(byId, row, section, list.name);
    }
  }
  return [...byId.values()];
}

/** A row of a list, as a place the first time it is met, and as its "no longer there" mark after. */
function addListed(byId: Map<number, ListedPlace>, row: ListRow, section: Section, region: string): void {
  const held = byId.get(row.id);
  if (held) {
    if (section === 'noLonger') held.noLongerThere = true;
    return;
  }
  const point = row.latitude !== null && row.longitude !== null ? { lat: row.latitude, lon: row.longitude } : null;
  byId.set(row.id, { row, section, region, stratum: stratumOf(section, row.kind_name), point, noLongerThere: section === 'noLonger' });
}

/** The strata in the sheet's order: the head first, then by name. */
function strataOrder(a: string, b: string): number {
  if (a === HEAD || b === HEAD) return Number(b === HEAD) - Number(a === HEAD);
  return a.localeCompare(b);
}

/** The strata of the places, by name with the head first, and the places drawn of each. */
export function drawStrata(places: ListedPlace[], seed: number): { strata: SheetStratum[]; drawn: ListedPlace[] } {
  const byStratum = new Map<string, ListedPlace[]>();
  for (const place of places) byStratum.set(place.stratum, [...(byStratum.get(place.stratum) ?? []), place]);
  const names = [...byStratum.keys()].sort(strataOrder);
  const strata: SheetStratum[] = [];
  const drawn: ListedPlace[] = [];
  for (const name of names) {
    const members = byStratum.get(name)!;
    const ids = members.map((place) => place.row.id);
    const n = name === HEAD ? ids.length : sampleSize(ids.length);
    const chosen = new Set(drawIds(ids, n, (seed ^ hashName(name)) >>> 0));
    const kept = members.filter((place) => chosen.has(place.row.id)).sort((a, b) => a.row.name.localeCompare(b.row.name) || a.row.id - b.row.id);
    strata.push({ stratum: name, population: ids.length, drawn: kept.length, without_point: members.filter((place) => placedAt(place.row) === null).length });
    drawn.push(...kept);
  }
  return { strata, drawn };
}

const COMPARE_VERDICT: Record<Outcome, Verdict> = {
  agree: 'right', differ: 'wrong', review: 'cant_tell', 'only in the catalogue': 'wrong', 'only in the gold': 'wrong',
};
/**
 * A pin's verdict: a point only one side holds says nothing of where the pin stands, since the catalogue holds no
 * point for a place it draws by its outline (the Colosseum, a square), so the reviewer judges it.
 */
const PIN_VERDICT: Record<Outcome, Verdict | null> = { ...COMPARE_VERDICT, 'only in the catalogue': null, 'only in the gold': null };
const VIEW_VERDICT: Record<ViewOutcome, Verdict> = { agree: 'right', differ: 'wrong', missing: 'wrong' };

const UNJUDGED: Judgement = { verdict: null, source: null, note: null };

interface Said { verdict: Verdict; goldSays: string; shown: string }

/** The verdict of several cases of one subject: wrong if any is, else can't tell if any is, else right. */
function worstOf(cases: Said[]): Verdict {
  if (cases.some((entry) => entry.verdict === 'wrong')) return 'wrong';
  return cases.some((entry) => entry.verdict === 'cant_tell') ? 'cant_tell' : 'right';
}

/** One check's verdict from a report's cases of one subject, with what each case that was not right said. */
function fromCases(source: string, cases: Said[]): Judgement {
  if (cases.length === 0) return UNJUDGED;
  const verdict = worstOf(cases);
  const notes = cases.filter((entry) => entry.verdict !== 'right').map((entry) => `the gold says ${entry.goldSays}; ${entry.shown}`);
  return { verdict, source, note: notes.length > 0 ? notes.join(' | ') : null };
}

/** What gold:compare and gold:view said of a city's gold subjects, which the sheet's gold places take their verdicts from. */
export interface GoldOutcomes { city: string; alignment: Alignment; compare: CityReport; view: ViewCheck[] }

/** A sheet place's gold subject and its verdicts: those the two reports give, and null where they say nothing. */
export function goldJudgements(placeId: number, outcomes: GoldOutcomes): { gold: string | null; checks: Record<CheckName, Judgement> } {
  const checks = Object.fromEntries(CHECKS.map((check) => [check, UNJUDGED])) as Record<CheckName, Judgement>;
  const { alignment, compare, view, city } = outcomes;
  const gold = alignment.goldOf.get(`place:${placeId}`) ?? null;
  const found = alignment.found.find((entry) => entry.catalogue.sort === 'place' && entry.catalogue.id === placeId);
  if (!gold || !found) return { gold, checks };
  const label = found.gold.key.replace(`${city}/`, '');
  const merged = alignment.shared.filter((entry) => entry.catalogue.sort === 'place' && entry.catalogue.id === placeId);
  checks.one_place = merged.length > 0
    ? { verdict: 'wrong', source: 'gold:compare', note: `holds ${[found.gold, ...merged.map((entry) => entry.gold)].map((subject) => subject.slug).join(', ')} as one place` }
    : { verdict: 'right', source: 'gold:compare', note: null };
  const compared = (
    cases: { gold: string; outcome: Outcome; goldSays: string; catalogueSays: string }[] | undefined, verdicts: Record<Outcome, Verdict | null>,
  ): Judgement => fromCases('gold:compare',
    (cases ?? []).filter((entry) => entry.gold === label && verdicts[entry.outcome] !== null)
      .map((entry) => ({ verdict: verdicts[entry.outcome]!, goldSays: entry.goldSays, shown: `the catalogue says ${entry.catalogueSays}` })));
  const viewed = (name: string): Judgement => fromCases('gold:view',
    (view.find((check) => check.name === name)?.cases ?? []).filter((entry) => entry.gold === label)
      .map((entry) => ({ verdict: VIEW_VERDICT[entry.outcome], goldSays: entry.goldSays, shown: `the traveller sees ${entry.viewShows}` })));
  checks.name = viewed(VIEW_CHECKS.name);
  checks.pin = compared(compare.fields.find((field) => field.name === 'location')?.cases, PIN_VERDICT);
  checks.picture = viewed(VIEW_CHECKS.picture);
  checks.kind = compared(compare.kinds.cases, COMPARE_VERDICT);
  checks.whole = viewed(VIEW_CHECKS.whole);
  checks.no_longer_there = viewed(VIEW_CHECKS.listed);
  return { gold, checks };
}

/** What the card names as the place's whole, or the places it lies within. */
function wholeOf(card: CardRead | undefined): string | null {
  if (!card) return null;
  const named = [card.part_of ? `part of ${card.part_of.name}` : null, ...card.lies_within.map((other) => `within ${other.name}`)].filter(Boolean);
  return named.length > 0 ? named.join('; ') : null;
}

/** The picture a row shows: its Commons file, or the address of a picture we host. */
function pictureOf(url: string | null): string | null {
  if (!url) return null;
  return url.startsWith('/') ? url : commonsFile(url) ?? url;
}

/** The sheet's places: each drawn place with what the traveller meets and its gold verdicts. */
export function sheetPlaces(drawn: ListedPlace[], cards: Map<number, CardRead>, outcomes: GoldOutcomes): SheetPlace[] {
  return drawn.map((place) => {
    const { gold, checks } = goldJudgements(place.row.id, outcomes);
    return {
      id: place.row.id,
      name: place.row.name,
      stratum: place.stratum,
      region: place.region,
      kind: place.row.kind_name,
      point: place.point,
      picture: pictureOf(place.row.image_url),
      whole: wholeOf(cards.get(place.row.id)),
      no_longer_there: place.noLongerThere,
      gold,
      checks,
    };
  });
}
