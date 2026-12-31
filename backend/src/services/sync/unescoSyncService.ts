/**
 * UNESCO World Heritage Sites Sync Service
 *
 * Reads UNESCO's World Heritage List from the local copy of its whc001 export
 * (`unescoApi.ts`, #2075) and syncs it to the local database.
 * API docs: https://data.unesco.org/api/explore/v2.1/console
 */

import { fromGreenwich } from './oldMeridians.js';
import { writeComponentLines, type ComponentLine, type LineArrival } from './componentLineWriter.js';
import { componentText } from './componentNames.js';
import { recordComponentItemsReport, upsertExperienceRecord } from './syncUtils.js';
import {
  componentPictures, finishComponentReport, listLine, newComponentReport, recordWikidataComponents, resolveSiteComponents,
} from './unescoComponents.js';
import { readSiteComponentLines, type WikidataLine } from './unescoWikidataComponents.js';
import { withOtherArticles } from './unescoArticles.js';
import { withWebsites } from './unescoWebsites.js';
import { subsetOnlyDoor, wikidataReaderOf } from './subset/reader.js';
import type { SparqlFn } from './wikidataQueries.js';
import { orchestrateSync, getSyncStatus, cancelSync } from './syncOrchestrator.js';
import type { ProcessItemResult, SyncRunContext } from './syncContract.js';
import { readFixtureRecords } from './fixtureSource.js';
import { readUnescoRecords, recordAsText } from './unescoApi.js';
import {
  creditToWrite,
  readStoredCredits,
  type ImageCredit,
  type StoredCredit,
} from './imageCredit.js';
import { creditsForRun } from './commonsCredits.js';
import { delay, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, waitMessage, WIKIDATA_USER_AGENT, wikidataDoor } from './wikidataUtils.js';
import {
  factsForSite, fetchWorldHeritageFacts, indexWorldHeritageFacts, siteItems,
  type SiteFacts, type WorldHeritageIndex,
} from './unescoWikidata.js';
import { pool } from '../../db/index.js';
import { sourcePlacesSql } from '../../db/membership.js';
import { isCommonsPictureUrl } from '../../types/urlSafety.js';
import { WaitBudget } from './sourceRetry.js';
import { medoidOf, onTheGlobe } from './anchorPoint.js';
import { parseDangerListing } from './dangerListing.js';
import { unescoProvenance, type ComponentsFrom } from './unescoProvenance.js';
import type { FieldEvidence, WikidataReading } from './fieldEvidence.js';
import { changeFieldEntriesSql } from '../../db/changeFields.js';
import type { UpsertOptions } from './experienceUpsert.js';
import { readComponentAreas, recordComponentAreas, type StatedComponentAreas } from './componentAreas.js';
import { delistedSites, type DelistedSite, type HeldDelistedSite } from './delistedSites.js';
import { writeHeldHistory } from './heldHistory.js';
import { decisionYears, latestExtension, type DecisionYears, type Extension } from './decisionYears.js';
import { datePartsOfExtendedSites } from './partYears/pass.js';
import { historyOfSite, readHeritageStatements, type HeritageStatements } from './heritageStatements.js';
import { heritageReadingOf } from './unescoHeritage.js';
import type {
  SyncProgress,
  UnescoApiRecord,
  ProcessedExperience,
  ParsedLocation,
  ContentsByKind,
  SyncRunOptions,
} from './types.js';

const UNESCO_SOURCE_ID = 1; // Seeded in migration

/**
 * What each site's row already says about who took its picture.
 *
 * Read once per run, like the other two collectors: `creditToWrite` needs it to
 * know whether a curator owns the photograph, and asking per site would be 1272
 * queries inside the write loop.
 */
let storedCredits = new Map<string, StoredCredit>();
/** The day this run read the dataset, stamped on every row it writes (`metadata.unesco`). */
let recordsReadAt = todayUtc();

function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * A component's name: everything between `name:` and the `ref:` that follows
 * it, commas included — "Villa Mairea, Pori", "Experimental House, Muuratsalo,
 * Jyväskylä" (#1279). Null where the entry has no `ref:` after its `name:`
 * — no ref at all, or the ref written first — and the component is skipped;
 * every entry of the dataset writes the name first and the ref after it.
 */
function componentName(entry: string): string | null {
  // Searched in the entry itself rather than in a lowercased copy: lowercasing
  // "İ" makes two code units of one, so a copy's positions would cut the
  // original one character late for every such letter before the ref.
  const name = /name:/i.exec(entry);
  if (!name) return null;
  const ref = /ref:/gi;
  ref.lastIndex = name.index + name[0].length;
  const refFound = ref.exec(entry);
  if (!refFound) return null;
  return componentText(entry.slice(name.index + name[0].length, refFound.index).trim().replace(/,$/, '').trim());
}

/** A component's latitude or longitude: a number, or NaN where the entry has none (`null` is not 0). */
function coordinateOf(value: unknown): number {
  return typeof value === 'number' ? value : NaN;
}

/**
 * The components of a site, from `components_list`: a JSON array the dataset
 * writes one entry per component, `[{"name": "Hanklit", "ref": "1758-001",
 * "latitude": 56.895649, "longitude": 8.751962}, …]` (#1803). An entry with no
 * ref or no point on the globe is skipped. The form before it, `{name: …, ref:
 * …, latitude: …, longitude: …}`, is still read (`parseFormerComponentsList`).
 * Anything else throws, so the site fails the run by name rather than losing its
 * components in silence: the dataset rewrote this field on 2026-10-20, and the
 * parser of the former form read every serial site as having none.
 */
