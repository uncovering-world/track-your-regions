/**
 * What the API accepts: the query and body schemas its routes validate with.
 * What it answers is declared in `api/responses/`, once (ADR-0066).
 */

import { z } from 'zod/v4';
import { IDENTIFIER_SCHEMES, IDENTIFIER_WORDS, SOURCE_ID_SHAPES, isIdentifier } from '@tyr/shared/identifiers';
import { MAPS_APPS, MAX_READING_LANGUAGES, READING_LANGUAGE } from '@tyr/shared/preferences';
import { booleanStringSchema } from './booleanString.js';
import { bodyRowIdSchema, PG_INTEGER_MAX, rowIdSchema } from './rowId.js';
import { VIEW_FIELDS } from '../db/sourceViews.js';
import { parseBbox } from '../db/bboxEnvelopes.js';
import { CHECK_VALUES, COLUMN_WIDTHS } from '../db/schema.generated.js';
import { CONTENT_KINDS } from '../services/sync/types.js';
import { foldLabel, tidyLabel } from '@tyr/shared/labels';
import { SPENDING_LIMIT_MAX_USD } from '@tyr/shared/spendingLimits';
import { CV_PIPELINE_SETTING, JEV_COMPONENT_RUNS_SETTING, MODEL_SETTING_KEYS } from '@tyr/shared/aiSettings';
import { CURATION_LOG_ACTIONS, GONE_REASON_CODES, REFUSAL_REASON_CODES } from '@tyr/shared/curationLog';
import { admissionWhyBodySchema } from './admissionWhyBody.js';
import { safeImageUrlSchema, safeUrlSchema } from './urlSchemas.js';
import { instantSchema } from './instants.js';
import { NULL_ISLAND_REFUSAL, offNullIsland } from './nullIsland.js';
import { ARTICLE_PATTERN, BBOX_PATTERN, commonsFileUrlSchema, LANGUAGES_PATTERN, TWO_SEARCHED } from './queryPatterns.js';
import { isStorableHttpUrl, STORABLE_HTTP_URL_MESSAGE } from './urlSafety.js';
import { commemoratesListSchema, depictsListSchema, inscriptionSchema } from './commemoratesSchemas.js';
import { makersListSchema } from './makersSchemas.js';
import { POINTS_DETAILS } from '../controllers/experience/worldPointsVocabulary.js';
import { QUEUE_KINDS } from '../controllers/experience/reviewQueueVocabulary.js';
import { DUMP_KEYS } from '../services/dumps/catalog.js';

// The world-view import's request schemas live in their own module (#933) and
// are part of this barrel, so a route imports them from here as before.
export * from './worldViewImportSchemas.js';
// The names the review queue map's short list asks for (#2501), beside the map's own query below.
export * from './reviewQueueMapNamesSchema.js';
// Why a curator acted, and the region acts (#863).
export * from './curatorActSchemas.js';
// A curator's word on a place's closures and seasons (#2649).
export * from './closureSchemas.js';
// A curator's word on where a place stood before (#2893).
export * from './pastPositionSchemas.js';
export * from './datedFactSchemas.js';
// What the reads of a region's list, and of its tail, accept.
export * from './regionListSchemas.js';
// A learned rule's words, wherever a request sends them (#2926).
export * from './learnedRuleSchemas.js';
import {
  additionReasonSchema, answeredMembershipSchema, openRegionSchema, reasonsOf, sourceAnswerReasonSchema, workMadeDaySchema,
} from './curatorActSchemas.js';

// =============================================================================
// API query params
// =============================================================================

export const worldViewIdSchema = rowIdSchema.default(1);
export const divisionIdSchema = rowIdSchema;
export const regionIdSchema = rowIdSchema;
// How much of a division's boundary to send: the stored simplifications for a
// preview, the full shape by default, since the cutting tools store what they
// cut from it (#1010).
export const detailLevelSchema = z.enum(['low', 'medium', 'high']).default('high');
export const limitSchema = z.coerce.number().int().min(1).max(1000).default(100);
export const offsetSchema = z.coerce.number().int().min(0).default(0);

// =============================================================================
// Request validation schemas
// =============================================================================

export const getSubdivisionsQuerySchema = z.object({
  worldViewId: worldViewIdSchema,
  getAll: booleanStringSchema,
  limit: limitSchema,
  offset: offsetSchema,
});

/**
 * Search text: no NUL byte, which Postgres cannot hold in text and refuses
 * (22021). Declared on the schema, so a request carrying one is refused as
 * the schema's own 400 and the OpenAPI document does not promise it is
 * accepted — the API contract lane holds the route to that promise.
 */
// eslint-disable-next-line sonarjs/no-control-regex -- the NUL byte is the point: a pattern is what the OpenAPI document carries, a refine is not
const NO_NUL = /^[^\u0000]*$/;
export const searchText = (min: number, max: number) => z.string().min(min).max(max).regex(NO_NUL, 'A NUL byte cannot be searched for');

export const getGeometryQuerySchema = z.object({
  detail: detailLevelSchema,
});

export const searchQuerySchema = z.object({
  query: searchText(0, 255).optional().transform(v => v ?? ''),
  worldViewId: worldViewIdSchema,
  limit: limitSchema,
});

// =============================================================================
// Reusable field schemas
// =============================================================================

/**
 * A name as the catalogue stores one: as a person would type it (#835).
 *
 * Tidied before it is judged — the edges trimmed, a run of whitespace inside
 * collapsed to one space (`tidyLabel`, the rule every importer's writer applies)
 * — so a title of nothing but spaces is refused as empty rather than stored,
 * and what the route's schema parses is what the row will hold. The
 * width is measured on the tidied form, which is never longer. Case, dashes and
 * accents are the curator's own and pass untouched.
 */
const storedName = (max: number) =>
  z.string().transform(tidyLabel).pipe(z.string().min(1).max(max));

/** A place's address as a curator types it: one line, kept as written (ADR-0312). `''` is none. */
const typedAddress = z.string().trim().max(500)
  .refine(line => !/\p{Cc}/u.test(line), 'An address is one line of text');

// =============================================================================
// Reusable param schemas (for path params)
// =============================================================================

export const idParamSchema = z.object({
  id: rowIdSchema,
});

/** `/api/divisions/:divisionId…` — a GADM division's id. */
export const divisionIdParamSchema = z.object({
  divisionId: divisionIdSchema,
});

export const regionIdParamSchema = z.object({
  regionId: rowIdSchema,
});

export const worldViewIdParamSchema = z.object({
  worldViewId: rowIdSchema,
});

/** `/regions/:regionId/members/:divisionId/…` — a region, and a GADM division among its members. */
export const regionDivisionParamSchema = z.object({
  regionId: rowIdSchema,
  divisionId: rowIdSchema,
});

/** `/regions/:parentRegionId/flatten/:subregionId` — a region, and the child folded into it. */
export const flattenParamSchema = z.object({
  parentRegionId: rowIdSchema,
  subregionId: rowIdSchema,
});

export const experienceIdParamSchema = z.object({
  experienceId: rowIdSchema,
});

/** `/:id/kinds/:kindId/separate` — a place, and one of its kinds, which names its membership there. */
export const kindOfPlaceParamSchema = z.object({
  id: rowIdSchema,
  kindId: rowIdSchema,
});

export const treasureIdParamSchema = z.object({
  treasureId: rowIdSchema,
});

export const syncLogIdParamSchema = z.object({
  syncLogId: rowIdSchema,
});

/**
 * A curator's correction to one point: what it is called, where it is, and on
 * a serial site's part which picture it is shown by and what it says about
 * itself (#1270); a point of any other place is refused the last two, which
 * its place holds (#2117).
 *
 * The coordinate arrives as a pair or not at all. Half a move is not a place —
 * a latitude written against the old longitude names somewhere nobody chose,
 * and on a single-point object that is where the object itself would go.
 * `imageUrl` is `safeImageUrlSchema`, as on a work: a Commons file or an
 * `/images/` path we host, and `''` clears it, after which the point shows its
 * object's picture. The credit is fetched for the file, never sent. `''` clears
 * the description too.
 */
export const correctPlaceBodySchema = z.object({
  name: storedName(COLUMN_WIDTHS.experiences.name).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  imageUrl: safeImageUrlSchema,
  description: z.string().trim().max(2000).optional(),
}).refine(
  body => (body.latitude === undefined) === (body.longitude === undefined),
  { message: 'Pass latitude and longitude together, or neither' },
).refine(offNullIsland, NULL_ISLAND_REFUSAL).refine(
  body => body.name !== undefined || body.latitude !== undefined
    || body.imageUrl !== undefined || body.description !== undefined,
  { message: 'Nothing to change: pass a name, a coordinate, a picture, a description, or any of them' },
);

/** `/api/experiences/:id/merge-proposals/:proposalId…` — one near pair of a place (#1991). */
export const mergeProposalParamsSchema = z.object({
  id: rowIdSchema,
  proposalId: rowIdSchema,
});

