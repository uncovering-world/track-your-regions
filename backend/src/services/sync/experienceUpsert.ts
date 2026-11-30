/**
 * The object upsert: what a run writes about a place, and about the place's
 * membership in the kind the run's source fills (ADR-0045 decision 4; #822).
 *
 * **The hold, and why the row is locked in a statement of its own.** A gated
 * source may not overwrite what a reader can already see (ADR-0025 decision
 * 5): the proposal is kept, filed as held, and a curator answers it. Whether a
 * reader can see the place is a question about its memberships since #822
 * (`PLACE_HELD`) — and that lives on another table,
 * which neither an `ON CONFLICT DO UPDATE` nor the locking read itself can
 * see fresh: a statement's snapshot is taken before it waits for the row
 * lock, and once the lock is granted only the locked row is re-read
 * (`db/locks.ts`), so a publish landing in that wait would have the run
 * overwrite what the curator had just put in front of readers, with nothing
 * failing. That is the shape of #519, one table over. So the row is locked
 * *first*, in a statement of its own (`OBJECT_LOCK`, the mode every curator
 * write takes on the same row); the `before` snapshot and the hold are read
 * in the next statement, whose snapshot postdates the lock; and the write
 * takes the answer as a parameter. Publishing locks the same row, so the two
 * serialise, and what the report says was held is what the write was told —
 * one value, bound once.
 *
 * **The membership rides in the same statement.** A place a run creates gets
 * its membership in the same `INSERT`: the kind its source fills, the source,
 * the tier of the kind that admitted it, and the gate state —
 * `pending` with no `published_at` under a gate, `auto` and now otherwise. On
 * conflict the membership keeps its state — publishing is a curator's act —
 * and takes only the run's own bookkeeping and the pointer rule: a held
 * membership keeps the pointer it has, one no longer held loses it.
 *
 * **The place is found through the membership** (ADR-0084): a place belongs
 * to no source, so the run looks up the id its source knows the place by on
 * its own membership (`lockSourcedExperience`), and the place it meets may be
 * one another source wrote first. The statement's conflict target is
 * therefore the place's `id`, bound when the lock found one, and the
 * membership's is `(source_id, external_id)`; the place's own `source_id` and
 * `external_id` are written once, by the insert, as provenance. A second
 * source of one kind meeting the first's membership is #628's design, not
 * this statement's.
 *
 * **No source owns the name, subtitle, picture, coordinate or Wikipedia
 * article** (ADR-0084, #1246, #1975). The membership records the run's view of them as the
 * source reported them, and a field another source of the place contradicts is
 * bound as the place already holds it (`sourceView.ts`), so the arms below, the
 * diff and the hold never see it as a proposal: neither source overwrites the
 * other.
 *
 * **And the extent rides with the point.** `boundary` and `area_km2` are
 * written from one expression in one statement — the shape repaired, the
 * polygonal parts extracted, an empty result stored as no extent at all — so
 * the area is never a second writer's opinion of the outline beside it (#763).
 * The column has existed since the schema's first day; the Archaeology site
 * door is the first run to fill it (ADR-0059 decision 2). The outline is the
 * source's that drew it (`boundary_source_id`, ADR-0146, #1968): a run whose
 * source reads no extents leaves it, and one that reads them replaces or clears
 * only an outline it drew or one no source holds. Unlike `location` it
 * is **not** held by the gate: an outline is what somebody surveyed rather than
 * a claim about the place, and a published row whose extent was frozen would
 * keep the first run's polygon for ever while the run's own note of where it
 * came from moved on. A curator's claim on the column still refuses the run.
 * Not held, and not silent either: the diff compares the outline by a hash of
 * the stored geometry (`BoundarySnapshot`, measured for the incoming WKT with
 * `EXTENT_OF`), so a re-traced polygon is a `boundary` change record on a
 * published row — filed as written, because it was — and a dry run shows it.
 *
 * **Three follow-ups, on the same connection, before the commit**: a trusted
 * source's change retires the curator's pass on the membership, a gated
 * source's proposal points the membership at this run, and a run that
 * proposed nothing clears a pointer the row no longer needs. Each is its own
 * statement because the upsert cannot tell a content change from a pass that
 * touched nothing — its CASE arms fire either way.
 *
 * A preview (`dryRun`) asks the hold rule of the same memberships with one
 * unlocked SELECT and writes nothing.
 */

import type { PoolClient } from 'pg';
import { pool, rollbackQuietly } from '../../db/index.js';
import {
  MEMBERSHIPS, membershipAdmittedSql, membershipVisibleSql, placeOfferedSql, placeVisibleSql, sourcePlacesSql,
  withTypeClaim,
} from '../../db/membership.js';
import { shownByPartsSql } from '../../db/readerPredicates.js';
import { pointHeldProposalAt } from './heldProposalPointer.js';
import { withSubjectsOnOneLine } from './subjectLinesKept.js';
import {
  claimedMetadataKeys, computeChangeSet, METADATA_SET_KEYS, nothingProposed, passesAsUnseen, passingColumns, passingMetadataKeys, SYNC_OWNED_METADATA_KEYS,
  type BoundarySnapshot, type ChangeSetResult, type ExperienceSnapshot,
} from './changeSet.js';
import { capitalizedName, tidyLabel } from '@tyr/shared/labels';
import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { distanceMeters, LOCATION_UNCHANGED_METERS, SHORT_MOVE_METERS } from '@tyr/shared/moves';
import { shortMovePassesSql } from '../../db/shortMove.js';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import { lockExperience, lockIdentifiedPlace, lockSourcedExperience, type LockedExperience } from '../../db/experienceWriter.js';
import { heldPeriodsOf } from '../../db/placePeriodsWriter.js';
import {
  decideLifetime, withLifetimeChanges, writeLifetime, type LifetimeDecision, type LifetimeGate, type LifetimeView,
} from './lifetimeWrites.js';
import { keptForFamilies, otherFamiliesFields } from './fieldFamilies.js';
import { isKindFact, splitKindFacts, withOwnFacts } from './kindFacts.js';
import { writeRuleReads, type AdmittedFor, type RuleReads } from './ruleReads.js';
import { heritageOf } from '../../db/heritageWriter.js';
import { reopenDropped } from '../../db/listingWriter.js';
import { decideHeritage, withHeritageChanges, writeHeritage, type HeritageDecision, type HeritageReading } from './heritageWrites.js';
import { fieldsKeptAsStored, keptAsStored, reportedArticle } from './sourceView.js';
import { catalogueName, type NamedRecord } from './nameTwins.js';
import { withChosenCoordinate } from './itemCoordinate.js';

export interface ExperienceUpsertParams {
  sourceId: number;
  externalId: string;
  name: string;
  nameLocal: Record<string, string>;
  subtitle: string | null;
  description: string | null;
  /**
   * The type within the kind — `cultural` for a World Heritage site, `monument`
   * for public art — and `null` for a museum, whose kind has no types (ADR-0045,
   * #814). The kind is the one `sourceId`'s source fills.
   */
  type: string | null;
  /**
   * The closed vocabulary of the kind `sourceId` fills, where the run declares
   * one: a type that is a word of it is written past the gate and filed as such, whatever the
   * stored type was (`type-outside-vocabulary`, ADR-0135; `type-within-vocabulary`, ADR-0193).
   * Absent, a type is held as any change is.
   */
  typeVocabulary?: readonly string[];
  tags: string[];
  lon: number;
  lat: number;
  /**
   * The place has several points and `lon`/`lat` is only the anchor the run
   * derived from them (ADR-0095): its record's view, written to the place past
   * the gate where the place holds a coordinate at all (an edition), never to
   * a dispersed whole (ADR-0210), and never a question for a curator. Absent
   * is a place's own coordinate.
   */
  locationIsAnchor?: boolean;
  /**
   * The place's points are casts of one work, so a visit to any marks it
   * visited (ADR-0145 decision 5). Written as the run says, past the gate and
   * no claim's: it is what the source's data is, not something a reader reads
   * as content. Absent leaves the stored value — only the run that reads
   * editions says it.
   */
  castPoints?: boolean;
  countryCodes: string[];
  countryNames: string[];
  imageUrl: string | null;
  /**
   * Every picture the item carries at its best rank, `imageUrl` among them, from a
   * source that reads a Wikidata item: a place holding another of them keeps it
   * (`keepsItsPicture`, ADR-0130). Absent from a source with no item to read.
   */
  itemPictures?: readonly string[];
  metadata: Record<string, unknown>;
  /**
   * The item whose fame admitted the membership where the place's own did not
   * (ADR-0023, ADR-0225 decision 13): Delphi's Archaeology museum for the
   * Charioteer of Delphi. Kept with what the rule read (`ruleReads.ts`), never
   * proposed to a curator (#571); absent for a source whose rule is not a work.
   */
  admittedFor?: AdmittedFor | null;
  /**
   * What the kind's rule read of the place (`ruleReads.ts`): its classes, the
   * categories it read, a museum's nature and the counts of a venue's works.
   * Written whole on the run's membership every pass; absent writes none.
   */
  ruleReads?: RuleReads | null;
  /**
   * The tier of the kind whose rule judged the place (ADR-0048, ADR-0171):
   * `world` or `surroundings` on a kind with tiers, absent on one without
   * (World Heritage Sites, Art Museums). Written on the membership every pass.
   */
  tier?: 'world' | 'surroundings' | null;
  /**
   * The place's extent as WKT in EPSG:4326, or null for a place that has none.
   *
   * The first source to send one is the Archaeology run, for a site
   * OpenStreetMap has drawn a polygon around (ADR-0059 decision 2): the column
   * has existed since the schema's first day and no run has ever written it.
   * WKT rather than GeoJSON because that is what the source answers with, and
   * text rather than a parsed shape because PostGIS is where geometry is
   * decided (ADR-0064's line, and #674's).
   *
   * **Omitted is null for a source that reads extents** (`readsExtents`): its
   * collector sending none says this place has none, and the outline it drew is
   * cleared. A source that reads no extents never touches the outline, which
   * another source drew (#1968, ADR-0146).
   */
  boundaryWkt?: string | null;
  /**
   * Whether this run's source reads extents at all (#1968, ADR-0146): the
   * Archaeology run, which draws OpenStreetMap's outline of a site. A run that
   * does not leaves the place's outline as it is, in the write and in the
   * diff; one that does replaces or clears only an outline its source drew,
   * or one no source holds. Absent is false.
   */
  readsExtents?: boolean;
  /**
   * The Wikidata items a source that knows the place by another id resolves it
   * to (#1248): a World Heritage site's items through P757. Recorded on the
   * membership; absent or null keeps what it holds, so a run whose Wikidata
   * query failed clears nothing, and a Wikidata source, whose id is the item,
   * sends none.
   */
  wikidataItems?: string[] | null;
}

