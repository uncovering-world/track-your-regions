/**
 * The catalogue's reads, from the rows their queries answer to the shapes the
 * answers declare (`api/responses/experiences.ts`, ADR-0066).
 *
 * One mapper per kind of row, each writing the keys its schema names and
 * nothing else a query selects: a column the SELECT gains reaches a reader only
 * once the schema names it. Timestamps arrive as `Date`s and leave as the ISO
 * string `JSON.stringify` always made of them. The JSON a query builds arrives
 * parsed, in the shape its `json_build_object` gives it, which the answer's
 * parse holds.
 */

import { FAMOUS_PEOPLES_PLACES_KIND_ID } from '@tyr/shared/placeTypes';
import type { MadeDate } from '@tyr/shared/lifetime';
import { commonsFilePage } from '@tyr/shared/pictures';
import { drawnFrom } from '@tyr/shared/drawnZoom';
import type {
  Experience, ExperienceDetail, JoinedList, NoLongerExperience, NoLongerMark, NotYetExperience, PlacedRegion, ExperienceSearchResult, ExperienceTreasure,
  PlaceFocus, SiteFind, WorkLeft, WorkVenue,
} from '../../api/responses/experiences.js';
import type { LinkedPlace, OtherCasts } from '../../api/responses/linkedPlace.js';
import type { ExperienceRegionRef } from '../../api/responses/replacement.js';
import type { WebsiteAddress } from '../../api/responses/website.js';
import type { ImageCredit, ListedImageCredit } from '../../api/responses/imageCredit.js';
import type { RegionWork } from '../../api/responses/regionWorks.js';
import type { CommemoratedSubject, MarkedLife } from '../../api/responses/placePeople.js';
import type { ListedKind, PlaceKind } from '../../api/responses/placeKind.js';
import type { CheckValue } from '../../db/schema.generated.js';
import type { TextSource } from '@tyr/shared/textCredits';
import { namesALife, type Commemorates } from '@tyr/shared/commemorates';
import type { HeldLines } from '../../db/subjectWriter.js';
import type { Maker } from '@tyr/shared/makers';
import { nameInKind, type NamingLife } from '../../db/lifePlaceNames.js';
import { placeTimeOf, type StoredTime } from './placeTime.js';
import { addressOf, type AddressRow } from './shownAddress.js';
import { NO_MARKS, NO_PART_TIMES, type PartTimes, type PlaceMarks } from './closureMarks.js';

type Membership = CheckValue<'experiences', 'source_membership'>;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

/**
 * A picture's credit as `metadata.imageCredit` stores it, key by key: stored
 * JSON reaches a reader only through the keys its schema names, whatever a
 * writer once left beside them.
 */
export function creditOf(credit: ImageCredit | null): ImageCredit | null {
  if (credit === null) return null;
  return {
    author: credit.author ?? null,
    license: credit.license ?? null,
    licenseUrl: credit.licenseUrl ?? null,
    detailsUrl: credit.detailsUrl ?? null,
    attributionRequired: credit.attributionRequired ?? null,
  };
}

/**
 * A picture's credit as a region's list and pins send it (#657): the credit as
 * the read would send it, its own keys and no others, without its file page
 * where that is the Commons page of the picture `imageUrl`, which the web
 * derives from the picture by the same rule (`commonsFilePage`). So the reads
 * of one picture differ by that one key alone.
 */
export function listedCreditOf(credit: ImageCredit | null, imageUrl: string | null): ListedImageCredit | null {
  if (credit === null || !credit.detailsUrl || credit.detailsUrl !== commonsFilePage(imageUrl)) return credit;
  return Object.fromEntries(Object.entries(credit).filter(([key]) => key !== 'detailsUrl')) as ListedImageCredit;
}

/**
 * A coordinate as a read sends it: to six decimals, about a decimetre on the
 * ground, where the database hands over fifteen (#657).
 */
export function toSixDecimals(degrees: number): number {
  return Math.round(degrees * 1e6) / 1e6;
}