/** A place and a place it lies within (#2125): the Alexander Column and Palace Square. */
export const liesWithinParamsSchema = z.object({
  id: rowIdSchema,
  outerId: rowIdSchema,
});

/** One work of one experience: the museum a curator is acting from, and the work in it. */
export const workEditParamsSchema = z.object({
  id: rowIdSchema,
  treasureId: rowIdSchema,
});

/** `/api/experiences/:id/find-links/:treasureId` — a site and one find it may be the origin of (#2242). */
export const findSiteLinkParamsSchema = z.object({
  id: rowIdSchema,
  treasureId: rowIdSchema,
});

/** A curator's search for a find to link to a site by hand (#2242): part of its name. */
export const findSiteCandidatesQuerySchema = z.object({
  q: searchText(2, 100).regex(TWO_SEARCHED).transform(v => v.trim()).pipe(z.string().min(2)),
});

/** A curator's answer on a find's link to a site: it comes from there, or it does not. */
export const findSiteLinkAnswerBodySchema = z.object({
  answer: z.enum(['confirmed', 'refused']),
});

/** A component's record (a part's in its site, or a site's of its own line), under the site a card answered it on. */
export const componentRecordParamsSchema = z.object({
  id: rowIdSchema,
  recordId: rowIdSchema,
});

/**
 * A curator's correction to one work: what it is called, who made it, when,
 * and which photograph it is shown by.
 *
 * `artists` is a list because a work often has more than one maker (#720), and
 * an **empty** list is a value a curator can mean — "the source names someone
 * and nobody knows who made this" — which is why it is not folded into absence.
 * Twenty is a bound rather than a judgement: the most any stored work names is
 * the Moon Museum's six, and the Fountain of Cybele's seven among monuments.
 * `attributedArtists` names those of them held by attribution alone (ADR-0320),
 * and comes only with `artists`: absent, every maker sent is certain.
 *
 * `made` accepts null for the same reason: a date withdrawn is an answer. It is a
 * year, or its month, or its day, as precisely as the curator knows it, and never
 * a span or circa (#2651), with the last date beside it where the work is dated to a
 * range (#3354). Its floor is the oldest tools (`EARLIEST_MADE_YEAR`): a
 * curator cannot be refused the Clacton Spear's 400,000 BC the catalogue shows.
 *
 * `imageUrl` is `safeImageUrlSchema`, the same field `editExperienceBodySchema`
 * takes: a Commons file or an `/images/` path we host, normalised to the
 * spelling the drawing side reads. `''` clears the picture. The credit is not
 * in the body and never could be — it belongs to the file and is fetched from
 * Commons for it (`workEditController`).
 */
export const editWorkBodySchema = z.object({
  name: storedName(COLUMN_WIDTHS.treasures.name).optional(),
  artists: z.array(storedName(COLUMN_WIDTHS.treasures.artists)).max(20).optional(),
  attributedArtists: z.array(storedName(COLUMN_WIDTHS.treasures.artists)).max(20).optional(),
  made: workMadeDaySchema.nullable().optional(),
  imageUrl: safeImageUrlSchema,
}).refine(
  body => body.name !== undefined || body.artists !== undefined
    || body.made !== undefined || body.imageUrl !== undefined,
  { message: 'Nothing to change: pass a name, the makers, when it was made, a picture, or any of them' },
).refine(
  // The importer dedupes by entity and by folded label, so a stored list never
  // names the same person twice; without this an edit could store what no run
  // can produce, and `creators()` would render it — "Edward Savage and Edward
  // Savage". Folded, so the check is the same question the importer asks.
  body => body.artists === undefined || !hasRepeatedLabel(body.artists),
  { message: 'The same maker is named twice' },
).refine(
  // Spelled as the list spells it, which is what the table compares.
  body => (body.attributedArtists ?? []).every(name => body.artists?.includes(name)),
  { message: 'A maker marked as attributed is not in the list of makers' },
);

/** Whether two entries of a list name the same person, ignoring their typesetting. */
function hasRepeatedLabel(values: readonly string[]): boolean {
  const seen = new Set(values.map(foldLabel));
  return seen.size !== values.length;
}

export const markTreasureViewedBodySchema = z.object({
  experienceId: bodyRowIdSchema.optional(),
});

// =============================================================================
// Experience schemas
// =============================================================================

