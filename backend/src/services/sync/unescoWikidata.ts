/**
 * What Wikidata knows about a World Heritage site: its article, and a picture
 * of it that the product is allowed to show.
 *
 * The picture is here rather than in the UNESCO export because of what that
 * export's pictures are. `main_image_url` points at `whc.unesco.org/document/<id>`,
 * and the World Heritage Centre's own terms say those photographs "may not be
 * copied or retransmitted by any means without explicit authorisation" and that
 * a site may "only link to, not replicate" its content — the photographs being
 * third parties' property, licensed to the Centre and to nobody else. So the
 * catalogue links to the property's page, which those terms invite, and takes
 * the picture itself from Wikimedia Commons, whose licences are written to be
 * reused with the author named ([ADR-0043](../../../../docs/decisions/0043-a-picture-we-show-is-one-we-may-show.md)).
 *
 * One query answers both facts because both hang off the same join: the item
 * carrying this site's World Heritage id (P757).
 *
 * **Several items carry one id, and one of them is the property.** Wikidata
 * keeps a number on the property's own item and, often, on something else as
 * well: the place the property is known by (Venice beside "Venice and its
 * Lagoon"), a dedicated item for the inscription with no article of its own, or
 * one building of an ensemble — the Altes Museum has carried Museum Island's 896
 * since 2026-10-01. On 2026-10-03, 107 of the catalogue's sites had a
 * property-tier id on more than one item. So the item is the unit: both facts
 * are read item by item, the item that answers for a site is chosen by the
 * site's own name (`asTheProperty`), and a part does not replace the whole by
 * sorting ahead of it.
 */

import { numbersNotBelieved } from './componentNumbers.js';
import { nameMatch, nameWords } from './nameMatch.js';
import { parseWktPoint, sayWait, sparqlQuery, type SparqlBinding, type WaitBudget } from './wikidataUtils.js';
import type { StatedValues } from './heldValues.js';
import type { OldMeridianReading, SyncProgress } from './types.js';

const LOG_PREFIX = '[UNESCO Sync]';

/** Which claim answered with the picture. */
export type PictureVia = 'exact' | 'variant' | 'component';

export interface SitePicture {
  /** The Commons file, spelled as Wikidata states it. */
  url: string;
  via: PictureVia;
  /** The World Heritage id that carried it — `166rev`, `1142-01bis`. */
  ref: string;
  /** Every picture the item that gave it carries at its best rank, `url` among them (#1778). */
  itemPictures: string[];
  /** The Wikidata item whose `P18` it is (`Q677659`), which a curator's card names as where it was read (#2695). */
  item?: string;
}

export interface SiteFacts {
  /**
   * The Wikipedia article about the property itself: English, else an English
   * stand-in, else the article in another language its own item links (#1964).
   */
  article: string | null;
  /** The Wikidata item whose sitelink `article` is, which a curator's card names (#2695). */
  articleItem?: string;
  /**
   * The day `article` was read, where it is not the run's: an article in
   * another language comes from the subset, read as of its dump (#1964).
   */
  articleReadAt?: string;
  /**
   * `article` is the one in another language the place already holds, kept
   * unread because no subset was held: it names no reading, so the place's
   * stored one stands (#1964).
   */
  articleUnread?: true;
  picture: SitePicture | null;
  /**
   * The item read as the property itself, where one carries its id: where a
   * picture or an article is no longer stated, the card names it (#2695).
   */
  item?: string;
}

/**
 * A World Heritage id, read as the three things it can be.
 *
 * The list numbers a property `166`, renumbers it `166rev` when the inscription
 * is revised and `292bis` when it is extended, and numbers each component of a
 * serial property `1142-01bis`. Measured over the 7 272 P757 statements on
 * 2026-09-01: 1 302 plain, 282 renumbered, 5 715 components, and 150 that are
 * none of those — `RL/02139`, `sportif`, a Russian sentence. It is a wiki, and
 * anybody may type anything into a field; a value this cannot read is dropped
 * rather than guessed at.
 */
interface WhcRef {
  /**
   * The property's number, as digits, never renormalised: Wikidata's `0166` is
   * not `166`. The list's own references are folded before they are compared
   * (`listRef`).
   */
  site: string;
  /** `bis`, `rev`, `ter` … — a later numbering of the same property. */
  variant: string | null;
  /** What follows the dash on a component: `01bis`, `003b 16`. */
  part: string | null;
  raw: string;
}

