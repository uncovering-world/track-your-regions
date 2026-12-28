/**
 * The one grammar for the app's addresses (#644, ADR-0034).
 *
 *   /                                       map, default world view
 *   /wv/5                                   map, world view 5
 *   /wv/5/r/6737-europe                     map, region 6737 selected
 *   /wv/5/r/6737-europe/e/1234-stonehenge   map, card 1234 open in the explore panel
 *   /wv/5?kind=5                            map, no region: that kind across the world
 *   /discover[/wv/5[/r/7120-france[/e/9]]][?kind=1]
 *
 * What names a resource — the world view, the region, the open card — is a
 * path segment, because it must survive being pasted into another browser.
 * View state a visitor set deliberately is a query parameter; today that is the
 * kind — Discover's open list, and what the map's world layer draws where no
 * region is selected (`namesAKind`). Ids decide and slugs decorate: a segment is digits
 * followed by `-` or its end, and whatever follows that `-` is ignored — so a
 * renamed region keeps every link that was ever shared, and `useAppAddress`
 * rewrites the slug in place once the name is known. Deliberately stricter than
 * a bare `parseInt`, which would read `6737europe` as 6737 and accept a segment
 * nothing here ever wrote; see `readId`.
 *
 * Parsing and building live here together, with a round-trip test, so a
 * parameter cannot be added in one direction only.
 *
 * `parseReviewUrl`/`buildReviewUrl`, further down, are a sibling grammar for
 * `/review` — a page that is not a place (`review` is in `NOT_A_PLACE`, so
 * `parseAppUrl` answers null for it) but whose list state is still an address,
 * per ADR-0051 decision 5.
 */

import { QueueKind, WaitingSub } from '../api/client.generated';
import { ROW_KINDS } from '../components/curation/queueRowTypes';

export type AppMode = 'map' | 'discover';

export interface AppAddress {
  mode: AppMode;
  /** `null` is the default world view, which writes no segment. */
  worldViewId: number | null;
  regionId: number | null;
  /** Only meaningful under a region; dropped by `buildAppUrl` without one. */
  experienceId: number | null;
  /**
   * One part of the open card's object, whose own card replaces the object's
   * (#1271). Only meaningful under a card; dropped by `buildAppUrl` without one.
   */
  pointId: number | null;
  /**
   * Discover's open kind list, under a region; on the map, what the world
   * layer draws while no region is selected (#910). `namesAKind` is the rule,
   * and the kind is dropped wherever it does not hold.
   */
  kindId: number | null;
}

/** Route prefixes that are pages of their own, not places on the map. */
const NOT_A_PLACE = ['account', 'admin', 'review', 'auth', 'verify-email', 'reset-password', 'privacy', 'legal-notice'];

const SLUG_MAX = 60;

/**
 * Whether `?kind=` says anything at this address — the one rule the parse and
 * the build both read, so the parameter cannot be written where it would not be
 * read back.
 *
 * The two modes ask for it at opposite ends of the tree. A Discover card opens
 * inside its kind's list, which is a list *of a region*, so the kind is
 * meaningful exactly where a region is named. On the map a kind names what the
 * **world** layer draws (#910) — every place of one kind across the whole
 * world, or of all kinds — and that layer exists only while no region is
 * selected: choosing one hands the map back to that region's own markers.
 */
function namesAKind(mode: AppMode, regionId: number | null): boolean {
  return mode === 'discover' ? regionId !== null : regionId === null;
}

/**
 * A positive integer, or null. Segments and parameters are untrusted text:
 * `parseInt('12abc')` would read 12, and a leading slug like `europe-6737` must
 * not read as anything at all.
 */
function readId(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = /^(\d+)(?:-|$)/.exec(raw);
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/** Lowercase ASCII from a name, or '' where there is none to be had. */
export function slugify(name: string): string {
  const slug = trimDashes(
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-'),
  );
  return slug.length <= SLUG_MAX ? slug : trimDashes(slug.slice(0, SLUG_MAX));
}

/** A loop rather than `/^-+|-+$/`, which the lint reads as super-linear. */
function trimDashes(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && text[start] === '-') start += 1;
  while (end > start && text[end - 1] === '-') end -= 1;
  return text.slice(start, end);
}