function parseComponentsList(componentsList: string | undefined): ParsedLocation[] {
  if (!componentsList) return [];
  let entries: unknown;
  try {
    entries = JSON.parse(componentsList);
  } catch {
    if (componentsList.trimStart().startsWith('{name:')) return parseFormerComponentsList(componentsList);
    throw new Error('Components list is not JSON');
  }
  if (!Array.isArray(entries)) throw new Error('Components list is not a list');

  const locations: ParsedLocation[] = [];
  for (const entry of entries as Array<Record<string, unknown> | null>) {
    const ref = typeof entry?.ref === 'string' ? entry.ref.trim() : '';
    const lat = coordinateOf(entry?.latitude);
    const lon = coordinateOf(entry?.longitude);
    if (ref === '' || !onTheGlobe(lat, lon)) continue;
    // Via Appia's 1708-003 has an empty name, which stays empty.
    const name = typeof entry?.name === 'string' ? entry.name.trim() : '';
    locations.push({ name: componentText(name), externalRef: ref, lat, lon });
  }
  return locations;
}

/**
 * The components list as the dataset wrote it before 2026-10-20:
 * `{name: Fort Name, ref: 1739-005, latitude: 18.236, longitude: 73.444}`, one
 * brace per component (#1803).
 */
function parseFormerComponentsList(componentsList: string): ParsedLocation[] {
  const locations: ParsedLocation[] = [];

  // Format: {name: ..., ref: ..., latitude: ..., longitude: ...}. Split into
  // two passes — find each `{…}` first, then extract fields from inside —
  // so each individual regex is bounded. The object's class leaves out `{` as
  // well as `}`, so a run of opening braces none closes is read in linear time.
  const objectRegex = /\{[^{}]+\}/g;
  const fieldRef = /ref:\s*([^,}]+)/i;
  const fieldLat = /latitude:\s*([\d.-]+)/i;
  const fieldLon = /longitude:\s*([\d.-]+)/i;

  for (const objMatch of componentsList.matchAll(objectRegex)) {
    const obj = objMatch[0];
    const name = componentName(obj);
    const refMatch = obj.match(fieldRef);
    const latMatch = obj.match(fieldLat);
    const lonMatch = obj.match(fieldLon);
    if (name === null || !refMatch || !latMatch || !lonMatch) continue;

    const lat = parseFloat(latMatch[1]);
    const lon = parseFloat(lonMatch[1]);
    if (onTheGlobe(lat, lon)) {
      locations.push({
        name,
        externalRef: refMatch[1].trim(),
        lat,
        lon,
      });
    }
  }

  return locations;
}

/**
 * Who took the pictures this run is about to put on cards, each a Commons
 * file: the sites' own, a delisted site's like a listed one's, and those of the
 * components (#1270). What is written for one absent from the answer is
 * decided by `writeComponentContents` for a component and by `creditToWrite`
 * for a site.
 *
 * A picture a curator owns is not asked about at all — the run may not describe
 * it, and `creditToWrite` would discard the answer.
 */
async function creditsOfPictures(
  records: UnescoApiRecord[],
  facts: WorldHeritageIndex,
  progress: SyncProgress,
  budget: WaitBudget,
  delisted: readonly UnescoItem[] = [],
): Promise<Map<string, ImageCredit>> {
  const components = componentPictures(facts, records.map(record => ({
    site: record.id_no,
    refs: parseComponentsList(record.components_list).flatMap(line => (line.externalRef ? [line.externalRef] : [])),
  })));
  const sites = [
    ...records.map((record) => ({ site: String(record.id_no), name: record.name_en })),
    // A held former site keeps the picture it has: only its history is written.
    ...delisted.flatMap((item) => ('delisted' in item && !item.delisted.held ? [{ site: item.delisted.site, name: item.delisted.name }] : [])),
  ];
  const sitePictures = sites.flatMap(({ site, name }) => {
    const picture = factsForSite(facts, site, name).picture;
    return picture && !storedCredits.get(site)?.imageClaimed ? [picture.url] : [];
  });
  return creditsForRun([...components, ...sitePictures], progress, { budget });
}

/**
 * The sites whose stored mark says their lines are Wikidata's
 * (`metadata.unesco.componentsFrom`, #3078): what a run that did not read a
 * silent site's components keeps saying of the lines it keeps.
 */
export async function sitesWithWikidataComponents(): Promise<Set<string>> {
  const { rows } = await pool.query<{ external_id: string }>(
    `SELECT sm.external_id FROM ${sourcePlacesSql('e', 'sm')}
      WHERE sm.source_id = $1 AND e.metadata->'unesco'->>'componentsFrom' = 'wikidata'`,
    [UNESCO_SOURCE_ID],
  );
  return new Set(rows.map(row => row.external_id));
}

/**
 * Whose a site's lines are, as its mark says it: Wikidata's where the run read
 * a silent site's components, the List's where the List gives them, and as the
 * stored mark says where the run read nothing of a silent site: the lines it
 * holds are the ones a former read wrote, or none.
 */
export function componentsFromOf(silent: boolean, read: boolean, storedWikidata: boolean): ComponentsFrom {
  if (!silent) return 'list';
  return read || storedWikidata ? 'wikidata' : 'list';
}