export const experienceSearchQuerySchema = z.object({
  q: searchText(2, 255),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

/**
 * The map's world layer (#910): which kind, which box, how much of each point.
 *
 * `bbox` is a string here and parsed in one place (`db/bboxEnvelopes.ts`),
 * because the interesting half of a box is the antimeridian rule rather than
 * its syntax, and that rule already has an owner.
 *
 * `detail` is named rather than inferred: the handler receives
 * what Zod parsed, which strips whatever it does not name, so a
 * parameter missing here is a parameter the handler never sees — which is the
 * mistake a parameter of `experiencesByRegionQuerySchema` once made, and
 * the same mistake would silently pin this endpoint to its overview tier.
 */
export const worldPointsQuerySchema = z.object({
  kindId: rowIdSchema.optional(),
  // west,south,east,north. Refused rather than dropped when it is not that:
  // the map's read is a viewport, and a box nobody can parse must not quietly
  // widen it to the whole catalogue — the argument the tile source made for a
  // malformed kind id, applied to the parameter that decides how much of the
  // world is answered.
  bbox: z.string().max(100)
    .refine(value => parseBbox(value) !== null,
      { message: 'bbox must be four numbers: west,south,east,north' })
    .meta({ pattern: BBOX_PATTERN.source }).optional(),
  detail: z.enum(POINTS_DETAILS).default('overview'),
});

export const experienceRegionCountsQuerySchema = z.object({
  worldViewId: rowIdSchema,
  parentRegionId: rowIdSchema.optional(),
});

export const experienceLocationsQuerySchema = z.object({
  regionId: rowIdSchema.optional(),
});

/** Which of the object's places the hover card is on, so a part's own picture is the one shown (#927). */
export const experiencePictureQuerySchema = z.object({
  placeId: rowIdSchema.optional(),
});

export const regionLocationsQuerySchema = z.object({
  // Follows the list: markers for the rows it is showing and its sections'.
  includeChildren: booleanStringSchema.default('true'),
});

// Curation schemas: the region acts and the reasons are `curatorActSchemas.ts`'s.

/** `GET /api/experiences/commemorates/search`: the name a curator typed, for the items Wikidata finds by it (#2144). */
export const commemorationSearchQuerySchema = z.object({
  q: searchText(2, 200),
});

export const editExperienceBodySchema = z.object({
  name: storedName(COLUMN_WIDTHS.experiences.name).optional(),
  description: z.string().max(10000).optional(),
  subtitle: z.string().max(10000).optional(),
  type: z.string().max(COLUMN_WIDTHS.source_records.type).optional(),
  imageUrl: safeImageUrlSchema,
  tags: z.array(z.string().max(100)).max(50).optional(),
  websiteUrl: safeUrlSchema,
  wikipediaUrl: safeUrlSchema,
  // Claimed as the links are, `''` too. Null lets the claim go, and the place shows what its records give (ADR-0312).
  address: typedAddress.nullable().optional()
    .describe("The place's address, one line with no town. Empty takes it away, and null hands it back to the sources."),
  // Whether the description is the curator's edit of UNESCO's text, which keeps
  // its credit as an adaptation, or the curator's own, which carries none
  // (ADR-0149). Sent with a description of a place the UNESCO source holds.
  descriptionAdapted: z.boolean().optional(),
  // Whom or what the place commemorates, the curator's list whole (#2144):
  // stored as theirs and claimed, so the next run keeps it, the empty list too.
  commemorates: commemoratesListSchema.optional(),
  // The figures a work depicts, the curator's list whole, kept the same way (#2421).
  depicts: depictsListSchema.optional(),
  // What a famous person's marker says (ADR-0277), typed whole where the map cut it. Claimed, and `''` takes it off.
  inscription: inscriptionSchema.optional(),
  // Who made the place and in what role, the curator's list whole (#2651), kept the same way.
  makers: makersListSchema.optional(),
  // What the place is on the ground, the curator's word over the kinds' rule (ADR-0218 decision 3):
  // pinned, so no run moves it back.
  shape: z.enum(CHECK_VALUES.experiences.shape).optional(),
}).refine(
  body => !body.commemorates || !body.depicts
    || !body.commemorates.some(subject => body.depicts?.some(shown => shown.item === subject.item)),
  { message: 'A subject is listed under both Commemorates and Depicts. List it under one of them.', path: ['depicts'] },
);

export const createManualExperienceBodySchema = z.object({
  name: storedName(COLUMN_WIDTHS.experiences.name),
  description: z.string().max(10000).optional(),
  type: z.string().max(COLUMN_WIDTHS.source_records.type).optional()
    .describe('The type within the kind the place is created under, never the kind itself, which is `kindId`.'),
  longitude: z.number().min(-180).max(180),
  latitude: z.number().min(-90).max(90),
  imageUrl: safeImageUrlSchema,
  tags: z.array(z.string().max(100)).max(50).optional(),
  regionId: bodyRowIdSchema,
  /** The kind the curator files the place under; its source is the kind's own (#819). */
  kindId: bodyRowIdSchema,
  websiteUrl: safeUrlSchema,
  wikipediaUrl: safeUrlSchema,
  address: typedAddress.optional().describe("The place's address, one line with no town."),
  reasonCode: additionReasonSchema,
  note: z.string().max(1000).optional().describe('The curator\'s words beside the reason, kept in the log entry.'),
}).refine(offNullIsland, NULL_ISLAND_REFUSAL);

export const idAndRegionIdParamSchema = z.object({
  id: rowIdSchema,
  regionId: rowIdSchema,
});

// =============================================================================
// User visited schemas
// =============================================================================

export const markVisitedBodySchema = z.object({
  notes: z.string().max(2000).optional(),
  rating: z.number().int().min(1).max(5).optional(),
});

export const visitedIdsQuerySchema = z.object({
  kindId: rowIdSchema.optional(),
});

export const viewedTreasureIdsQuerySchema = z.object({
  experienceId: rowIdSchema.optional(),
});

export const markAllPlacesQuerySchema = z.object({
  regionId: rowIdSchema.optional(),
});

/** A traveller's answer to a tick a region edit moved: the regions they were in, none to leave it where it is. */
export const movedRegionVisitAnswerBodySchema = z.object({
  regionIds: z.array(bodyRowIdSchema).max(500).describe('The offered regions chosen; empty leaves the tick where it is.'),
});

/** A traveller's answer to which side of a place in two regions they were on: one of the regions it lies on. */
export const placeSideBodySchema = z.object({ regionId: bodyRowIdSchema.describe('One of the regions the place lies on.') });

export const visitedRegionBodySchema = z.object({
  notes: z.string().max(2000).optional(),
});

/** What a visitor sets on their own preferences: only the listed maps apps, or null to be asked each time (#1604). */
export const myPreferencesBodySchema = z.strictObject({
  mapsApp: z.enum(MAPS_APPS).nullable().optional(),
  // First choice first, each once (#2209); null reads the browser's languages again.
  readingLanguages: z.array(z.string().regex(READING_LANGUAGE)).max(MAX_READING_LANGUAGES)
    .refine(codes => new Set(codes).size === codes.length, 'Each language once')
    // The list is the languages read ahead of English, which every link falls back to.
    .refine(codes => !codes.includes('en'), 'English is always read last, and is not listed')
    .nullable().optional(),
}).refine(body => body.mapsApp !== undefined || body.readingLanguages !== undefined, 'Name a preference to change');

/** The articles a reader's languages pick editions for (#2209, #2717), and those languages in order. */
export const wikipediaEditionsQuerySchema = z.object({
  articles: z.preprocess(
    value => (Array.isArray(value) ? value : [value]),
    z.array(z.string().max(1000).meta({ pattern: ARTICLE_PATTERN.source })).min(1).max(100),
  ),
  languages: z.string().max(200).meta({ pattern: LANGUAGES_PATTERN.source }).transform(value => value.split(',').filter(Boolean))
    .pipe(z.array(z.string().regex(READING_LANGUAGE)).min(1).max(MAX_READING_LANGUAGES)),
});

// =============================================================================
// Admin schemas
// =============================================================================

export const sourceIdParamSchema = z.object({
  sourceId: rowIdSchema,
});

/**
 * The component-item search narrowed to one site (#1429); absent, the whole
 * catalogue. A site's card names it by its place (`experienceId`); the admin
 * panel by its number on the World Heritage List (`site`), the number an admin
 * reads off the List (#3117): a place id typed there searched another site.
 */
export const findComponentItemsQuerySchema = z.object({
  experienceId: rowIdSchema.optional(),
  // Read as a number, so 01718 finds the site the List stores as 1718.
  site: z.string().trim().regex(SOURCE_ID_SHAPES['whc-site'], 'A World Heritage number, as 1718')
    .transform(number => number.replace(/^0+(?=\d)/, '')).optional()
    .describe('The site\'s number on the World Heritage List, as 1718 for Frontiers of the Roman Empire – Dacia'),
});

/** A public dump the catalogue reads, by its key in the dump catalog (ADR-0101). */
export const dumpKeyParamSchema = z.object({
  dump: z.enum(DUMP_KEYS),
});

/**
 * Which file a dump build reads (#1456): the newest the host lists (the default),
 * or the local copy's own. A keeping build of a dump dated by month may name the
 * month its year ends on (`windowEnd`, YYYY-MM, #2230), to keep that year beside
 * the current one.
 */
export const dumpBuildBodySchema = z.object({
  from: z.enum(['newest', 'local']).default('newest'),
  windowEnd: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
});

/** How often the dump worker brings what is kept forward by itself (#1437): 1 to 30 days, or null for off. */
export const dumpScheduleBodySchema = z.object({
  everyDays: z.number().int().min(1).max(30).nullable(),
});

/** Which Wikidata a source's runs read (#1459). */
export const wikidataReaderBodySchema = z.object({
  reader: z.enum(CHECK_VALUES.experience_sources.wikidata_reader),
});

/** A curator's choice between two sources' views of a place (#1246): per field, a membership or none to keep. */
export const chooseViewsBodySchema = z.object({
  choices: z.array(z.object({
    field: z.enum(VIEW_FIELDS),
    membershipId: bodyRowIdSchema.nullable(),
  })).min(1).max(4).refine(choices => new Set(choices.map(choice => choice.field)).size === choices.length, {
    message: 'Each field is answered once',
  }),
});

/**
 * The take-back of a confirmed component item (#1317) names the item the
 * history showed, so a history read before another curator changed the
 * component's record cannot take a different item off it.
 */
export const takeBackPointItemBodySchema = z.object({
  item: z.string().regex(/^Q\d+$/),
});

/**
 * A curator's answer to the candidate Wikidata items of a site's components
 * (#1272): per candidate, confirmed or turned down. Bounded by what one site
 * can hold open — the largest serial sites have a few hundred components. A
 * candidate is named by the component's record and the item.
 */
export const answerComponentItemsBodySchema = z.object({
  answers: z.array(z.object({
    recordId: bodyRowIdSchema,
    item: z.string().regex(/^Q\d+$/),
    answer: z.enum(CHECK_VALUES.experience_component_item_proposals.answer),
  })).min(1).max(500).refine(answers => new Set(answers.map(one => `${one.recordId} ${one.item}`)).size === answers.length, {
    message: 'Each candidate is answered once',
  }),
});

/**
 * A curator's answer to pairs of near places with similar names (#1249): per
 * pair, one place, two places, or one part of the other — which names the
 * part. A card asks about a group of near places (#2829) and answers every
 * pair of it at once: the largest group on the development catalogue,
 * sixteen rock shelters of Barranc de l'Infern, has 120 pairs, and the bound
 * is every pair of a group of thirty-two (`MERGE_ANSWERS_MAX`).
 */
const MERGE_ANSWERS_MAX = 496;
const WITH_PART_NAMED = 'The same place as one of its parts names the part, and no other answer does';
export const answerMergeProposalsBodySchema = z.object({
  answers: z.array(z.object({
    proposalId: bodyRowIdSchema,
    answer: z.enum(CHECK_VALUES.experience_merge_proposals.answer),
    partId: bodyRowIdSchema.optional(),
    /** The part of the place made of parts the kind's place is the same place as (#2126). */
    withPartId: bodyRowIdSchema.optional(),
  }).refine(one => (one.answer === 'part_of') === (one.partId !== undefined), {
    message: 'Part of names the part, and no other answer does',
  }).refine(one => (one.answer === 'one_with_part') === (one.withPartId !== undefined), { message: WITH_PART_NAMED })).min(1).max(MERGE_ANSWERS_MAX).refine(answers => new Set(answers.map(one => one.proposalId)).size === answers.length, {
    message: 'Each pair is answered once',
  }),
});

/** `/api/experiences/merges/:mergeId…` — a merge of two places (ADR-0086). */
export const mergeIdParamSchema = z.object({
  mergeId: rowIdSchema,
});

export const separationIdParamSchema = z.object({
  separationId: rowIdSchema,
});

export const logIdParamSchema = z.object({
  logId: rowIdSchema,
});

export const assignmentIdParamSchema = z.object({
  assignmentId: rowIdSchema,
});

export const userIdParamSchema = z.object({
  userId: rowIdSchema,
});

export const startSyncBodySchema = z.object({
  dryRun: z.boolean().optional(),
  /**
   * Ignore what we kept from the source and ask it everything again.
   *
   * Per run rather than per source, because the reason is always about this
   * attempt: the source published something a moment ago, or a kept answer is
   * suspected of being wrong. It costs the full collection — a quarter of an
   * hour for museums — which is why it is a deliberate click and not a default.
   */
  refreshCache: z.boolean().optional(),
  /**
   * Ask again about every curator's pin on admission the run disagrees with
   * (#1370), not only those whose reason has changed since the pin: after a
   * source's rule changes, the deliberate answers are put to a curator again
   * rather than kept or erased unread.
   */
  askAboutPins: z.boolean().optional(),
  /**
   * On a dry run of a pass, the sources it runs alone (#2424): the pass's
   * gather is made whole and only these take their share. Refused on a real
   * run, and for a source outside the pass.
   */
  alone: z.array(z.number().int().positive()).min(1).max(20).optional(),
});

/**
 * Which kind of kept answer to forget, or all of them when absent.
 *
 * A free string rather than an enum of the kinds: the reader deletes by
 * equality, an unknown kind removes nothing, and pinning the list here would
 * mean a new kind of question needs a schema change before it can be cleared.
 */
export const clearCacheQuerySchema = z.object({
  kind: z.string().min(1).max(40).optional(),
});

/**
 * Whose lifetime is being changed, and of which kind: both of the path's
 * parameters, since the handler reads only what this schema parsed, and a
 * declared route's `params` must name every `:name` in its path (ADR-0071).
 */
export const cacheKindParamSchema = z.object({
  sourceId: rowIdSchema,
  kind: z.string().min(1).max(40),
});

/**
 * A new lifetime, in hours.
 *
 * Hours rather than milliseconds because that is the unit of the decision — "a
 * pool is good for a day" — and bounded at both ends: under a minute is a cache
 * that never hits, and beyond a month it is not a cache but a copy of Wikidata
 * we forgot we made.
 */
export const cacheTtlBodySchema = z.object({
  hours: z.number().min(0.02).max(24 * 31),
});

/**
 * The queue is one list, so it takes one cursor and the controls that narrow it
 * (ADR-0051).
 *
 * The seven `<kind>Offset` parameters are gone with the seven statements that
 * had a `LIMIT` each: the open questions are ordered and paged across the kinds
 * at once, and `cursor` is where the reader is in that one order. Keyset rather
 * than an offset because the list shrinks while it is read — answering a
 * question removes it, and every later row shifts by one under an offset.
 *
 * `keptOutOffset`, `answeredWithdrawalsOffset` and `refusedPartsOffset` stay.
 * Those three lists are not open questions, carry no date to order the union by,
 * and keep their own statement and their own paging.
 *
 * The filters are the page's address (ADR-0051 decision 5), which is why each is
 * the string a query parameter actually is: `source=1,3` and `kind=arrival,refused`
 * are validated in shape here and split by the controller, which drops a word it
 * does not know rather than answering 400 — an unreadable filter opens the
 * unfiltered list (`docs/tech/addresses.md`).
 */
export const reviewQueueQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).regex(NO_NUL, 'A NUL byte cannot be searched for').optional(),
  // Length-bounded like `cursor` and `q`: the shape alone admits a digit string
  // of any length, and the catalogue offers a handful of sources. Each id is bounded to
  // int4 by the controller, which is where the list is split — the same place a
  // `kind` word it does not know is dropped.
  source: z.string().max(200).regex(/^\d+(,\d+)*$/).optional(),
  // A kind word may be hyphenated (`component-items`, `pin-question`).
  kind: z.string().max(200).regex(/^[a-z]+(-[a-z]+)*(,[a-z]+(-[a-z]+)*)*$/).optional(),
  region: z.union([z.literal('none'), rowIdSchema]).optional(),
  run: rowIdSchema.optional(),
  aside: z.enum(['show']).optional(),
  sort: z.enum(['date', 'question']).default('date'),
  cursor: z.string().max(200).optional(),
  // The question a link names, `kind:id` in the answer's own words
  // (`waiting:126`, `conflict:2`): with no cursor, the first page opens one key
  // before it (#843). A kind it does not know or an id out of int4 is dropped
  // by the controller, as a filter word is. A question about no place is numbered
  // below zero (`unplacedWorksKeysSql`).
  row: z.string().max(60).regex(/^[a-z]+(-[a-z]+)*:-?\d+$/).optional(),
  // Where a list opened at a row began (`paging.from` of the page that answered it):
  // the first page read again from that key, inclusive, so answering the linked row
  // leaves the list where it was. A cursor wins over it, and it over a row.
  from: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  keptOutOffset: z.coerce.number().int().min(0).default(0),
  answeredWithdrawalsOffset: z.coerce.number().int().min(0).default(0),
  refusedPartsOffset: z.coerce.number().int().min(0).default(0),
});