// Linear by construction: the three parts start with characters that cannot be
// mistaken for each other (a digit, a letter, a dash or blank), so the engine
// never has two ways to read one value.
const WHC_REF = /^(\d+)([a-z]*)(?:[-\s](.*))?$/i;

export function parseWhcRef(value: string): WhcRef | null {
  const match = WHC_REF.exec(value.trim());
  if (!match) return null;
  return {
    site: match[1],
    variant: match[2] ? match[2].toLowerCase() : null,
    part: match[3]?.trim() || null,
    raw: value.trim(),
  };
}

/**
 * A component reference as the World Heritage list writes it, in the form
 * Wikidata states it: the list pads some property numbers — Thebes' components
 * are `087-001`, where Karnak Temple Complex carries `87-001` (#1393) — and a
 * catalogue id never has a leading zero, so the list's padding is dropped. A
 * Wikidata value is never folded this way: its `0166` stays a typo.
 */
export function listRef(value: string): string {
  return value.trim().replace(/^0+(?=\d)/, '');
}

interface Candidate {
  ref: WhcRef;
  /** The Wikidata item that carries the id — absent for a fact read back from a stored row. */
  item: string | null;
  /** The item's English label, which is what tells the property from a part of it. */
  label: string | null;
  /** How many sites link the item: how widely the thing it describes is written about. */
  sitelinks: number;
  article: string | null;
  image: string | null;
  /** Every picture the item carries at its best rank, in URL order; `image` is the first (#1778). */
  images: string[];
  /** The item's English description: what a component's own card says it is (#1270). */
  description: string | null;
  /** Every point on the Earth the item states, but a deprecated one: what tells one component of a site from another (#1944). */
  points: Array<{ lon: number; lat: number }>;
  /**
   * Whether every statement by which the item carries the id is deprecated:
   * Wikidata's way of keeping a value it holds to be wrong. Read for a picture,
   * which any rank may lend (ADR-0043), never for identity (ADR-0088).
   */
  deprecated: boolean;
}

/** Which of the three things an id is, said once for filing and for the report. */
function tierOf(ref: WhcRef): PictureVia {
  if (ref.part) return 'component';
  return ref.variant ? 'variant' : 'exact';
}

interface SiteCandidates {
  /** The property's own number. */
  exact: Candidate[];
  /** A later numbering of it. */
  variant: Candidate[];
  /** One of its components. */
  component: Candidate[];
}

export interface WorldHeritageIndex {
  bySite: Map<string, SiteCandidates>;
  /**
   * The article in another language the chooser keeps for each item with no
   * English one, null where it keeps none (`withOtherArticles`, #1964): a
   * site's own item and a component's. Absent from an index read back from the
   * rows, which carries the articles they hold.
   */
  otherArticles?: ReadonlyMap<string, string | null>;
  /** The dump date of the subset `otherArticles` were read from; absent where none was held. */
  otherArticlesReadAt?: string;
  /** `otherArticles` are the places' holdings, kept unread because no subset was held. */
  otherArticlesUnread?: true;
  /**
   * The official websites of each component's item the local subset keeps, the
   * one a reader takes first, none where it states none (`withWebsites`, #3650). An item with no entry was not
   * read, and its part keeps the website it holds.
   */
  websites?: ReadonlyMap<string, readonly string[]>;
}

/**
 * How two candidates of one tier are ordered.
 *
 * Deterministic, and that is the whole requirement rather than a nicety: the
 * endpoint states no order among an item's claims, so a picture chosen by
 * arrival order would differ between runs — and on a gated source every
 * difference is a proposal a curator has to answer. The order carries no
 * judgement about which component is the better photograph, which is why the
 * report says which ref answered.
 *
 * Components sort by their number first, because that one *is* the source's own
 * ordering: UNESCO numbers a serial property's parts from 001, and the first is
 * as good a stand-in for the whole as the catalogue can state without a person
 * looking. A part whose number cannot be read sorts last rather than first.
 */
function byRef(a: Candidate, b: Candidate): number {
  const number = (c: Candidate) => {
    const digits = /^\d+/.exec(c.ref.part ?? '');
    return digits ? Number(digits[0]) : Number.MAX_SAFE_INTEGER;
  };
  return number(a) - number(b) || a.ref.raw.localeCompare(b.ref.raw);
}

/** The rank Wikidata gives a statement it keeps as wrong. */
const DEPRECATED_RANK = 'http://wikiba.se/ontology#DeprecatedRank';

/**
 * Every P757 statement, filed under the property it is about.
 *
 * Built once per run from one query and asked once per record, so the cost is a
 * pass over some seven thousand rows rather than a request per site.
 */