/**
 * Reads an address, or `null` for a page that is not a place. A segment that
 * does not parse ends the reading there — everything after it is absent, never
 * guessed — and the caller's canonical rewrite tidies the address bar.
 */
export function parseAppUrl(pathname: string, search: string): AppAddress | null {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length > 0 && NOT_A_PLACE.includes(segments[0])) return null;

  const params = new URLSearchParams(search);
  let i = 0;
  const mode: AppMode = segments[0] === 'discover' ? 'discover' : 'map';
  if (mode === 'discover') i += 1;

  let worldViewId: number | null = null;

  if (segments[i] === 'wv') {
    worldViewId = readId(segments[i + 1]);
    i += 2;
  } else {
    // The form every link carried before the path did (#644): honoured on the
    // way in, and rewritten by `legacyRedirect` on the way out.
    worldViewId = readId(params.get('wv'));
  }

  const { regionId, experienceId, pointId } = worldViewId === null
    ? { regionId: null, experienceId: null, pointId: null }
    : readPlace(segments, i);

  // `cat` is Discover's spelling of the parameter until #819; a link shared
  // before it still opens the list. The map's world layer is younger than the
  // rename, so no address has ever carried `?cat=` to it.
  const legacyKind = mode === 'discover' ? params.get('cat') : null;
  const kindId = namesAKind(mode, regionId) ? readId(params.get('kind') ?? legacyKind) : null;

  return { mode, worldViewId, regionId, experienceId, pointId, kindId };
}

/**
 * The region, the card and the part a path names after its world view, each
 * only under the one before it: `r/<id>`, then `e/<id>`, then `p/<id>`.
 */
function readPlace(segments: string[], from: number): Pick<AppAddress, 'regionId' | 'experienceId' | 'pointId'> {
  const under = (key: string, at: number, parent: number | null): number | null =>
    parent !== null && segments[at] === key ? readId(segments[at + 1]) : null;
  const regionId = under('r', from, 0);
  const experienceId = under('e', from + 2, regionId);
  const pointId = under('p', from + 4, experienceId);
  return { regionId, experienceId, pointId };
}

/**
 * Writes an address. Names are optional decoration: given, they hang a slug on
 * the id; withheld or slugging to nothing, the id stands alone.
 */
export function buildAppUrl(
  address: AppAddress,
  names?: { region?: string | null; experience?: string | null; point?: string | null },
): string {
  const parts: string[] = [];
  if (address.mode === 'discover') parts.push('discover');

  let regionId: number | null = null;
  if (address.worldViewId !== null) {
    parts.push('wv', String(address.worldViewId));
    if (address.regionId !== null) {
      regionId = address.regionId;
      parts.push('r', withSlug(address.regionId, names?.region));
      if (address.experienceId !== null) {
        parts.push('e', withSlug(address.experienceId, names?.experience));
        if (address.pointId !== null) {
          parts.push('p', withSlug(address.pointId, names?.point));
        }
      }
    }
  }

  const path = `/${parts.join('/')}`;
  // `regionId`, not `address.regionId`: a region the path did not write — one
  // named under the default world view, which writes no `wv` segment — is not
  // in the address, so the kind is read back as the world layer's.
  const query = namesAKind(address.mode, regionId) && address.kindId !== null
    ? `?kind=${address.kindId}`
    : '';
  return `${path}${query}`;
}

/**
 * The address of one card under the page's own region, to send someone (#1192):
 * the region the page names, the card's id with its slug, and no part. Null
 * where the page names no region of a world view — the default view writes no
 * segment, so no address there could name the card.
 */
export function cardUrl(pathname: string, search: string, card: { id: number; name: string }): string | null {
  const address = parseAppUrl(pathname, search);
  if (!address || address.worldViewId === null || address.regionId === null) return null;
  return buildAppUrl(
    { ...address, experienceId: card.id, pointId: null },
    { region: slugsOf(pathname).region, experience: card.name },
  );
}

function withSlug(id: number, name: string | null | undefined): string {
  const slug = name ? slugify(name) : '';
  return slug ? `${id}-${slug}` : String(id);
}