/**
 * The queue's chips without its order or its pages: what the map of the open
 * questions takes (#2477). Picked from the list's schema rather than restated,
 * so each chip is bounded and spelled as the list's is.
 */
export const reviewQueueMapQuerySchema = reviewQueueQuerySchema.pick({
  q: true, source: true, kind: true, region: true, run: true, aside: true,
});

/**
 * A curator's verdict on a part's line the list withdrew (ADR-0216): delisted,
 * gone, or never gone. Only the false alarm clears the record's mark, which is
 * what keeps a *former* part off the map; *gone* is held by the part's own
 * standing periods whatever the mark says (ADR-0217 decision 5). The place's
 * own verdict is `placeStateBodySchema`.
 */
export const lifecycleStateBodySchema = z.object({
  membership: z.enum(CHECK_VALUES.source_records.source_membership).optional(),
  gone: z.boolean().optional(),
  note: z.string().max(1000).optional(),
  /**
   * The record as the curator was looking at it: its listing, whether the
   * part is gone, and whether the line was flagged. Required, and compared
   * under the write lock — it is the only thing that distinguishes a card
   * drawn before the question was answered from a deliberate correction made
   * with the current state in view.
   *
   * `flagged` is not redundant with the axes. A run that finds the line again
   * clears `missing_since` and touches neither axis, so a queue card still
   * matches on both while the question it was asking has been withdrawn — and
   * answering "former" then records as delisted a part the list gives.
   */
  expected: z.object({
    membership: z.enum(CHECK_VALUES.source_records.source_membership),
    gone: z.boolean(),
    flagged: z.boolean(),
  }),
}).refine(b => b.membership !== undefined || b.gone !== undefined, {
  message: 'Pass membership, gone, or both',
});

/** The admission pins a curator may read (#1369): every one in scope, or one place's. */
export const admissionPinsQuerySchema = z.object({
  experienceId: rowIdSchema.optional(),
});

/** A curator's admission pin handed back (#1369), with the note kept in the place's history. */
export const handBackPinBodySchema = z.object({
  membershipId: bodyRowIdSchema,
  note: z.string().max(1000).optional(),
});

/**
 * A curator's answer to a run that asked again about their admission pin
 * (#1367): `keep` makes the pin answer what the run now says, `release` lets
 * the rule decide. `asked` is what the card showed the run saying, its
 * verdict and why (#2650), compared under the lock with what is asked now as a
 * run compares one (`sameQuestion`), so an answer never closes a question the
 * curator did not read.
 */
export const pinQuestionAnswerBodySchema = z.object({
  decision: z.enum(['keep', 'release']),
  membershipId: bodyRowIdSchema,
  asked: z.object({
    verdict: z.enum(['admitted', 'refused']),
    why: admissionWhyBodySchema.nullable(),
  }),
  note: z.string().max(1000).optional(),
});

/** A curator's word on one identifier of a place (#1896): see `placeIdentifierController.ts`. */
export const identifierVerdictBodySchema = z.object({
  scheme: z.enum(IDENTIFIER_SCHEMES),
  value: z.string().min(1).max(64),
  verdict: z.enum(IDENTIFIER_WORDS),
  note: z.string().max(1000).optional(),
}).refine(body => isIdentifier(body.scheme, body.value), {
  message: 'The value is not an identifier of that scheme', path: ['value'],
});

/**
 * A place put into a kind no run offers it in, from its card (#2035): the
 * kind, its type, why, the curator's words, and the region they have open.
 */
export const addToKindBodySchema = z.object({
  kindId: bodyRowIdSchema,
  type: z.string().max(COLUMN_WIDTHS.source_records.type).optional()
    .describe('The type within the kind, from its vocabulary; absent for a kind that has none.'),
  note: z.string().max(1000).optional(),
  reasonCode: additionReasonSchema,
  regionId: openRegionSchema,
});

/**
 * `/review/crowding/group`: a crowded city's group (#2358), its region (for
 * `none`, the places no leaf of a public world view places, or of the world
 * view named), its kind and its type, absent for a kind's places with none.
 */
export const crowdingGroupQuerySchema = z.object({
  region: z.union([z.literal('none'), rowIdSchema]),
  worldViewId: rowIdSchema.optional()
    .describe("For `none`: the world view whose leaves place a place, as the crowded groups' read takes it."),
  kind: rowIdSchema,
  type: z.string().min(1).max(COLUMN_WIDTHS.source_records.type).optional(),
});

/** `/review/crowding/place/:membershipId`: the place a crowded city's window opens in its own circle (#2358). */
export const crowdingPlaceParamSchema = z.object({
  membershipId: rowIdSchema,
});

/** The world view whose leaves group the place, as the group and the crowded groups' reads take it; the first public one placing it where absent. */
export const crowdingPlaceQuerySchema = z.object({
  worldViewId: rowIdSchema.optional(),
});