export function indexWorldHeritageFacts(bindings: SparqlBinding[]): WorldHeritageIndex {
  const bySite = new Map<string, SiteCandidates>();

  for (const binding of bindings) {
    const value = binding.whc?.value;
    if (!value) continue;
    const ref = parseWhcRef(value);
    if (!ref) continue;

    let candidates = bySite.get(ref.site);
    if (!candidates) {
      candidates = { exact: [], variant: [], component: [] };
      bySite.set(ref.site, candidates);
    }
    candidates[tierOf(ref)].push({
      ref,
      item: binding.item?.value ?? null,
      label: binding.label?.value ?? null,
      sitelinks: Number(binding.links?.value ?? 0) || 0,
      article: binding.article?.value ?? null,
      image: binding.image?.value ?? null,
      images: picturesOfBinding(binding.images?.value, binding.image?.value),
      description: binding.description?.value ?? null,
      points: pointsOfBinding(binding.points?.value),
      deprecated: binding.rank?.value === DEPRECATED_RANK,
    });
  }

  for (const candidates of bySite.values()) {
    candidates.exact.sort(byRef);
    candidates.variant.sort(byRef);
    candidates.component.sort(byRef);
  }

  return { bySite };
}

/**
 * The order in which the items carrying one property-tier id answer for the
 * site: the one whose label is the site's name first.
 *
 * Measured on the 107 sites whose id sat on more than one item on 2026-10-03,
 * with each outcome read as a traveller would: the name decides (see
 * `nameMatch`), and where two items answer to it alike — Galápagos Islands
 * twice, Jantar Mantar in Jaipur and in New Delhi — the more widely written
 * about one is the place. The item id last, so the order never depends on the
 * order the query service answered in.
 */
function asTheProperty(site: ReadonlySet<string>): (a: Candidate, b: Candidate) => number {
  return (a, b) => {
    const [ma, mb] = [nameMatch(a.label, site), nameMatch(b.label, site)];
    return mb.covered - ma.covered
      || mb.shared - ma.shared
      || b.sitelinks - a.sitelinks
      || (a.item ?? '').localeCompare(b.item ?? '')
      || byRef(a, b);
  };
}

/** The most widely written about first, for the items that stand in when the property's own is silent. */
function byRenown(a: Candidate, b: Candidate): number {
  return b.sitelinks - a.sitelinks || (a.item ?? '').localeCompare(b.item ?? '') || byRef(a, b);
}

/**
 * The items carrying the property's number, its own or a later numbering's,
 * that are named as the property (#1373, ADR-0094): every word of the label is
 * in the site's name, and no other such item shares more of it — the ties kept, since
 * Galápagos Islands is two items alike. None where no label lies wholly in the
 * name. An extension is numbered on, and the item that carries only the first
 * inscription's number is often a part of the site or the site as it was:
 * Hagia Sophia beside Historic Areas of Istanbul (`356bis`), Christiansfeld
 * beside Moravian Church Settlements (`1468bis`), Bagrati Cathedral and Gelati
 * Monastery where the property is now Gelati Monastery alone (`710bis`).
 * Measured on 2026-10-12 over the 1 272 sites: it names another item than the
 * tier rule on 87, each the whole where the tier rule held a part beside it or
 * the earlier inscription. A deprecated statement names nothing.
 */
function namedAsTheProperty(candidates: SiteCandidates, site: ReadonlySet<string>): Candidate[] {
  const whole = [...candidates.exact, ...candidates.variant]
    .filter((c) => !c.deprecated && itemId(c.item) !== null)
    .map((c) => ({ c, m: nameMatch(c.label, site) }))
    .filter(({ m }) => m.covered === 1);
  const best = Math.max(0, ...whole.map(({ m }) => m.shared));
  return whole.filter(({ m }) => m.shared === best).map(({ c }) => c);
}

/**
 * How much of another carrier's label must be in the site's name for its
 * picture to come before the components' (#1373). Cavernas do Peruaçu National
 * Park carries the Cerrado Protected Areas' `1035` and shares one word of the
 * name, and its cave is 600 km from either park; Venice is wholly inside
 * "Venice and its Lagoon". A carrier under it is still asked after the
 * components, so a site with neither keeps a picture.
 */
const ANSWERS_TO_THE_NAME = 0.5;

