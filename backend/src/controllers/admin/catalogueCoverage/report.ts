/**
 * The coverage report: what the catalogue holds of what a traveller expects, and
 * which kind the expectations ask for most (ADR-0081).
 *
 * `buildCoverageReport` is pure: it takes the facts `readCoverageFacts` read and
 * decides. Three things come out of it:
 *
 * - per region, how many expectations stand in each verdict, the lists' tails
 *   apart: a kind whose map shows a crowded city's best-known places of a type
 *   (ADR-0172) is asked, around each entry, for as many entries of its type as
 *   the map would show there, the most named first (#2246);
 * - per proposed kind, how much the surveys expect of it: the recommendation of
 *   what to build, which an issue cites and no code acts on;
 * - per live kind, the expected things it lacks, the well-known ones by name, each
 *   with the judgement a person recorded on its gap in the committed ledger, where
 *   there is one (ADR-0116), and the judgements whose gap has since closed;
 * - per region, the other direction (#1601): what it offers that no guide names,
 *   least known first, each with its row judgement, and the rows a person judged
 *   not worth a visit that a kind still offers;
 * - per live kind with a calibration list (#1864), how many of the tops a
 *   traveller expects of it a reader sees, and why each miss stands: held for a
 *   curator, refused by the kind's last run with its reason, reached by no
 *   kind's classes or by another kind's alone (#2146), or absent, under the
 *   kind's editions line or a candidate no run named.
 */

import type { ClassReach } from '../../../services/catalogueCoverage/classReach.js';
import { ROW_CAUSES, type Cause } from '../../../services/catalogueCoverage/files.js';
import { ICONIC_SITELINKS } from '../../../services/sync/museum/tier1.js';
import {
  readCoverageFacts,
  type CoverageDb,
  type CalibrationRow, type CoverageFacts, type ExpectationRow, type JudgementRow, type KindRow, type MatchRow, type NearbyRow,
} from './reportQueries.js';

/**
 * Where one expectation stands, first match wins:
 *
 * - `tail`: every kind it is filed under shows a crowded city's best-known places
 *   of a type alone (`crowding_limit`, ADR-0172), and as many entries of its
 *   region, kind and type within the kind's radius of it rank above it (`tailFilings`). What the
 *   catalogue holds of it is not asked: the map would not show it either, so it
 *   is counted and named, never missed;
 * - `offered`: the catalogue holds it under one of its identifiers and a reader sees it;
 * - `shadowed`: a kind admits it and crowds it out of its city, so no list, map or
 *   count holds it: ten better-known places of its kind and type stand near it,
 *   or a curator keeps it in the shadow (ADR-0180);
 * - `held`: it holds it and a reader does not: waiting for a curator, refused, lost;
 * - `unsorted`: absent, and filed under no kind yet;
 * - `missing_proposed`: absent, no kind it is filed under exists, and at least one is proposed;
 * - `declined`: absent, and every kind it is filed under is one the product will not have
 *   (ADR-0319), so it is counted and never missed;
 * - `same_spot`: absent by identifier from a kind that exists, while an offered
 *   place stands at its spot. A person judges whether that is the same place under
 *   another item, a named point of a serial World Heritage row, or a neighbour; it
 *   is never counted as found;
 * - `missing_live`: absent, a kind it is filed under exists, and nothing stands
 *   at its spot.
 */
export const VERDICTS = ['offered', 'shadowed', 'held', 'same_spot', 'missing_live', 'missing_proposed', 'declined', 'unsorted', 'tail'] as const;
export type Verdict = (typeof VERDICTS)[number];

/** One offered catalogue point at an expectation's spot. */
export type NearbyPoint = Pick<NearbyRow, 'place' | 'point' | 'metres'>;

/** What a person judged about a gap, from the committed ledger (ADR-0116). */
export interface Judgement {
  cause: Cause;
  issue: number | null;
  judged: string;
  note: string;
}

export interface ExpectationResult {
  regionSlug: string;
  slug: string;
  name: string;
  type: string;
  kinds: string[];
  /** Its type in each kind it is filed under, by kind slug (#2246). */
  types: ExpectationRow['kind_types'];
  sourceCount: number;
  sitelinks: number | null;
  verdict: Verdict;
  /** The catalogue rows its identifiers match, offered, shadowed or neither. */
  matches: Pick<MatchRow, 'catalogue_name' | 'kind_id' | 'offered' | 'shadowed'>[];
  /** Offered catalogue points at its spot, nearest first; filled only for `same_spot`. */
  nearby: NearbyPoint[];
}