/**
 * The slugs an address carries, '' where a segment has none. What `go` reads
 * so that a write naming only the card does not strip the region's slug.
 */
export function slugsOf(pathname: string): { region: string; experience: string; point: string } {
  const segments = pathname.split('/').filter(Boolean);
  const after = (key: string): string => {
    const at = segments.indexOf(key);
    const segment = at === -1 ? undefined : segments[at + 1];
    if (!segment || readId(segment) === null) return '';
    const dash = segment.indexOf('-');
    return dash === -1 ? '' : segment.slice(dash + 1);
  };
  return { region: after('r'), experience: after('e'), point: after('p') };
}

/**
 * Where a legacy `?wv=` address should be sent, or `null` where the address is
 * already canonical or is not a place at all.
 */
export function legacyRedirect(pathname: string, search: string): string | null {
  const params = new URLSearchParams(search);
  if (!params.has('wv')) return null;
  const address = parseAppUrl(pathname, search);
  if (!address) return null;
  return buildAppUrl(address);
}

/**
 * The review page's list state (ADR-0051 decision 5): order, search, the
 * filter set and the selected row are `/review`'s address, as query
 * parameters — `review` is in `NOT_A_PLACE`, so `parseAppUrl` answers null for
 * it, and this pair is a sibling to `parseAppUrl`/`buildAppUrl` rather than an
 * extension of them: no path segments, only query parameters, in the words
 * `GET /api/experiences/review/queue` already reads (`q`, `sort`, `source`,
 * `kind`, `region`, `run`, `aside`, and `row` for the selected card, which the
 * first read of a list sends as the queue's `row` so a link opens on its page, #843),
 * and two of the page's own: `view` for the tab open (#2282) and the queue drawn
 * on a map rather than as a list (#2477), and `crowd` for the crowded city's group
 * the *Crowded cities* tab shows, read only on that tab.
 */
export interface ReviewAddress {
  /** '' when absent. Trimmed and capped at 100 characters — the API's own `q` limit, enforced on both the read and the write. */
  q: string;
  /** Default 'date'; written only when 'question'. */
  sort: 'date' | 'question';
  /** ?source=1,3 */
  sourceIds: number[];
  /** ?kind=arrival,refused — the API's own words, in the order given. */
  kinds: string[];
  /** ?region=6737 | none */
  regionId: number | 'none' | null;
  /** ?run=98 */
  runId: number | null;
  /** ?aside=show */
  showAside: boolean;
  /** ?row=waiting:11586 — `${kind}:${id}`, the QueueRow key. */
  row: string | null;
  /**
   * ?view=crowded — the tab open, or ?view=map — the queue's tab with its questions on a map
   * rather than listed (#2477). `questions`, the queue as a list, is the default and writes nothing.
   */
  view: 'questions' | 'map' | 'crowded';
  /** ?crowd=7-9-square — the crowded city's group open on that tab (`crowdKeyOf`); null on the queue's tab. */
  crowd: string | null;
  /**
   * ?place=4412 — the place open in its own circle, by its membership (#2358); null in the region's list.
   * On its own, without `crowd`, it is how a review card or a curation dialog opens the tab (#2487):
   * the tab reads the place's group and writes it in.
   */
  crowdPlace: number | null;
}

export const EMPTY_REVIEW: ReviewAddress = {
  q: '',
  sort: 'date',
  sourceIds: [],
  kinds: [],
  regionId: null,
  runId: null,
  showAside: false,
  row: null,
  view: 'questions',
  crowd: null,
  crowdPlace: null,
};

/**
 * Whether anything narrows the list — the five parameters *Clear all* clears.
 *
 * Not `sort` and not `aside`: an order shows the same questions in another
 * arrangement, and showing the set-aside rows adds rather than narrows. Two
 * surfaces ask this — the toolbar, to offer *Clear all*, and the page, to tell
 * "nothing matches" from "nothing waiting" — and a second copy of the list of
 * parameters is what would drift when a sixth filter arrives.
 */
export function isFilteredReview(a: ReviewAddress): boolean {
  return a.q !== '' || a.sourceIds.length > 0 || a.kinds.length > 0
    || a.regionId !== null || a.runId !== null;
}