/**
 * How widely written about another carrier of the id has to be before its
 * article stands in for a property whose own item has none.
 *
 * Many properties have a dedicated item with no article — "Venice and its
 * Lagoon", "Palace and Park of Versailles" — and the article a reader wants is
 * the place's: Venice, the Palace of Versailles. So the best-known other
 * carrier answers. But the id also lands on things nobody would send a reader
 * to for the whole: the only other carrier of the Citadel, Ancient City and
 * Fortress Buildings of Derbent is Derbent Lighthouse, on 7 sites. Among the
 * 107 sites measured on 2026-10-03 the least-linked stand-in that was right
 * was the Tijuca Forest at 12, and no article is better than that lighthouse.
 */
export const ARTICLE_STAND_IN_MIN_SITELINKS = 10;

/**
 * A site's article and the item it was read off: the English one or a
 * stand-in, else the one in another language the chooser kept for the site's
 * own item (`otherArticles`, #1964).
 */
function articleOf(
  index: WorldHeritageIndex, articled: Candidate | undefined, siteItem: string | null,
): Pick<SiteFacts, 'article' | 'articleItem' | 'articleReadAt' | 'articleUnread'> {
  if (articled) {
    const item = itemId(articled.item);
    return { article: articled.article, ...(item ? { articleItem: item } : {}) };
  }
  const other = siteItem ? index.otherArticles?.get(siteItem) ?? null : null;
  if (!other || !siteItem) return { article: null };
  if (index.otherArticlesUnread) return { article: other, articleItem: siteItem, articleUnread: true };
  const readAt = index.otherArticlesReadAt;
  return { article: other, articleItem: siteItem, ...(readAt ? { articleReadAt: readAt } : {}) };
}

/**
 * What Wikidata states about one site of the catalogue.
 *
 * The two facts are looked for in different places, and the difference is the
 * point. A photograph of one component of a serial property is a photograph of
 * the property — it is what the World Heritage Centre's own page for such a
 * site shows — so the picture may come from a component. An *article* about one
 * component is an article about that component: the reader who follows it from
 * a card about the whole property has been sent to the wrong page. So the
 * article is taken from an item carrying the property's own number,
 * renumberings included.
 *
 * Among those, the item named as the property answers first, whichever
 * numbering it carries (`namedAsTheProperty`), and then, within the property's
 * own number before a later one, the item named most nearly as the site is
 * named (`asTheProperty`) — for both facts, so the article and the picture are
 * the same item's wherever it states both. Where it has no article, the
 * best-known other carrier stands in if it is known widely enough
 * (`ARTICLE_STAND_IN_MIN_SITELINKS`), and with no English article at all the
 * site takes the one in another language the chooser kept for its own item
 * (`otherArticles`, #1964): Venice keeps the English Venice, Ephesus takes its
 * own item's Turkish article; where it has no picture, the others are
 * asked in order of renown, and then the components — after the components,
 * where an item is named as the property, a carrier whose label hardly answers
 * to the name (`ANSWERS_TO_THE_NAME`).
 *
 * `name` is the site's name as the portal gives it. Without one — a caller
 * that has only the id — every label matches alike and renown decides.
 */
export function factsForSite(index: WorldHeritageIndex, idNo: string, name?: string | null): SiteFacts {
  const candidates = index.bySite.get(String(idNo).trim());
  if (!candidates) return { article: null, picture: null };

  const site = nameWords(name);
  const property = [candidates.exact, candidates.variant]
    .filter((tier) => tier.length > 0)
    .map((tier) => {
      const [own, ...others] = [...tier].sort(asTheProperty(site));
      return { own, others: others.sort(byRenown) };
    });
  const named = namedAsTheProperty(candidates, site).sort(byRenown);

  // Where an item is named as the property, a tier's first carrier is only
  // another carrier, and stands in for the article as any other does.
  const standsIn = (c: Candidate) => c.article !== null && c.sitelinks >= ARTICLE_STAND_IN_MIN_SITELINKS;
  let articled: Candidate | undefined = named.find((c) => c.article);
  for (const { own, others } of property) {
    if (articled) break;
    articled = (named.length === 0 && own.article ? own : undefined)
      ?? [...(named.length === 0 ? [] : [own]), ...others].sort(byRenown).find(standsIn);
  }

  const carriers = property.flatMap(({ own, others }) => [own, ...others]).filter((c) => !named.includes(c));
  const answers = (c: Candidate) => nameMatch(c.label, site).covered >= ANSWERS_TO_THE_NAME;
  const pictured = (named.length === 0
    ? [...carriers, ...candidates.component]
    : [...named, ...carriers.filter(answers), ...candidates.component, ...carriers.filter((c) => !answers(c))]
  ).find((c) => c.image);

  // Each fact names the item it was read off, where the answer named one (#2695).
  const pictureItem = itemId(pictured?.item ?? null);
  const siteItem = itemId((named[0] ?? property[0]?.own)?.item ?? null);
  return {
    ...articleOf(index, articled, siteItem),
    ...(siteItem ? { item: siteItem } : {}),
    picture: pictured?.image
      ? {
        url: pictured.image, via: tierOf(pictured.ref), ref: pictured.ref.raw, itemPictures: pictured.images,
        ...(pictureItem ? { item: pictureItem } : {}),
      }
      : null,
  };
}