/**
 * What the rows already hold, in the shape Wikidata's answer takes, for a run
 * Wikidata did not answer, with the credits of the pictures it offers.
 *
 * Read from the rows rather than remembered from the last run, and keyed the way
 * the index is keyed, so `transformRecord` needs no second path: a site's
 * stored picture and article are offered back as its facts, and the upsert
 * reports nothing changed. Both are the ones UNESCO's view last reported, never
 * the place's: on a place whose picture or article a curator or another
 * source's view gave it, the place's would be recorded as UNESCO's and close
 * the question (#1975, #2049). The picture accepted of the view rides along as
 * another picture of the item, as an answered run sends it, so
 * `withItsAcceptedValues` keeps it; and the view's picture carries the credit
 * the view recorded, so the run neither swaps the picture nor wipes its credit. A
 * picture stored in a form a run may not write is not offered back — the
 * writer would refuse it anyway, and the refusal is the right answer for it
 * (ADR-0043).
 *
 * A value offered back that still waits on a curator keeps what it was read
 * from (`readings`, #2695): the item and the day the held proposal names, so
 * the run's proposal of it again is no proposal without evidence.
 */
export async function indexOfWhatIsStored(): Promise<{
  facts: WorldHeritageIndex; credits: Map<string, ImageCredit>; readings: Map<string, Record<string, WikidataReading>>;
}> {
  // The evidence of the held proposal of a field, where it proposed the value
  // the view reports: a held clear too, whose entry holds a json null where the
  // view reports none, as `heldDecisions.ts` compares them.
  const heldEvidence = (field: string, value: string) => `(SELECT x.evidence
         FROM experience_sync_changes ch CROSS JOIN LATERAL ${changeFieldEntriesSql('ch')} x
        WHERE ch.experience_id = e.id AND ch.sync_log_id = sm.pending_change_sync_log_id
          AND x.field = '${field}' AND x.held
          AND COALESCE(x.new, 'null'::jsonb) = COALESCE(to_jsonb(${value}), 'null'::jsonb))`;
  const stored = await pool.query<StoredFactsRow>(
    `SELECT sm.external_id, sm.reported_image_url AS image_url, sm.reported_image_credit AS image_credit,
            sm.accepted_image_url, sm.reported_wikipedia_url AS article,
            ${heldEvidence('imageUrl', 'sm.reported_image_url')} AS image_evidence,
            ${heldEvidence('metadata.imageCredit', 'sm.reported_image_credit')} AS credit_evidence,
            ${heldEvidence('metadata.wikipediaUrl', 'sm.reported_wikipedia_url')} AS article_evidence
       FROM ${sourcePlacesSql('e', 'sm')} WHERE sm.source_id = $1`,
    [UNESCO_SOURCE_ID],
  );
  const credits = new Map<string, ImageCredit>();
  const readings = new Map<string, Record<string, WikidataReading>>();
  for (const row of stored.rows) {
    const read = (evidence: FieldEvidence | null | undefined): WikidataReading | null =>
      evidence?.door === 'wikidata' ? { of: evidence.of, statement: evidence.statement, readAt: evidence.readAt } : null;
    const picture = read(row.image_evidence);
    // A credit held on its own (the same file under a changed licence) keeps its own reading.
    const credit = read(row.credit_evidence) ?? picture;
    const article = read(row.article_evidence);
    if (!picture && !credit && !article) continue;
    readings.set(row.external_id, {
      ...(picture ? { imageUrl: picture } : {}),
      ...(credit ? { 'metadata.imageCredit': credit } : {}),
      ...(article ? { 'metadata.wikipediaUrl': article } : {}),
    });
  }
  const facts = indexWorldHeritageFacts(stored.rows.map((row) => {
    const picture = row.image_url && isCommonsPictureUrl(row.image_url) ? row.image_url : null;
    if (picture && row.image_credit) credits.set(picture, row.image_credit);
    const pictures = [picture, row.accepted_image_url].filter((url): url is string => typeof url === 'string' && isCommonsPictureUrl(url));
    return {
      whc: { value: row.external_id },
      ...(row.article ? { article: { value: row.article } } : {}),
      ...(picture ? { image: { value: picture }, images: { value: pictures.join(' ') } } : {}),
    };
  }));
  return { facts, credits, readings };
}

interface StoredFactsRow {
  external_id: string;
  image_url: string | null;
  image_credit: ImageCredit | null;
  accepted_image_url: string | null;
  article: string | null;
  image_evidence?: FieldEvidence | null;
  credit_evidence?: FieldEvidence | null;
  article_evidence?: FieldEvidence | null;
}

const NAME_LOCALE_FIELDS: Array<[keyof UnescoApiRecord, string]> = [
  ['name_en', 'en'],
  ['name_fr', 'fr'],
  ['name_es', 'es'],
  ['name_ru', 'ru'],
  ['name_ar', 'ar'],
  ['name_zh', 'zh'],
];

function buildMultilingualNames(record: UnescoApiRecord): Record<string, string> {
  const nameLocal: Record<string, string> = {};
  for (const [field, locale] of NAME_LOCALE_FIELDS) {
    const value = record[field];
    if (typeof value === 'string' && value) nameLocal[locale] = value;
  }
  return nameLocal;
}

/**
 * A yes from the portal, in whichever way it chose to say it.
 *
 * The danger flag arrives as the *string* `"True"` or `"False"` — measured on
 * 2026-08-21, from both the paged and the export endpoint. Compared against the
 * number `1`, the answer was no for every site ever imported: 0 of 1272 read
 * as in danger, against 58 in the source (#600).
 *
 * Written wide rather than for the one shape seen today: a portal that switches
 * to a real JSON boolean would otherwise turn every yes back into a no, and
 * nothing anywhere would say so.
 */
function isSet(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1;
  if (typeof value === 'string') return /^(true|1|y|yes)$/i.test(value.trim());
  return false;
}

