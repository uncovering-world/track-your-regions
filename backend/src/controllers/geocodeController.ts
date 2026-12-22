/**
 * Geocode Controller — Proxies to Nominatim for place search,
 * and provides Wikidata image suggestion for experience creation: the item a
 * new place most likely is, with its picture and its own coordinate.
 *
 * Nominatim is asked through `services/nominatim.ts`, which holds its usage
 * policy for the whole process: one request a second, answers cached, no
 * retry after a refusal. The search is started by an explicit action on the
 * screen, never as the curator types: the policy forbids auto-complete.
 */

import { z } from 'zod/v4';
import { readActionApiAnswer, wikiMap } from '../services/actionApiAnswer.js';
import { ANSWER_MEGABYTES, readJsonAnswer } from '../services/outsideAnswer.js';
import { actionApiFetch } from '../services/wikimediaApi.js';
import type { ImageSuggestion, PlaceSearch } from '../api/responses/geocode.js';
import { badRequest, failure, notFound } from '../middleware/errorHandler.js';
import type { geocodeSearchQuerySchema, suggestImageQuerySchema } from '../types/index.js';
import { userAgent } from '../config/userAgent.js';
import { NominatimError, searchNominatim } from '../services/nominatim.js';
import { passedStatus, unreachedStatus } from '../services/outsideStatus.js';
import { sparqlAnswerSchema, WIKIDATA_ENDPOINT, type SparqlBinding } from '../services/sync/wikidataUtils.js';

// No bot marker: both lookups here run while a curator waits on the dialog.
const USER_AGENT = userAgent();
/**
 * How long each of this file's two lookups may take **in total** — every request it
 * makes to somebody else, not each one separately. Both numbers are statements about
 * the person waiting rather than about the query: Wikidata's own hard deadline is 60 s
 * and Nominatim's is longer still, and a suggestion arriving after either has been
 * given up on, in a dialog that is likely already closed.
 *
 * The image lookup gets the longer one because it is up to three layers deep and a
 * curator has asked for it and knows they are waiting; place search is one request
 * a curator asked for and is waiting on, where ten seconds is already past useful.
 */