/**
 * An item's pictures off one binding: the `GROUP_CONCAT` of every `wdt:P18`, which no
 * Commons URL can break since a space in a file name is written `%20`, and the `MIN`
 * among them, so a binding that names only the one still yields it (#1778).
 */
function picturesOfBinding(all: string | undefined, first: string | undefined): string[] {
  const pictures = new Set((all ?? '').split(' ').filter(Boolean));
  if (first) pictures.add(first);
  return [...pictures].sort();
}

/** Between two of an item's points in one binding: a point's text holds a space, and never this. */
const POINT_SEPARATOR = '|';

/** An item's points off one binding. A point on another globe comes with the globe's IRI in front of it, and is none. */
function pointsOfBinding(all: string | undefined): Candidate['points'] {
  return (all ?? '').split(POINT_SEPARATOR)
    .filter((wkt) => !wkt.trimStart().startsWith('<'))
    .flatMap((wkt) => parseWktPoint(wkt) ?? []);
}

/**
 * Ask Wikidata about every World Heritage property at once.
 *
 * Through `p:P757/ps:P757` rather than `wdt:P757`, which is the difference
 * between finding Cologne Cathedral and not: `wdt:` exposes only a property's
 * best-ranked statements, and the cathedral's item ranks `292bis` above the
 * `292` this catalogue is keyed by, while the Sydney Opera House carries `166rev`
 * alone. Reading only the best rank cost 366 of 1 272 sites their article link
 * before this, and would have cost the same sites their picture.
 *
 * Grouped by the item and not by the id: several items can carry one id, and
 * a row per id takes the alphabetically first article and picture across all
 * of them — the Altes Museum's for Museum Island, a lighthouse for the citadel
 * of Derbent (#1232). Each row is one item's own article and picture, with the
 * label and the sitelink count `factsForSite` chooses among the items by.
 *
 * `MIN` rather than `SAMPLE` for the same reason `byRef` sorts: an item may
 * carry several pictures, and an arbitrary one of them would change between
 * runs.
 *
 * The rank is the highest of the statements carrying the id (`MAX`, and the
 * three rank names sort Deprecated, Normal, Preferred), so an item reads as
 * deprecated only where every one of them is.
 *
 * The points are every one the item states but a deprecated one, for telling
 * a site's components apart (`componentNumbers.ts`), never for placing them.
 *
 * Answers `null` when Wikidata did not answer, and that is not the same as an
 * index with nothing in it. An empty answer says the properties have no
 * pictures; no answer says nothing about them at all — and a caller that read
 * the two alike would, on a bad afternoon at the query service, take every
 * picture off every site and report the work done. Each caller decides what
 * "did not answer" means for it: the run keeps what the rows already hold, and
 * the repair stops.
 */