function normalizeCategory(category: string | undefined | null): string | null {
  if (!category) return null;
  const cat = category.toLowerCase();
  if (cat.includes('cultural')) return 'cultural';
  if (cat.includes('natural')) return 'natural';
  if (cat.includes('mixed')) return 'mixed';
  return cat;
}

/**
 * Whether the site is on the List of World Heritage in Danger, from both fields
 * the export states it in.
 *
 * Both fields, so one of them emptied does not end the answer: the open stay
 * the run reads (`unescoHeritage.ts`) stands on either.
 *
 * Not merely "the dated field is filled in": that field's vocabulary is Y/N, and
 * a site the source has taken off the list must not be badged as on it. It is
 * emptied rather than negated today -- Belize Barrier Reef, delisted in 2018,
 * answers `danger: "False"` with `danger_list: null` -- so the distinction costs
 * nothing and is what an N would need.
 */
export function isInDanger(record: UnescoApiRecord): boolean {
  return isSet(record.danger) || parseDangerListing(record.danger_list)?.listed === true;
}

/**
 * The site's point: its own where it is one place, and where it is made of
 * several, the anchor the run derives from them (ADR-0095).
 *
 * A site of several components has no coordinate of its own. UNESCO asks a
 * nomination for "a point at the approximate centre" of the property beside
 * each component's, publishes none on the Danube Limes' page, and the
 * export's value jumps when the list is reordered: Carnuntum to Linz, 180 km,
 * a held move a curator could answer nothing about. Such a site is a dispersed
 * whole, which holds no point (ADR-0210): the anchor is only its World
 * Heritage record's view of where it is (`reported_location`), which places
 * it while none of its parts is read (ADR-0207 decision 2), so it is the most
 * central component whatever the export's value (`locationIsAnchor`). A new
 * site stands there until the same write parts it.
 *
 * The site's own point is `geo_point_2d`, the portal's point of `coordinates`,
 * which since 2026-10-20 is a shape holding every component's point (#1803):
 * for a site of one component, that component's point.
 *
 * UNESCO leaves the point null on serial nominations and carries the real
 * positions in `components_list` — 28 of the 29 records that failed the dry run
 * of 3 August were of this shape, including sites already in the catalogue
 * (Garamba, Berlin Modernism) whose main field the source has since emptied.
 *
 * Neither the centroid nor the first component will do. A centroid of scattered
 * parts (the Roças of São Tomé, the D-Day beaches) can land in open water; the
 * first component is wherever the source happened to list it, which for Getbol
 * sat 301 km from the site's former point — far enough to land in a different
 * region and take the experience's assignment with it. The component nearest
 * the centroid is both a real place at the site and a central one.
 */
export function resolveMainPoint(
  record: UnescoApiRecord,
  locations: ParsedLocation[],
): { lat: number; lon: number } | null {
  // Not truthiness: a site on the equator or the prime meridian has a coordinate
  // of 0, which is a position; 0°, 0° is none, and the components answer (#2766).
  const { lat, lon } = record.geo_point_2d ?? {};
  if (locations.length <= 1 && onTheGlobe(lat ?? NaN, lon ?? NaN)) {
    return { lat: lat as number, lon: lon as number };
  }
  if (locations.length === 0) return null;
  const medoid = medoidOf(locations);
  return { lat: medoid.lat, lon: medoid.lon };
}

/**
 * Whether the List gives the site neither a point nor a component (#3068):
 * the site whose components the run reads from Wikidata (#3078). A list in
 * no form the run reads is not silent: the site fails by name when processed.
 */
export function listGivesNoGround(record: UnescoApiRecord): boolean {
  try {
    const locations = parseComponentsList(record.components_list);
    return locations.length === 0 && resolveMainPoint(record, locations) === null;
  } catch {
    return false;
  }
}

/**
 * Where the run read a site's picture, its credit and its article: off the
 * Wikidata items that carry its World Heritage id (`factsForSite`), which its
 * record of the site does not hold, so a curator's card can name them (#2695).
 * The Maison Carrée's picture is read off Q677659's image (P18). Where the
 * answer states no picture or no article, the item read as the property is
 * where it is no longer stated.
 */
export function readingsOf(facts: SiteFacts): Record<string, WikidataReading> {
  const readings: Record<string, WikidataReading> = {};
  const pictureItem = facts.picture ? facts.picture.item : facts.item;
  if (pictureItem) {
    readings.imageUrl = { of: pictureItem, statement: 'P18' };
    readings['metadata.imageCredit'] = { of: pictureItem, statement: 'P18' };
  }
  const articleItem = facts.article ? facts.articleItem : facts.item;
  // An article held unread names no reading, so the place's stored one stands.
  if (articleItem && !facts.articleUnread) {
    readings['metadata.wikipediaUrl'] = {
      of: articleItem, statement: 'sitelink', ...(facts.articleReadAt ? { readAt: facts.articleReadAt } : {}),
    };
  }
  return readings;
}

/**
 * Transform UNESCO API record to our internal format.
 *
 * The record's own `main_image_url` is deliberately not read, and neither are
 * `main_image_author` and `main_image_copyright` beside it. Those name a
 * photograph on `whc.unesco.org`, and the World Heritage Centre's terms say its
 * photographs "may not be copied or retransmitted by any means without explicit
 * authorisation" — they are third parties' property, licensed to the Centre —
 * and that a site may "only link to, not replicate" its content. So the picture
 * comes from Wikimedia Commons through `unescoWikidata.ts`, whose licences are
 * written to be reused with the author named, and the link the terms invite is
 * `metadata.unescoUrl`, which every one of these rows carries (ADR-0043, #557).
 * It is UNESCO's page about the site, never the site's own: that is
 * `metadata.website`, which the Wikidata kinds bring (#1538).
 */