export interface UpsertOutcome {
  experienceId: number;
  changeSet: ChangeSetResult;
  nameSnapshot: string;
  /**
   * The source has produced a place it had stopped offering — its own
   * membership still carrying `missing_since`, or one a curator had already
   * called `former`, whose verdict is what cleared the flag.
   */
  returnedFromMissing: boolean;
  /** The coordinate the run's record reports, chosen among the item's for the place: what its point is written at. */
  location?: { lon: number; lat: number };
}

/**
 * The hold, as one SQL expression: the source is gated, and either a reader
 * sees the place — some one membership of it is admitted and passed — or the
 * run's own membership refuses a place a curator has passed. A place still
 * unread has nothing to protect, so it keeps being refreshed in place and the
 * curator reviews the newest state rather than whatever arrived first. A
 * membership a curator passed and the kind refuses shows the place to nobody,
 * so it holds nothing for another kind's run (#2391).
 *
 * Read off the place as `e` and the run's own membership as `sm`: under the
 * lock by the read after it, and unlocked by the preview, so the rule exists
 * exactly once.
 */
export const GATE = '(SELECT requires_curation FROM experience_sources WHERE id = $1)';
/** The run's own membership refuses the place; a run that has none yet refuses nothing. */
const OWN_REFUSED = `COALESCE(NOT ${membershipAdmittedSql('sm')}, false)`;
export const PLACE_HELD = `(${GATE} AND (${placeOfferedSql('e')} OR (${OWN_REFUSED} AND ${placeVisibleSql('e')})))`;
/**
 * A reader sees the place now, whatever the source: the end of its standing
 * is asked over under any source (`lifetimeWrites.ts`, #2649). A place hidden
 * behind its own membership's refusal is not seen, so a run that now admits
 * it writes its end as an arrival's and it stays off today's lists.
 */
const PLACE_SEEN = placeOfferedSql('e');
/**
 * A gated run whose own membership refuses the place stands behind none of
 * the place's fields (#2391): on a place a curator has passed it keeps them
 * as the place holds them, as the hold does, and it proposes none of its
 * rewrites (`nothingProposed`). Where
 * another kind offers the place, that kind's run asks; where none does, no
 * reader sees the place and nobody is asked. The run's own view is still
 * recorded on its membership.
 */
const REFUSED_WRITER = `(${GATE} AND ${OWN_REFUSED})`;
/**
 * The upsert's form: the answer the locked read gave, bound as `$17` and read
 * off its own CTE, so every guard below and the membership arm read one value.
 */
const HELD = '(SELECT held FROM hold)';

/**
 * The part of the incoming metadata this run owns outright, as an object to
 * merge over whatever the guards above decided (#571).
 *
 * `$16` is `SYNC_OWNED_METADATA_KEYS`, bound rather than spelled into the
 * statement so the key list stays one constant and no SQL is assembled by
 * concatenation. `jsonb_object_agg` over an empty set is NULL, which is what the
 * COALESCE is for; the presence guard is what keeps a source that sends none of
 * these keys from writing a null-valued one into every row, since the aggregate
 * rejects a null key and accepts a null value.
 */
const SYNC_OWNED_SLICE = `COALESCE((
                 SELECT jsonb_object_agg(owned.k, EXCLUDED.metadata -> owned.k)
                 FROM unnest($16::text[]) AS owned(k)
                 WHERE EXCLUDED.metadata ? owned.k
               ), '{}'::jsonb)`;

/**
 * The keys of the incoming metadata a held row takes all the same (#1353): a
 * credit re-read for the same picture or arriving for it where the place holds
 * none (ADR-0151), a number re-measured by a little
 * (`passingMetadataKeys`, `changeSet.ts`). `$29`, worked out in TS from the
 * stored row read under the lock and filed by the diff with the same rule.
 */
/**
 * Whether a held row takes the incoming value of a column all the same
 * (#1834): `$32`, the columns `passingColumns` (`changeSet.ts`) answers for the
 * stored row read under the lock, by the rule the diff files them with.
 */
const PASSES = (column: string): string => `('${column}' = ANY($32::text[]))`;

const PASSING_SLICE = `COALESCE((
                 SELECT jsonb_object_agg(passed.k, EXCLUDED.metadata -> passed.k)
                 FROM unnest($29::text[]) AS passed(k)
                 WHERE EXCLUDED.metadata ? passed.k
               ), '{}'::jsonb)`;

/** Columns the diff reads. Declared once; the SQL below is built from them. */
const SNAPSHOT_COLUMNS = [
  'name', 'name_local', 'subtitle', 'description', 'tags',
  'country_codes', 'country_names', 'image_url', 'metadata',
] as const;

/**
 * The type within the kind, and a curator's claim on it, read off the run's own
 * membership `sm`: both are the membership's (ADR-0084), since a place in two
 * kinds has a type in each.
 */
const MEMBERSHIP_TYPE_SELECT = `sm.type, sm.curated_fields ? 'type' AS type_claimed`;

/** What the run proposes of its change set: nothing where its own membership refuses the place (`REFUSED_WRITER`). */
function proposedBy(stored: Record<string, unknown> | null, changeSet: ChangeSetResult): ChangeSetResult {
  return stored?.refused_writer ? nothingProposed(changeSet) : changeSet;
}

/**
 * The place a run writes, as it stands: `$1` the source, `place` an expression
 * naming the place, `externalId` the parameter of the id the source knows it
 * by. The run's own membership is joined where it has one; a place the run
 * joins by its identifier (ADR-0143 decision 3) has none yet, and is read as
 * the place another source's run left it, the state the run's second visit
 * would find after a merge. The kind's facts are the membership's too
 * (`kindFacts.ts`, ADR-0153).
 */
function storedPlaceSql(place: string, externalId: string): string {
  return `SELECT e.id, e.curated_fields, sm.missing_since, sm.source_membership,
         ${snapshotSelect('e.')}, ${MEMBERSHIP_TYPE_SELECT}, sm.facts AS own_facts,
         (SELECT requires_curation FROM experience_sources WHERE id = $1) AS gated,
         ST_X(e.location) AS lon, ST_Y(e.location) AS lat,
         ${PLACE_HELD} AS was_held, ${PLACE_SEEN} AS seen, ${REFUSED_WRITER} AS refused_writer
    FROM experiences e
    LEFT JOIN ${MEMBERSHIPS} sm ON sm.experience_id = e.id AND sm.source_id = $1 AND sm.external_id = ${externalId}
   WHERE e.id = ${place}`;
}

/**
 * Whether the run's coordinate is chosen among its item's (ADR-0204): not for
 * an anchor, which the run derives from the place's points (ADR-0095), nor for
 * an edition, whose points are its casts (ADR-0145).
 */
function choosesItsCoordinate(params: ExperienceUpsertParams): boolean {
  return !params.locationIsAnchor && !params.castPoints;
}

/**
 * The Wikidata items a run's place is known by, for finding a place another
 * source already holds (ADR-0143 decision 3): a Wikidata source knows its place
 * by its item. A source that knows it by an id of its own names none here.
 */