/** The years of a life at a marker as the answer names them, each only where it is known. */
function servedYears(from: number | null | undefined, until: number | null | undefined): Pick<MarkedLife, 'from_year' | 'until_year'> {
  return { ...(from ? { from_year: from } : {}), ...(until ? { until_year: until } : {}) };
}

/** One life of a marker as `markedLivesSql` builds it. */
interface MarkedLifeRow extends Pick<MarkedLife, 'qid' | 'label' | 'acts' | 'near'> {
  description: string | null;
  from_year: number | null;
  until_year: number | null;
}

/**
 * Who somebody was without the years in brackets at the end, the span of their
 * life or a term: "Austrian dramatist and poet (1791-1872)" is "Austrian
 * dramatist and poet". A row says when they were at the place, and two pairs of
 * years on one line would be read as one another. Years inside the words stay.
 */
export function withoutLastYears(description: string): string {
  let words = description.trim();
  while (words.endsWith(')')) {
    const bracket = words.lastIndexOf('(');
    if (bracket < 0 || !/\d/.test(words.slice(bracket))) break;
    words = words.slice(0, bracket).trimEnd();
    // "(1948–1953) - (1886–1973)": what parted the two goes with the second.
    if (/[,–-]$/.test(words)) words = words.slice(0, -1).trimEnd();
  }
  return words;
}

/** A marker's life, key by key. */
function markedLifeOf({ qid, label, description, acts, near, from_year, until_year }: MarkedLifeRow): MarkedLife {
  const who = withoutLastYears(description ?? '');
  return { qid, label, ...(who ? { who } : {}), acts, near, ...servedYears(from_year, until_year) };
}

/**
 * A line's subjects as the answer names them (`subjectWriter.ts`, #2650): none
 * where the place holds no line, or a curator's line naming nobody. On a famous
 * person's marker or house (`namesALife`) each carries what they did there, and an empty
 * list where no run has read it: the card says the place is of their life, never
 * that it commemorates them. A curator's list carries them where the curator said them.
 */
function servedSubjects(line: Commemorates | undefined): CommemoratedSubject[] {
  return (line?.subjects ?? []).map(subject => ({
    qid: subject.item, label: subject.label, article_url: subject.articleUrl, ...(subject.description ? { description: subject.description } : {}),
    role: subject.role ?? null,
    ...(namesALife(line?.via) || subject.acts ? { acts: subject.acts ?? [], near: subject.near ?? false, ...servedYears(subject.fromYear, subject.untilYear) } : {}),
  }));
}

/** A place as each of its kinds names it: its own name, and the lives Famous people's places names it by (`namingLivesSql`). */
interface KindNamedPlace {
  name: string;
  kinds: PlaceKind[] | null;
  naming_lives?: NamingLife[] | null;
}

/** What the place is called in a kind, only where that is not its own name. */
function placeNameIn(kindId: number, place: KindNamedPlace): Pick<PlaceKind, 'place_name'> {
  const name = nameInKind(kindId, place.name, place.naming_lives);
  return name === place.name ? {} : { place_name: name };
}

/**
 * The kinds a place is offered in, as `placeKindsSql` builds them, key by key:
 * stored JSON reaches a reader only through the keys its schema names.
 */
function kindsOf(place: KindNamedPlace): PlaceKind[] {
  return (place.kinds ?? []).map(kind => ({
    kind_id: kind.kind_id,
    kind_name: kind.kind_name,
    kind_priority: kind.kind_priority,
    type: kind.type ?? null,
    source_id: kind.source_id,
    external_id: kind.external_id,
    source_membership: kind.source_membership,
    ...(kind.fame !== undefined ? { fame: kind.fame } : {}),
    ...placeNameIn(kind.kind_id, place),
  }));
}

/**
 * The kinds of a region list's row, key by key as `kindsOf` reads them,
 * without the id each kind's source knows the place by: no row reads it, and
 * the place's own read carries it (#657).
 */
function listedKindsOf(place: KindNamedPlace): ListedKind[] {
  return (place.kinds ?? []).map(kind => ({
    kind_id: kind.kind_id,
    kind_name: kind.kind_name,
    kind_priority: kind.kind_priority,
    type: kind.type ?? null,
    source_id: kind.source_id,
    source_membership: kind.source_membership,
    ...(kind.fame !== undefined ? { fame: kind.fame } : {}),
    ...placeNameIn(kind.kind_id, place),
  }));
}