/** One absent entry of a live kind, with the ledger's line on that gap where a person has judged it. */
export type MissingEntry = Pick<ExpectationResult, 'regionSlug' | 'slug' | 'name' | 'sitelinks' | 'sourceCount' | 'verdict'> & {
  judgement: Judgement | null;
};

export interface RegionCoverage {
  slug: string;
  name: string;
  country: string;
  surveyed: string;
  total: number;
  counts: Record<Verdict, number>;
}

/** How much the surveys expect of a kind the product does not have. */
export interface ProposedKindDemand {
  slug: string;
  name: string;
  form: string;
  /** Its members exist only inside a place, so building it is building what a place holds. */
  inVenue: boolean;
  issue: number | null;
  /** Expectations filed under the kind, and the regions they come from. */
  expected: number;
  /** Of them, those filed under no live kind: what the order of the missing kinds counts. */
  ranked: number;
  regions: number;
  /** Of them, those a reader already sees through another kind. */
  offeredElsewhere: number;
  /** The most named, most known ones. */
  examples: string[];
}

/** What a live kind lacks of what is expected of it. */
export interface LiveKindGaps {
  slug: string;
  name: string;
  /** The sitelinks a thing needs to be well known by this kind's own rule; null where the kind has no such line. */
  line: number | null;
  /** Filed under it and demanded of it: not in the list's tail of this kind. */
  expected: number;
  offered: number;
  /** Filed under it and in its tail: beyond what its map shows of the region's entries of a type (#2246). */
  tail: number;
  /** Demanded, admitted and crowded out of its city (ADR-0172): counted, never a row a person answers. */
  shadowed: number;
  /** Absent from this kind and at or over its line (every absent one, where there is no line), by name, judged or not. */
  wellKnownMissing: MissingEntry[];
  /** Of `wellKnownMissing`, how many a person has judged under each cause, and the issues those judgements name. */
  judgedByCause: JudgedCause[];
  /** Absent from this kind and under its line: the surroundings or the regional tier's to hold. */
  belowLineMissing: number;
  /** The kind against its own calibration list (#1864); null where the kind has no list. */
  calibration: KindCalibration | null;
}

export interface JudgedCause {
  cause: Cause;
  count: number;
  issues: number[];
}

/**
 * Where one top of a kind's calibration list stands (#1864), first match wins:
 * offered by the kind; refused by the kind, with the reason its membership's
 * code gives, or the reason its latest real run gave where the kind holds no
 * coded refusal of it — before held, since a rule change knocks a top the catalogue already
 * holds out through that very refusal, and the reason is what the list is there
 * to surface; admitted, the kind's rule and line let it through and its arrival
 * waits in the review queue, so the line holds it; crowded, admitted and in a
 * crowded city's tail, ten better-known places of its type within 10 km
 * (ADR-0172) or a curator's shadow (ADR-0180), which the display decides and no line does; held, in the catalogue and
 * neither offered by this kind nor waiting for a curator in it (offered by
 * another kind alone, passed and no longer standing, or marked missing before
 * anyone read it); unreached, no kind's class question
 * names its item, so it is a candidate nowhere, and the item's own classes are
 * named (#2146); other_classes, its kind's classes do not reach the item and
 * another kind's do, which are named; absent, which is under the kind's
 * editions line where the list's sitelinks say so, else a candidate its classes
 * reach, or whose reach cannot be read, that no run named — under the readers' line, which the run records
 * nowhere. Class reach is read only for a kind the place pass asks by class and
 * an item whose classes the local Wikidata subset holds; elsewhere an absent top
 * is told by the line alone.
 */
export type CalibrationStanding = 'offered' | 'admitted' | 'crowded' | 'held' | 'refused' | 'unreached' | 'other_classes' | 'under_line' | 'absent';

export interface CalibrationTop {
  slug: string;
  name: string;
  wikidataId: string;
  sitelinks: number | null;
  sources: string[];
  standing: CalibrationStanding;
  /**
   * For a held one, the catalogue place that holds it, or for a work the treasure no venue shows; the run's
   * reason, for a refused one; for one offered by a place that holds it (#2151), that place; for an
   * unreached one, the classes its item carries; for one only other kinds' classes reach, those kinds.
   */
  detail: string | null;
}

/** One reference list's share: how many of its members the kind offers. */
export interface CalibrationBySource {
  slug: string;
  name: string;
  named: number;
  offered: number;
}