export async function fetchWorldHeritageFacts(
  progress: SyncProgress,
  budget: WaitBudget,
): Promise<WorldHeritageIndex | null> {
  const query = `
    SELECT ?item ?whc ?label ?links (MIN(?a) AS ?article) (MIN(?img) AS ?image)
           (GROUP_CONCAT(DISTINCT STR(?img); separator=" ") AS ?images)
           (MIN(?d) AS ?description) (MAX(STR(?r)) AS ?rank)
           (GROUP_CONCAT(DISTINCT STR(?at); separator="${POINT_SEPARATOR}") AS ?points) WHERE {
      ?item p:P757 ?statement ;
            wikibase:sitelinks ?links .
      ?statement ps:P757 ?whc ;
                 wikibase:rank ?r .
      OPTIONAL { ?item rdfs:label ?label . FILTER(LANG(?label) = "en") }
      OPTIONAL { ?a schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> . }
      OPTIONAL { ?item wdt:P18 ?img . }
      OPTIONAL { ?item schema:description ?d . FILTER(LANG(?d) = "en") }
      OPTIONAL {
        ?item p:P625 ?located .
        ?located ps:P625 ?at ;
                 wikibase:rank ?located_rank .
        FILTER(?located_rank != wikibase:DeprecatedRank)
      }
    }
    GROUP BY ?item ?whc ?label ?links
  `;

  try {
    const bindings = await sparqlQuery(query, LOG_PREFIX, {
      budget,
      isCancelled: () => progress.cancel,
      onWait: (wait) => { sayWait(progress, 'Wikidata', wait, budget); },
    });
    const index = indexWorldHeritageFacts(bindings);
    console.log(`${LOG_PREFIX} Wikidata answered for ${index.bySite.size} World Heritage properties`);
    return index;
  } catch (error) {
    // A cancellation is the person's, not Wikidata's: the retry loop throws
    // when the run is cancelled mid-wait, and folding that into "did not
    // answer" would tell an admin who pressed Cancel that the query service
    // failed and to try again later.
    if (progress.cancel) throw error;
    const msg = error instanceof Error ? error.message : String(error);
    console.warn(`${LOG_PREFIX} Wikidata did not answer: ${msg}`);
    return null;
  }
}

/** A Wikidata entity URI, or a bare id, as the id: `http://www.wikidata.org/entity/Q42` → `Q42`. */
function itemId(value: string | null): string | null {
  const id = value?.split('/').pop() ?? null;
  return id && /^Q\d+$/.test(id) ? id : null;
}

/**
 * A component reference as compared: case and runs of blanks folded,
 * `1363-061` as `1363-061` — and the inscription's variant kept, since an
 * extension can renumber the parts: Wikidata's `1591-004` is Boseong's tidal
 * flat and the list's `1591bis-004` is Gochang's. A reference that differs
 * only by the variant is the finder's to propose to a curator, never an
 * identity this reader records (#1344).
 */
export const comparableRef = (value: string): string => value.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The component statements a site's references may be stated in: those under
 * the property's own number and under each number its references carry. The
 * list numbers some properties' components under another number: the Jesuit
 * Missions of the Guaranis is 275, and its parts are 291-001 to 291-005, the
 * number the Argentine missions were inscribed under before the two were
 * joined. A statement is still taken only for the full reference it states.
 */
export function componentCandidates(index: WorldHeritageIndex, site: string, refs: readonly string[]): Candidate[] {
  const numbers = new Set([site.trim(), ...refs.map(ref => parseWhcRef(listRef(ref))?.site).filter((n): n is string => !!n)]);
  return [...numbers].flatMap(number => index.bySite.get(number)?.component ?? []);
}

/** One line of a site's list, as its number is resolved: what the list says of the component. */
export interface ListedComponent {
  ref: string;
  name: string | null;
  lon: number;
  lat: number;
  /** What the list gives, where the run read the line from an old meridian (`oldMeridians.ts`). */
  oldMeridian?: OldMeridianReading;
  /** The line's position in the list, which its record holds (`listing_ordinal`). */
  ordinal?: number;
  /** The items refused for the line's component, or taken back from it (`componentItemRefusal.ts`). */
  refused?: readonly string[];
}

/**
 * How a line's record is found: by its reference, and, where the list gives
 * one reference to several lines, by the line's position too. 1448rev-002 is
 * both Mongol Daguur and the Daursky reserve, and one item is right for the
 * second only.
 */
export interface LineKey {
  ref: string;
  /** Set where another line of the site carries the reference too. */
  ordinal?: number;
}

/** A line whose number one item states and does not give it: the site's own list says it is another part, or it was refused for the line (`componentNumbers.ts`). */
export interface NumberNotBelieved extends LineKey {
  name: string | null;
  item: string;
  /** The item's English label, or null where it has none. */
  label: string | null;
  /** Set where the item was refused for the line, or taken back from it. */
  refused?: true;
}

/** How a site's components resolved to their Wikidata items (#1269). */
export interface ComponentResolution {
  /** Every line of the site's list, with its item or none. */
  items: Array<LineKey & { item: string | null }>;
  /** Component points: one per line, two lines sharing a reference counted twice. */
  points: number;
  /** Of those, the points that resolved. */
  resolved: number;
  /** References more than one item carries: resolved to none, and named. */
  ambiguous: Array<{ ref: string; items: string[] }>;
  /** Lines whose number is on an item that is not theirs: resolved to none, and named (#1944). */
  notBelieved: NumberNotBelieved[];
}