function identifyingItems(params: ExperienceUpsertParams): string[] {
  return /^Q\d+$/.test(params.externalId) ? [params.externalId] : [];
}

/**
 * The extent, repaired and made insertable in one expression, so the geometry
 * and its area can never be read off two different expressions (#763) — and
 * so the diff measures the incoming outline exactly as the statement stores it.
 *
 * ST_MakeValid alone is not enough: a polygon with a dangling spike comes back
 * as a GeometryCollection, which will not go into a MultiPolygon column at
 * all. ST_CollectionExtract(..., 3) takes the polygonal parts and leaves a
 * multipolygon; probed on the dev database, 2026-09-14.
 */
const EXTENT_OF = (wktParam: string): string =>
  `ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(${wktParam}, 4326)), 3))`;

/**
 * What a snapshot SELECT reads: the columns, and the outline as the diff
 * compares it — a hash of the stored geometry beside its area.
 */
function snapshotSelect(alias = ''): string {
  const columns = SNAPSHOT_COLUMNS.map(column => alias + column).join(', ');
  return `${columns},
            md5(ST_AsBinary(${alias}boundary)) AS boundary_hash, ${alias}area_km2, ${alias}boundary_source_id,
            ${ownerListedSql(alias || 'experiences.')} AS boundary_owner_listed`;
}

/**
 * Whether the source that drew the place's outline still holds a membership on
 * it (ADR-0146 decision 5): an owner whose membership left — a curator's
 * separation, a merge — holds no outline, since its run no longer reaches the
 * place. `alias` is qualified, since the membership's own `id` would shadow a
 * bare one.
 */
function ownerListedSql(alias: string): string {
  return `EXISTS (SELECT 1 FROM ${MEMBERSHIPS} owner_m
                   WHERE owner_m.experience_id = ${alias}id AND owner_m.source_id = ${alias}boundary_source_id)`;
}

/**
 * The arm of the upsert that keeps the stored outline (ADR-0146, #1968): a
 * curator's claim, a source that reads no extents ($34), or an outline another
 * source drew. `$1` is the run's source.
 */
const KEEPS_OUTLINE = `(experiences.curated_fields ? 'boundary' OR NOT $34::boolean
  OR (experiences.boundary IS NOT NULL AND experiences.boundary_source_id IS NOT NULL
      AND experiences.boundary_source_id <> $1::integer
      AND ${ownerListedSql('experiences.')}))`;

/**
 * Whether this run leaves the stored outline as it is (ADR-0146, #1968): its
 * source reads no extents, or another source drew the outline it holds. The
 * write's arms (`KEEPS_OUTLINE`) and the diff ask the same question, so a run
 * never reports an outline change it did not make.
 */
function keepsOutline(params: ExperienceUpsertParams, row: Record<string, unknown> | null): boolean {
  if (!params.readsExtents) return true;
  if (row === null || typeof row.boundary_hash !== 'string' || row.boundary_source_id == null) return false;
  return Number(row.boundary_source_id) !== params.sourceId && row.boundary_owner_listed === true;
}

/**
 * What OpenStreetMap said about an outline (`metadata.osm`) rides with it
 * (ADR-0146): a run that keeps another source's outline keeps that note as the
 * place holds it, whatever the drawer's membership state, so the OSM layer goes
 * on keeping the object the shape came from (`pinnedObjects`). A run that
 * writes the outline writes its own note.
 */
function withKeptOutlineSource(written: ExperienceUpsertParams, row: Record<string, unknown>): ExperienceUpsertParams {
  const owner = row.boundary_source_id;
  // Not the drawer's own source as such: Archaeology's museum door reads no
  // extents and keeps the outline its site door drew, note and all.
  if (owner == null || !keepsOutline(written, row)) return written;
  const storedMetadata = (row.metadata as Record<string, unknown> | null) ?? {};
  const metadata = { ...written.metadata };
  if (Object.hasOwn(storedMetadata, 'osm')) metadata.osm = storedMetadata.osm;
  else delete metadata.osm;
  return { ...written, metadata };
}

/**
 * The outline the run compares and writes: the stored one where it keeps it,
 * else the incoming one, measured as the statement would store it.
 */
async function incomingOutline(
  query: Pick<PoolClient, 'query'>, params: ExperienceUpsertParams, row: Record<string, unknown> | null,
): Promise<BoundarySnapshot | null> {
  if (row !== null && keepsOutline(params, row)) return snapshotFromRow(row).boundary ?? null;
  return measureExtent(query, params.boundaryWkt);
}

/**
 * The incoming outline as the statement would store it, hashed and measured
 * by the same expression, so the diff compares like with like. No WKT, no
 * query: most writers send none.
 */
async function measureExtent(
  query: Pick<PoolClient, 'query'>,
  wkt: string | null | undefined,
): Promise<BoundarySnapshot | null> {
  if (!wkt) return null;
  const result = await query.query(
    `SELECT md5(ST_AsBinary(geom)) AS hash, ST_Area(geom::geography) / 1000000 AS area_km2
       FROM (SELECT ${EXTENT_OF('$1')} AS geom) AS made
      WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)`,
    [wkt],
  );
  const row = result.rows[0] as { hash: string; area_km2: unknown } | undefined;
  return row ? { hash: row.hash, areaKm2: row.area_km2 == null ? null : Number(row.area_km2) } : null;
}