/**
 * Where a place is, as `readerPositionSql` selects it: its coordinate, and on a
 * whole the frame of its places under `focus` (#2122). The key is left out on
 * every other row, so a place that is not a whole pays no bytes for it.
 */
function positionOf(row: PlacePosition): Pick<Experience, 'longitude' | 'latitude' | 'focus'> {
  return {
    longitude: row.longitude === null ? null : toSixDecimals(row.longitude),
    latitude: row.latitude === null ? null : toSixDecimals(row.latitude),
    ...(row.focus ? { focus: { bbox: roundedPair(row.focus.bbox), anchorPoint: roundedPair(row.focus.anchorPoint) } } : {}),
  };
}

/** Each coordinate of a frame or a point, to six decimals. */
function roundedPair<T extends number[]>(degrees: T): T {
  return degrees.map(toSixDecimals) as T;
}

/** The three columns of `readerPositionSql`: null on both axes for a whole, and its frame where it shows a place. */
interface PlacePosition {
  longitude: number | null;
  latitude: number | null;
  focus: PlaceFocus | null;
}

/** A region list row, after `withDangerFields`. */
export interface ExperienceListRow extends PlacePosition, AddressRow {
  id: number;
  name: string;
  subtitle: string | null;
  type: string | null;
  kind_id: number;
  kind_name: string;
  kind_priority: number;
  kinds: PlaceKind[] | null;
  image_url: string | null;
  image_credit: ImageCredit | null;
  /** Width over height, null where nobody has read it (`pictureShapeSql`). */
  image_shape?: number | null;
  in_danger: boolean;
  danger_since: number | null;
  location_count: number;
  /** As of a past year, where a place that moved since stood then (`stoodAtOnDaysSql`, #2893); null otherwise. */
  stood_at?: { longitude: number; latitude: number } | null;
  /** A work cast more than once, a whole of its casts, seen at any one (ADR-0232 decision 4). */
  cast_group: boolean;
  /** A whole shown by its parts (#2120). */
  has_parts: boolean;
  /** Its offered leaves, null on a place with none (ADR-0206). */
  leaf_count: number | null;
  /** The wholes it is a part of (`wholesOfPinSql`), null on a place in none. */
  part_of: number[] | null;
  /** As of a past year, its places of today that joined it later (`laterPartsSql`, #3775). */
  later_parts?: number[] | null;
  /** Those of them its count counts, one for each counted place (`laterCountedSql`). */
  later_counted?: number[] | null;
  treasure_count: number;
  finds_count: number;
  /** Famous people's places admits it for one of the world list's people (`knownWorldwideSql`). */
  person_known_worldwide: boolean | null;
  /** Whose life the place was part of (`markedLivesSql`), null where no life is held; `livesOf` keeps it to a place Famous people's places holds. */
  marked_lives: MarkedLifeRow[] | null;
  /** The lives its name in Famous people's places is made of (`namingLivesSql`). */
  naming_lives?: NamingLife[] | null;
  source_membership: Membership;
  /** Gone: standing periods, none open (`experiences.gone`). */
  gone: boolean;
  missing_since: Date | null;
  is_new: boolean;
  /** Selected only for a curator whose scope reaches the region. */
  is_rejected?: boolean;
  can_curate?: boolean;
  rejection_reason?: string | null;
}

/**
 * Whose life the place was part of, on a row whose kinds hold Famous people's
 * places, whichever of them the row is under: a list shows the place in each.
 */
function livesOf(row: ExperienceListRow): Pick<Experience, 'marked_lives' | 'person_known_worldwide'> {
  if (!row.kinds?.some(kind => kind.kind_id === FAMOUS_PEOPLES_PLACES_KIND_ID)) return {};
  return {
    ...(row.marked_lives ? { marked_lives: row.marked_lives.map(markedLifeOf) } : {}),
    ...(row.person_known_worldwide ? { person_known_worldwide: true as const } : {}),
  };
}