export function transformRecord(
  record: UnescoApiRecord,
  facts: SiteFacts = { article: null, picture: null },
  credits: Map<string, ImageCredit> = new Map(),
  readAt: string = recordsReadAt,
  componentsFrom: ComponentsFrom = 'list',
): ProcessedExperience {
  const locations = parseComponentsList(record.components_list);
  // A site sent with no point and no component is still a site on the List: its
  // record reports no coordinate, and the place is a whole of shape none until
  // its parts arrive (ADR-0218 decision 3, #3068).
  const point = resolveMainPoint(record, locations);

  const imageUrl = facts.picture?.url ?? null;

  // What the list says of the inscription is the run's reading of it
  // (`unescoHeritage.ts`), written to the site's World Heritage membership
  // through the gate (`heritageWrites.ts`, #2648), never into metadata.
  const metadata: Record<string, unknown> = {
    unescoUrl: `https://whc.unesco.org/en/list/${record.id_no}`,
    wikipediaUrl: facts.article,
    unesco: unescoProvenance(String(record.id_no), readAt, Boolean(record.short_description_en), componentsFrom),
    // Through `creditToWrite` like the other two collectors, and for the reason
    // this source makes sharpest: it carries more of the catalogue's photographs
    // than any other, and a curator replacing one of them with a picture of their
    // own would otherwise have the Commons photographer printed underneath it at
    // the next run — one person's name under another person's photograph.
    ...creditToWrite(
      imageUrl ? credits.get(imageUrl) : undefined,
      storedCredits.get(String(record.id_no)),
      imageUrl,
    ),
  };

  return {
    sourceId: UNESCO_SOURCE_ID,
    externalId: String(record.id_no),
    name: record.name_en || `Site ${record.id_no}`,
    nameLocal: buildMultilingualNames(record),
    subtitle: null, // UNESCO gives a paragraph, not a one-line subtitle
    description: record.short_description_en || null,
    // The portal's field is `category`, its own word and not this catalogue's:
    // on our side it is the type within the World Heritage kind — cultural,
    // natural or mixed (ADR-0045, #814). The name is the portal's to choose,
    // and `UNESCO_EXPORT_FIELDS` asks for it by that name (`unescoFields.ts`).
    type: normalizeCategory(record.category),
    tags: [],
    lat: point?.lat ?? null,
    lon: point?.lon ?? null,
    locationIsAnchor: locations.length > 1,
    imageUrl,
    stated: { imageUrl: facts.picture?.itemPictures ?? [] },
    readFrom: readingsOf(facts),
    metadata,
    locations,
  };
}

/**
 * Whose lines the run writes for a site: the List's, or, where the List is
 * silent, Wikidata's (#3078), which arrive unread whatever the gate;
 * `lines: null` where Wikidata did not answer, and the site's lines are left
 * as they are rather than withdrawn. A list's lines come with the site's
 * latest decision, which dates a line new in a list already held (#2662).
 */
export type SiteLines =
  | { from: 'list'; extension?: Extension | null }
  | { from: 'wikidata'; lines: readonly WikidataLine[] | null };

/** The lines the run writes for a site, or null where it writes none and the site keeps the lines it holds. */
export function linesToWrite(siteLines: SiteLines, locations: readonly ParsedLocation[]): readonly ComponentLine[] | null {
  return siteLines.from === 'list'
    ? locations.map(listLine)
    : siteLines.lines;
}

/** How the site's new lines arrive: Wikidata's unread whatever the gate, the List's with the site's latest decision. */
const arrivalOf = (siteLines: SiteLines): LineArrival =>
  (siteLines.from === 'wikidata' ? { heldWhateverTheGate: true } : { extension: siteLines.extension });

/**
 * Upsert a single experience into the database
 */
async function upsertExperience(
  exp: ProcessedExperience,
  context: SyncRunContext,
  wikidataItems: string[] | null,
  site: Pick<UpsertOptions, 'heritage' | 'arrivesHeld'>,
  siteLines: SiteLines = { from: 'list' },
): Promise<ProcessItemResult> {
  const { experienceId, changeSet, nameSnapshot, returnedFromMissing, groundMoved } = await upsertExperienceRecord({
    sourceId: exp.sourceId,
    externalId: exp.externalId,
    name: exp.name,
    nameLocal: exp.nameLocal,
    subtitle: exp.subtitle,
    description: exp.description,
    type: exp.type,
    tags: exp.tags,
    lon: exp.lon,
    lat: exp.lat,
    locationIsAnchor: exp.locationIsAnchor,
    imageUrl: exp.imageUrl,
    stated: exp.stated,
    metadata: exp.metadata,
    readFrom: exp.readFrom,
    wikidataItems,
  }, { dryRun: context.dryRun, syncLogId: context.syncLogId, lifetimes: context.lifetimes, readAt: context.readAt, ...site });

  // A trial run writes nothing downstream: the lines would belong to a row its
  // rollback took back.
  let contents: ContentsByKind | undefined;
  let partsCreated = 0;
  const offered = linesToWrite(siteLines, exp.locations);
  if (!context.dryRun) {
    // The site's list lines, as its records in World Heritage components
    // (ADR-0198, ADR-0200); a site the list gives none holds no line, and one
    // whose lines Wikidata did not give this run keeps the lines it holds.
    const written = offered
      ? await writeComponentLines(
        experienceId,
        offered,
        { syncLogId: context.syncLogId, sourceId: UNESCO_SOURCE_ID },
        arrivalOf(siteLines),
      )
      : { delta: { added: [], withdrawn: [], returned: [], changed: [] }, placesMoved: [], partsCreated: [] };
    if (groundMoved || written.placesMoved.length > 0 || written.delta.withdrawn.length > 0) {
      context.onLocationsChanged(experienceId);
    }
    for (const place of written.placesMoved) context.onLocationsChanged(place);
    // The serial sites are here — hundreds of sites hold more than one line, and a
    // component arriving or leaving is often the only thing a run changed about
    // one of them (ADR-0026).
    contents = { locations: written.delta };
    partsCreated = written.partsCreated.length;
  }

  return {
    outcome: changeSet.changeType,
    // 0 is a trial run's answer for a place that is not there yet and would
    // violate the FK; a real id is worth keeping even in a trial run.
    experienceId: experienceId || null,
    nameSnapshot,
    changeSet,
    returnedFromMissing,
    contents,
    ...(partsCreated > 0 ? { partsCreated } : {}),
  };
}