function snapshotFromRow(row: Record<string, unknown>): ExperienceSnapshot {
  return {
    boundary: typeof row.boundary_hash === 'string'
      ? { hash: row.boundary_hash, areaKm2: row.area_km2 == null ? null : Number(row.area_km2) }
      : null,
    name: (row.name as string) ?? '',
    nameLocal: (row.name_local as Record<string, string> | null) ?? null,
    subtitle: (row.subtitle as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    type: (row.type as string | null) ?? null,
    tags: (row.tags as string[] | null) ?? null,
    lon: Number(row.lon),
    lat: Number(row.lat),
    ...(row.lon == null ? { noCoordinate: true } : {}),
    countryCodes: (row.country_codes as string[] | null) ?? null,
    countryNames: (row.country_names as string[] | null) ?? null,
    imageUrl: (row.image_url as string | null) ?? null,
    // The run's own kind's facts beside the place's metadata, as its record
    // names them (`withOwnFacts`).
    metadata: withOwnFacts(
      (row.metadata as Record<string, unknown> | null) ?? null,
      (row.own_facts as Record<string, unknown> | null | undefined) ?? null,
    ),
  };
}

function snapshotFromParams(
  params: ExperienceUpsertParams,
  boundary: BoundarySnapshot | null,
  shortMovePasses = false,
): ExperienceSnapshot {
  return {
    boundary,
    shortMovePasses,
    name: params.name,
    nameLocal: params.nameLocal,
    subtitle: params.subtitle,
    description: params.description,
    type: params.type,
    typeVocabulary: params.typeVocabulary,
    tags: params.tags,
    lon: params.lon,
    lat: params.lat,
    locationIsAnchor: params.locationIsAnchor,
    countryCodes: params.countryCodes,
    countryNames: params.countryNames,
    imageUrl: params.imageUrl,
    metadata: params.metadata,
  };
}

/**
 * Read the stored row and diff it against the incoming record without writing.
 *
 * Backs dry runs: a preview has to be able to say what would change without
 * spending the change.
 */
/**
 * Whether the run's coordinate is a short move of the held place's
 * (`shortMovePassesSql`, ADR-0140), asked only where the answer can matter: a
 * held place whose own coordinate moved by at least ten metres and less than
 * `SHORT_MOVE_METERS`. An anchor is written past the gate anyway (ADR-0095).
 */
async function shortMovePasses(
  query: Pick<PoolClient, 'query'>,
  placeId: number,
  stored: { lon: unknown; lat: unknown },
  written: ExperienceUpsertParams,
  held: boolean,
): Promise<boolean> {
  if (!held || written.locationIsAnchor) return false;
  const moved = distanceMeters(Number(stored.lon), Number(stored.lat), written.lon, written.lat);
  if (moved < LOCATION_UNCHANGED_METERS || moved >= SHORT_MOVE_METERS) return false;
  const point = (lon: string, lat: string) => `ST_SetSRID(ST_MakePoint(${lon}::float8, ${lat}::float8), 4326)`;
  const result = await query.query<{ passes: boolean }>(
    `SELECT ${shortMovePassesSql('$1::int', point('$2', '$3'), point('$4', '$5'))} AS passes`,
    [placeId, Number(stored.lon), Number(stored.lat), written.lon, written.lat],
  );
  return Boolean(result.rows[0]?.passes);
}

/** What a record is named from (#1967). */
const namedRecord = (params: ExperienceUpsertParams): NamedRecord => ({ sourceId: params.sourceId, label: params.name, description: params.subtitle });

/** What an upsert reads beside the record: the place's periods, a site's inscription, and an arrival a curator must see first. */
export interface UpsertOptions {
  dryRun?: boolean;
  syncLogId?: number | null;
  lifetimes?: ReadonlyMap<string, LifetimeView>;
  /** What the list says of a World Heritage Site (`heritageWrites.ts`), on the run's own membership. */
  heritage?: HeritageReading;
  /** A new membership waits for a curator whatever its source's gate: a delisted site taken in from Wikidata (`delistedSites.ts`). */
  arrivesHeld?: boolean;
}

/** The run's own record of the place, and a curator's claims on it, where it holds one. */
async function ownRecord(client: Pick<PoolClient, 'query'>, params: ExperienceUpsertParams) {
  return (await client.query<{ id: number; curated_fields: string[] | null; gated: boolean }>(
    `SELECT m.id, m.curated_fields, s.requires_curation AS gated
       FROM ${MEMBERSHIPS} m JOIN experience_sources s ON s.id = m.source_id
      WHERE m.source_id = $1 AND m.external_id = $2 AND m.kind_id IS NOT NULL`,
    [params.sourceId, params.externalId],
  )).rows[0] ?? null;
}

/** The change set with what the run would write and hold of a site's inscription, unwritten: a preview's. */
async function previewHeritage(
  changeSet: ChangeSetResult, params: ExperienceUpsertParams, reading: HeritageReading | undefined, held: boolean,
): Promise<ChangeSetResult> {
  if (!reading) return changeSet;
  const record = await ownRecord(pool, params);
  const stored = record ? await heritageOf(pool, record.id) : { inscription: null, stays: [], listings: [] };
  const gated = record?.gated ?? await sourceIsGated(params.sourceId);
  return withHeritageChanges(changeSet, decideHeritage(stored, reading, { gated, held, claimed: record?.curated_fields ?? [] }));
}

async function previewUpsert(sent: ExperienceUpsertParams, lifetime: LifetimeView | undefined, heritage: HeritageReading | undefined): Promise<UpsertOutcome> {
  // The place the run would write: its own membership's, or else the one an
  // item identifies, as the run finds it (unlocked, since nothing is written).
  const result = await pool.query(
    storedPlaceSql(`(SELECT own_m.experience_id FROM ${sourcePlacesSql('own_e', 'own_m')}
                      WHERE own_m.source_id = $1 AND own_m.external_id = $2
                     UNION ALL
                     (SELECT pi.experience_id FROM place_identifiers pi
                       WHERE pi.scheme = 'wikidata' AND pi.value = ANY($3::text[]) AND pi.identifies
                         AND NOT EXISTS (SELECT 1 FROM ${MEMBERSHIPS} kin
                                          WHERE kin.experience_id = pi.experience_id
                                            AND kin.kind_id = (SELECT kind_id FROM experience_sources WHERE id = $1))
                       ORDER BY pi.experience_id LIMIT 1)
                     LIMIT 1)`, '$2'),
    [sent.sourceId, sent.externalId, identifyingItems(sent)],
  );
  // Named as the run would name it (#1967), at the coordinate it would choose (ADR-0204).
  const { record: params } = await withChosenCoordinate(
    pool, result.rows[0]?.id ?? null,
    { ...sent, name: await catalogueName(pool, namedRecord(sent), result.rows[0]?.id ?? null) }, choosesItsCoordinate(sent),
  );

  if (result.rows.length === 0) {
    const incoming = snapshotFromParams(params, await incomingOutline(pool, params, null));
    const dates = lifetime && decideLifetime({}, lifetime, newPlaceGate(params.sourceId, await sourceIsGated(params.sourceId)));
    return {
      experienceId: 0,
      // No stored row, so nothing to hold: the insert writes every column, and
      // `pending` is what the gate does about a new membership.
      changeSet: await previewHeritage(withDates(computeChangeSet(null, incoming, [], false), dates), params, heritage, false),
      nameSnapshot: params.name,
      returnedFromMissing: false,
      location: { lon: params.lon, lat: params.lat },
    };
  }

  const row = result.rows[0];
  const curatedFields = withTypeClaim(row.curated_fields, row.type_claimed);
  // What another source of the place contradicts is no proposal of this run's,
  // asked of the same views the run would ask (`sourceView.ts`), and the
  // subject lines kept apart as the run keeps them (#2436).
  const written = withSubjectsOnOneLine(withKeptOutlineSource(keptForFamilies(
    keptAsStored(params, row, await fieldsKeptAsStored(pool, row.id, params, row)),
    row, await otherFamiliesFields(pool, row.id, params.sourceId),
  ), row), row);
  const incoming = snapshotFromParams(
    written, await incomingOutline(pool, params, row),
    await shortMovePasses(pool, row.id, row, written, Boolean(row.was_held)),
  );

  // What the run this preview stands in for would refuse to write, asked of the
  // same expression that run's own guards are built from. Asked at all because
  // the whole point of a preview is to say what that run would do, and a preview
  // reporting a rename the run would refuse would mislabel it in the one
  // direction that matters.
  const heldFromView = Boolean(row.was_held);

  return {
    experienceId: row.id,
    // The change set still reports what the source proposes, held or not: under
    // a gate the proposal is what a curator is being asked about, so a preview
    // that reported "nothing would change" would hide the question. The hold
    // rides along so it lands in the bucket that says it was refused.
    changeSet: await previewHeritage(withDates(
      proposedBy(row, computeChangeSet(snapshotFromRow(row), incoming, curatedFields, heldFromView)),
      lifetime && decideLifetime(
        await heldPeriodsOf(pool, row.id), lifetime, storedPlaceGate(params.sourceId, row), undefined,
        lifetime.membership ? await membershipStandingOf(row.id, params.sourceId) : undefined,
      ),
    ), params, heritage, heldFromView),
    nameSnapshot: curatedFields.includes('name') || heldFromView
      ? (row.name as string)
      : written.name,
    returnedFromMissing: row.missing_since !== null || row.source_membership === 'former',
    location: { lon: params.lon, lat: params.lat },
  };
}

/**
 * A place's own website, asked of every source in one place as the picture is
 * below: never the World Heritage Centre's page about it (#1851), which is
 * `unescoUrl` and UNESCO's run's to write. Wikidata gives some heritage items
 * that page as their official website (P856), and the card would show it twice.
 * The collectors take another of the item's websites where there is one.
 */
function withOwnWebsite(params: ExperienceUpsertParams): ExperienceUpsertParams {
  const website = params.metadata.website;
  if (typeof website !== 'string' || !isWorldHeritageCentreUrl(website)) return params;
  const metadata = { ...params.metadata };
  delete metadata.website;
  return { ...params, metadata };
}

/**
 * What a run may put in `image_url`, asked of every source in one place.
 *
 * A run writes this column through no request schema at all — the rule a
 * curator's edit is held to never sees it — which is how 1260 rows came to
 * carry `whc.unesco.org/document/<id>`, a picture the World Heritage Centre's
 * terms do not let this product show, stored because the source called the
 * field an image and nothing asked ([ADR-0043](../../../../docs/decisions/0043-a-picture-we-show-is-one-we-may-show.md),
 * #557). Here rather than in each collector, for the same reason the invalidation
 * rule sits with the writer (#679): every source writes pictures, and a check
 * copied into each is a check one of them will be missing.
 *
 * The rule is the run's, `isCommonsPictureUrl`, and not the wider one a curator's
 * edit is held to: a source's picture is a Commons file by construction, and the
 * only writer of a `/images/…` path is a person, so a run offering one is
 * refused here as a source that started answering with something else would be.
 *
 * The credit is not decided here. `creditToWrite` (`imageCredit.ts`), which
 * every collector goes through, already treats a picture the run may not write
 * as no picture — so an unclaimed row arrives with no credit for it, and a
 * *claimed* row arrives with the credit of the curator's own photograph, resent
 * on purpose. Deleting the key here would turn that resend into a removal the
 * change set reports on every run, for a photograph the row keeps; the
 * statement below re-applies a claimed picture's stored credit as well, so the
 * column cannot lose it whatever the params say.
 *
 * Refusing is deliberately quiet in the report and loud in the log: the run's
 * counters are about rows, and a row whose picture was refused is still a row
 * the source offered and the catalogue holds. What says it out loud is the
 * picture's absence on the card, which is the honest thing for a picture the
 * product may not draw.
 */
function withShowablePicture(params: ExperienceUpsertParams): ExperienceUpsertParams {
  if (!params.imageUrl || isCommonsPictureUrl(params.imageUrl)) return params;
  console.warn(
    `[Sync] Refused a picture for ${params.sourceId}/${params.externalId}: ${params.imageUrl}`,
  );
  return { ...params, imageUrl: null };
}

/**
 * The names a run offers, as a person would type them (`tidyLabel`, #835), the
 * place's own name starting with a capital (`capitalizedName`, ADR-0160):
 * Wikidata's English labels lowercase a common noun, *place de la Concorde*.
 *
 * Here rather than in each collector, for the reason the picture rule is: three
 * sources write a name, every one of them reads it off a label service that
 * passes runs of whitespace through, and a rule copied into each is a rule one
 * of them will be missing. The place's own name, every language of its local
 * names, and the set-valued metadata lists that hold people's names — public
 * art's `creators` — are the strings a reader types into a filter. Before the
 * diff as well as the write, so a run compares tidied to tidied and never
 * reports a rename it only tidied.
 */
function withTidyNames(params: ExperienceUpsertParams): ExperienceUpsertParams {
  const nameLocal = Object.fromEntries(
    Object.entries(params.nameLocal).map(([language, name]) => [language, tidyLabel(name)]),
  );
  const metadata = { ...params.metadata };
  for (const key of METADATA_SET_KEYS) {
    const names = metadata[key];
    if (Array.isArray(names)) {
      metadata[key] = names.map(name => (typeof name === 'string' ? tidyLabel(name) : name));
    }
  }
  return { ...params, name: capitalizedName(tidyLabel(params.name)), nameLocal, metadata };
}

/**
 * The credit of the picture a run reports, as its view records it: the run's
 * credit where it is that picture's, and none where a curator claims the
 * place's picture, since the run then carries the curator's photograph's
 * credit (`creditToWrite`) and naming that photographer under the source's
 * picture would credit the wrong person.
 */
function reportedCreditOf(params: ExperienceUpsertParams, curatedFields: unknown): string | null {
  const claimed = Array.isArray(curatedFields) && curatedFields.includes('image_url');
  if (claimed || !params.imageUrl || !params.metadata.imageCredit) return null;
  return JSON.stringify(params.metadata.imageCredit);
}

/** Whether a source holds what it finds for a curator (ADR-0025). */
async function sourceIsGated(sourceId: number): Promise<boolean> {
  const result = await pool.query<{ requires_curation: boolean }>(
    'SELECT requires_curation FROM experience_sources WHERE id = $1', [sourceId],
  );
  return result.rows[0]?.requires_curation ?? false;
}

/** The lifetime gate over a place the run creates: no reader sees it. */
const newPlaceGate = (sourceId: number, gated: boolean): LifetimeGate => ({ sourceId, gated, held: false });

/** The lifetime gate over a stored place, as its read (`storedPlaceSql`) answers it. */
const storedPlaceGate = (sourceId: number, stored: Record<string, unknown>): LifetimeGate => ({
  sourceId,
  gated: Boolean(stored.gated),
  held: Boolean(stored.seen),
});

/** What the place's membership in the source's kind holds of its own standing, for a preview of the gate. */
async function membershipStandingOf(placeId: number, sourceId: number) {
  const kind = (await pool.query<{ kind_id: number | null }>('SELECT kind_id FROM experience_sources WHERE id = $1', [sourceId])).rows[0]?.kind_id;
  return kind ? (await heldPeriodsOf(pool, placeId, kind)).stood : undefined;
}

/** The change set with what the run wrote of the place's periods, where it read any. */
const withDates = (changeSet: ChangeSetResult, dates: LifetimeDecision | undefined): ChangeSetResult =>
  (dates ? withLifetimeChanges(changeSet, dates) : changeSet);

/**
 * The run's view of the place's periods on its own record, and the place's
 * periods the gate lets through (`lifetimeWrites.ts`), where the run read any,
 * under the lock the upsert holds: the place's, or, for a place the statement just created, its insert's
 * row lock, which taking it again only names.
 */
async function writeOwnLifetime(
  client: PoolClient,
  locked: LockedExperience | null,
  row: Record<string, unknown>,
  params: ExperienceUpsertParams,
  lifetime: LifetimeView | undefined,
  seen: boolean,
): Promise<LifetimeDecision | undefined> {
  if (lifetime === undefined) return undefined;
  const lock = locked ?? (await lockExperience(client, row.id as number))?.lock;
  const record = (await client.query<{ id: number; kind_id: number; gated: boolean }>(
    `SELECT m.id, m.kind_id, s.requires_curation AS gated
       FROM ${MEMBERSHIPS} m JOIN experience_sources s ON s.id = m.source_id
      WHERE m.source_id = $1 AND m.external_id = $2 AND m.kind_id IS NOT NULL`,
    [params.sourceId, params.externalId],
  )).rows[0];
  if (!lock || !record) throw new Error(`The run's record of ${params.externalId} is not where its upsert wrote it`);
  return writeLifetime(client, lock, { id: record.id, kindId: record.kind_id }, lifetime, {
    sourceId: params.sourceId, gated: record.gated, held: seen,
  });
}

/**
 * The source listing a place is evidence about its membership, exactly as its
 * absence was: a listing that ended because the source stopped listing it
 * opens again, and the schema derives the membership present from it. Only
 * ever toward more visibility, so a source outage still cannot hide anything
 * (ADR-0020). A listing the list itself ended (delisted) stays: on a kind whose
 * list is kept outside the catalogue only that list's dates answer it
 * (`heritageWrites.ts`). A new place holds no listing to open.
 */
async function relistOwnMembership(
  client: PoolClient, locked: LockedExperience | null, row: Record<string, unknown>,
): Promise<void> {
  if (locked && row.membership_former) await reopenDropped(client, locked, [row.membership_id as number]);
}

/**
 * What the list says of a World Heritage Site, through the gate onto the run's
 * own membership (`heritageWrites.ts`), under the lock the upsert holds, as
 * the place's periods are written above.
 */
async function writeOwnHeritage(
  client: PoolClient,
  locked: LockedExperience | null,
  row: Record<string, unknown>,
  params: ExperienceUpsertParams,
  reading: HeritageReading | undefined,
  held: boolean,
): Promise<HeritageDecision | undefined> {
  if (reading === undefined) return undefined;
  const lock = locked ?? (await lockExperience(client, row.id as number))?.lock;
  const record = await ownRecord(client, params);
  if (!lock || !record) throw new Error(`The run's record of ${params.externalId} is not where its upsert wrote it`);
  return writeHeritage(client, lock, record.id, reading, { gated: record.gated, held, claimed: record.curated_fields ?? [] });
}

/**
 * Upsert an experience record and its membership with curated_fields-aware
 * conflict handling, returning both the prior and resulting state.
 *
 * One transaction per object, locking the row first — the header says why.
 * The `before` snapshot is the locked read, so what the diff compares against
 * is the row as it stood when the hold was decided, and nothing can land
 * between the two.
 */
export async function upsertExperienceRecord(
  rawParams: ExperienceUpsertParams,
  options: UpsertOptions = {},
): Promise<UpsertOutcome> {
  // Before the dry-run branch, so a preview says what the run would do rather
  // than what the source proposed.
  const params = withOwnWebsite(withShowablePicture(withTidyNames(rawParams)));
  const lifetime = options.lifetimes?.get(params.externalId);
  if (options.dryRun) return previewUpsert(params, lifetime, options.heritage);

  const client = await pool.connect();
  let unusable: Error | undefined;
  try {
    await client.query('BEGIN');
    const outcome = await writeUnderLock(client, params, options, lifetime);
    await client.query('COMMIT');
    return outcome;
  } catch (error) {
    // A client whose ROLLBACK also failed must be destroyed, not pooled: it
    // would otherwise carry an open transaction into the next request.
    unusable = await rollbackQuietly(client);
    throw error;
  } finally {
    client.release(unusable);
  }
}

/**
 * The membership was keyed by an item Wikidata has since redirected to the
 * one the run reads (#1895): its key moves to that item, under the lock, so
 * the read and the write that follow find it by the run's own id, and the
 * registry follows. Answers the old key, which the changeset records
 * (`fileKeyMove`), or undefined where the key was the run's own.
 */
async function moveMembershipKey(
  client: PoolClient,
  locked: (LockedExperience & { redirectedFrom?: string }) | null,
  params: ExperienceUpsertParams,
): Promise<string | undefined> {
  const redirectedFrom = locked && 'redirectedFrom' in locked ? locked.redirectedFrom : undefined;
  if (locked === null || redirectedFrom === undefined) return undefined;
  await client.query(
    `UPDATE ${MEMBERSHIPS} SET external_id = $3, updated_at = NOW()
      WHERE experience_id = $1 AND source_id = $2 AND external_id = $4`,
    [locked.id, params.sourceId, params.externalId, redirectedFrom],
  );
  return redirectedFrom;
}

/**
 * The key's move, filed on the changeset so the history says under which
 * item the source knew the place before. Filed as passed unseen: a
 * membership's key is no field of the place a reader is shown, so the move
 * neither retires a curator's pass nor raises a card (`wroteContent` below
 * leaves out a change that passed the gate). It carries the pass itself
 * rather than an entry in `PLACE_FIELDS`, which names the place's fields
 * `computeChangeSet` can file, and this is not one of them.
 */
function fileKeyMove(changeSet: ChangeSetResult, from: string | undefined, to: string): void {
  if (from === undefined) return;
  changeSet.changedFields.push({
    field: 'external_id', old: from, new: to, significance: 'minor', curatedConflict: false, held: false, passedTheGate: 'unseen',
  });
  if (changeSet.changeType === 'unchanged') changeSet.changeType = 'updated';
}

/** What `metadataToWrite` reads of the place as it stood under the lock. */
interface HeldMetadata {
  metadata: Record<string, unknown> | null;
  own_facts?: Record<string, unknown> | null;
  curated_fields: string[] | null;
  image_url: string | null;
}

/**
 * The run's metadata split for its write. The kind's own facts go to the run's
 * membership, where no other run writes them, whole on every pass: no reader is
 * shown one. The keys whose rewrite passes the gate are read over the place's
 * metadata and the membership's facts together, as the diff files them.
 * `held` is the stored place when the gate holds it, null otherwise.
 */
function metadataToWrite(written: ExperienceUpsertParams, held: HeldMetadata | null) {
  const { place, facts } = splitKindFacts(written.metadata);
  if (held === null) return { place, facts, passing: [] as string[] };
  const passing = passingMetadataKeys(
    withOwnFacts(held.metadata, held.own_facts ?? null), withOwnFacts(place, facts),
    held.curated_fields ?? [], held.image_url === written.imageUrl,
  );
  return { place, facts, passing };
}

async function writeUnderLock(
  client: PoolClient,
  sent: ExperienceUpsertParams,
  options: UpsertOptions,
  lifetime: LifetimeView | undefined,
): Promise<UpsertOutcome> {
  const syncLogId = options.syncLogId ?? null;
  // The lock first, in a statement of its own — the mode every curator write
  // takes on the same row. A place the run has not created yet locks nothing
  // and holds nothing: the insert writes every column.
  const locked = await lockSourcedExperience(client, sent.sourceId, sent.externalId)
    // No membership of the run's own: the place an item identifies, which the
    // run joins rather than creating a copy (ADR-0143 decision 3).
    ?? await lockIdentifiedPlace(client, sent.sourceId, identifyingItems(sent));
  // The name the record is written under, a twin's suffix decided over the
  // whole catalogue (#1967); the label as sent is recorded on the membership.
  // Its coordinate is the item's the place's outline or other views pick
  // (ADR-0204), read under the lock like the rest of the place.
  const { record: params } = await withChosenCoordinate(
    client, locked?.id ?? null,
    { ...sent, name: await catalogueName(client, namedRecord(sent), locked?.id ?? null) }, choosesItsCoordinate(sent),
  );
  const redirectedFrom = await moveMembershipKey(client, locked, params);
  // The row as it stands under that lock, and the hold decided on the same
  // snapshot. A second statement rather than columns of the locking one: a
  // statement's snapshot is taken before it waits for the lock, and once the
  // lock is granted only the locked row is re-read — the memberships the hold
  // asks about would still read as they stood before a publish that committed
  // during the wait (`db/locks.ts`). This statement starts with the lock held,
  // so its snapshot has that publish in it.
  const stored = locked === null ? null : (await client.query(
    storedPlaceSql('$2', '$3'), [params.sourceId, locked.id, params.externalId],
  )).rows[0] ?? null;
  const held = Boolean(stored?.was_held);
  // The run's record as the place will take it: a field another source of the
  // place contradicts is kept as the place holds it (`sourceView.ts`), and so is
  // a field another family of sources brings (`fieldFamilies.ts`). The run's own
  // view is still recorded on its membership, from `params`.
  // A subject a curator's claimed line lists is left out of the other (#2436).
  const written = locked === null || stored === null
    ? params
    : withSubjectsOnOneLine(withKeptOutlineSource(keptForFamilies(
      keptAsStored(params, stored, await fieldsKeptAsStored(client, locked.id, params, stored)),
      stored, await otherFamiliesFields(client, locked.id, params.sourceId),
    ), stored), stored);

  const shortMove = stored !== null && await shortMovePasses(client, stored.id as number, stored, written, held);
  const { place: placeMetadata, facts, passing } = metadataToWrite(written, held ? stored : null);

  const result = await client.query(
    `WITH gate AS (
      SELECT requires_curation FROM experience_sources WHERE id = $1
    ), hold AS (
      SELECT $17::boolean AS held
    ), made AS (
      -- The extent, repaired and made insertable by the one expression the
      -- diff measures the incoming outline with too (EXTENT_OF, #763).
      SELECT ${EXTENT_OF('$19')} AS geom
    ), extent AS (
      -- An empty result is no extent rather than an extent of nothing: a run
      -- that sent a line where a polygon was expected must leave the column
      -- null, not store a shape with no area for a card to print as "0 ha".
      SELECT CASE WHEN geom IS NULL OR ST_IsEmpty(geom) THEN NULL ELSE geom END AS geom FROM made
    ), ins AS (
      -- The place the lock found, by id ($20), or a new one. A COALESCE
      -- rather than two statements so the guard arms below exist once:
      -- with an id bound the insert meets its own row and every arm decides,
      -- and nextval is evaluated only when there is none.
      INSERT INTO experiences (
        id, source_id, external_id, name, name_local, subtitle, description,
        tags, location, country_codes, country_names, image_url, metadata,
        boundary, area_km2, boundary_source_id, cast_points, created_at, updated_at
      ) VALUES (
        COALESCE($20::integer, nextval(pg_get_serial_sequence('experiences', 'id'))),
        $1, $2, $3, $4, $5, $6, $8,
        ST_SetSRID(ST_MakePoint($9, $10), 4326),
        $11, $12, $13, $14,
        (SELECT geom FROM extent),
        (SELECT ST_Area(geom::geography) / 1000000 FROM extent),
        CASE WHEN EXISTS (SELECT 1 FROM extent WHERE geom IS NOT NULL) THEN $1::integer END,
        COALESCE($33::boolean, false),
        NOW(), NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        -- A held row keeps each of these unless its rewrite passes the gate:
        -- typesetting alone for the texts, a subtitle where the place holds none
        -- (ADR-0133), and every rewrite of a field no reader is shown, the local
        -- names and the countries (ADR-0139). A curator's claim keeps it always.
        name = CASE WHEN experiences.curated_fields ? 'name' OR (${HELD} AND NOT ${PASSES('name')})
                    THEN experiences.name ELSE EXCLUDED.name END,
        name_local = CASE WHEN experiences.curated_fields ? 'name_local' OR (${HELD} AND NOT ${PASSES('name_local')})
                          THEN experiences.name_local ELSE EXCLUDED.name_local END,
        subtitle = CASE WHEN experiences.curated_fields ? 'subtitle' OR (${HELD} AND NOT ${PASSES('subtitle')})
                        THEN experiences.subtitle ELSE EXCLUDED.subtitle END,
        description = CASE WHEN experiences.curated_fields ? 'description' OR (${HELD} AND NOT ${PASSES('description')})
                           THEN experiences.description ELSE EXCLUDED.description END,
        -- Behind a claim but not behind the gate. Tags are labels the import
        -- derives from facts it also stores by name -- the landmark's type --
        -- and no reader-facing read returns them, so there is nothing a reader
        -- can already see for the gate to protect (#570, the rule #571 stated:
        -- a person is asked only about what a reader can eventually see). A
        -- claim still holds, unlike the run-owned counters in metadata: a
        -- curator can set tags through the edit endpoint, and a person's
        -- deliberate write is not a measurement the run can be right about.
        -- computeChangeSet reports tags nowhere, so nothing written here waits
        -- on anybody.
        tags = CASE WHEN experiences.curated_fields ? 'tags' THEN experiences.tags ELSE EXCLUDED.tags END,
        -- A record shown by its parts holds no point (ADR-0218): the run's coordinate
        -- for it is its record's view alone (reported_location below). An
        -- edition's coordinate is derived from its casts, and written past
        -- the gate, since a curator can decide nothing by answering it
        -- (ADR-0145). A curator's claim still keeps it.
        -- A short move passes the gate too (ADR-0140, the diff's 'short-move').
        location = CASE WHEN ${shownByPartsSql('experiences')} THEN NULL
                        WHEN experiences.curated_fields ? 'location' THEN experiences.location
                        WHEN $28::boolean THEN EXCLUDED.location
                        WHEN ${HELD} AND NOT ${PASSES('location')} THEN experiences.location ELSE EXCLUDED.location END,
        country_codes = CASE WHEN experiences.curated_fields ? 'country_codes' OR (${HELD} AND NOT ${PASSES('country_codes')})
                             THEN experiences.country_codes ELSE EXCLUDED.country_codes END,
        country_names = CASE WHEN experiences.curated_fields ? 'country_names' OR (${HELD} AND NOT ${PASSES('country_names')})
                             THEN experiences.country_names ELSE EXCLUDED.country_names END,
        image_url = CASE WHEN experiences.curated_fields ? 'image_url' OR ${HELD} THEN experiences.image_url ELSE EXCLUDED.image_url END,
        -- A claim on this column is always per key -- 'metadata.website',
        -- 'metadata.wikipediaUrl' -- and re-applies just that key over whatever the
        -- source sent, so an unclaimed key still updates (#488). No claim holds
        -- the whole column: the bare name is refused by a CHECK on
        -- curated_fields, so a protected key is always one a curator can be
        -- asked about (ADR-0077 decision 3). The first arm is the gate's hold.
        --
        -- The keys a run computes about its own pass stand outside both guards:
        -- a claim cannot hold them because nobody can be right about a
        -- measurement, and the gate does not hold them because they are not
        -- content a reader sees. That is the standing the membership's last_seen_at has,
        -- and the one the treasures upsert gives sitelinks_count. Refusing them
        -- froze the Louvre's stored fame sum at the value it had when the gate
        -- went up, while every run went on asking a curator about the difference
        -- (#571). Each arm reaches that its own way: the refusing arm merges the
        -- slice over the stored object, and the writing arm has it already,
        -- inside the source's own object, provided the claimed-key
        -- re-application below leaves it alone. computeChangeSet keeps the
        -- identical keys out of the diff, so nothing written here is reported as
        -- a change or waits on anybody.
        metadata = CASE
          WHEN ${HELD}
            THEN COALESCE(experiences.metadata, '{}'::jsonb) || ${SYNC_OWNED_SLICE} || ${PASSING_SLICE}
          -- No credit beside no picture, whatever the params say: a run's
          -- credit is decided by creditToWrite, which sends none for a picture
          -- it may not write, and this is the column holding that line for a
          -- collector that did not go through it. A claimed picture's credit is
          -- put back by the last arm, since the claimed picture stays.
          ELSE (CASE WHEN EXCLUDED.image_url IS NULL
                     THEN COALESCE(EXCLUDED.metadata, '{}'::jsonb) - 'imageCredit'
                     ELSE COALESCE(EXCLUDED.metadata, '{}'::jsonb) END) || COALESCE((
                 SELECT jsonb_object_agg(claimed.k, experiences.metadata -> claimed.k)
                 FROM unnest($30::text[]) AS claimed(k)
                 -- The keys the curator's per-key claims hold: worked out in
                 -- TS by claimedMetadataKeys from the row read under the lock,
                 -- the list the diff files as the curator's, so the two cannot
                 -- disagree about a key (ADR-0077 decision 2).
               ), '{}'::jsonb)
               -- The credit follows the picture, and a claimed picture is the
               -- curator's: whatever a run says about who took a photograph, the
               -- row keeps the name under the one the curator chose. creditToWrite
               -- resends the stored credit for that case in TypeScript, from a
               -- claim set read before the collection; this is the same rule
               -- where the column is written, so a claim made while the run was
               -- collecting — which that snapshot cannot see — still keeps its
               -- credit, as the treasures upsert keeps a work's for the same window.
               || CASE WHEN experiences.curated_fields ? 'image_url'
                        AND experiences.metadata ? 'imageCredit'
                       THEN jsonb_build_object('imageCredit', experiences.metadata -> 'imageCredit')
                       ELSE '{}'::jsonb END
        END,
        -- The extent follows the source, through the gate. It is not a claim
        -- about the place the way a name or a description is; it is what
        -- somebody surveyed, the way a find's discovery place is, and a
        -- published site whose outline was held would keep the polygon of the
        -- first run that ever saw it for ever while metadata.osm -- which the
        -- run owns and re-derives every pass -- went on naming the object the
        -- shape came from. Nothing on any surface would say the two had come
        -- apart, because an extent is not a held field and raises no card.
        --
        -- A curator's claim still refuses the run, as it does for every column,
        -- and no screen writes one today: when one is built it has to decide
        -- what becomes of metadata.osm beside a shape the run may not touch,
        -- which is a question this statement cannot answer on its own.
        --
        -- The area rides with the outline in either arm, since the two are one
        -- fact measured twice: a row keeping one and not the other would be the
        -- split of #763 all over again.
        --
        -- The outline is its drawer's (ADR-0146, #1968): a run whose source
        -- reads no extents ($34 false) leaves it, and one that does leaves an
        -- outline another source drew. The owner goes with the outline.
        boundary = CASE WHEN ${KEEPS_OUTLINE} THEN experiences.boundary ELSE EXCLUDED.boundary END,
        area_km2 = CASE WHEN ${KEEPS_OUTLINE} THEN experiences.area_km2 ELSE EXCLUDED.area_km2 END,
        boundary_source_id = CASE WHEN ${KEEPS_OUTLINE} THEN experiences.boundary_source_id
                                  WHEN EXCLUDED.boundary IS NULL THEN NULL ELSE $1::integer END,
        -- Whether the points are casts of one work (ADR-0145 decision 5): the
        -- run that reads editions says it, every other run leaves it.
        cast_points = COALESCE($33::boolean, experiences.cast_points),
        updated_at = NOW()
      RETURNING id, (xmax = 0) AS inserted, curated_fields,
                ${snapshotSelect()},
                ST_X(location) AS lon, ST_Y(location) AS lat
    ), membership AS (
      -- The place's membership in the kind this source fills (ADR-0045
      -- decision 4). A new place arrives with its gate state: a gated source's
      -- arrival waits for a person, a trusted source's is live the moment it
      -- lands and says so (ADR-0025) -- read from the source rather than
      -- passed in, so the check and the write cannot disagree. An existing
      -- membership keeps its state and its badge -- publishing is a curator's
      -- act, the badge is the admission step's -- and takes the run's own
      -- bookkeeping. The pointer says which run's proposal is being held; this
      -- statement can only ever clear it, since whether a proposal exists is a
      -- question about whether anything differs and the CASE arms above fire
      -- either way. Setting it is done after this statement, and only for a
      -- run that proposed something.
      --
      -- Whether the source lists the place, and when it first and last saw
      -- it, are this membership's too (ADR-0084): another source's run says
      -- nothing about them, and the place's own copy is derived from its
      -- memberships by derive_place_listing().
      --
      -- So is the source's view of the place: what it reported, written every
      -- run whatever the place itself kept (ADR-0084, #1246).
      INSERT INTO ${MEMBERSHIPS} (
        experience_id, kind_id, source_id, external_id, type, tier, curation_state, published_at,
        first_seen_sync_log_id, last_seen_sync_log_id, last_seen_at,
        reported_name, reported_subtitle, reported_image_url, reported_location, reported_image_credit,
        reported_wikipedia_url, wikidata_items, reported_label, facts
      )
      SELECT ins.id,
             (SELECT kind_id FROM experience_sources WHERE id = $1),
             $1,
             $2,
             $7,
             $18::varchar,
             CASE WHEN (SELECT requires_curation FROM gate) OR $38::boolean THEN 'pending' ELSE 'auto' END,
             CASE WHEN (SELECT requires_curation FROM gate) OR $38::boolean THEN NULL ELSE NOW() END,
             $15, $15, NOW(),
             $21, $22, $23, ST_SetSRID(ST_MakePoint($24, $25), 4326), $26::jsonb, $35::text, $27::text[], $36::text,
             $37::jsonb
        FROM ins
      ON CONFLICT (source_id, external_id) WHERE kind_id IS NOT NULL DO UPDATE SET
        tier = EXCLUDED.tier,
        -- The type within the kind is the membership's (ADR-0084), behind the
        -- membership's own claim and behind the gate, as the place's content is
        -- -- except a type that is a word of the kind's vocabulary ($31), which
        -- replaces none, a word outside it, or another of its words: the diff's
        -- 'type-outside-vocabulary' (ADR-0135) and 'type-within-vocabulary'
        -- (ADR-0193).
        type = CASE WHEN ${MEMBERSHIPS}.curated_fields ? 'type' THEN ${MEMBERSHIPS}.type
                    WHEN ${HELD} AND NOT ($31::text[] IS NOT NULL
                                          AND EXCLUDED.type IS NOT NULL
                                          AND EXCLUDED.type = ANY($31::text[]))
                    THEN ${MEMBERSHIPS}.type ELSE EXCLUDED.type END,
        pending_change_sync_log_id = CASE WHEN ${HELD}
                                         THEN ${MEMBERSHIPS}.pending_change_sync_log_id
                                         ELSE NULL END,
        last_seen_sync_log_id = COALESCE(EXCLUDED.last_seen_sync_log_id, ${MEMBERSHIPS}.last_seen_sync_log_id),
        last_seen_at = NOW(),
        missing_since = NULL,
        reported_name = EXCLUDED.reported_name,
        reported_subtitle = EXCLUDED.reported_subtitle,
        reported_image_url = EXCLUDED.reported_image_url,
        reported_location = EXCLUDED.reported_location,
        reported_image_credit = EXCLUDED.reported_image_credit,
        reported_wikipedia_url = EXCLUDED.reported_wikipedia_url,
        reported_label = EXCLUDED.reported_label,
        facts = EXCLUDED.facts,
        wikidata_items = COALESCE(EXCLUDED.wikidata_items, ${MEMBERSHIPS}.wikidata_items),
        updated_at = NOW()
      RETURNING id AS membership_id, source_membership = 'former' AS membership_former, pending_change_sync_log_id
    )
    SELECT ins.*, membership.membership_id, membership.membership_former, membership.pending_change_sync_log_id
    FROM ins, membership`,
    [
      params.sourceId,
      params.externalId,
      written.name,
      JSON.stringify(written.nameLocal),
      written.subtitle,
      written.description,
      written.type,
      JSON.stringify(written.tags),
      written.lon,
      written.lat,
      written.countryCodes,
      written.countryNames,
      written.imageUrl,
      JSON.stringify(placeMetadata),
      syncLogId,
      // The key list the refusing metadata arm merges, bound. A text[] rather
      // than a literal built into the statement, so the constant in
      // `changeSet.ts` stays the only place these names are written down.
      [...SYNC_OWNED_METADATA_KEYS],
      held,
      params.tier ?? null,
      params.boundaryWkt ?? null,
      locked?.id ?? null,
      // The run's own view of the place, as it reported it rather than as the
      // place took it (ADR-0084, #1246).
      params.name,
      params.subtitle,
      params.imageUrl,
      params.lon,
      params.lat,
      // The credit of that picture, which a curator is shown beside it when
      // asked to choose between two sources' pictures — but not where a curator
      // owns the place's picture: the run then carries their photograph's credit
      // (`creditToWrite`), which is not this picture's.
      reportedCreditOf(params, stored?.curated_fields),
      params.wikidataItems ?? null,
      params.locationIsAnchor ?? false,
      passing.filter(key => !isKindFact(key)),
      // The metadata keys the claims hold, off the locked row: the declaration
      // the diff below reads too (ADR-0077 decision 2).
      claimedMetadataKeys(stored?.curated_fields ?? [], stored?.metadata ?? null),
      params.typeVocabulary ? [...params.typeVocabulary] : null,
      held && stored ? passingColumns(snapshotFromRow(stored), snapshotFromParams(written, null, shortMove), stored.curated_fields ?? []) : [],
      params.castPoints ?? null,
      params.readsExtents ?? false,
      // The article the run reported, the last field of its view (#1975).
      reportedArticle(params),
      // The label before a twin's suffix, which the next record's twin check
      // compares (#1967).
      sent.name,
      JSON.stringify(facts),
      options.arrivesHeld ?? false,
    ]
  );

  const row = result.rows[0];
  const before = stored && !row.inserted ? snapshotFromRow(stored) : null;
  const incoming = snapshotFromParams(written, await incomingOutline(client, params, stored ?? null), shortMove);
  const dates = await writeOwnLifetime(client, locked, row, params, lifetime, Boolean(stored?.seen));
  const heritage = await writeOwnHeritage(client, locked, row, params, options.heritage, held);
  await relistOwnMembership(client, locked, row);
  await writeRuleReads(client, row.membership_id as number, params.ruleReads, params.admittedFor);
  const changeSet = withHeritageChanges(withDates(
    proposedBy(stored, computeChangeSet(before, incoming, withTypeClaim(row.curated_fields, stored?.type_claimed), held)), dates,
  ), heritage);
  fileKeyMove(changeSet, redirectedFrom, params.externalId);

  // A curator's pass covered the object that was there; a changed object has not
  // been passed (ADR-0025). Resolved here rather than in SQL because the
  // statement cannot tell a content change from a provenance-only pass — its
  // CASE guards fire either way — and resolved inside this function rather than
  // in the sync services, which would be one place per service to forget.
  //
  // Only a **trusted** source's change retires a pass, and the reason is the
  // hold above: under a gated source the changed values were not written, so
  // what a reader sees is still exactly what the curator passed. Decaying there
  // would retire a pass over a change the same statement had just refused to
  // apply, on every run, for as long as the proposal went unanswered. Two things
  // now say so — the change set files those values as held rather than changed,
  // so `wroteContent` is false and no statement is even sent, and the statement
  // carries the gate check itself for the case where something did get written.
  //
  // Scoped to `verified` so it can only ever move one way. A `pending`
  // membership is untouched: it is not published, so there is nothing to decay.
  //
  // Its own statement, so a failure here throws after the content is already
  // written and the run reports that object as failed — the transaction rolls
  // the content back with it. Deliberate: the alternative is to swallow the
  // error, which leaves a membership saying `verified` about content nobody
  // passed, and the next run finds nothing changed and so never decays it.
  //
  // Fields this statement actually wrote, which is what `changedFields` holds:
  // `computeChangeSet` files a refused write under the reason it was refused
  // instead (#519). Two kinds of written field are left out: an edition's
  // anchor moving is the run's own bookkeeping (ADR-0095), and a rewrite that
  // passed the gate replaces no fact a reader holds (ADR-0099, ADR-0135) — written and
  // recorded, but neither a proposal for the pointer nor a reason to demote a
  // verified membership. Nor does a field no reader is shown, held row or not
  // (`passesAsUnseen`, ADR-0139).
  const wroteContent = changeSet.changedFields.some(
    f => !(f.field === 'location' && params.locationIsAnchor) && !f.passedTheGate && !passesAsUnseen(f.field),
  );
  // The pointer follows every proposal this statement refused, not only the ones
  // it wrote — and both kinds of refusal are proposals. A field a curator claimed
  // lands in `curatedConflicts`, a field the gate held in `heldFields`, and
  // either way `changedFields` is empty; keying the pointer on that alone would
  // clear it on a run whose proposal is still standing and still unanswered —
  // "nothing is held" about a row that is holding something, and about the
  // gate-held case that is the whole reason the pointer exists. `significance` in
  // `changeSet.ts` weighs all three buckets for the same reason: the refused half
  // is the half needing a decision, so it cannot be the hidden one. A run whose
  // own membership refuses the place proposes nothing (`REFUSED_WRITER`), though
  // an outline it drew passes the hold and is written: a question on a
  // membership that turned the place down is one no curator is meant to answer.
  const proposedAnything = !stored?.refused_writer && (wroteContent
    || changeSet.curatedConflicts.length > 0
    || changeSet.heldFields.length > 0);

  if (wroteContent) {
    await client.query(
      `UPDATE ${MEMBERSHIPS} m SET curation_state = 'auto', updated_at = NOW()
        WHERE m.experience_id = $1 AND m.source_id = $2
          AND m.curation_state = 'verified'
          AND NOT EXISTS (
            SELECT 1 FROM experience_sources
             WHERE id = $2 AND requires_curation
          )`,
      [row.id, params.sourceId],
    );
  }

  if (proposedAnything) {
    // And the mirror image of the decay: where the source IS gated and the place
    // was visible, the statement above kept the stored content and this run's
    // proposal is what a curator will be shown, so the membership points at this
    // run. Only here, because only here is it known that something was actually
    // proposed — the upsert cannot tell a content change from a pass that
    // touched nothing, and a pointer set on every pass would tell a curator that
    // 1200 rows were waiting on a decision when none of them were.
    //
    // The statement is shared with the two content writers, which set the same
    // pointer for a held field of a point or a work (ADR-0037); the predicate —
    // a visible membership of the run's own source, under a gate, and never
    // from a run with no log id — lives there so the three cannot drift.
    await pointHeldProposalAt(client, row.id as number, syncLogId);
  } else if (row.pending_change_sync_log_id !== null) {
    // The complement, and the reason the column can be trusted to mean what its
    // comment says. A run that proposed nothing at all — nothing written and
    // nothing refused — has nothing held: the source has come back to what is
    // stored, so a pointer left in place would name a proposal that no longer
    // exists, a decision waiting on a curator's screen that the source has
    // already withdrawn. Only reached when the membership actually carries a
    // pointer, which is why the upsert returns it: otherwise every unchanged
    // row in every run would spend a statement on this.
    await client.query(
      `UPDATE ${MEMBERSHIPS} m SET pending_change_sync_log_id = NULL, updated_at = NOW()
        WHERE m.experience_id = $1 AND m.source_id = $2
          AND ${membershipVisibleSql('m')}
          AND EXISTS (
            SELECT 1 FROM experience_sources
             WHERE id = $2 AND requires_curation
          )`,
      [row.id, params.sourceId],
    );
  }

  return {
    experienceId: row.id,
    changeSet,
    // RETURNING carries the name after the curated_fields guards, so a
    // protected name labels the changeset row with what is actually stored.
    nameSnapshot: (row.name as string) ?? written.name,
    // A curator's verdict takes the row out of `missing_since`, so the flag
    // alone would miss the return of an object someone had already called
    // former — which is the only reason it stopped being flagged.
    returnedFromMissing: stored != null
      && (stored.missing_since != null || stored.source_membership === 'former'),
    location: { lon: params.lon, lat: params.lat },
  };
}