/** What the item stating a number says of itself, over every binding that names it. */
interface StatingItem {
  item: string;
  label: string | null;
  points: Candidate['points'];
}

/** The items that state each component number of the site, by the number as compared. */
function itemsByNumber(index: WorldHeritageIndex, site: string, refs: readonly string[]): Map<string, Map<string, StatingItem>> {
  const byRef = new Map<string, Map<string, StatingItem>>();
  for (const candidate of componentCandidates(index, site, refs)) {
    const item = itemId(candidate.item);
    if (!item || candidate.deprecated) continue;
    const key = comparableRef(candidate.ref.raw);
    const stating = byRef.get(key) ?? new Map<string, StatingItem>();
    const held = stating.get(item);
    stating.set(item, {
      item, label: held?.label ?? candidate.label, points: [...(held?.points ?? []), ...candidate.points],
    });
    byRef.set(key, stating);
  }
  return byRef;
}

/**
 * Each component of a serial site, resolved to the Wikidata item whose World
 * Heritage Site ID (P757) equals its reference, whatever property number that
 * reference carries (`componentCandidates`), read through every statement
 * but one that is only deprecated: the item becomes the point's identity, which
 * #1250 merges on, and Wikidata keeps a deprecated value as wrong (ADR-0088
 * decision 1). One item resolves it, unless the site's own list says the item
 * is another of its parts, or the item was refused for the line
 * (`numbersNotBelieved`, ADR-0298, ADR-0301); none leaves it
 * without one; more than one is ambiguous, resolved to none and reported,
 * since choosing would be guessing which place is meant. `lines` is the whole
 * list of the site, since each line is judged against the others. Only from an
 * index Wikidata answered: one read back from stored rows knows no items, and
 * resolving against it would clear every item the points hold.
 */
export function resolveComponents(index: WorldHeritageIndex, site: string, lines: readonly ListedComponent[]): ComponentResolution {
  const byRef = itemsByNumber(index, site, lines.map(line => line.ref));
  const keys = lines.map(line => comparableRef(listRef(line.ref)));
  const stated = lines.map((line, i) => {
    const found = [...(byRef.get(keys[i])?.values() ?? [])].sort((a, b) => (a.item < b.item ? -1 : 1));
    const shared = keys.filter(key => key === keys[i]).length > 1;
    const key: LineKey = { ref: line.ref, ...(shared && line.ordinal !== undefined ? { ordinal: line.ordinal } : {}) };
    const one = found.length === 1 ? found[0] : null;
    return { line, key, found, one, refused: one !== null && (line.refused?.includes(one.item) ?? false) };
  });
  const without = numbersNotBelieved(stated.map(({ line, one, refused }) => ({
    name: line.name, lon: line.lon, lat: line.lat, publishedLon: line.oldMeridian?.publishedLon, item: one, refused,
  })));
  const items = stated.map(({ key, one }, i) => ({ ...key, item: one && !without.has(i) ? one.item : null }));
  const several = new Map(stated.filter(({ found }) => found.length > 1).map(({ key, found }) => [key.ref, found.map(one => one.item)]));
  return {
    items,
    points: lines.length,
    resolved: items.filter(one => one.item !== null).length,
    ambiguous: [...several].map(([ref, carriers]) => ({ ref, items: carriers })),
    notBelieved: stated.flatMap(({ line, key, one, refused }, i) =>
      (one && without.has(i)
        ? [{ ...key, name: line.name, item: one.item, label: one.label, ...(refused ? { refused } : {}) }] : [])),
  };
}

/**
 * The items the index holds that link no English article and could give one:
 * each site's own item where neither it nor a stand-in has one
 * (`factsForSite`, named by the site and its name) and every component's. What
 * the run asks the chooser about (`withOtherArticles`, #1964).
 */
export function itemsWithoutArticle(
  index: WorldHeritageIndex, sites: ReadonlyArray<{ site: string; name?: string | null }>,
): { bySite: Map<string, string>; components: string[] } {
  const bySite = new Map<string, string>();
  for (const { site, name } of sites) {
    const facts = factsForSite(index, site, name);
    if (!facts.article && facts.item) bySite.set(site, facts.item);
  }
  const components = new Set<string>();
  for (const { component } of index.bySite.values()) {
    for (const candidate of component) {
      const item = itemId(candidate.item);
      if (item && !candidate.deprecated && !candidate.article) components.add(item);
    }
  }
  return { bySite, components: [...components] };
}

/** A component the run resolved to its one item. */
export interface ResolvedComponent extends LineKey {
  item: string;
}