const IMAGE_LOOKUP_TIMEOUT_MS = 20000;
const PLACE_SEARCH_TIMEOUT_MS = 10000;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function searchPlaces(
  { query: { q, limit } }: { query: z.output<typeof geocodeSearchQuerySchema> },
): Promise<PlaceSearch> {
  let places;
  try {
    places = await searchNominatim(q, {
      limit, extratags: true, userAgent: USER_AGENT, signal: AbortSignal.timeout(PLACE_SEARCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof NominatimError) throw failure('Nominatim request failed', passedStatus(error.status));
    console.error('Nominatim search error:', error);
    throw failure('Geocode search failed', unreachedStatus(error));
  }
  return {
    results: places.map((item) => ({
      display_name: item.display_name,
      lat: parseFloat(item.lat),
      lng: parseFloat(item.lon),
      type: item.type ?? '',
      wikidataId: item.extratags?.wikidata ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// Image suggestion — layered Wikidata lookup
// ---------------------------------------------------------------------------

/** The query service throttled this client: the layer that asked it finds nothing. */
class WikidataThrottled extends Error {}

/**
 * Execute a SPARQL query against Wikidata with retry for transient errors.
 *
 * Deliberately *not* the collectors' shared client (`services/sync/wikidataUtils.ts`).
 * That one is built for a run nobody
 * is watching: it waits out a `Retry-After` against a budget the whole run shares, and
 * is right to spend minutes doing it. Here a curator is holding a dialog open waiting
 * for a suggestion, and a wait that long is a wait they would read as a hang.
 *
 * The deadline arrives from the caller rather than being made here, and it is the one
 * the whole request shares: a ceiling on this function alone would leave the retries
 * bounded and the lookup around them not, and this is one of three layers. Until it
 * existed there was no ceiling anywhere — `fetch` carried no signal, so a socket
 * Wikidata never closed held the curator's request open for as long as the socket lived.
 */
async function sparqlQuery(query: string, signal: AbortSignal, retries = 2): Promise<SparqlBinding[]> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const response = await fetch(WIKIDATA_ENDPOINT, {
      signal,
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/sparql-results+json',
        'User-Agent': USER_AGENT,
      },
      body: `query=${encodeURIComponent(query)}`,
    });

    if (!response.ok) {
      // A 429 is the query service throttling us, and it says when to come back
      // in `Retry-After` — later than a dialog can wait. So it is not retried:
      // the layer that asked finds nothing, rather than sending a retry the
      // service asked us not to send (the API page's § Rate limits, as
      // `docs/tech/external-services.md` § Wikidata Query Service records it).
      if (attempt < retries && response.status >= 500) {
        const backoff = (attempt + 1) * 3000;
        await delay(backoff);
        continue;
      }
      if (response.status === 429) throw new WikidataThrottled('Wikidata SPARQL error 429');
      throw new Error(`Wikidata SPARQL error ${response.status}`);
    }

    const data = await readJsonAnswer(response, {
      service: 'Wikidata', schema: sparqlAnswerSchema, megabytes: ANSWER_MEGABYTES.curatorQuestion,
    });
    return data.results.bindings;
  }
  throw new Error('SPARQL query failed after all retries');
}

/** Convert a Wikimedia Commons filename to a Special:FilePath URL */
function filePathUrl(filename: string): string {
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(filename)}`;
}

/** One statement of an item; what its value holds depends on the property and is tested where it is read. */
const statementSchema = z.object({
  rank: z.string().optional(),
  mainsnak: z.object({ datavalue: z.object({ value: z.unknown().optional() }).optional() }),
});
type Statement = z.output<typeof statementSchema>;

/** An item's own page of data, as far as a suggestion reads it. */
const itemAnswerSchema = z.object({
  entities: z.record(z.string(), z.object({
    labels: wikiMap(z.object({ en: z.object({ value: z.string() }).optional() }).optional()),
    descriptions: wikiMap(z.object({ en: z.object({ value: z.string() }).optional() }).optional()),
    claims: wikiMap(z.object({
      P18: z.array(statementSchema).optional(), P625: z.array(statementSchema).optional(),
    }).optional()),
    sitelinks: wikiMap(z.object({ enwiki: z.object({ title: z.string().optional(), url: z.string().optional() }).optional() }).optional()),
  })),
});

/** The items a name finds. */
const nameSearchAnswerSchema = z.object({ search: z.array(z.object({ id: z.string() })) });

/** Wikidata's item for the Earth: the globe of a coordinate on it. */
const EARTH = 'http://www.wikidata.org/entity/Q2';

/**
 * The item's own coordinate location (P625), at its best rank: a preferred
 * statement over a normal one, never a deprecated one. Only a point on the
 * Earth is answered — a lunar crater's coordinate (Tycho, Q631696) is as valid
 * a statement as a bridge's, and would put the crater in the South Atlantic.
 */
function earthCoordinateOf(statements: Statement[] | undefined): { lat: number; lng: number } | undefined {
  const ranked = statements?.filter((s) => s.rank !== 'deprecated') ?? [];
  const best = ranked.find((s) => s.rank === 'preferred') ?? ranked[0];
  const value = best?.mainsnak.datavalue?.value as { latitude?: unknown; longitude?: unknown; globe?: unknown } | undefined;
  if (!value || value.globe !== EARTH) return undefined;
  const { latitude, longitude } = value;
  if (typeof latitude !== 'number' || typeof longitude !== 'number' || !isValidLatLng(latitude, longitude)) return undefined;
  return { lat: latitude, lng: longitude };
}

/** What the lookups read off one item. */
interface ItemFacts {
  imageUrl: string;
  entityLabel: string;
  description?: string;
  wikipediaUrl?: string;
  coordinates?: { lat: number; lng: number };
}

/**
 * Layer 1: Direct Wikidata entity lookup by QID → P18 (image), and the item's
 * coordinate (P625) with it
 */
async function lookupByQid(qid: string, signal: AbortSignal): Promise<ItemFacts | null> {
  const url = `https://www.wikidata.org/wiki/Special:EntityData/${qid}.json`;
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal,
  });
  if (!response.ok) return null;

  const data = await readJsonAnswer(response, {
    service: 'Wikidata', schema: itemAnswerSchema, megabytes: ANSWER_MEGABYTES.oneItem,
  });

  const entity = data.entities[qid];
  if (!entity) return null;

  const imageClaim = entity.claims?.P18?.[0];
  const filename = imageClaim?.mainsnak?.datavalue?.value;
  if (typeof filename !== 'string') return null;

  const label = entity.labels?.en?.value ?? qid;
  const description = entity.descriptions?.en?.value;

  // Extract English Wikipedia URL from sitelinks
  const enwiki = entity.sitelinks?.enwiki;
  const wikipediaUrl = enwiki?.url ?? (enwiki?.title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(enwiki.title.replace(/ /g, '_'))}` : undefined);

  return {
    imageUrl: filePathUrl(filename), entityLabel: label, description, wikipediaUrl,
    coordinates: earthCoordinateOf(entity.claims?.P625),
  };
}

/**
 * Layer 2: SPARQL spatial search — find nearby entities with images, within 2 km.
 *
 * A distance filter rather than `wikibase:around`, which the QLever-backed
 * service does not have (#3099): its spatial index answers the filter, and
 * `geof:distance` always returns kilometres there, taking no unit.
 */
async function lookupBySpatial(lat: number, lng: number, signal: AbortSignal): Promise<{ imageUrl: string; entityLabel: string; wikidataId: string; description?: string } | null> {
  const query = `
    SELECT ?item ?itemLabel ?itemDescription ?image WHERE {
      ?item wdt:P625 ?loc .
      BIND(geof:distance("Point(${lng} ${lat})"^^geo:wktLiteral, ?loc) AS ?dist)
      FILTER(?dist <= 2)
      ?item wdt:P18 ?image .
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
    }
    ORDER BY ?dist
    LIMIT 5
  `;

  const bindings = await sparqlQuery(query, signal);
  if (bindings.length === 0) return null;

  const first = bindings[0];
  const imageUrl = first.image?.value;
  const label = first.itemLabel?.value ?? '';
  const description = first.itemDescription?.value;
  const itemUri = first.item?.value ?? '';
  const qid = itemUri.replace('http://www.wikidata.org/entity/', '');

  if (!imageUrl) return null;
  return { imageUrl, entityLabel: label, wikidataId: qid, description };
}

/**
 * Layer 3: Name search via wbsearchentities → check P18
 */
async function lookupByName(name: string, signal: AbortSignal): Promise<ItemFacts & { wikidataId: string } | null> {
  const url = new URL('https://www.wikidata.org/w/api.php');
  url.searchParams.set('action', 'wbsearchentities');
  url.searchParams.set('search', name);
  url.searchParams.set('language', 'en');
  url.searchParams.set('limit', '3');
  url.searchParams.set('format', 'json');

  const response = await actionApiFetch(url.toString(), {
    headers: { 'User-Agent': USER_AGENT },
    signal,
  }, {});
  if (!response.ok) return null;

  const data = await readActionApiAnswer(response, {
    service: 'Wikidata', schema: nameSearchAnswerSchema, megabytes: ANSWER_MEGABYTES.actionApi,
  });

  for (const entity of data.search) {
    const result = await lookupByQid(entity.id, signal);
    if (result) {
      return { ...result, wikidataId: entity.id };
    }
    await delay(500); // Be polite between entity fetches
  }
  return null;
}

function isValidLatLng(lat: number | undefined, lng: number | undefined): lat is number {
  return lat != null && lng != null
    && !isNaN(lat) && !isNaN(lng)
    && isFinite(lat) && isFinite(lng)
    && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

async function suggestByQid(wikidataId: string | undefined, signal: AbortSignal): Promise<ImageSuggestion | null> {
  if (!wikidataId || !/^Q\d+$/.test(wikidataId)) return null;
  const result = await lookupByQid(wikidataId, signal);
  if (!result) return null;
  return {
    imageUrl: result.imageUrl,
    source: 'wikidata_direct',
    entityLabel: result.entityLabel,
    description: result.description,
    wikipediaUrl: result.wikipediaUrl,
    coordinates: result.coordinates,
    wikidataId,
  };
}

async function suggestBySpatial(
  lat: number | undefined,
  lng: number | undefined,
  signal: AbortSignal,
): Promise<ImageSuggestion | null> {
  if (!isValidLatLng(lat, lng)) return null;
  // A throttled query service is a reason to skip this layer, not to give up:
  // the name layer reads Wikidata's own API, which that throttle does not cover.
  const result = await lookupBySpatial(lat, lng as number, signal).catch((err: unknown) => {
    if (err instanceof WikidataThrottled) return null;
    throw err;
  });
  if (!result) return null;
  // Spatial search doesn't include sitelinks; fetch Wikipedia URL via QID follow-up.
  //
  // Failing it costs the link and nothing else — the line below already treats the link
  // as optional — so it is caught here rather than allowed to leave with the picture.
  // The shared deadline made that a live case rather than a theoretical one: the spatial
  // query is the slow half of this layer, so a follow-up that starts at eighteen seconds
  // has two to abort in, and letting it throw would turn a suggestion the server was
  // holding into a 500 that `AddExperienceDialog` reports as "no image found".
  const entityData = result.wikidataId
    ? await lookupByQid(result.wikidataId, signal).catch((err: unknown) => {
      console.warn('[Geocode] Wikipedia link lookup failed for', result.wikidataId, err);
      return undefined;
    })
    : undefined;
  return {
    imageUrl: result.imageUrl,
    source: 'wikidata_spatial',
    entityLabel: result.entityLabel,
    description: result.description,
    wikipediaUrl: entityData?.wikipediaUrl,
    coordinates: entityData?.coordinates,
    wikidataId: result.wikidataId,
  };
}

async function suggestByName(name: string | undefined, signal: AbortSignal): Promise<ImageSuggestion | null> {
  if (!name) return null;
  const result = await lookupByName(name, signal);
  if (!result) return null;
  return {
    imageUrl: result.imageUrl,
    source: 'wikidata_search',
    entityLabel: result.entityLabel,
    description: result.description,
    wikipediaUrl: result.wikipediaUrl,
    coordinates: result.coordinates,
    wikidataId: result.wikidataId,
  };
}

/**
 * GET /api/geocode/suggest-image
 * Layered Wikidata image lookup for experience creation.
 */
export async function suggestImage(
  { query: { name, lat, lng, wikidataId } }: { query: z.output<typeof suggestImageQuerySchema> },
): Promise<ImageSuggestion> {
  if (!name && !wikidataId && (lat == null || lng == null)) {
    throw badRequest('Provide at least one of: name, wikidataId, or lat+lng');
  }

  let suggestion: ImageSuggestion | null = null;
  try {
    // One deadline for the walk, made here and shared by every layer: a curator asked
    // one question, and three layers each free to take as long as they like is what
    // they experience as one lookup that never comes back.
    const signal = AbortSignal.timeout(IMAGE_LOOKUP_TIMEOUT_MS);
    const layers = [
      () => suggestByQid(wikidataId, signal),
      () => suggestBySpatial(lat, lng, signal),
      () => suggestByName(name, signal),
    ];
    for (const layer of layers) {
      suggestion = await layer();
      if (suggestion) break;
    }
  } catch (error) {
    console.error('Image suggestion error:', error);
    throw failure('Image suggestion failed', unreachedStatus(error));
  }
  if (!suggestion) throw notFound('No image found');
  return suggestion;
}