export function experienceOf(row: ExperienceListRow): Experience {
  return {
    id: row.id,
    name: row.name,
    subtitle: row.subtitle,
    type: row.type,
    kind_id: row.kind_id,
    image_url: row.image_url,
    image_credit: listedCreditOf(creditOf(row.image_credit), row.image_url),
    ...(row.image_shape ? { image_shape: row.image_shape } : {}),
    in_danger: row.in_danger,
    danger_since: row.danger_since,
    ...positionOf(row),
    kind_name: row.kind_name,
    kind_priority: row.kind_priority,
    kinds: listedKindsOf(row),
    location_count: row.location_count,
    ...(row.stood_at
      ? { stood_at: { longitude: toSixDecimals(row.stood_at.longitude), latitude: toSixDecimals(row.stood_at.latitude) } }
      : {}),
    cast_group: row.cast_group,
    has_parts: row.has_parts,
    leaf_count: row.leaf_count,
    ...(row.part_of ? { part_of: row.part_of } : {}),
    ...(row.later_parts ? { later_parts: row.later_parts } : {}),
    ...(row.later_counted ? { later_counted: row.later_counted } : {}),
    treasure_count: row.treasure_count,
    finds_count: row.finds_count,
    ...livesOf(row),
    // Today's address is not that of the site it stood at then (#2893).
    ...(row.stood_at ? {} : addressOf(row)),
    is_rejected: row.is_rejected,
    can_curate: row.can_curate,
    rejection_reason: row.rejection_reason,
    source_membership: row.source_membership,
    gone: row.gone,
    missing_since: iso(row.missing_since),
    is_new: row.is_new,
  };
}

/**
 * A row of a long list without what it is drawn with, which `placeCardsController.ts` answers for the rows on
 * screen (#3718). A row drawn by its words alone, for want of a picture or under the person who lived there,
 * keeps its line: its height follows the line, and the rows under it would move when it came.
 */
export function withoutCard(place: Experience): Experience {
  if (!place.image_url) return place;
  const row = { ...place, has_picture: true };
  delete row.image_url;
  delete row.image_credit;
  if (place.subtitle && !place.marked_lives?.length) delete row.subtitle;
  return row;
}

/** A row of a kind's section: a list's row, and the mark `noLongerMarkSql` builds. */
export interface NoLongerRow extends ExperienceListRow {
  no_longer: NoLongerMark;
}

/** A section's row, its mark key by key: stored JSON reaches a reader only through the keys its schema names. */
export function noLongerOf(row: NoLongerRow): NoLongerExperience {
  const { cause, ending, until, tickable, kept_outside: keptOutside } = row.no_longer;
  return {
    ...experienceOf(row),
    no_longer: {
      cause, ending, tickable, kept_outside: keptOutside,
      until: until ? { year: until.year, month: until.month, day: until.day, span: until.span, circa: until.circa } : null,
    },
  };
}

/** A row of a kind's section of what was not yet listed: a list's row, and the mark `notYetMarkSql` builds. */
export interface NotYetRow extends ExperienceListRow {
  not_yet: NotYetExperience['not_yet'];
}

/** A not-yet row, its mark key by key, as `noLongerOf` reads one. */
export function notYetOf(row: NotYetRow): NotYetExperience {
  const { from, extension } = row.not_yet;
  return {
    ...experienceOf(row),
    not_yet: { extension, from: { year: from.year, month: from.month, day: from.day, span: from.span, circa: from.circa } },
  };
}