const REVIEW_Q_MAX = 100;

/**
 * The search text as the address holds it: trimmed, and capped at the API's own limit.
 *
 * Exported because the toolbar has to ask the same question the parse answers. Its box
 * reports what was typed and then follows the address back; comparing the two against
 * *half* of this rule — the trim alone — rewrites the box mid-typing, eating the trailing
 * space of `Cologne ` or the tail of a pasted 101-character search, and moving the caret
 * to the end of a controlled input as it goes. One rule in one place, so the trim and the
 * cap cannot drift apart.
 */
export function normaliseReviewQ(raw: string): string {
  return raw.trim().slice(0, REVIEW_Q_MAX);
}

/**
 * The API's own words for a question's kind, read from the client generated off the queue's
 * schema, so a kind the queue gains is read here the day it ships. `waiting` itself is left
 * out: the Question chip offers the three sub-kinds it groups, never the group.
 */
const REVIEW_KIND_WORDS = new Set<string>([
  ...Object.values(QueueKind).filter(k => k !== QueueKind.waiting), ...Object.values(WaitingSub),
]);

/**
 * The list kinds a `row` can name (`ROW_KINDS`) — `waiting` is the grouped gated row.
 *
 * The *list's* words, not the API's, which differ in one: `row` carries a `QueueRow` key
 * (`queueRows.ts`), and the row a `?kind=conflict` filter leaves is keyed `conflicts:88`.
 * They are different parameters naming different things — a question kind to filter by, and
 * a row on the page — and matching the API's word here would produce a `row` the page can
 * never find.
 */
const REVIEW_ROW_KINDS: ReadonlySet<string> = new Set(ROW_KINDS);
const REVIEW_ROW = /^([a-z-]+):(-?\d+)$/;

/**
 * A crowded city's group as the address names it: its leaf region (`none` for
 * arrivals no world view places), its kind and its type, which may itself hold
 * a hyphen (`bell-tower`) or a space between words (`holy site`, Places of
 * worship's) and is left off where the group has none — `7-9-square`,
 * `8-4-holy site`, `none-4`. The address carries the space encoded
 * (`buildReviewUrl`).
 */
export function crowdKeyOf(group: CrowdGroupRef): string {
  const type = group.type ? `-${group.type}` : '';
  return `${group.regionId ?? 'none'}-${group.kindId}${type}`;
}

/** A crowded city's group: its region (null for the places no region places), its kind and its type. */
export interface CrowdGroupRef { regionId: number | null; kindId: number; type: string | null }

/**
 * The group a key names (`crowdKeyOf`), so an address opens its region's list
 * whether or not the list of groups holds it (#2358); null for one the
 * address grammar does not read.
 */
export function crowdGroupOf(key: string | null): CrowdGroupRef | null {
  const read = readCrowd(key);
  const head = read === null ? null : CROWD_HEAD.exec(read);
  if (read === null || !head) return null;
  const [region, kind] = head[0].split('-');
  const type = read.slice(head[0].length + 1);
  return { regionId: region === 'none' ? null : Number(region), kindId: Number(kind), type: type === '' ? null : type };
}

/**
 * A group's region and kind, then its type where it has one, each word of it
 * apart: read in parts, so no regex nests a quantifier. Words are separated by
 * one space, so `holy  site` and a trailing space read as no group.
 */
const CROWD_HEAD = /^(?:none|[1-9]\d*)-[1-9]\d*/;
const CROWD_WORD = /^[a-z][a-z0-9-]*$/;
/** The largest id the API reads (a Postgres `integer`): a group past it names nothing. */
const ID_MAX = 2147483647;

function readCrowd(raw: string | null): string | null {
  const head = raw === null ? null : CROWD_HEAD.exec(raw);
  if (raw === null || !head) return null;
  if (head[0].split('-').some(id => id !== 'none' && Number(id) > ID_MAX)) return null;
  const type = raw.slice(head[0].length);
  if (type === '') return raw;
  if (!type.startsWith('-')) return null;
  return type.slice(1).split(' ').every(word => CROWD_WORD.test(word)) ? raw : null;
}