/**
 * The world view whose leaf regions group the crowded cities' places, the
 * first public one placing each where absent; and the region whose groups are
 * read (#2349): the groups of the leaves within it, or of no region for `none`.
 */
export const crowdedGroupsQuerySchema = z.object({
  worldViewId: rowIdSchema.optional(),
  region: z.union([z.literal('none'), rowIdSchema]).optional(),
});

/**
 * A curator's answers to a crowded city, applied together (#2282, ADR-0180):
 * keep a place in the list, keep it in the shadow, publish a new arrival and
 * leave it to the rule (#2358), refuse it, or hand it back to the rule.
 * A refusal says why, from a refusal's reasons, as every surface that takes a
 * place out of a kind asks (#3084, #863), with the words of "Other…" beside it;
 * no other answer takes a reason. Bounded as the review answers are, a page at
 * most.
 */
export const crowdingAnswersBodySchema = z.object({
  answers: z.array(z.object({
    membershipId: bodyRowIdSchema,
    answer: z.enum(['list', 'shadow', 'publish', 'refuse', 'clear']),
    reasonCode: z.enum(REFUSAL_REASON_CODES).optional()
      .describe('Why the place is refused: required with `refuse`, and refused with any other answer.'),
    note: z.string().max(1000).optional().describe("The curator's own words on the refusal."),
  }).refine(row => (row.answer === 'refuse') === (row.reasonCode !== undefined), {
    message: 'A refusal says why, and no other answer takes a reason', path: ['reasonCode'],
  }).refine(row => row.note === undefined || row.reasonCode !== undefined, {
    message: 'Words go with a refusal and its reason', path: ['note'],
  })).min(1).max(100),
  note: z.string().max(1000).optional(),
});

/**
 * A selection of review rows and one answer for all of them (#852).
 *
 * A row is what a click sends: which row — the queue's own kind word and the
 * object — and the run the curator saw it asked by, which the held and
 * conflict writers compare with the pointer under the lock. Bounded by the
 * queue's page maximum: a selection past one page is walked by the client a
 * page at a time, so progress is reported and the route never takes a filter.
 *
 * A rejection that turns arrivals away says why, one reason for every one of
 * them (#863): an arrival row rejected without one is refused, as its card's
 * own turn-away is. A reason goes with a rejection or a lost, each from its own
 * answer's list, and the note with either.
 */
export const reviewAnswerBodySchema = z.object({
  rows: z.array(z.object({
    kind: z.enum(QUEUE_KINDS),
    id: z.number().int().min(-PG_INTEGER_MAX).max(PG_INTEGER_MAX).describe('The place asked about, or, below zero, the row of a question about a work no place shows.'),
    runId: bodyRowIdSchema.nullable().optional(),
    membershipId: answeredMembershipSchema,
  }).refine(row => row.id !== 0 && (row.id < 0) === (row.kind === 'unplaced-works'), { message: 'A work is asked about below zero, a place above', path: ['id'] })).min(1).max(100),
  answer: z.enum(['accept', 'reject', 'lost']),
  reasonCode: z.enum(reasonsOf(REFUSAL_REASON_CODES, GONE_REASON_CODES)).optional()
    .describe('Why the arrivals a rejection turns away were turned away, or why the places a lost answer reaches are gone; an arrival rejected, or a place recorded as lost, without one is refused.'),
  note: z.string().max(1000).optional().describe('The curator\'s words beside the reason, kept with each arrival turned away or place recorded as lost.'),
}).refine(body => batchReasonFits(body.answer, body.reasonCode, body.note), {
  message: 'A reason goes with a rejection or a lost answer only, from its own list', path: ['reasonCode'],
});

/** Whether a batch's reason fits its answer: a refusal's with a rejection, a gone answer's with lost, none with accept. */
function batchReasonFits(answer: 'accept' | 'reject' | 'lost', reasonCode: string | undefined, note: string | undefined): boolean {
  if (reasonCode === undefined) return answer !== 'accept' || note === undefined;
  return BATCH_REASONS[answer].includes(reasonCode);
}

/** The reasons each batch answer offers. */
const BATCH_REASONS: Record<'accept' | 'reject' | 'lost', readonly string[]> = {
  accept: [], reject: REFUSAL_REASON_CODES, lost: GONE_REASON_CODES,
};

/**
 * An arrival answered with the kind it belongs in instead (#2213): the chosen
 * kind and its type, as the add takes them, and whether the place also stays
 * in the kind that brought it. Answered on the review page, where no region is
 * open, and its arrival's no is already `not-this-kind`, so the added kind's
 * reason stays optional.
 */
export const arrivalKindBodySchema = addToKindBodySchema.omit({ regionId: true }).extend({
  membershipId: answeredMembershipSchema,
  stays: z.boolean().describe('Whether the place also stays in the kind that brought it: published there, else kept out of it.'),
  reasonCode: additionReasonSchema.optional().describe('Why the curator acted, kept in the log entry the act writes.'),
});

/**
 * A curator's answer to Jev's reading that an arriving place belongs to a kind
 * the coverage register plans (#2342): the planned kind by its slug, and yes or no.
 */
export const plannedKindAnswerBodySchema = z.object({
  plannedKind: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(80).describe("The planned kind's slug in the register."),
  belongs: z.boolean().describe('Whether the place belongs to that kind, as a candidate for when it is built.'),
});

/**
 * A curator turning down unread contents (#852, ADR-0053): the named parts
 * (by their record in the whole) and works, or all of them when neither list is sent — the same two lists,
 * the same bounds and the same reading `publishExperienceBodySchema` gives
 * them, since this answers the same card the other way.
 */
export const refuseContentsBodySchema = z.object({
  recordIds: z.array(bodyRowIdSchema).min(1).max(2000).optional(),
  treasureIds: z.array(bodyRowIdSchema).min(1).max(2000).optional(),
  note: z.string().max(1000).optional(),
  /**
   * The membership the card's section is about (#1290): the answer reaches the
   * rows asked through it and no other kind's. Unnamed, the first membership
   * holding such rows answers.
   */
  membershipId: bodyRowIdSchema.optional(),
});

export const newBadgesSeenBodySchema = z.object({
  // Bounded because a page is bounded: the region read caps at 5000 rows, and
  // an unbounded array here would be an invitation to send something else.
  experienceIds: z.array(bodyRowIdSchema).min(1).max(5000),
});

export const acceptSourceBodySchema = z.object({
  fields: z.array(z.string().min(1)).min(1).max(20),
  /**
   * The run whose proposal the caller was looking at. Required: the handler
   * re-resolves the newest proposal at click time, so without this a run
   * landing in between would substitute values the curator never saw.
   */
  expectedSyncLogId: bodyRowIdSchema,
});

/**
 * The opposite answer to the same card, and it carries no value at all.
 *
 * What was refused is read from the locked proposal, never from the request: the queue
 * compares a stored refusal against the live proposal by equality, so a refusal naming
 * something nobody proposed would silence nothing while looking like an answer. Which
 * fields and which run is therefore the whole of what a client may say here.
 */
export const declineSourceBodySchema = z.object({
  fields: z.array(z.string().min(1)).min(1).max(20),
  expectedSyncLogId: bodyRowIdSchema,
  reasonCode: sourceAnswerReasonSchema,
});


/**
 * One part of a held proposal, as a request names it (#722).
 *
 * The record names a part and never identifies it (ADR-0026 decision 4), so a
 * request does the same: the kind it was filed under, and the reference and name
 * the record carries. Both halves are nullable there — most UNESCO components
 * carry a reference and no name of their own, and one point carries neither — so
 * both are nullable here, and the server resolves the pair to the part's record
 * or work, because neither is an identity alone.
 *
 * Shared by the two endpoints that answer a held row, so a card cannot name a
 * part one way to publish it and another way to refuse it.
 */
const heldPartSelectionSchema = z.object({
  kind: z.enum(CONTENT_KINDS),
  ref: z.string().max(COLUMN_WIDTHS.source_records.external_id).nullable().optional(),
  name: z.string().max(COLUMN_WIDTHS.experiences.name).nullable().optional(),
  fields: z.array(z.string().min(1).max(100)).min(1).max(50),
});

/**
 * Which rows of a held proposal a curator is refusing.
 * POST /api/experiences/:id/decline-held
 *
 * The mirror of the held selection on `publishExperienceBodySchema`, and named
 * the same way for the same reason. At least one row: "refuse nothing" is not an
 * answer, and a call that reported success over it would leave a card looking
 * settled while it stands. The `.refine` is what says "at least one" across two
 * optional arrays, which neither array's own `.min(1)` can.
 *
 * `expectedSyncLogId` is required rather than optional, unlike on publishing: a
 * held card always names the run whose proposal it shows, so a caller that
 * cannot name one is not answering a card. The cost of getting it wrong is the
 * same as on `decline-source` — refusing the wrong run silences a proposal
 * nobody read — and it is re-resolved under the write lock and refused rather
 * than substituted.
 */