/** The object's own read, before its regions are added. */
export interface ExperienceDetailRow extends PlacePosition, AddressRow {
  id: number;
  source_id: number;
  external_id: string;
  name: string;
  name_local: Record<string, string> | null;
  subtitle: string | null;
  description: string | null;
  description_source: TextSource | null;
  description_adapted: boolean;
  type: string | null;
  /** The base-layer leaf regions it is placed in, by name (`placeLeafRegionNamesSql`, ADR-0232 decision 5). */
  leaf_region_names: string[] | null;
  article_name: string | null;
  image_url: string | null;
  image_credit: ImageCredit | null;
  metadata: Record<string, unknown> | null;
  /** A curator typed `metadata.inscription`, as its claim says (ADR-0279). */
  inscription_typed?: boolean;
  date_inscribed: string | null;
  created_at: Date | null;
  updated_at: Date | null;
  source_membership: Membership;
  /** Gone: standing periods, none open (`experiences.gone`). */
  gone: boolean;
  missing_since: Date | null;
  /** The addresses its website stands at, by language (`websitesSql`). */
  websites?: WebsiteAddress[] | null;
  shape: ExperienceDetail['shape'];
  pin: ExperienceDetail['pin'];
  extent: ExperienceDetail['extent'];
  shape_min_zoom: number | null;
  shape_by: ExperienceDetail['shape_by'];
  holds_line: boolean;
  boundary_geojson: ExperienceDetail['boundary_geojson'];
  area_km2: number | null;
  outline: ExperienceDetail['outline'];
  outline_claimed: boolean;
  kind_id: number;
  kind_name: string;
  kind_priority: number;
  kinds: PlaceKind[] | null;
  /** The lives its name in Famous people's places is made of (`namingLivesSql`). */
  naming_lives?: NamingLife[] | null;
  source_name: string;
  source_description: string | null;
  part_of_id: number | null;
  part_of_name: string | null;
  part_of_places: number | null;
  part_of_listed: boolean | null;
  part_of_kind_id: number | null;
  part_of_regions: ExperienceRegionRef[] | null;
  has_own_pin: boolean;
  leaf_count: number | null;
  cast_group: boolean;
  /** The museums that hold a cast of it, as `castMuseumsJsonSql` builds them. */
  cast_museums?: LinkedPlace[];
  lies_within: Omit<ExperienceDetail['lies_within'][number], 'may_refuse'>[];
  holds_within: ExperienceDetail['holds_within'];
  replaced_by: Omit<ExperienceDetail['replaced_by'][number], 'may_remove'>[];
  replaces: Omit<ExperienceDetail['replaces'][number], 'may_remove'>[];
  square: boolean;
  time: StoredTime | null;
}

export function experienceDetailOf(
  row: ExperienceDetailRow, regions: PlacedRegion[], marks: PlaceMarks = NO_MARKS,
  lines: HeldLines = {}, makers: readonly Maker[] = [], curatedWith: ReadonlySet<number> = new Set(),
  joinedList: JoinedList | null = null,
  partTimes: PartTimes = NO_PART_TIMES,
): ExperienceDetail {
  return {
    id: row.id,
    source_id: row.source_id,
    external_id: row.external_id,
    name: row.name,
    name_local: row.name_local,
    subtitle: row.subtitle,
    description: row.description,
    description_source: row.description_source,
    description_adapted: row.description_adapted,
    type: row.type,
    leaf_region_names: row.leaf_region_names,
    article_name: row.article_name,
    image_url: row.image_url,
    image_credit: creditOf(row.image_credit),
    metadata: row.metadata,
    ...(row.websites ? { websites: row.websites } : {}),
    ...(row.inscription_typed ? { inscription_typed: true } : {}),
    ...addressOf(row),
    date_inscribed: row.date_inscribed,
    joined_list: joinedList,
    // Whom the place commemorates and what it depicts, read from its lines (#2144, #2404, #2650).
    commemorates: servedSubjects(lines.commemorates?.value),
    depicts: servedSubjects(lines.depicts?.value),
    // Who made it, in what role, read from its rows (#2651).
    makers: makers.map(maker => ({ qid: maker.item ?? null, label: maker.label, role: maker.role, article_url: maker.article ?? null, attributed: maker.attributed ?? false })),
    created_at: iso(row.created_at),
    updated_at: iso(row.updated_at),
    source_membership: row.source_membership,
    gone: row.gone,
    missing_since: iso(row.missing_since),
    ...positionOf(row),
    shape: row.shape,
    pin: row.pin,
    extent: row.extent,
    shape_min_zoom: row.shape_min_zoom === null ? null : drawnFrom(row.shape_min_zoom),
    shape_by: row.shape_by,
    holds_line: row.holds_line,
    boundary_geojson: row.boundary_geojson,
    area_km2: row.area_km2,
    outline: row.outline,
    outline_claimed: row.outline_claimed,
    kind_id: row.kind_id,
    kind_name: row.kind_name,
    kind_priority: row.kind_priority,
    kinds: kindsOf(row),
    source_name: row.source_name,
    source_description: row.source_description,
    regions,
    part_of: row.part_of_id === null || row.part_of_name === null
      ? null
      : {
        id: row.part_of_id, name: row.part_of_name, places: row.part_of_places, listed: row.part_of_listed === true,
        kind_id: row.part_of_kind_id, regions: row.part_of_regions ?? [],
      },
    has_own_pin: row.has_own_pin,
    leaf_count: row.leaf_count,
    cast_group: row.cast_group,
    ...(row.cast_museums?.length ? { cast_museums: row.cast_museums } : {}),
    // Whether the caller curates both places, which the read asked of their scope: what it lets them say (#2842, #3022).
    lies_within: row.lies_within.map(outer => ({ ...outer, may_refuse: curatedWith.has(outer.id) })),
    holds_within: row.holds_within,
    replaced_by: row.replaced_by.map(place => ({ ...place, may_remove: curatedWith.has(place.id) })),
    replaces: row.replaces.map(place => ({ ...place, may_remove: curatedWith.has(place.id) })),
    square: row.square,
    time: placeTimeOf(row.time),
    closure: marks.closure,
    season: marks.season,
    part_closures: partTimes.closures,
    part_seasons: partTimes.seasons,
  };
}