/** A comma-separated parameter's entries, or `[]` when the parameter is absent. */
function csv(raw: string | null): string[] {
  return raw ? raw.split(',') : [];
}

function readRow(raw: string | null): string | null {
  if (!raw) return null;
  const match = REVIEW_ROW.exec(raw);
  if (!match || !REVIEW_ROW_KINDS.has(match[1])) return null;
  const id = Number(match[2]);
  // A famous work no museum shows is no place (#1751), and its question is numbered below zero.
  const inRange = match[1] === 'unplaced-works' ? id < 0 : id > 0;
  return Number.isSafeInteger(id) && inRange ? raw : null;
}

/**
 * Reads the review page's address. Lenient throughout: an unreadable value
 * reads as absent rather than rejecting the rest of the query.
 */
export function parseReviewUrl(search: string): ReviewAddress {
  const params = new URLSearchParams(search);

  const rawRegion = params.get('region');
  // An unknown tab reads as the queue's list; a group is read only on the tab that shows it.
  const rawView = params.get('view');
  const view = rawView === 'crowded' || rawView === 'map' ? rawView : 'questions';
  const crowd = view === 'crowded' ? readCrowd(params.get('crowd')) : null;

  return {
    q: normaliseReviewQ(params.get('q') ?? ''),
    sort: params.get('sort') === 'question' ? 'question' : 'date',
    sourceIds: csv(params.get('source')).map(readId).filter((id): id is number => id !== null),
    kinds: csv(params.get('kind')).filter(k => REVIEW_KIND_WORDS.has(k)),
    regionId: rawRegion === 'none' ? 'none' : readId(rawRegion),
    runId: readId(params.get('run')),
    showAside: params.get('aside') === 'show',
    row: readRow(params.get('row')),
    view,
    crowd,
    // A place is read on its own tab only, with its group or on its own until the tab names the group.
    crowdPlace: view === 'crowded' ? readId(params.get('place')) : null,
  };
}

/** Writes the review page's address. `/review` or `/review?…`, keys in a fixed order. */
export function buildReviewUrl(a: ReviewAddress): string {
  const parts: string[] = [];
  if (a.sort === 'question') parts.push('sort=question');
  // The build applies the same rule as the parse (`normaliseReviewQ`): a
  // cosmetic difference — a trailing space, a paste over the 100-character
  // cap — builds the same address the parse would produce anyway, so `go`'s
  // no-op guard swallows it instead of pushing a dead history entry.
  const q = normaliseReviewQ(a.q);
  if (q !== '') parts.push(new URLSearchParams({ q }).toString());
  if (a.sourceIds.length > 0) parts.push(`source=${a.sourceIds.join(',')}`);
  if (a.kinds.length > 0) parts.push(`kind=${a.kinds.join(',')}`);
  if (a.regionId !== null) parts.push(`region=${a.regionId}`);
  if (a.runId !== null) parts.push(`run=${a.runId}`);
  if (a.showAside) parts.push('aside=show');
  if (a.row !== null) parts.push(`row=${a.row}`);
  parts.push(...viewParts(a));
  return parts.length > 0 ? `/review?${parts.join('&')}` : '/review';
}

/** The tab and what it shows: the map, or a crowded city's group and its place; nothing for the list. */
function viewParts(a: ReviewAddress): string[] {
  if (a.view === 'map') return ['view=map'];
  if (a.view !== 'crowded') return [];
  const parts = ['view=crowded'];
  // Encoded as the search is: a type's space travels as `+`.
  if (a.crowd !== null) parts.push(new URLSearchParams({ crowd: a.crowd }).toString());
  if (a.crowdPlace !== null) parts.push(`place=${a.crowdPlace}`);
  return parts;
}

/**
 * The *Crowded cities* tab open on one place (#2487): what a review card's
 * *Squares around* and a curation dialog's kind link to. The address names
 * the place alone; the tab reads its group and writes it in, as a replace.
 */
export function crowdedPlaceUrl(membershipId: number): string {
  return buildReviewUrl({ ...EMPTY_REVIEW, view: 'crowded', crowdPlace: membershipId });
}