export const declineHeldBodySchema = z.object({
  fields: z.array(z.string().min(1).max(100)).min(1).max(50).optional(),
  parts: z.array(heldPartSelectionSchema).min(1).max(50).optional(),
  expectedSyncLogId: bodyRowIdSchema,
  membershipId: answeredMembershipSchema,
}).refine(
  b => b.fields !== undefined || b.parts !== undefined,
  { message: 'name at least one held field or part to refuse' },
);

export const publishExperienceBodySchema = z.object({
  /**
   * Which unread parts to publish, by their record in the whole. Naming any
   * (with or without `treasureIds` beside it) makes this a *named-contents*
   * publish: only these parts, and
   * the experience's own state left alone, because a visible museum that
   * gained three checked paintings has not thereby been read (ADR-0025 § 4.4).
   *
   * `.min(1)` so an empty array is a 400 rather than either reading: it would
   * otherwise mean "publish exactly nothing, and do not publish the object
   * either", which no caller can want and which would silently answer a card
   * without changing anything.
   *
   * Bounded above the largest object the catalogue actually holds — 758 parts
   * of one UNESCO nomination — because a request answers a card, not an
   * arbitrary list, and the ids go into an `= ANY($n::int[])`.
   */
  recordIds: z.array(bodyRowIdSchema).min(1).max(2000).optional(),
  /**
   * Treasure ids, not link ids: that is what the queue counts
   * (`COUNT(DISTINCT et.treasure_id)`) and what a card can therefore name, and
   * a work is passed once globally while its link is passed as being *here* —
   * two states this endpoint writes together from one id.
   */
  treasureIds: z.array(bodyRowIdSchema).min(1).max(2000).optional(),
  /**
   * "Every pending content row, and nothing about the experience's own state"
   * — the shape for a card that names no ids at all, because it reports
   * counts rather than the ids behind them. Leaving everything absent means
   * the opposite thing: an arrival, answering for the object too. That
   * inference — "named nothing" reads as "publish the object" — is exactly
   * the defect this field exists to remove: without it, a contents card whose
   * only held field a curator had already claimed sends `{}` and silently
   * publishes the object, asserting a person had read a museum whose paintings
   * were all a curator ever looked at.
   *
   * `true` only, never `false`: there is no meaningful "not contents-only" to
   * say with this field — that is what leaving it absent already means — so a
   * caller either sends it true or does not send it.
   *
   * Five shapes for what a body can mean, spelled out because "absent means
   * all of it" is exactly the inference that produced the defect above:
   * - absent, with no ids: an object publish — the experience and every
   *   pending content row it holds. The arrival case.
   * - `{ contentsOnly: true }`: every pending content row, object untouched.
   * - `{ recordIds }` / `{ treasureIds }` (or both): those ids only, object
   *   untouched.
   * - `{ fieldsOnly: true }`: the object's held fields and none of its unread
   *   contents — the field below, and the mirror of `contentsOnly`.
   * - `{ heldFields }` / `{ heldParts }` (or both) with `expectedSyncLogId`:
   *   that mirror narrowed to the held rows named, the rest left open (#722).
   *   The run id is required here and nowhere else in this schema, because a
   *   per-row answer is about the proposal one run made.
   */
  contentsOnly: z.literal(true).optional(),
  /**
   * The fourth shape, and the mirror of the one above: apply what the run
   * proposed for the object's own fields and leave every unread part and work
   * where it is.
   *
   * What #524 asked for, in the words of the case that raised it: a museum whose
   * label is held *and* which gained twelve paintings could be answered only as
   * one act, so declining the label held back the paintings — one doubtful field
   * freezing twelve works, which is the failure ADR-0025's queue section named
   * from the other direction.
   *
   * `true` only, for the reason `contentsOnly` is: absent already means "and the
   * contents with it". Exclusive with the three contents shapes, since a body
   * that named both would be asking for the object publish it could have asked
   * for by naming nothing.
   */
  fieldsOnly: z.literal(true).optional(),
  /**
   * The held fields of the object's own this call answers, rather than all of
   * them (#722).
   *
   * The fields publish narrowed the way `recordIds` narrows the contents one,
   * and for the same reason: the endpoint has always been able to answer part of
   * a proposal, and it was the screen that could not say "this one". What is not
   * named stays open and keeps the pointer, so the card comes back with the rows
   * still waiting rather than being cleared unanswered.
   *
   * `.min(1)` for the reason the id arrays carry it: an empty array would mean
   * "answer exactly nothing, and do not answer the card either", which no caller
   * can want and which would report success over a click that did nothing.
   *
   * Bounded above the widest card a curator can be looking at, which is no
   * longer a count of column names: a run records a fact per metadata key
   * (ADR-0039) and a fact per language of the local-names map (#728), so the
   * ceiling is the object's own columns plus whatever keys and languages the
   * source publishes. UNESCO's six languages and its handful of metadata keys
   * put the widest real proposal around two dozen rows, so fifty is headroom
   * rather than a limit anyone meets.
   *
   * `fieldsOnly` beside it is allowed and does nothing, unlike the pairs the
   * `.refine`s below forbid: those say one thing twice with no rule for which
   * wins, while this one has a single reading — the fields half, these rows —
   * and refusing a body that merely restates its own half would be a rule
   * without a defect behind it.
   */
  heldFields: z.array(z.string().min(1).max(100)).min(1).max(50).optional(),
  /**
   * The same, one level down: the held fields of the object's parts, each named
   * by the part as the record names it (ADR-0026 decision 4, ADR-0037).
   *
   * `ref` and `name` are the record's own two halves and both are nullable there,
   * so both are nullable here; neither is an identity alone, which is why the
   * server matches on the pair. Nothing is looked up by id, and the value each
   * row proposes is read off the locked proposal rather than from this body.
   *
   * Bounded at the page a card shows: a serial site can hold hundreds of points,
   * but the card lists `CONTENTS_ROWS_SHOWN` of them, so a request naming more
   * parts than that is not answering a card anyone was looking at.
   */
  heldParts: z.array(heldPartSelectionSchema).min(1).max(50).optional(),
  /**
   * The run whose held proposal the caller was looking at.
   *
   * Compared under the place's write lock against the membership's
   * `pending_change_sync_log_id` (`source_records`, #822)
   * — not against the newest changeset, as `accept-source` does. The card names
   * the run the pointer names, and a newer run overwrites the pointer, so
   * equality with the pointer is exactly the staleness question. Absent is a
   * claim too, and the same comparison judges it: "this row was holding
   * nothing", which is what an arrival looks like and what a row whose proposal
   * a later run withdrew no longer does.
   *
   * Meaningless for any contents publish — named or bare — which is why the
   * `.refine` below forbids sending it alongside either.
   */
  expectedSyncLogId: bodyRowIdSchema.optional(),
  membershipId: answeredMembershipSchema,
}).refine(
  b => !((b.heldFields !== undefined || b.heldParts !== undefined)
    && (b.contentsOnly === true || b.recordIds !== undefined || b.treasureIds !== undefined)),
  {
    // Naming held rows already says "the fields half", so a contents shape
    // beside it asks for two different publishes in one body. Refused on the
    // same ground as the pair below: inventing a rule for which wins is worse
    // than refusing the ambiguity.
    message: 'heldFields and heldParts already publish the fields half; a contents publish beside either is two answers in one body',
  },
).refine(
  b => !(b.fieldsOnly === true
    && (b.contentsOnly === true || b.recordIds !== undefined || b.treasureIds !== undefined)),
  {
    // The two halves of one object, asked for together, are the object publish a
    // body says by naming neither. Refused rather than resolved, on the same
    // ground as the ambiguity below it.
    message: 'fieldsOnly and a contents publish are the two halves of an object publish; send neither to ask for both',
  },
).refine(
  b => !(b.contentsOnly === true && (b.recordIds !== undefined || b.treasureIds !== undefined)),
  {
    // Two ways of saying "contents only" in the same body say nothing a
    // caller could not have said with one of them, and inventing a rule for
    // which one wins is worse than refusing the ambiguity.
    message: 'contentsOnly already means every pending content row; naming recordIds or treasureIds beside it is redundant',
  },
).refine(
  b => (b.heldFields === undefined && b.heldParts === undefined)
    || b.expectedSyncLogId !== undefined,
  {
    // Naming rows is answering a card, and a held card always names the run
    // whose proposal it shows — `declineHeldBodySchema` requires the same for
    // the same reason. Without the pair, a selection sent at a row whose
    // pointer has since been cleared passes every gate the endpoint has and
    // reports success over a card that is not there: the staleness check is
    // skipped precisely because nothing would be written.
    message: 'heldFields and heldParts answer a card, which names its run: send expectedSyncLogId with them',
  },
).refine(
  b => b.expectedSyncLogId === undefined
    || (b.recordIds === undefined && b.treasureIds === undefined && b.contentsOnly === undefined),
  {
    // A contents publish, named or bare, touches neither the held fields nor
    // the pointer, so accepting the run id beside it would let a caller
    // believe it had answered the held card when nothing about that card
    // changed.
    message: 'expectedSyncLogId answers the held proposal on the object; a contents publish (named or not) publishes only those',
  },
);