/** One answer of the search, as its final SELECT lists it. */
export interface SearchRow extends PlacePosition {
  id: number;
  name: string;
  description: string | null;
  description_source: TextSource | null;
  description_adapted: boolean;
  type: string | null;
  kind_id: number;
  kind_name: string;
  kind_priority: number;
  kinds: PlaceKind[] | null;
  /** The base-layer leaf regions it is placed in, by name (`placeLeafRegionNamesSql`, ADR-0232 decision 5). */
  leaf_region_names: string[] | null;
  image_url: string | null;
  image_credit: ImageCredit | null;
  source_membership: Membership;
  /** Gone: standing periods, none open (`experiences.gone`). */
  gone: boolean;
  missing_since: Date | null;
  relevance: number;
  also_called: string | null;
  bears_name: boolean;
  in_tail: boolean;
  no_longer: (NoLongerMark & { kind_id: number; kind_name: string }) | null;
  regions: ExperienceRegionRef[];
}

export function searchResultOf(row: SearchRow): ExperienceSearchResult {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    description_source: row.description_source,
    description_adapted: row.description_adapted,
    type: row.type,
    kind_id: row.kind_id,
    kind_name: row.kind_name,
    kind_priority: row.kind_priority,
    kinds: kindsOf(row),
    leaf_region_names: row.leaf_region_names,
    image_url: row.image_url,
    image_credit: creditOf(row.image_credit),
    source_membership: row.source_membership,
    gone: row.gone,
    missing_since: iso(row.missing_since),
    ...positionOf(row),
    relevance: row.relevance,
    also_called: row.also_called,
    bears_name: row.bears_name,
    in_tail: row.in_tail,
    no_longer: row.no_longer && {
      kind_id: row.no_longer.kind_id, kind_name: row.no_longer.kind_name, cause: row.no_longer.cause,
      ending: row.no_longer.ending, tickable: row.no_longer.tickable, kept_outside: row.no_longer.kept_outside,
      until: row.no_longer.until && {
        year: row.no_longer.until.year, month: row.no_longer.until.month, day: row.no_longer.until.day,
        span: row.no_longer.until.span, circa: row.no_longer.until.circa,
      },
    },
    regions: row.regions,
  };
}