// =============================================================================
// Public API
// =============================================================================

/** One item of a run: a site the dataset lists, or a delisted site taken in from Wikidata (`delistedSites.ts`). */
type UnescoItem = { listed: UnescoApiRecord } | { delisted: DelistedSite | HeldDelistedSite };

const itemId = (item: UnescoItem): string => ('listed' in item ? String(item.listed.id_no) : item.delisted.site);
const itemName = (item: UnescoItem): string => ('listed' in item ? item.listed.name_en || `Site ${item.listed.id_no}` : item.delisted.name);

/** The type within the kind a delisted site's criteria give: cultural (i)-(vi), natural (vii)-(x), mixed for both. */
function typeOfCriteria(criteria: readonly string[] | null): string | null {
  if (!criteria) return null;
  const natural = criteria.filter((code) => ['(vii)', '(viii)', '(ix)', '(x)'].includes(code)).length;
  if (natural === 0) return 'cultural';
  return natural === criteria.length ? 'natural' : 'mixed';
}

/**
 * A delisted site as the run's record of it: its name, point and picture from
 * Wikidata, and UNESCO's page about it, which the World Heritage Centre keeps
 * for a site it struck off. No description: the dataset holds none for it.
 */
export function delistedExperience(
  site: DelistedSite, facts: SiteFacts, credits: Map<string, ImageCredit> = new Map(),
): ProcessedExperience {
  const imageUrl = facts.picture?.url ?? null;
  return {
    sourceId: UNESCO_SOURCE_ID, externalId: site.site, name: site.name, nameLocal: {}, subtitle: null, description: null,
    type: typeOfCriteria(site.reading.criteria), tags: [], lat: site.lat, lon: site.lon,
    imageUrl, stated: { imageUrl: facts.picture?.itemPictures ?? [] },
    readFrom: readingsOf(facts),
    metadata: {
      unescoUrl: `https://whc.unesco.org/en/list/${site.site}`,
      wikipediaUrl: facts.article,
      ...creditToWrite(imageUrl ? credits.get(imageUrl) : undefined, storedCredits.get(site.site), imageUrl),
    },
    locations: [],
  };
}

/**
 * Main sync function - fetches UNESCO data and upserts to database
 * @param triggeredBy - User ID who triggered the sync
 */