/** How a live kind stands to its own calibration list: the tops, the misses by standing, each reference list's share. */
export interface KindCalibration {
  entries: number;
  offered: number;
  /** Admitted by the kind and waiting for a curator: the line holds them, a reader does not see them yet. */
  admitted: number;
  /** Every top the kind does not offer, the most known first. */
  misses: CalibrationTop[];
  /** The admitted ones no reader sees yet, which the report counts and does not name. */
  waiting: CalibrationTop[];
  /**
   * The tops offered by a place that holds them rather than as themselves (#2151), each with
   * that place's name (`detail`), so a reader of the report sees both: the Getty Center,
   * offered as the J. Paul Getty Museum. Counted in `offered`.
   */
  offeredAs: CalibrationTop[];
  bySource: CalibrationBySource[];
}

/** One cause's share of the judged, with the issues the judgements name: `90 door-missing (#628)`. */
export function causeWords(judged: JudgedCause): string {
  const issues = judged.issues.map(issue => `#${issue}`).join(', ');
  const owners = judged.issues.length > 0 ? ` (${issues})` : '';
  return `${judged.count} ${judged.cause}${owners}`;
}

/** A judgement on a gap its kind no longer has: the kind offers the entry, and the line is to be removed. */
export interface StaleJudgement extends Judgement {
  regionSlug: string;
  slug: string;
  name: string;
  kindSlug: string;
  kindName: string;
}

/** One offered place a surveyed region's guides do not name (#1601), with the ledger's line on it where a person has judged it. */
export interface UnnamedPlace {
  experienceId: number;
  name: string;
  /** Null for a place only its source's id names, which the ledger cannot judge. */
  wikidataId: string | null;
  /** The kinds that offer it, as the register names them. */
  kinds: string[];
  sitelinks: number | null;
  km: number;
  judgement: Judgement | null;
}

/** What one surveyed region offers that no guide names, and what a person has made of it. */
export interface RegionUnnamed {
  regionSlug: string;
  regionName: string;
  /** Every offered place within reach no entry names. */
  total: number;
  /** The ones nobody has judged, least known first: the order that finds the junk fastest. */
  unjudged: UnnamedPlace[];
  /** The ones nobody can judge: a place only its source's id names has no Wikidata id for the ledger to key on. */
  unjudgeable: UnnamedPlace[];
  /** Of the judged, how many under each cause. */
  judgedByCause: JudgedCause[];
  /** Judged not worth a visit, and a kind still offers it: a finding the kind's rule or a curator answers. */
  standing: UnnamedPlace[];
  /**
   * Within the circle and standing only in other countries than the region's (#2406):
   * left out of the reach, counted in nothing above and judged by nobody, and listed so a
   * place a traveller walks to across an open border is seen to be left out rather than
   * lost. Seoul's is Kaesong, across the closed border.
   */
  abroad: UnnamedPlace[];
}

/** A judgement on a row no offered place within the region's reach carries now: the finding is answered, and the line is to be removed. */
export interface StaleRowJudgement extends Judgement {
  regionSlug: string;
  wikidataId: string;
}

export interface CoverageReport {
  regions: RegionCoverage[];
  /** By slug; what prints them puts them in the ranking's (`inRankingOrder`). */
  proposedKinds: ProposedKindDemand[];
  liveKinds: LiveKindGaps[];
  expectations: ExpectationResult[];
  staleJudgements: StaleJudgement[];
  unnamed: RegionUnnamed[];
  staleRowJudgements: StaleRowJudgement[];
}

const EXAMPLES = 5;

const key = (row: { region_slug: string; slug: string }): string => `${row.region_slug}\n${row.slug}`;

/** One filing of an entry under a kind: the gap a judgement names, and the unit a tail is drawn over. */
const gapKey = (regionSlug: string, slug: string, kindSlug: string) => `${regionSlug}\n${slug}\n${kindSlug}`;

/** The order a tail is drawn in: the most sources first, then the sitelinks the survey recorded, then the slug. */
const byStrength = (a: ExpectationRow, b: ExpectationRow): number =>
  b.source_count - a.source_count || (b.sitelinks ?? -1) - (a.sitelinks ?? -1) || a.slug.localeCompare(b.slug);

const EARTH_RADIUS_KM = 6371.0088;