/** One work of an object, as the treasures read selects it. */
export interface TreasureRow {
  id: number;
  external_id: string;
  name: string;
  treasure_type: string;
  artists: string[];
  attributed_artists: string[];
  artists_curated: boolean;
  /** When it was made, as `madeJsonSql` builds it. */
  made: MadeDate | null;
  curated_fields: string[];
  venue_count: number;
  venues: WorkVenue[] | null;
  image_url: string | null;
  sitelinks_count: number;
  is_iconic: boolean;
  image_credit: ImageCredit | null;
  image_shape?: number | null;
  /** Whose copy of a print the picture is, as `shownPictureColumns` builds it (#1733). */
  pictured_copy?: 'own' | 'another' | null;
  /** The picture every museum shares, where this one holds a copy of a print. */
  shared_picture?: { image_url: string | null; image_credit: ImageCredit | null } | null;
  /** Where it was dug up, as `findSpotJsonSql` builds it. */
  found_at: { qid: string; label: string } | null;
  found_at_site: LinkedPlace | null;
  from_site: LinkedPlace | null;
  /** The work it is one cast of, as `otherCastsJsonSql` builds it (ADR-0355). */
  other_casts?: OtherCasts | null;
  kind_ids: number[];
  wikipedia_url: string | null;
  /** Whether the work is here today (`experience_treasures.here_today`, #2622). */
  here_today: boolean;
  /** Where it is not: when and how it left, as `workLeftSql` builds it. */
  left_at: WorkLeft | null;
  /** Whether the caller may mark it seen: published, and held since a visit can be recorded (#2856). */
  tickable: boolean;
}

export function treasureOf(row: TreasureRow): ExperienceTreasure {
  return {
    id: row.id,
    external_id: row.external_id,
    name: row.name,
    treasure_type: row.treasure_type,
    artists: row.artists,
    attributed_artists: row.attributed_artists,
    artists_curated: row.artists_curated,
    curated_fields: row.curated_fields,
    venue_count: row.venue_count,
    venues: row.venues,
    made: row.made,
    image_url: row.image_url,
    image_credit: creditOf(row.image_credit),
    ...(row.image_shape ? { image_shape: row.image_shape } : {}),
    ...(row.pictured_copy ? { pictured_copy: row.pictured_copy } : {}),
    ...(row.shared_picture ? { shared_picture: { ...row.shared_picture, image_credit: creditOf(row.shared_picture.image_credit) } } : {}),
    is_iconic: row.is_iconic,
    found_at: row.found_at,
    found_at_site: row.found_at_site,
    from_site: row.from_site,
    ...(row.other_casts ? { other_casts: row.other_casts } : {}),
    sitelinks_count: row.sitelinks_count,
    kind_ids: row.kind_ids,
    wikipedia_url: row.wikipedia_url,
    tickable: row.tickable,
  };
}

/** One work of a region, as the region's works read selects it. */
export type RegionWorkRow = Pick<TreasureRow,
  'id' | 'name' | 'treasure_type' | 'artists' | 'attributed_artists' | 'artists_curated' | 'made' | 'image_url' | 'image_credit' | 'image_shape' | 'pictured_copy' | 'wikipedia_url'>
  & Pick<RegionWork, 'shown_at' | 'is_iconic'>;

export function regionWorkOf({ image_shape: shape, pictured_copy: copy, ...row }: RegionWorkRow): RegionWork {
  return { ...row, image_credit: creditOf(row.image_credit), ...(shape ? { image_shape: shape } : {}), ...(copy ? { pictured_copy: copy } : {}) };
}

/** One find of a site, as the finds read selects it. */
export interface SiteFindRow {
  id: number;
  external_id: string;
  name: string;
  treasure_type: string;
  made: MadeDate | null;
  image_url: string | null;
  is_iconic: boolean;
  sitelinks_count: number;
  image_credit: ImageCredit | null;
  image_shape?: number | null;
  shown_at: LinkedPlace[];
  relation: SiteFind['relation'];
}

export function siteFindOf(row: SiteFindRow): SiteFind {
  return {
    id: row.id,
    external_id: row.external_id,
    name: row.name,
    treasure_type: row.treasure_type,
    made: row.made,
    image_url: row.image_url,
    image_credit: creditOf(row.image_credit),
    ...(row.image_shape ? { image_shape: row.image_shape } : {}),
    is_iconic: row.is_iconic,
    sitelinks_count: row.sitelinks_count,
    shown_at: row.shown_at,
    relation: row.relation,
  };
}