export const syncChangesQuerySchema = z.object({
  // The column's own CHECK lists, so `?type=` accepts exactly what a changeset
  // row can hold — a value missing here answered 400 for a row that existed.
  type: z.enum(CHECK_VALUES.experience_sync_changes.change_type).optional(),
  significance: z.enum(CHECK_VALUES.experience_sync_changes.significance).optional(),
  // Not z.coerce.boolean(): that is Boolean(input), so 'false' would enable it
  significantOnly: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const reorderSourcesBodySchema = z.object({
  sourceIds: z.array(bodyRowIdSchema).min(1),
});

/**
 * Whether a source holds its new and changed content for a curator (ADR-0025).
 *
 * `z.boolean()` rather than a coerced or enum'd form: this arrives as JSON from
 * one admin control, so there is no string to interpret, and the neighbours above
 * show what interpreting one costs — `z.coerce.boolean()` is `Boolean(input)`, so
 * the string `'false'` would switch a gate *on*. A request that cannot say which
 * way the switch went should be refused, not guessed.
 */
export const curationGateBodySchema = z.object({
  requiresCuration: z.boolean(),
});

/**
 * A source's fame line: how many sitelinks a row needs to enter the world
 * tier, and how few it may fall to before the tier lets it go (ADR-0023's
 * hysteresis, read by `parseSourceLine` in `services/sync/sourceLine.ts`).
 *
 * The same bound the run's own reader enforces — integers from 1 to 1000,
 * `staySitelinks` no higher than `enterSitelinks` — kept identical on purpose:
 * a body this schema passed but the run's reader refused would let an admin
 * save a line no sync could ever use.
 *
 * A source whose finds are thinner than its places states a second pair under
 * the `find…` keys (ADR-0058 decision 5): optional, because most sources have
 * one door, but taken whole or not at all, since the reader refuses half a pair
 * rather than completing it from the places' line. An archaeological find
 * carries fewer articles than the museum that holds it, so the two doors need
 * two lines.
 */
export const sourceLineBodySchema = z.object({
  enterSitelinks: z.number().int().min(1).max(1000),
  staySitelinks: z.number().int().min(1).max(1000),
  findEnterSitelinks: z.number().int().min(1).max(1000).optional(),
  findStaySitelinks: z.number().int().min(1).max(1000).optional(),
}).refine(b => b.staySitelinks <= b.enterSitelinks, {
  message: 'staySitelinks must not exceed enterSitelinks',
}).refine(b => (b.findEnterSitelinks === undefined) === (b.findStaySitelinks === undefined), {
  message: 'findEnterSitelinks and findStaySitelinks must be sent together',
}).refine(
  b => b.findEnterSitelinks === undefined
    || b.findStaySitelinks === undefined
    || b.findStaySitelinks <= b.findEnterSitelinks,
  { message: 'findStaySitelinks must not exceed findEnterSitelinks' },
);

/**
 * Which catalogue assertion an admin is accepting the debt of.
 *
 * The id and nothing else: the number is measured on the server when the
 * acceptance is recorded, never sent by the browser, because the whole lane
 * rests on the accepted figure being a measurement rather than a claim. A
 * schema carrying a count would be a schema inviting one.
 *
 * Bounded at the column's own width, so a request that could not be stored is
 * refused at the edge rather than by the database.
 */
export const dataAssertionAcceptBodySchema = z.object({
  assertionId: z.string().min(1).max(COLUMN_WIDTHS.data_assertion_acceptances.assertion_id),
});

export const startRegionAssignmentBodySchema = z.object({
  worldViewId: bodyRowIdSchema,
  sourceId: bodyRowIdSchema.optional(),
});

export const regionAssignmentStatusQuerySchema = z.object({
  worldViewId: rowIdSchema,
});

export const experienceCountsQuerySchema = z.object({
  worldViewId: rowIdSchema,
  sourceId: rowIdSchema.optional(),
});

export const syncLogsQuerySchema = z.object({
  sourceId: rowIdSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

export const createCuratorAssignmentBodySchema = z.object({
  userId: bodyRowIdSchema,
  scopeType: z.enum(CHECK_VALUES.curator_assignments.scope_type),
  regionId: bodyRowIdSchema.optional(),
  sourceId: bodyRowIdSchema.optional(),
  notes: z.string().max(1000).optional(),
});

/**
 * What a read of the curation log narrows by (#611). Every filter composes
 * with the others and with the page: `regionId` keeps the acts on a place in
 * that region or below it, or naming such a region; `since` is inclusive and
 * `before` exclusive, both instants, so the screen sends its own midnights.
 */
export const curatorActivityQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
  action: z.enum(CURATION_LOG_ACTIONS).optional(),
  regionId: rowIdSchema.optional(),
  since: instantSchema.optional(),
  before: instantSchema.optional(),
  /** A place's name, or part of it: the trail of what happened to one place. */
  q: searchText(2, 100).transform(v => v.trim()).pipe(z.string().min(2)).optional(),
  /** One batch's own acts, each an entry: what a batch's entry opens to (#957). */
  batchId: z.uuid().optional(),
  /** Only the acts a curator gave a reason for, picked or written (#959). */
  withWords: booleanStringSchema.optional(),
});

/** The feed across every curator: the same filters, and one author to narrow to. */
export const curationActivityQuerySchema = curatorActivityQuerySchema.extend({ curatorId: rowIdSchema.optional() });

export const adminUserSearchQuerySchema = z.object({
  q: searchText(2, 255),
});

// =============================================================================
// World View schemas
// =============================================================================
// String bounds here are the widths of the columns the values land in —
// world_views and regions in db/init/01-schema.sql. A bound wider than its
// column is not a laxer API, only a later failure: Zod passes the value on,
// Postgres raises 22001 on the write, and the caller gets a 500 where a 400
// was owed. Each bound reads its width from `COLUMN_WIDTHS`, so the two
// cannot drift apart.

export const createWorldViewBodySchema = z.object({
  name: z.string().min(1).max(COLUMN_WIDTHS.world_views.name),
  description: z.string().max(COLUMN_WIDTHS.world_views.description).optional(),
  source: z.string().max(COLUMN_WIDTHS.world_views.source).optional(),
});

export const updateWorldViewBodySchema = z.object({
  name: z.string().min(1).max(COLUMN_WIDTHS.world_views.name).optional(),
  description: z.string().max(COLUMN_WIDTHS.world_views.description).optional(),
  source: z.string().max(COLUMN_WIDTHS.world_views.source).optional(),
  isPublic: z.boolean().optional(),
});

export const createRegionBodySchema = z.object({
  name: z.string().min(1).max(COLUMN_WIDTHS.regions.name),
  description: z.string().max(COLUMN_WIDTHS.regions.description).optional(),
  parentRegionId: bodyRowIdSchema.optional(),
  // `#rrggbb`, the one shape the editor's <input type="color"> produces and
  // the only one regions.color has room for.
  color: z.string().max(COLUMN_WIDTHS.regions.color).optional(),
  customGeometry: z.any().optional(),
});

export const deleteRegionQuerySchema = z.object({
  moveChildrenToParent: booleanStringSchema.default('false'),
});

export const regionSearchQuerySchema = z.object({
  query: searchText(2, 255),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** The review feed's region search (#1920): the text alone, the limit being the chip's. */
export const reviewRegionSearchQuerySchema = z.object({
  query: searchText(2, 255),
});

export const addDivisionsToRegionBodySchema = z.object({
  divisionIds: z.array(bodyRowIdSchema).optional(),
  createAsSubregions: z.boolean().optional(),
  includeChildren: z.boolean().optional(),
  inheritColor: z.boolean().default(true),
  childIds: z.array(bodyRowIdSchema).optional(),
  // Names the subregion this call creates (regions.name) and the
  // region_members.custom_name recorded beside it, so the bound is whichever
  // column is narrower.
  customName: z.string().max(Math.min(COLUMN_WIDTHS.regions.name, COLUMN_WIDTHS.region_members.custom_name)).optional(),
  customGeometry: z.any().optional(),
});

/** The most bytes a region's reference map may hold (#595, ADR-0113), the cap the table's CHECK holds too. */
export const OVERLAY_IMAGE_MAX_BYTES = 10 * 1024 * 1024;

/** A corner of a reference map on the map: [lng, lat], lng past ±180 where it is calibrated across the antimeridian. */
const overlayCornerSchema = z.tuple([z.number().finite().min(-360).max(360), z.number().finite().min(-90).max(90)]);

/**
 * A region's reference map as the Create Subregions dialog saves it (#595): the
 * image as a data URL of one of the raster types the table takes, its name and
 * size, its four corners and its opacity. The bytes are checked against their
 * signature by the handler; the length bound here only refuses a body that
 * could not be within the cap.
 */
export const regionImageOverlayBodySchema = z.object({
  imageDataUrl: z.string().max(Math.ceil((OVERLAY_IMAGE_MAX_BYTES * 4) / 3) + 64)
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'imageDataUrl must be a base64 PNG, JPEG or WebP data URL'),
  imageName: z.string().trim().min(1).max(255),
  imageWidth: z.number().int().min(1).max(100000),
  imageHeight: z.number().int().min(1).max(100000),
  corners: z.tuple([overlayCornerSchema, overlayCornerSchema, overlayCornerSchema, overlayCornerSchema]),
  opacity: z.number().min(0).max(1),
  // The region map it was loaded from, whose credit it carries (#2087); none for an upload.
  sourceUrl: z.string().trim().max(2000).refine(isStorableHttpUrl, { message: STORABLE_HTTP_URL_MESSAGE })
    .nullable().optional(),
});

/**
 * The groups of the Create Subregions dialog as it saves them (#595): in their
 * order, each with its name, colour, the child region it fills if any, and the
 * member rows in it. The whole set replaces the region's groups.
 */
export const regionSubdivisionGroupsBodySchema = z.object({
  groups: z.array(z.object({
    name: z.string().trim().min(1).max(255),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color must be #rrggbb').nullable().optional(),
    existingRegionId: bodyRowIdSchema.nullable().optional(),
    memberRowIds: z.array(bodyRowIdSchema).max(20000),
  })).max(500),
});

export const removeDivisionsFromRegionBodySchema = z.object({
  divisionIds: z.array(bodyRowIdSchema).optional(),
  memberRowIds: z.array(bodyRowIdSchema).optional(),
});

export const moveMemberBodySchema = z.object({
  memberRowId: bodyRowIdSchema,
  toRegionId: bodyRowIdSchema,
});

export const addChildDivisionsBodySchema = z.object({
  childIds: z.array(bodyRowIdSchema).optional(),
  removeOriginal: z.boolean().default(true),
  inheritColor: z.boolean().default(true),
  createAsSubregions: z.boolean().default(true),
  /** Explicit GADM child → existing region assignments (skips name-match, skips create) */
  assignments: z.array(z.object({
    gadmChildId: bodyRowIdSchema,
    existingRegionId: bodyRowIdSchema,
  })).optional(),
});

export const expandToSubregionsBodySchema = z.object({
  inheritColor: z.boolean().default(true),
});

export const divisionUsageBodySchema = z.object({
  divisionIds: z.array(bodyRowIdSchema).optional(),
});

export const hullPreviewBodySchema = z.object({
  bufferKm: z.number().min(0).max(1000).optional(),
  concavity: z.number().min(0).max(100).optional(),
  simplifyTolerance: z.number().min(0).max(10).optional(),
  customGeometry: z.any().optional(),
});

export const hullSaveBodySchema = z.object({
  bufferKm: z.number().min(0).max(1000).optional(),
  concavity: z.number().min(0).max(100).optional(),
  simplifyTolerance: z.number().min(0).max(10).optional(),
});

export const updateGeometryBodySchema = z.object({
  geometry: z.any(),
  isCustomBoundary: z.boolean().default(true),
  hullGeometry: z.any().optional(),
});

/**
 * What every writer of a region's geometry accepts, mounted on both of them:
 * the bulk endpoint, and the progress stream through the extension below.
 *
 * One object rather than one per endpoint, because that is the whole point of
 * it — separate declarations disagreed about `skipSnapping`, one taking no such
 * parameter at all and one reading it off a query nothing validated, so the
 * same region came out differently depending on which was asked (#736).
 * Identical schemas would restore that by the ordinary route: a change made to
 * one and forgotten on the other, with nothing to fail.
 *
 * `skipSnapping` absent means *snap*, which is what each of them already did.
 */
export const computeGeometryQuerySchema = z.object({
  force: booleanStringSchema.default('false'),
  skipSnapping: booleanStringSchema.default('false'),
});

/**
 * The same, less `force`, plus the JWT `EventSource` cannot put in a header.
 * `force` asks the bulk endpoint to recompute every region; a stream computes
 * the one region it is asked for, and rebuilds its hull from the new geometry
 * each time, since a hull kept from the old one would draw a stale outline
 * (#1686).
 */
export const computeSSEQuerySchema = computeGeometryQuerySchema.omit({ force: true }).extend({
  token: z.string().optional(),
});

export const coverageSSEQuerySchema = z.object({
  token: z.string().optional(), // JWT passed as query param (EventSource can't send headers)
});

export const regenerateDisplayQuerySchema = z.object({
  regionId: rowIdSchema.optional(),
});

export const regionGeometryDetailQuerySchema = z.object({
  detail: z.enum(['high', 'hull']).optional(),
});

// =============================================================================
// Geocode schemas
// =============================================================================

export const geocodeSearchQuerySchema = z.object({
  q: searchText(2, 255),
  limit: z.coerce.number().int().min(1).max(10).default(5),
});

export const placeAtPointQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

export const suggestImageQuerySchema = z.object({
  name: z.string().max(500).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  wikidataId: z.string().max(50).optional(),
});

export const aiGeocodeBodySchema = z.object({
  description: z.string().min(2).max(1000),
});

// =============================================================================
// AI schemas
// =============================================================================

export const setModelBodySchema = z.object({
  modelId: z.string().min(1).max(255),
});

/** `PUT /api/admin/ai/settings/:key`: a feature's model, the CV pipeline (#2931), or the switch on Jev's own component runs (#3138). */
export const aiSettingKeyParamSchema = z.object({ key: z.enum([...MODEL_SETTING_KEYS, CV_PIPELINE_SETTING, JEV_COMPONENT_RUNS_SETTING]) });

export const aiSettingValueBodySchema = z.object({
  value: z.string().trim().min(1).max(2000),
});

/** One AI spending limit in US dollars, or null for none (#2930). */
const spendingLimitUsd = z.number().nonnegative().max(SPENDING_LIMIT_MAX_USD).nullable();

/** `PUT /api/admin/ai/spending-limits` — both ceilings, each set or cleared. */
export const aiSpendingLimitsBodySchema = z.object({ day: spendingLimitUsd, month: spendingLimitUsd });

/** `DELETE /api/admin/ai/rules/:id` — a learned rule's id. */
export const aiRuleIdParamSchema = z.object({
  id: rowIdSchema,
});

/** `POST /api/admin/ai/hierarchy-review/:worldViewId` — the subtree to review, or none for the whole tree. */
export const hierarchyReviewBodySchema = z.object({
  regionId: bodyRowIdSchema.optional(),
});

/**
 * The groups a region is divided into, as the group suggestions send them to
 * the model (#2929). The most children one region holds is 153, New South
 * Wales's in the development catalogue of 2026-12-10, so 500 leaves room and
 * still bounds the prompt.
 */
const MAX_GROUPS = 500;

/** The groups' names, one per group. */
const availableGroupsSchema = z.array(z.string().max(500)).max(MAX_GROUPS);

/**
 * A description per group name, as `generate-group-descriptions` wrote them:
 * one or two sentences each, so 1,000 characters is room for an edited one.
 */
const groupDescriptionsSchema = z.record(z.string().max(500), z.string().max(1000))
  .refine(descriptions => Object.keys(descriptions).length <= MAX_GROUPS, { message: 'Too many group descriptions' });

export const suggestGroupBodySchema = z.object({
  regionPath: z.string().max(1000),
  regionName: z.string().max(500),
  availableGroups: availableGroupsSchema,
  parentRegion: z.string().max(500),
  groupDescriptions: groupDescriptionsSchema.optional(),
  useWebSearch: z.boolean().optional(),
  worldViewSource: z.string().max(1000).optional(),
  escalationLevel: z.enum(['fast', 'reasoning', 'reasoning_search']).optional(),
});

export const suggestGroupsBatchBodySchema = z.object({
  regions: z.array(z.object({
    path: z.string().max(1000),
    name: z.string().max(500),
  })).min(1).max(100),
  availableGroups: availableGroupsSchema,
  parentRegion: z.string().max(500),
  worldViewDescription: z.string().max(2000).optional(),
  worldViewSource: z.string().max(1000).optional(),
  useWebSearch: z.boolean().optional(),
  groupDescriptions: groupDescriptionsSchema.optional(),
});

export const generateDescriptionsBodySchema = z.object({
  groups: z.array(z.string().max(500)).min(1).max(100),
  parentRegion: z.string().max(500),
  worldViewDescription: z.string().max(2000).optional(),
  worldViewSource: z.string().max(1000).optional(),
  useWebSearch: z.boolean().optional(),
});

// =============================================================================
// Type exports for validated requests
// =============================================================================

export type GetSubdivisionsQuery = z.infer<typeof getSubdivisionsQuerySchema>;
export type GetGeometryQuery = z.infer<typeof getGeometryQuerySchema>;
export type SearchQuery = z.infer<typeof searchQuerySchema>;

/**
 * `GET /api/admin/image-proxy`: the picture to fetch. The proxy fetches on an
 * admin's word from a query string, so the host rule is the one every
 * server-side picture fetch shares (`pictureFetchUrl`, #706): the two Commons
 * hosts, matched exactly — a suffix match would admit any `*.wikimedia.org` /
 * `*.wikipedia.org` host. A refused first address is a 400; `fetchPicture`
 * holds every hop after it.
 */
export const imageProxyQuerySchema = z.object({ url: commonsFileUrlSchema });