/** The great-circle distance between two survey coordinates, in kilometres. */
function kmBetween(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

const located = (entry: ExpectationRow): entry is ExpectationRow & { lat: number; lon: number } => entry.lat !== null && entry.lon !== null;

/**
 * The filings the map would not show (#2246), by the display rule's own
 * geometry. A crowded city hides a place of a kind and type when its
 * `crowding_limit` better-known places lie within `crowding_radius_km` of it
 * (ADR-0172), so an entry of a region is in its list's tail when that many
 * entries of the same region, kind and type, within the kind's radius of it by
 * the survey file's own coordinates, rank above it. Rank is the most sources,
 * then the sitelinks the survey file records, then slug: never anything the
 * catalogue holds, which is what the report judges. An entry with no
 * coordinate is ranked against the whole of its region's group, and an entry
 * with one counts no entry without. An untyped entry stands with the region's
 * other untyped entries of the kind. A kind that declares no limit has no
 * tail, nor has a type it exempts (`crowding_exempt_types`, Archaeology's
 * museums): every entry filed under it is demanded.
 */
function tailFilings(expectations: readonly ExpectationRow[], kinds: ReadonlyMap<string, KindRow>): Set<string> {
  const groups = new Map<string, { kindSlug: string; limit: number; radiusKm: number; entries: ExpectationRow[] }>();
  for (const entry of expectations) {
    for (const kindSlug of entry.kinds) {
      const kind = kinds.get(kindSlug);
      if (!kind || kind.crowding_limit === null || kind.crowding_radius_km === null) continue;
      const type = entry.kind_types[kindSlug] ?? null;
      if (type !== null && kind.crowding_exempt_types.includes(type)) continue;
      const group = JSON.stringify([entry.region_slug, kindSlug, type]);
      const held = groups.get(group);
      if (held) held.entries.push(entry);
      else groups.set(group, { kindSlug, limit: kind.crowding_limit, radiusKm: kind.crowding_radius_km, entries: [entry] });
    }
  }
  const tail = new Set<string>();
  for (const { kindSlug, limit, radiusKm, entries } of groups.values()) {
    const ranked = [...entries].sort(byStrength);
    ranked.forEach((entry, rank) => {
      const above = ranked.slice(0, rank);
      const near = located(entry) ? above.filter(other => located(other) && kmBetween(entry, other) <= radiusKm) : above;
      if (near.length >= limit) tail.add(gapKey(entry.region_slug, entry.slug, kindSlug));
    });
  }
  return tail;
}

function group<T extends { region_slug: string; slug: string }>(rows: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(key(row));
    if (list) list.push(row);
    else grouped.set(key(row), [row]);
  }
  return grouped;
}

function verdictOf(entry: ExpectationRow, matches: MatchRow[], nearby: NearbyRow[], kinds: Map<string, KindRow>): Verdict {
  if (matches.some(match => match.offered)) return 'offered';
  if (matches.some(match => match.shadowed)) return 'shadowed';
  if (matches.length > 0) return 'held';
  if (entry.kinds.length === 0) return 'unsorted';
  const statuses = entry.kinds.map(slug => kinds.get(slug)?.status);
  if (statuses.every(status => status === 'declined')) return 'declined';
  if (!statuses.includes('live')) return 'missing_proposed';
  // What stands at the spot is asked only of a place a live kind should hold:
  // there a neighbour may be the place itself under another item. A square
  // beside a fountain the catalogue holds is a neighbour and nothing else, a
  // work is at its venue by definition, and a route has no spot to stand on.
  return entry.type === 'place' && nearby.length > 0 ? 'same_spot' : 'missing_live';
}

/**
 * The frame kinds whose other type still enters by its source's line:
 * Archaeology's museums are admitted works-first at the source's
 * `enterSitelinks` (ADR-0058), its sites by the frame (ADR-0179). A top of
 * either is under the line only below the lower of the two, as a work is
 * under the lowest of its doors (`calibrationLineOf`).
 */
const SOURCE_LINE_KEPT: ReadonlySet<string> = new Set(['archaeology']);

/** The kinds whose line is in code and in no register: a work enters on its own sitelinks. */
const CODE_LINES: Readonly<Record<string, number>> = {
  'notable-works': ICONIC_SITELINKS,
};

/**
 * The line a live kind's own rule draws on a member's own sitelinks: the
 * editions bar its last run admitted by, for a place kind the world bars of
 * ADR-0175 admit (`world_editions`, #2321: the run reads its bars off the
 * kind's own pool, so a new kind's line appears with its first run). A survey
 * entry carries editions and no readers, so a top under that bar may still
 * enter on its readers. A kind the world bars admit that has not run has no
 * line: its source row's line is not the one its places enter by. The lower of
 * the bar and the source's line where another type still enters by that
 * (`SOURCE_LINE_KEPT`; with no run, that line alone),
 * else its source's `enterSitelinks` where it states one, else the code's. Places of worship
 * states a line on its source row too, which is the line door two holds a work
 * to, not the one its places enter by. Two kinds have none. World Heritage
 * admits what is inscribed. Art Museums admits a museum through a work it
 * holds, so a museum's own sitelinks are not what that kind asks of it.
 */
