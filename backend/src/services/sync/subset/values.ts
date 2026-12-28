/**
 * How the live query service writes the values the syncs compare, made from
 * the subset's compact entities (#1459, ADR-0105): which statements `wdt:`
 * reads, which of them still stand, and the spellings of a picture, an
 * English article, a coordinate and a year. A value spelled otherwise than
 * WDQS spells it would read as a change on every row of every run, with one
 * exception kept on purpose: a year before the common era (`yearOf`).
 */

import { isWorldHeritageCentreUrl } from '@tyr/shared/links';
import { ATTRIBUTION_QUALIFIER_PROPERTIES } from '@tyr/shared/makers';
import { commonsPictureUrl } from '@tyr/shared/pictures';
import type { CompactStatement, CompactValue } from '../../dumps/wikidata/compactEntity.js';
import { preferredPicture } from '../wikidataUtils.js';

/**
 * The statements `wdt:` reads: the preferred ones where there are any, the
 * normal ones otherwise, never a deprecated one. An unknown or no value
 * counts in choosing the rank, as it does for WDQS.
 */
export function bestStatements(statements: CompactStatement[] | undefined): CompactStatement[] {
  const all = statements ?? [];
  const preferred = all.filter(statement => statement.rank === 'preferred');
  return preferred.length ? preferred : all.filter(statement => statement.rank === undefined);
}

/**
 * The normal-rank statements a preferred one outranks, which `wdt:` does not
 * read: still true of the item, only not its main value. The Column of Marcus
 * Aurelius is a victory column by preference and a statue at normal rank.
 */
export function outrankedStatements(statements: CompactStatement[] | undefined): CompactStatement[] {
  const all = statements ?? [];
  return all.some(statement => statement.rank === 'preferred') ? all.filter(statement => statement.rank === undefined) : [];
}

/** A value Wikidata records as *no value*, which WDQS writes as no triple at all. */
export function isNoValue(value: CompactValue): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && value.novalue === true;
}

/**
 * Whether a statement carries an end time (`pq:P582`): an end time of no value
 * is none, since WDQS writes it as `wdno:P582` rather than a `pq:` triple, and
 * `FILTER NOT EXISTS { ?st pq:P582 ?ended }` keeps the statement.
 */
export function hasEnded(statement: CompactStatement): boolean {
  return (statement.qualifiers?.P582 ?? []).some(value => !isNoValue(value));
}

/** The best statements that still hold: none carries an end time, as `standing` in the live kit asks. */
export function standingStatements(statements: CompactStatement[] | undefined): CompactStatement[] {
  return bestStatements(statements).filter(statement => !hasEnded(statement));
}

/** The item a value names, or null for a value that is no item id. */
export function itemOf(value: CompactValue): string | null {
  return typeof value === 'string' && /^Q\d+$/.test(value) ? value : null;
}

/** Every item the given statements name, in their order. */
export function itemsOf(statements: CompactStatement[]): string[] {
  return statements.map(statement => itemOf(statement.value)).filter((id): id is string => id !== null);
}

/** The items a statement's qualifiers of `properties` name, in the properties' order. */
export function qualifierItemsOf(statement: CompactStatement, properties: readonly string[]): string[] {
  return properties.flatMap((property) => (statement.qualifiers?.[property] ?? []).map(itemOf))
    .filter((id): id is string => id !== null);
}

/** What a maker statement says of how sure it is (`makerStanding`). */
export const natureOf = (statement: CompactStatement): string[] => qualifierItemsOf(statement, ATTRIBUTION_QUALIFIER_PROPERTIES);

/**
 * Every picture of an item's best-ranked `P18` statements, as `commonsPictureUrl` writes them,
 * deduplicated and in URL order, the order `preferredPicture` keeps the first of (#1778).
 */
export function picturesOf(statements: CompactStatement[] | undefined): string[] {
  const urls = bestStatements(statements).map(s => textOf(s.value)).filter((f): f is string => f !== null).map(commonsPictureUrl);
  // By UTF-16 code unit, the order `preferredPicture`'s `<` compares in.
  return [...new Set(urls)].sort();
}

/** The one picture a run keeps of an item's best `P18` statements: `preferredPicture`'s fold of `picturesOf`; null without one. */
export function pictureOf(statements: CompactStatement[] | undefined): string | null {
  return picturesOf(statements).reduce<string | null>((kept, url) => preferredPicture(kept, url), null);
}