export function syncUnescoSites(
  triggeredBy: number | null,
  options: SyncRunOptions = {},
): Promise<void> {
  // Shared state between fetchItems and processItem via closure
  let facts: WorldHeritageIndex;
  let credits: Map<string, ImageCredit>;
  // What a value offered back from the rows was read from, on a run Wikidata did not answer.
  let readings = new Map<string, Record<string, WikidataReading>>();
  /** The record with what its stored values were read from, beneath what this run read itself. */
  const withStoredReadings = (processed: ProcessedExperience): ProcessedExperience => {
    const stored = readings.get(processed.externalId);
    return stored ? { ...processed, readFrom: { ...stored, ...processed.readFrom } } : processed;
  };
  // Components are resolved to their items only from an index Wikidata
  // answered: one read back from the rows knows none (#1269).
  let factsAnswered = false;
  // What Wikidata states of the lists, from the local subset; null where it holds none.
  let statements: HeritageStatements | null = null;
  // What Wikidata states of the components' areas (#2811), from the same subset; null where it holds none.
  let componentAreas: StatedComponentAreas | null = null;
  const components = newComponentReport();
  // The sites the List gives neither a point nor a component, and the lines
  // Wikidata gives them (#3078); null where it was not asked or did not answer.
  let silentSites = new Set<string>();
  let wikidataLines: Map<string, WikidataLine[]> | null = null;
  // The sites whose stored lines are Wikidata's, said again where this run read none.
  let storedWikidataSites = new Set<string>();
  // The years UNESCO decided on each site whose parts the List names, for dating the parts once all are written (#3562).
  let decisions = new Map<string, DecisionYears>();
  /** Ask Wikidata for the components of the sites the List is silent on, by their items. */
  const readSilentSites = async (records: UnescoApiRecord[], progress: SyncProgress, budget: WaitBudget): Promise<void> => {
    const sites = records.filter(record => silentSites.has(String(record.id_no).trim()))
      .map(record => ({ site: String(record.id_no).trim(), items: siteItems(facts, String(record.id_no), record.name_en) }));
    if (sites.length === 0) return;
    progress.statusMessage = `Asking Wikidata for the components of ${sites.length} sites the List gives none...`;
    const live = wikidataDoor(progress, budget, '[UNESCO Sync]');
    const door: SparqlFn = await wikidataReaderOf(UNESCO_SOURCE_ID) === 'subset' ? subsetOnlyDoor() : (query) => live(query);
    wikidataLines = await readSiteComponentLines(door, sites, '[UNESCO Sync]', () => progress.cancel);
  };

  /** What the run takes in beside the dataset: the delisted sites Wikidata names, where the subset is built. */
  const withDelisted = async (records: UnescoApiRecord[]): Promise<UnescoItem[]> => {
    statements = await readHeritageStatements().catch((error: unknown) => {
      console.warn('[UNESCO Sync] Could not read the lists\' history from the Wikidata subset; the records keep what they hold:', (error as Error).message);
      return null;
    });
    componentAreas = await readComponentAreas().catch((error: unknown) => {
      console.warn('[UNESCO Sync] Could not read the components\' areas from the Wikidata subset; the records keep what they hold:', (error as Error).message);
      return null;
    });
    const delisted = statements ? await delistedSites(statements, new Set(records.map((record) => String(record.id_no).trim()))) : [];
    return [...records.map((listed) => ({ listed })), ...delisted.map((site) => ({ delisted: site }))];
  };

  /** The site's components, resolved to their items and what those say of them, and the run's result with what that changed. */
  const recordComponents = async (
    record: UnescoApiRecord, processed: ProcessedExperience, read: readonly WikidataLine[] | null,
    result: ProcessItemResult & { experienceId: number }, context: SyncRunContext,
  ): Promise<ProcessItemResult> => {
    const run = { syncLogId: context.syncLogId, sourceId: UNESCO_SOURCE_ID };
    const { changed, released } = read
      ? await recordWikidataComponents(facts, record, read, result.experienceId, components, run, credits)
      : await resolveSiteComponents(facts, record, processed, result.experienceId, components, run, credits);
    // A released part no longer stands on the outline its item brought (`releaseNumberItems`): its ground is read again.
    for (const part of released) context.onLocationsChanged(part);
    // A component's new picture or description is a change to a part the
    // run already holds, reported with the lines it wrote (ADR-0026).
    const locations = result.contents?.locations;
    if (changed.length === 0 || !locations) return result;
    return { ...result, contents: { ...result.contents, locations: { ...locations, changed: [...locations.changed, ...changed] } } };
  };

  const processListed = async (record: UnescoApiRecord, context: SyncRunContext): Promise<ProcessItemResult> => {
    const site = String(record.id_no).trim();
    const silent = silentSites.has(site);
    const read = silent ? wikidataLines?.get(site) ?? null : null;
    const listed = withStoredReadings(transformRecord(
      record, factsForSite(facts, String(record.id_no), record.name_en), credits, recordsReadAt,
      componentsFromOf(silent, read !== null, storedWikidataSites.has(site)),
    ));
    const locations = await fromGreenwich(listed.locations);
    const point = resolveMainPoint(record, locations);
    const processed = { ...listed, locations, lat: point?.lat ?? null, lon: point?.lon ?? null };
    // The site's Wikidata items (#1248), only from an index Wikidata answered.
    const items = factsAnswered ? siteItems(facts, String(record.id_no), record.name_en) : null;
    const history = statements ? historyOfSite(statements, site) : null;
    const reading = heritageReadingOf(record, isInDanger(record), history?.stays ?? null, history?.criteria ?? null);
    const years = decisionYears(record);
    if (years && !silent) decisions.set(site, years);
    const result = await upsertExperience(
      processed, context, items, { heritage: reading },
      silent ? { from: 'wikidata', lines: read } : { from: 'list', extension: latestExtension(years, Number(recordsReadAt.slice(0, 4))) },
    );
    if (!context.dryRun && componentAreas && result.experienceId) {
      const refs = silent ? (read ?? []).map((line) => line.ref) : processed.locations.flatMap((line) => line.externalRef ?? []);
      await recordComponentAreas(componentAreas, result.experienceId, refs, components);
    }
    if (!context.dryRun && factsAnswered && result.experienceId) {
      return recordComponents(record, processed, read, { ...result, experienceId: result.experienceId }, context);
    }
    return result;
  };

  /** When each part of an extended site joined, worked out once every site is written; a Cancel stops this alone. */
  const dateParts = async (progress: SyncProgress): Promise<void> => {
    if (progress.dryRun) return;
    const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
    progress.datingParts = true;
    try {
      progress.partYears = await datePartsOfExtendedSites(decisions, {
        userAgent: WIKIDATA_USER_AGENT, budget,
        isCancelled: () => progress.cancel,
        pause: () => delay(SPARQL_DELAY_MS),
        onWait: (wait) => { progress.statusMessage = waitMessage('Wikipedia', wait, budget); },
        onStep: (message) => { progress.statusMessage = message; },
      });
    } finally {
      progress.datingParts = false;
    }
  };

  return orchestrateSync<UnescoItem>({
    sourceId: UNESCO_SOURCE_ID,
    logPrefix: '[UNESCO Sync]',
    // UNESCO publishes its whole list, so a site absent from a clean run really
    // is absent from the list.
    sourceCompleteness: 'authoritative',
    // On a new database one run asks Commons who took some 3,500 pictures, fifty names a request at
    // most and fewer where they are long, about 75 requests; Wikipedia for the articles of the
    // extended sites, about 45, twenty a request in each of their editions; and Wikidata for a few
    // parts' items. The rest is room for the requests asked again and for the List to grow. Every
    // answer is kept, so a run after it asks a handful.
    liveRequestsPerRun: 160,
    fetchItems: async (progress) => {
      recordsReadAt = todayUtc();
      decisions = new Map();
      wikidataLines = null;
      storedWikidataSites = await sitesWithWikidataComponents();
      const fixture = await readFixtureRecords<UnescoApiRecord>('unesco.json');
      if (fixture !== null) {
        console.log(`[UNESCO Sync] Using fixture source: ${fixture.length} records`);
        // Wikidata is not consulted for a fixture either, and the answer is the
        // same as for a day it did not answer: keep what the rows hold. An
        // empty index would offer every record no picture and no article, and
        // a fixture run against a dev database — the documented way to exercise
        // delisting against real rows — would propose stripping all of them.
        ({ facts, credits, readings } = await indexOfWhatIsStored());
        // Read for the fixture too: the delisting tests run against real rows,
        // and a stale map from a previous run would decide who owns their
        // pictures.
        storedCredits = await readStoredCredits(UNESCO_SOURCE_ID);
        // A fixture saved from the feed carries its markup: read as the feed is (#1610).
        const records = fixture.map(recordAsText);
        // Wikidata is not asked, so a silent site keeps the lines it holds.
        silentSites = new Set(records.filter(listGivesNoGround).map(record => String(record.id_no).trim()));
        const items = await withDelisted(records);
        return { items, fetchedCount: items.length };
      }

      // One patience for the run, spent by whichever of its two sources needs
      // it: a portal having a bad day and a query service having a bad day are
      // the same fifteen minutes as far as the person watching is concerned.
      const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
      storedCredits = await readStoredCredits(UNESCO_SOURCE_ID);
      const records = await readUnescoRecords(progress, budget);
      silentSites = new Set(records.filter(listGivesNoGround).map(record => String(record.id_no).trim()));

      // The article and the picture, from the one join that answers both. A
      // site Wikidata states nothing for is a site with neither, not a failed
      // import — but Wikidata *not answering* is a different thing from that,
      // and the run then keeps what every row already holds rather than
      // proposing to take a thousand pictures and links away because a query
      // service had a bad afternoon.
      // The delisted sites first, so their pictures go into the one request to Commons.
      progress.statusMessage = 'Reading the lists\' history from the Wikidata subset...';
      const items = await withDelisted(records);

      progress.statusMessage = 'Asking Wikidata about the properties...';
      const answered = await fetchWorldHeritageFacts(progress, budget);
      factsAnswered = answered !== null;
      if (answered) {
        // A site or a part whose item has no English article and no stand-in
        // takes one in another language, chosen as every place's is (#1964).
        progress.statusMessage = 'Choosing the articles of the sites and parts with no English one...';
        facts = await withOtherArticles(answered, items.map((item) => ({
          site: itemId(item).trim(), name: 'listed' in item ? item.listed.name_en : item.delisted.name,
        })));
        facts = await withWebsites(facts);
        credits = await creditsOfPictures(records, facts, progress, budget, items);
        readings = new Map();
        // The site's items come from the index, so only an answered one asks about its components.
        await readSilentSites(records, progress, budget);
      } else {
        console.warn('[UNESCO Sync] Keeping the stored pictures and articles for this run');
        ({ facts, credits, readings } = await indexOfWhatIsStored());
      }
      return { items, fetchedCount: items.length };
    },
    processItem: async (item, _progress, context) => {
      if ('listed' in item) return processListed(item.listed, context);
      const { delisted } = item;
      if (delisted.held) {
        const { experienceId, name, changeSet } = await writeHeldHistory(delisted.held, delisted.reading, { dryRun: context.dryRun });
        return { outcome: changeSet.changeType, experienceId, nameSnapshot: name, changeSet, returnedFromMissing: false };
      }
      const processed = withStoredReadings(delistedExperience(delisted, factsForSite(facts, delisted.site, delisted.name), credits));
      const result = await upsertExperience(processed, context, [delisted.item], { heritage: delisted.reading, arrivesHeld: true });
      // A delisted site seen again is the run taking it in, never a site the List names again.
      return { ...result, returnedFromMissing: false };
    },
    afterItems: async (_progress, context) => {
      // Written where anything was counted, the failures included: a run whose
      // every site failed to record is the one the failure count is for.
      if (!context.dryRun && context.syncLogId !== null && (components.total > 0 || components.failedSites > 0)) {
        await recordComponentItemsReport(context.syncLogId, finishComponentReport(components));
      }
    },
    lastStep: dateParts,
    // A site's lifetime from its one Wikidata item, the item its picture comes
    // from; a site of several items, or none, has no one lifetime, and its
    // view is emptied. Nothing is read where Wikidata did not answer, and World
    // Heritage reads no end of the place (#1719).
    lifetimeItem: (item) => {
      if (!factsAnswered) return undefined;
      // A held former site's place keeps the dates it has: only its history is written.
      if ('delisted' in item) return item.delisted.held ? undefined : item.delisted.item;
      const items = siteItems(facts, String(item.listed.id_no), item.listed.name_en);
      return items.length === 1 ? items[0] : null;
    },
    getItemName: itemName,
    getItemId: itemId,
  }, triggeredBy, options);
}

/**
 * Get current sync status
 */
export function getUnescoSyncStatus() {
  return getSyncStatus(UNESCO_SOURCE_ID);
}

/**
 * Cancel running sync
 */
export function cancelUnescoSync() {
  return cancelSync(UNESCO_SOURCE_ID);
}