function lineOf(kind: KindRow): number | null {
  if (!kind.by_world_bars) return kind.enter_sitelinks ?? CODE_LINES[kind.slug] ?? null;
  const frame = kind.world_editions;
  if (!SOURCE_LINE_KEPT.has(kind.slug) || kind.enter_sitelinks === null) return frame;
  return frame === null ? kind.enter_sitelinks : Math.min(frame, kind.enter_sitelinks);
}

/**
 * The line a calibration top is under (#1988). For a kind of place it is the kind's own.
 * A work reaches a venue through more than one door: an artwork at the museums' line,
 * a find at the finds' line on its source row. So a work is under the line only below
 * the lowest of them.
 */
function calibrationLineOf(kind: KindRow): number | null {
  const lines = [lineOf(kind), kind.form === 'work' ? kind.find_enter_sitelinks : null]
    .filter((line): line is number => line !== null);
  return lines.length === 0 ? null : Math.min(...lines);
}

function shadowedIn(result: ExpectationResult, kind: KindRow): boolean {
  if (kind.experience_kind_id === null) return false;
  return result.matches.some(match => match.shadowed && match.kind_id === kind.experience_kind_id);
}

function offeredIn(result: ExpectationResult, kind: KindRow): boolean {
  // A work has no kind row of its own in the catalogue: offered anywhere is offered.
  if (kind.experience_kind_id === null) return result.matches.some(match => match.offered);
  return result.matches.some(match => match.offered && match.kind_id === kind.experience_kind_id);
}

/** A place two kinds admit is two catalogue rows at one point; the list names it once. */
function distinctPoints(near: NearbyRow[]): NearbyPoint[] {
  const seen = new Set<string>();
  const points: NearbyPoint[] = [];
  for (const { place, point, metres } of near) {
    const id = `${place}\n${point}\n${metres}`;
    if (seen.has(id)) continue;
    seen.add(id);
    points.push({ place, point, metres });
  }
  return points;
}

const byRenown = (a: ExpectationResult, b: ExpectationResult): number =>
  b.sourceCount - a.sourceCount || (b.sitelinks ?? -1) - (a.sitelinks ?? -1) || a.name.localeCompare(b.name);

const toJudgement = (row: JudgementRow): Judgement =>
  ({ cause: row.cause as Cause, issue: row.issue_number, judged: row.judged, note: row.note });

/** A place judged not worth a visit: `not-a-must`, or a `rule-defect` the kind's rule should have refused. */
const notWorthAVisit = (judgement: Judgement | null): boolean =>
  judgement !== null && ROW_CAUSES.has(judgement.cause) && judgement.cause !== 'worth-a-visit';

/** Least known first: the fewest sitelinks, a place with no count last, then by name. */
const byObscurity = (a: UnnamedPlace, b: UnnamedPlace): number =>
  (a.sitelinks ?? Number.MAX_SAFE_INTEGER) - (b.sitelinks ?? Number.MAX_SAFE_INTEGER) || a.name.localeCompare(b.name);

/**
 * What each region offers that no guide names (#1601), with the ledger's row judgements
 * joined by Wikidata id. A judged row no offered place within reach carries now is stale,
 * and a place abroad is out of reach (#2406), so it carries none.
 */