/** One `P856` address of an item, null where the statement holds none, whether it carries an end time, and the languages it says it is in (`P407`). */
export interface StatedWebsite { url: string | null; ended: boolean; languages: readonly string[] }

/** English as a statement names it: the language, and its American, British, Canadian and Australian forms. */
const ENGLISH: ReadonlySet<string> = new Set(['Q1860', 'Q7976', 'Q7979', 'Q44676', 'Q44679']);

/**
 * The official websites among an item's best-ranked `P856` addresses, the one
 * a reader takes where nothing is held yet in front and the rest in the order
 * given: all but the World Heritage Centre's, whose page about a site is never
 * the place's own website. One with an end time counts only where all of them
 * have ended: the Nixon Library's old address (Q1754354) has, and gives way to
 * the one that still stands. The one rule every reader of a website applies,
 * whichever way it reads the item.
 *
 * The one in front is the first given, unless that says it is in another
 * language and one of the rest says it is in English: the Channel Tunnel's
 * (Q10257) are French, Dutch and English, in that order. A first address that
 * says no language stays in front: Chepstow Castle's is its own page, and the
 * English one after it is the page of the museum in the town.
 */
function officialWebsitesOf(addresses: readonly StatedWebsite[]): string[] {
  const official = addresses.filter(({ url }) => url && !isWorldHeritageCentreUrl(url));
  const standing = official.filter(({ ended }) => !ended);
  const counted = standing.length ? standing : official;
  const english = counted[0]?.languages.length
    ? counted.find(({ languages }) => languages.some(language => ENGLISH.has(language))) : undefined;
  return (english ? [english, ...counted.filter(address => address !== english)] : counted).map(({ url }) => url!);
}

/** The one of them a reader takes where nothing is held yet: the one in front; null where there is none. */
export function officialWebsiteOf(addresses: readonly StatedWebsite[]): string | null {
  return officialWebsitesOf(addresses)[0] ?? null;
}

/** Every official website an item of the subset states at its best rank (`P856`), as `officialWebsitesOf` orders them. */
export function websitesOf(statements: CompactStatement[] | undefined): string[] {
  return officialWebsitesOf(bestStatements(statements).map(statement => ({
    url: textOf(statement.value), ended: hasEnded(statement), languages: qualifierItemsOf(statement, ['P407']),
  })));
}

/** The official website an item of the subset states (`P856`), as `officialWebsiteOf` chooses it. */
export function websiteOf(statements: CompactStatement[] | undefined): string | null {
  return websitesOf(statements)[0] ?? null;
}

/**
 * A Wikipedia article's URL as WDQS writes it (`schema:about`): spaces as
 * underscores, escaped as MediaWiki's `wfUrlencode` escapes a title, which
 * leaves `;:@$!*(),/~` as they are. English unless `host` names another
 * edition (`de`, `be-tarask`).
 */
export function articleUrl(title: string, host = 'en'): string {
  const escaped = encodeURIComponent(title.replace(/ /g, '_'))
    .replace(/'/g, '%27')
    .replace(/%3B|%40|%24|%21|%2A|%28|%29|%2C|%2F|%7E|%3A/gi, code => decodeURIComponent(code));
  return `https://${host}.wikipedia.org/wiki/${escaped}`;
}

const EARTH = 'http://www.wikidata.org/entity/Q2';

/** A coordinate as WDQS writes it (WKT), its globe in front where it is not the Earth. */
export function wktOf(value: CompactValue): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { latitude, longitude, globe } = value as { latitude?: number; longitude?: number; globe?: string };
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  const point = `Point(${longitude} ${latitude})`;
  return globe && globe !== EARTH ? `<${globe}> ${point}` : point;
}

/**
 * The item's own year of a time value, before the common era negative: the Lion
 * Capital of Ashoka's `-0250` is -250. WDQS's `YEAR()` adds one to such a year
 * where the date has year precision or finer (-249 there), and leaves a coarser one as
 * it is (Yazılıkaya's century-precision -1300); the item's own is the one a
 * reader is told, and migration 106 brought the stored years to it (#1531).
 * Null for anything else.
 */
export function yearOf(value: CompactValue): number | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const time = (value as { time?: string }).time;
  const match = typeof time === 'string' ? /^([+-])(\d+)-/.exec(time) : null;
  if (!match) return null;
  const year = Number(match[2]);
  return match[1] === '-' ? -year : year;
}

/** A string value, or null. */
export function textOf(value: CompactValue): string | null {
  return typeof value === 'string' ? value : null;
}