/**
 * The components of a resolution whose reference names one item: the only
 * ones the run knows anything about. A reference that resolved to none (no
 * item carries it, several do, or Wikidata numbers the part under another
 * inscription: Weiße Stadt is `1239bis-005` on the list and `1239-005` on its
 * item) says the run does not know the item, never that the part has none, so
 * the run records no item for it and proposes nothing about its part. A number
 * the site's own list contradicts, or whose item was refused for the line, says
 * more, and is released (`componentItemRelease.ts`).
 */
export function resolvedComponents(resolution: ComponentResolution): ResolvedComponent[] {
  return resolution.items.filter((one): one is ResolvedComponent => one.item !== null);
}

/** The items the index files under a component's number: those a part's facts are read off. */
export function componentItemsOf(index: WorldHeritageIndex): string[] {
  const items = [...index.bySite.values()].flatMap(({ component }) => component)
    .flatMap(candidate => (candidate.deprecated ? [] : itemId(candidate.item) ?? []));
  return [...new Set(items)];
}

/** What a resolved component's item says about it: its picture, its description, its article and its website (#1270). */
export interface ComponentContent extends LineKey {
  /** The item it is read off. */
  item: string;
  /** The item's picture, a Commons file, or null where it states none. */
  image: string | null;
  description: string | null;
  /** The item's English Wikipedia article, else the one in another language the chooser kept (#1963, #1964), or null. */
  article: string | null;
  /** The item's official website (#3650): null where it states none but the World Heritage Centre's page, undefined where it was not read. */
  website: string | null | undefined;
  /** Every value the item states as equally good as the ones here, by fact (`heldValues.ts`). */
  stated: StatedValues;
}

/**
 * The picture, the description, the website and the article each component's item gives it
 * (#1270, #1963, #3650): its English article, else the one in another language the
 * chooser kept for the item (`otherArticles`, #1964). The
 * item a reference resolved to (`resolveComponents`), read off the same index.
 * One picture per item, the first by its Commons URL (`MIN(?img)`), which is
 * ADR-0085's rule for a value Wikidata states several times at one rank, and
 * the others beside it for the part that holds one of them (`stated`). Only
 * a resolved component is given contents (`resolvedComponents`). Where its item
 * states no picture, description, article or website, the part loses what an earlier
 * item gave it, because a source positively said so. A reference that resolved
 * to no item is given nothing, and its part keeps what it holds.
 */
export function componentContents(
  index: WorldHeritageIndex, site: string, items: readonly ResolvedComponent[],
): ComponentContent[] {
  const byItem = new Map<string, Candidate>();
  for (const candidate of componentCandidates(index, site, items.map(one => one.ref))) {
    const item = itemId(candidate.item);
    if (item && !candidate.deprecated && !byItem.has(item)) byItem.set(item, candidate);
  }
  return items.map(({ item, ...line }) => {
    const candidate = byItem.get(item);
    const websites = index.websites?.get(item);
    return {
      ...line,
      item,
      image: candidate?.image ?? null,
      description: candidate?.description ?? null,
      article: candidate?.article ?? index.otherArticles?.get(item) ?? null,
      website: websites && (websites[0] ?? null),
      stated: { imageUrl: candidate?.images ?? [], website: websites },
    };
  });
}

/**
 * The Wikidata items a World Heritage site's id resolves to (#1248): the items
 * named as the property, whichever numbering they carry (`namedAsTheProperty`,
 * #1373); where none is, every item carrying the property's own number, or,
 * where none does, a later numbering of it (`292bis` for Cologne Cathedral's
 * `292`) — never a component's, which names a part. One item is the site's;
 * several (two Galápagos Islands, or Venice beside "Venice and its Lagoon"
 * where `name` is not given) name more than one thing, and the catalogue
 * merges on none of them. An item that carries the number only in deprecated
 * statements is not counted: Wikidata keeps those as wrong, and here they
 * would decide identity.
 */
export function siteItems(index: WorldHeritageIndex, site: string, name?: string | null): string[] {
  const candidates = index.bySite.get(String(site).trim());
  if (!candidates) return [];
  const current = (tier: Candidate[]) => tier.filter(candidate => !candidate.deprecated);
  const exact = current(candidates.exact);
  let tier = namedAsTheProperty(candidates, nameWords(name));
  if (tier.length === 0) tier = exact.length > 0 ? exact : current(candidates.variant);
  return [...new Set(tier.map(candidate => itemId(candidate.item)).filter((item): item is string => item !== null))].sort();
}