function unnamedByRegion(
  facts: CoverageFacts, kindNames: Map<number, string>, regionNames: Map<string, string>,
): { unnamed: RegionUnnamed[]; stale: StaleRowJudgement[] } {
  const rowKey = (regionSlug: string, wikidataId: string) => `${regionSlug}\n${wikidataId}`;
  const onRows = facts.judgements.filter(row => row.row_wikidata_id !== null);
  const judgements = new Map(onRows.map(row => [rowKey(row.region_slug, row.row_wikidata_id as string), toJudgement(row)]));
  const carried = new Set<string>();
  const places = new Map<string, UnnamedPlace[]>();
  const abroad = new Map<string, UnnamedPlace[]>();
  for (const row of facts.unnamed) {
    const judgement = row.abroad || row.wikidata_id === null ? null : judgements.get(rowKey(row.region_slug, row.wikidata_id)) ?? null;
    if (!row.abroad && row.wikidata_id !== null) carried.add(rowKey(row.region_slug, row.wikidata_id));
    const place: UnnamedPlace = {
      experienceId: row.experience_id,
      name: row.name,
      wikidataId: row.wikidata_id,
      kinds: row.kind_ids.map(id => kindNames.get(id) ?? `kind ${id}`),
      sitelinks: row.sitelinks,
      km: row.km,
      judgement,
    };
    const into = row.abroad ? abroad : places;
    const list = into.get(row.region_slug);
    if (list) list.push(place);
    else into.set(row.region_slug, [place]);
  }
  const unnamed: RegionUnnamed[] = facts.regions.map((region) => {
    const own = places.get(region.slug) ?? [];
    return {
      regionSlug: region.slug,
      regionName: regionNames.get(region.slug) ?? region.slug,
      total: own.length,
      unjudged: own.filter(place => place.judgement === null && place.wikidataId !== null).sort(byObscurity),
      unjudgeable: own.filter(place => place.wikidataId === null).sort(byObscurity),
      judgedByCause: judgedByCause(own),
      standing: own.filter(place => notWorthAVisit(place.judgement)).sort(byObscurity),
      abroad: (abroad.get(region.slug) ?? []).sort((a, b) => a.km - b.km || a.name.localeCompare(b.name)),
    };
  });
  const stale: StaleRowJudgement[] = onRows
    .filter(row => !carried.has(rowKey(row.region_slug, row.row_wikidata_id as string)))
    .map(row => ({ ...toJudgement(row), regionSlug: row.region_slug, wikidataId: row.row_wikidata_id as string }));
  return { unnamed, stale };
}

/** Most known first: the most sitelinks, a top with no count last, then by name. */
const byFame = (a: CalibrationTop, b: CalibrationTop): number =>
  (b.sitelinks ?? -1) - (a.sitelinks ?? -1) || a.name.localeCompare(b.name);

/**
 * Which kinds' classes reach a top's item, where that can be said: the kind's classes were
 * read and the subset holds the item's classes. Null where it cannot.
 */
function reachOf(kind: KindRow, row: CalibrationRow, reach: ClassReach | null) {
  if (reach === null || kind.experience_kind_id === null || !reach.kinds.has(kind.experience_kind_id)) return null;
  const item = reach.items.get(row.wikidata_id);
  return item ? { ...item, own: item.reachedBy.includes(kind.experience_kind_id) } : null;
}

function standingOf(row: CalibrationRow, line: number | null, reach: ReturnType<typeof reachOf>): CalibrationStanding {
  if (row.offered) return 'offered';
  if (row.refused_for !== null) return 'refused';
  if (row.admitted) return 'admitted';
  if (row.crowded) return 'crowded';
  if (row.held_as !== null) return 'held';
  // Before the line: a top no class of its kind names is a candidate of no run, however known.
  if (reach !== null && !reach.own) return reach.reachedBy.length === 0 ? 'unreached' : 'other_classes';
  return line !== null && row.sitelinks !== null && row.sitelinks < line ? 'under_line' : 'absent';
}

/** A live kind against its own list (#1864), or null where it has none. */
function calibrationOf(
  kind: KindRow, rows: CalibrationRow[], line: number | null, sourceNames: Map<string, string>, reach: ClassReach | null, kindNames: Map<number, string>,
): KindCalibration | null {
  const own = rows.filter(row => row.kind_slug === kind.slug);
  if (own.length === 0) return null;
  // What the miss is told by: the place that holds a held one, the run's reason for a refused one,
  // the classes an unreached one carries, the kinds whose classes reach one its own do not.
  const detailOf = (row: CalibrationRow, standing: CalibrationStanding, reached: ReturnType<typeof reachOf>): string | null => {
    if (standing === 'offered') return row.offered_as;
    if (standing === 'held') return row.held_as;
    if (standing === 'refused') return row.refused_for;
    if (standing === 'unreached') return reached?.classes.map(cls => (cls.label === null ? cls.qid : `${cls.label} (${cls.qid})`)).join(', ') ?? null;
    if (standing === 'other_classes') return [...new Set(reached?.reachedBy.map(id => kindNames.get(id) ?? `kind ${id}`))].join(', ');
    return null;
  };
  const tops: CalibrationTop[] = own.map((row) => {
    const reached = reachOf(kind, row, reach);
    const standing = standingOf(row, line, reached);
    return {
      slug: row.slug,
      name: row.name,
      wikidataId: row.wikidata_id,
      sitelinks: row.sitelinks,
      sources: row.sources,
      standing,
      detail: detailOf(row, standing, reached),
    };
  });
  const bySource = new Map<string, CalibrationBySource>();
  for (const top of tops) {
    for (const slug of top.sources) {
      const share = bySource.get(slug) ?? { slug, name: sourceNames.get(slug) ?? slug, named: 0, offered: 0 };
      share.named += 1;
      if (top.standing === 'offered') share.offered += 1;
      bySource.set(slug, share);
    }
  }
  return {
    entries: tops.length,
    offered: tops.filter(top => top.standing === 'offered').length,
    admitted: tops.filter(top => top.standing === 'admitted').length,
    // The admitted are the line's passes, counted rather than named: a list of waiting
    // arrivals would bury the misses the list is there to show.
    misses: tops.filter(top => top.standing !== 'offered' && top.standing !== 'admitted').sort(byFame),
    waiting: tops.filter(top => top.standing === 'admitted').sort(byFame),
    offeredAs: tops.filter(top => top.standing === 'offered' && top.detail !== null).sort(byFame),
    bySource: [...bySource.values()].sort((a, b) => b.named - a.named || a.slug.localeCompare(b.slug)),
  };
}

/** How many of `missing` a person has judged under each cause, in the order of the causes' first appearance by renown. */
function judgedByCause(missing: Pick<MissingEntry, 'judgement'>[]): JudgedCause[] {
  const counted = new Map<Cause, JudgedCause>();
  for (const { judgement } of missing) {
    if (!judgement) continue;
    const entry = counted.get(judgement.cause) ?? { cause: judgement.cause, count: 0, issues: [] };
    entry.count += 1;
    if (judgement.issue !== null && !entry.issues.includes(judgement.issue)) entry.issues.push(judgement.issue);
    counted.set(judgement.cause, entry);
  }
  return [...counted.values()].map(entry => ({ ...entry, issues: [...entry.issues].sort((a, b) => a - b) }));
}

/**
 * The report with its proposed kinds in the order of the ranking of the missing
 * kinds (ADR-0307), the one order there is; a kind the ranking leaves off comes last.
 */
export function inRankingOrder(report: CoverageReport, ranking: readonly string[]): CoverageReport {
  const place = (slug: string) => (ranking.includes(slug) ? ranking.indexOf(slug) : ranking.length);
  return { ...report, proposedKinds: [...report.proposedKinds].sort((a, b) => place(a.slug) - place(b.slug)) };
}

export function buildCoverageReport(facts: CoverageFacts): CoverageReport {
  const kinds = new Map(facts.kinds.map(kind => [kind.slug, kind]));
  const matches = group(facts.matches);
  const nearby = group(facts.nearby);
  const tail = tailFilings(facts.expectations, kinds);
  const inTail = (regionSlug: string, slug: string, kindSlug: string) => tail.has(gapKey(regionSlug, slug, kindSlug));
  // A judgement on a gap is found by the entry and the kind whose gap it is: an entry filed
  // under two live kinds has two gaps, judged apart. One on a catalogue row has no entry to join.
  const onEntries = facts.judgements.filter(row => row.entry_slug !== null && row.kind_slug !== null);
  const judgements = new Map(onEntries.map(row => [gapKey(row.region_slug, row.entry_slug as string, row.kind_slug as string), toJudgement(row)]));

  const expectations: ExpectationResult[] = facts.expectations.map((entry) => {
    const own = matches.get(key(entry)) ?? [];
    const near = nearby.get(key(entry)) ?? [];
    // Demanded where any kind it is filed under asks for it: a church a crowded city's
    // places of worship leave out is still asked of World Heritage.
    const demandedBy = entry.kinds.filter(kindSlug => !inTail(entry.region_slug, entry.slug, kindSlug));
    const tailed = entry.kinds.length > 0 && demandedBy.length === 0;
    // Asked only of the kinds that demand it: a Kyoto temple in Places of worship's tail and
    // filed under a proposed kind too is missing from the proposed kind alone.
    const verdict = tailed ? 'tail' : verdictOf({ ...entry, kinds: demandedBy }, own, near, kinds);
    return {
      regionSlug: entry.region_slug,
      slug: entry.slug,
      name: entry.name,
      type: entry.type,
      kinds: entry.kinds,
      types: entry.kind_types,
      sourceCount: entry.source_count,
      sitelinks: entry.sitelinks,
      verdict,
      matches: own.map(({ catalogue_name, kind_id, offered, shadowed }) => ({ catalogue_name, kind_id, offered, shadowed })),
      nearby: verdict === 'same_spot' ? distinctPoints(near) : [],
    };
  });
  const names = new Map(expectations.map(result => [`${result.regionSlug}\n${result.slug}`, result.name]));

  const regions: RegionCoverage[] = facts.regions.map((region) => {
    const own = expectations.filter(result => result.regionSlug === region.slug);
    const counts = Object.fromEntries(VERDICTS.map(verdict => [verdict, 0])) as Record<Verdict, number>;
    for (const result of own) counts[result.verdict] += 1;
    return { slug: region.slug, name: region.name, country: region.country, surveyed: region.surveyed, total: own.length, counts };
  });

  const filedUnder = (kind: KindRow) => expectations.filter(result => result.kinds.includes(kind.slug));

  const proposedKinds: ProposedKindDemand[] = facts.kinds
    .filter(kind => kind.status === 'proposed')
    .map((kind) => {
      const filed = filedUnder(kind);
      return {
        slug: kind.slug,
        name: kind.name,
        form: kind.form,
        inVenue: kind.in_venue,
        issue: kind.issue_number,
        expected: filed.length,
        ranked: filed.filter(result => !result.kinds.some(slug => kinds.get(slug)?.status === 'live')).length,
        regions: new Set(filed.map(result => result.regionSlug)).size,
        offeredElsewhere: filed.filter(result => result.verdict === 'offered').length,
        examples: [...filed].sort(byRenown).slice(0, EXAMPLES).map(result => result.name),
      };
    })
    .filter(demand => demand.expected > 0);

  const sourceNames = new Map(facts.calibrationSources.map(source => [source.slug, source.name]));
  const kindNames = new Map(facts.kinds.filter(kind => kind.experience_kind_id !== null).map(kind => [kind.experience_kind_id as number, kind.name]));
  // A gap a live kind still has, over or under the line, in its tail or not: a judgement on
  // any other gap is stale. A gap in the tail is reported missing nowhere, and a judgement on
  // it stays, since the tail moves with the list.
  const stillLacked = new Set<string>();
  const liveKinds: LiveKindGaps[] = facts.kinds
    .filter(kind => kind.status === 'live')
    .map((kind) => {
      const filed = filedUnder(kind);
      for (const result of filed.filter(result => !offeredIn(result, kind))) stillLacked.add(gapKey(result.regionSlug, result.slug, kind.slug));
      const demanded = filed.filter(result => !inTail(result.regionSlug, result.slug, kind.slug));
      // A shadowed place is the cost of the display, not a gap a person answers for: counted
      // beside the rows, as the tail is.
      const shadowed = demanded.filter(result => !offeredIn(result, kind) && shadowedIn(result, kind));
      const absent = demanded.filter(result => !offeredIn(result, kind) && !shadowedIn(result, kind));
      const line = lineOf(kind);
      const wellKnown = absent.filter(result => line === null || (result.sitelinks ?? 0) >= line);
      const wellKnownMissing: MissingEntry[] = [...wellKnown].sort(byRenown)
        .map(({ regionSlug, slug, name, sitelinks, sourceCount, verdict }) => ({
          regionSlug, slug, name, sitelinks, sourceCount, verdict, judgement: judgements.get(gapKey(regionSlug, slug, kind.slug)) ?? null,
        }));
      return {
        slug: kind.slug,
        name: kind.name,
        line,
        expected: demanded.length,
        offered: demanded.length - absent.length - shadowed.length,
        tail: filed.length - demanded.length,
        shadowed: shadowed.length,
        wellKnownMissing,
        judgedByCause: judgedByCause(wellKnownMissing),
        belowLineMissing: absent.length - wellKnown.length,
        calibration: calibrationOf(kind, facts.calibration, calibrationLineOf(kind), sourceNames, facts.classReach, kindNames),
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const staleJudgements: StaleJudgement[] = onEntries
    .filter(row => !stillLacked.has(gapKey(row.region_slug, row.entry_slug as string, row.kind_slug as string)))
    .map(row => ({
      ...toJudgement(row),
      regionSlug: row.region_slug,
      slug: row.entry_slug as string,
      name: names.get(`${row.region_slug}\n${row.entry_slug}`) ?? (row.entry_slug as string),
      kindSlug: row.kind_slug as string,
      kindName: kinds.get(row.kind_slug as string)?.name ?? (row.kind_slug as string),
    }));

  const { unnamed, stale: staleRowJudgements } = unnamedByRegion(facts, kindNames, new Map(regions.map(region => [region.slug, region.name])));

  return { regions, proposedKinds, liveKinds, expectations, staleJudgements, unnamed, staleRowJudgements };
}

/** The report over what is loaded now, for every region or for `regionSlugs`. */
export async function coverageReport(regionSlugs?: string[], db?: CoverageDb): Promise<CoverageReport> {
  return buildCoverageReport(await readCoverageFacts(regionSlugs, db));
}
