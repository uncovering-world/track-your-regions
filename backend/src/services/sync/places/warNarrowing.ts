/**
 * A war narrowed to what a memorial is for (#2404, #2412).
 *
 * Wikidata's *commemorates* and English Wikipedia's *World War II memorials in
 * …* categories often name the whole war where the memorial is one event's:
 * the Soviet War Memorial in Treptower Park is said to commemorate World War
 * II, and its article's lead says it commemorates the soldiers who fell in the
 * Battle of Berlin. "World War II" is true and tells this memorial apart from
 * no other of that war. So each war a reading names (`narrowWars`) is replaced
 * by the first of these that names an event within its dates (`within`), an
 * occurrence in Wikidata's class tree and not just an item with dates, as the
 * peninsula of Westerplatte is:
 *
 * 1. The place's own significant event (`P793`): the Hiroshima Peace Memorial
 *    → the atomic bombing of Hiroshima.
 * 2. An event the lead's dedication sentences link, those that say what the
 *    place commemorates, remembers or honours, or who fell: Treptower → the
 *    Battle of Berlin, Mamayev Kurgan → the Battle of Stalingrad, Bucharest's
 *    Arcul de Triumf → Romania in World War I. A link to the war itself, to a
 *    unit, a place or a later war (India Gate's lead names the Third
 *    Anglo-Afghan War of 1919 beside World War I) narrows nothing.
 * 3. Where the categories read the war, an event they name beside it that the
 *    place's story tells, its lead linking it or its significant event naming
 *    it. An event during the war the story does not tell is no subject at all:
 *    the Anielewicz Bunker (Miła 18), the Warsaw Ghetto Uprising's
 *    headquarters, is filed among the 1944 Warsaw Uprising's memorials, and
 *    its lead never names that uprising. The event need only overlap the war
 *    for that: the Monument to the Heroes of Warsaw, raised to the city's
 *    fighters of 1939 to 1945, is filed among Warsaw's Holocaust memorials,
 *    and Wikidata dates the Holocaust from 1933 (#2416).
 * 4. Where the reading names nothing but wars, the one person a bust or statue
 *    shows: the one human `P180` names, or the one human of `P180` and the
 *    lead's links whose whole name the place's own name carries (the bust of
 *    Roman Shukhevych in Edmonton → Roman Shukhevych).
 *
 * The war stays where none does: the Cenotaph in Whitehall and the Menin Gate
 * are raised to a war's dead.
 *
 * The lead is read only for the places whose reading names a war, from what
 * was read before (`articleOpenings.ts`) or fifty an ask. A lead that
 * cannot be read, or a place with no English article, narrows nothing by
 * steps 2 and 3 or by the lead's half of step 4, and drops no event: the
 * reading it would refine is already true, so the run goes on with the war
 * (`fetchLeads`). The place's significant event and a single human `P180`
 * names still narrow it.
 */

import { z } from 'zod/v4';
import type { CommemoratedSubject, Commemorates, CommemorationVia, WarNarrowing } from '@tyr/shared/commemorates';
import { WARS_NARROWED_BY_EVENT, WARS_NARROWED_BY_LEAD, WARS_NARROWED_TO_PERSON } from '@tyr/shared/commemorates';
import { askedTitles, askWikipediaOnce, enwikiTitleOf, LOG_PREFIX, pagesOf, type CategoryOptions } from '../wikipediaCategories.js';
import { WaitBudget } from '../wikidataUtils.js';
import { pagesAnswerSchema, type PageOf } from '../../actionApiAnswer.js';
import { mayAskLive } from '../../liveRequests.js';
import { RobotsRefusal } from '../../robots/robotsSignals.js';
import { articleUrl } from '../subset/values.js';
import type { CommemorationPlace, CommemorationWiki, PlaceReading, SubjectClaims, SubjectKind } from './commemorates.js';
import { wholeNameInPlace } from './placeNames.js';

/** A time span as a sortable number per end: year, month and day, `±YYYYMMDD`. */
export interface Span {
  from: number;
  to: number;
}

/**
 * A sentence of a lead that says what a place commemorates or who it is for:
 * "commemorates", "dedicated to", "in memory of", "in honour of", "fell".
 */
const DEDICATION_SENTENCE = /commemorat|dedicated|memorial (?:to|for|of)|in memory|in honou?r|honou?rs|remember|\bfell\b|fallen|killed|\bdied\b|missing|lost their lives/i;

/**
 * A wiki link, its target and label captured whole; the target is what comes before a pipe or a section mark.
 * The class admits `[`, because a label can hold one (`[[Help:IPA/Punjabi|[dʒə]]]`) and a file's caption
 * can hold a whole link, which the file link is dropped with.
 */
// eslint-disable-next-line sonarjs/super-linear-regex -- quadratic only on a run of `[[` that no `]]` closes, within one lead's wikitext; leaving `[` out of the class misreads the labels above
const LINK = /\[\[([^\]]+)\]\]/g;

/** Wikitext without its comments, cut at each opening mark to its close, or to the end where none closes it. */
function withoutComments(wikitext: string): string {
  let out = '';
  let at = 0;
  for (let start = wikitext.indexOf('<!--'); start >= 0; start = wikitext.indexOf('<!--', at)) {
    out += wikitext.slice(at, start);
    const end = wikitext.indexOf('-->', start + 4);
    at = end < 0 ? wikitext.length : end + 3;
  }
  return out + wikitext.slice(at);
}

/** Wikitext without what is not prose: comments, references, templates (nested ones too) and files. */
function proseOf(wikitext: string): string {
  let text = withoutComments(wikitext).replace(/<ref[^>/]*\/>|<ref[^>]*>[\s\S]*?<\/ref>/g, '');
  // Innermost templates first, until none is left: an infobox holds templates of its own.
  for (let previous = ''; previous !== text;) {
    previous = text;
    text = text.replace(/\{\{[^{}]*\}\}/g, '');
  }
  return withoutFiles(text);
}

/** Wikitext without its file links, whose captions hold links of their own: cut by counting brackets. */
function withoutFiles(text: string): string {
  let out = '';
  let at = 0;
  for (let start = fileLinkAt(text, 0); start >= 0; start = fileLinkAt(text, at)) {
    out += text.slice(at, start);
    let depth = 0;
    let i = start;
    do {
      if (text.startsWith('[[', i)) { depth++; i += 2; } else if (text.startsWith(']]', i)) { depth--; i += 2; } else i++;
    } while (depth > 0 && i < text.length);
    at = i;
  }
  return out + text.slice(at);
}

/** English Wikipedia's file link. */
const ENGLISH_FILE_LINK = /\[\[(?:File|Image):/i;

/** A namespaced link's target, up to its options or its close: `[[Datei:Ehrenmal.jpg|mini|…]]` captures `Datei:Ehrenmal.jpg`. */
const NAMESPACED_TARGET = /\[\[([^[\]|:\n]+:[^[\]|\n]+)(?:\||\]\])/g;

/** A media file's name, by its extension. */
const MEDIA_FILE = /\.(?:jpe?g|png|svg|gif|tiff?|webp|og[gva]|webm|pdf|djvu)$/i;

/**
 * Where the next file link starts, at or after `from`, or -1: English
 * Wikipedia's `File:` or `Image:`, or any namespaced target naming a media file,
 * which is how `Datei:`, `Файл:` or `ไฟล์:` read in another edition's lead (#2491).
 */
function fileLinkAt(text: string, from: number): number {
  const rest = text.slice(from);
  const english = ENGLISH_FILE_LINK.exec(rest)?.index ?? -1;
  const local = [...rest.matchAll(NAMESPACED_TARGET)].find((match) => MEDIA_FILE.test(match[1].trim()))?.index ?? -1;
  const found = [english, local].filter((at) => at >= 0);
  return found.length ? from + Math.min(...found) : -1;
}

/**
 * The article a link names, as its title: what comes before a pipe or a
 * section mark, underscores as spaces, first letter raised as a title is.
 * Null for a namespaced link (a category, a help page, another wiki) and for
 * a link to a section of the same page.
 */
function linkTitle(link: string): string | null {
  const title = link.split('|')[0].split('#')[0].trim().replace(/_/g, ' ');
  if (!title || /^[^:]+:/.test(title)) return null;
  return title.charAt(0).toUpperCase() + title.slice(1);
}

/** The articles a stretch of prose links, in the order they appear: no namespaced link. */
function linksOf(prose: string): string[] {
  return [...prose.matchAll(LINK)].flatMap(([, link]) => linkTitle(link) ?? []);
}

/**
 * A link and the small letters straight after it, which English Wikipedia
 * shows as part of the link's words: `[[soldier]]s` reads "soldiers".
 */
// eslint-disable-next-line sonarjs/super-linear-regex -- as `LINK`, on the same lead
const LINK_WITH_TRAIL = /\[\[([^\]]+)\]\]([a-z]*)/g;

/** A lead as a model reads it (#2472): its prose with each link marked, and the articles those marks name. */
export interface MarkedLead {
  /** The prose, each link written `⟦words→Article title⟧`, paragraphs one per line. */
  text: string;
  /** The articles the marks name, once each, sorted. */
  titles: string[];
}

/**
 * Prose without its HTML tags, read one character at a time: a tag is cut from
 * its `<` to the next `>`, and a bracket that opens no tag is dropped too, so
 * no `<` or `>` is left whatever the tags nest in.
 */
function withoutTags(text: string): string {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    const end = c === '<' && /^\/?[a-z]/i.test(text.slice(i + 1, i + 3)) ? text.indexOf('>', i + 1) : -1;
    if (end >= 0) {
      i = end + 1;
    } else {
      if (c !== '<' && c !== '>') out += c;
      i++;
    }
  }
  return out;
}

/**
 * A lead's prose with every article it links marked as `⟦words→Article
 * title⟧` (#2472): what `proseOf` keeps, its bold and italic quotes, HTML tags
 * and behaviour switches dropped, a namespaced link reduced to its words (none
 * for a category), each title read as `linksOf` reads it, one paragraph a
 * line. The Shaheed Minar
 * "established to [[memorialization|commemorate]] those killed during the
 * [[Bengali language movement]]" reads "established to
 * ⟦commemorate→Memorialization⟧ those killed during the ⟦Bengali language
 * movement→Bengali language movement⟧".
 */
export function markedLead(wikitext: string): MarkedLead {
  const titles = new Set<string>();
  const marked = proseOf(wikitext).replace(LINK_WITH_TRAIL, (_whole, link: string, trail: string) => {
    const [target, ...label] = link.split('|');
    const piped = label.join('|').trim();
    const title = linkTitle(link);
    if (!title) return piped ? piped + trail : '';
    titles.add(title);
    // The pipe trick, `[[Foo (bar)|]]`, shows the target's words.
    return `⟦${(piped || target.trim()) + trail}→${title}⟧`;
  });
  const text = withoutTags(marked)
    .replace(/'{2,}/g, '')
    .replace(/__[A-Z]+__/g, '')
    .replace(/&nbsp;/g, ' ')
    // A paragraph ends at a blank line; a single line end inside one is a space, as English Wikipedia shows it.
    .split(/\n[ \t]*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return { text, titles: [...titles].sort() };
}

/** The articles the dedication sentences of a lead link, in the order they appear, once each. */
export function dedicationLinks(wikitext: string): string[] {
  const sentences = proseOf(wikitext).split(/(?<=[.!?])\s+/).filter((sentence) => DEDICATION_SENTENCE.test(sentence));
  return [...new Set(sentences.flatMap(linksOf))];
}

/** Every article a lead's prose links, in the order they appear, once each: the events and people of the place's story. */
export function leadLinks(wikitext: string): string[] {
  return [...new Set(linksOf(proseOf(wikitext)))];
}

/** Whether `inner` lies wholly within `outer`. */
export function within(inner: Span, outer: Span): boolean {
  return inner.from >= outer.from && inner.to <= outer.to;
}

/** Whether two spans share a day. */
export function overlaps(a: Span, b: Span): boolean {
  return a.from <= b.to && b.from <= a.to;
}

/** What a place says beside its reading that may narrow a war it names, as items. */
export interface WarEvidence {
  /** The place's own significant events (`P793`). */
  events: readonly string[];
  /** The people it depicts (`P180`). */
  depicts: readonly string[];
  /** What its lead links where it says what the place is for; none where the lead was not read. */
  dedicated: readonly string[];
  /** Everything its lead links; null where the lead was not read, which tells no story and drops nothing. */
  linked: readonly string[] | null;
  /** The place's name, which names the one person a bust shows. */
  name?: string;
  /**
   * The lead's links English Wikipedia files as people (`BIOGRAPHY_CATEGORY`):
   * the local subset keeps no item a lead alone names, so whether Roman
   * Shukhevych is a human is asked of his article.
   */
  biographies?: readonly string[];
  /** The subjects the check of the place's line dropped (`lineCheck.ts`, #3365): a war is narrowed to none of them. */
  dropped?: ReadonlySet<string>;
}

/** A category English Wikipedia files every biography under: a year or century of birth or death, or *Living people*. */
export const BIOGRAPHY_CATEGORY = /^(?:\d{1,4}s? (?:BC )?(?:births|deaths)|\d{1,2}(?:st|nd|rd|th)-century (?:BC )?(?:births|deaths)|Living people)$/;

/**
 * The reading with each war it names replaced by what the place is for within
 * that war, by the first narrowing of the module's list that names anything,
 * or the reading as it was where none does. `via` names the narrowing that
 * replaced the first war; a war dropped for an event the categories named
 * beside it keeps the reading's own `via`, since the categories named both.
 */
export function narrowWars(
  reading: Commemorates,
  evidence: WarEvidence,
  kinds: ReadonlyMap<string, SubjectKind>,
  articles: ReadonlyMap<string, string>,
): Commemorates {
  const spanOfWar = (item: string) => {
    const kind = kinds.get(item);
    return kind?.war ? kind.span : null;
  };
  const wars = reading.subjects.flatMap((subject) => {
    const span = spanOfWar(subject.item);
    return span ? [{ item: subject.item, span }] : [];
  });
  if (!wars.length) return reading;
  const inside = (item: string, war: { item: string; span: Span }) => {
    const kind = kinds.get(item);
    return item !== war.item && !evidence.dropped?.has(item) && Boolean(kind?.occurrence && kind.span && within(kind.span, war.span));
  };
  const story = evidence.linked ? new Set([...evidence.linked, ...evidence.events]) : null;
  const fromCategories = reading.via === 'memorials-category';
  const during = (item: string, war: { item: string; span: Span }) => {
    const kind = kinds.get(item);
    return item !== war.item && Boolean(kind?.occurrence && kind.span && overlaps(kind.span, war.span));
  };
  // An event the categories name during one of their wars that the place's story never tells is no subject (Miła 18).
  const untold = (item: string) => fromCategories && story !== null && !story.has(item) && wars.some((war) => during(item, war));
  const onlyWars = reading.subjects.every((subject) => spanOfWar(subject.item));
  const subjectOf = (item: string): CommemoratedSubject => ({ item, label: kinds.get(item)?.label ?? item, articleUrl: articles.get(item) ?? null });

  const subjects: CommemoratedSubject[] = [];
  let via: CommemorationVia | null = null;
  let changed = false;
  for (const subject of reading.subjects) {
    const war = wars.find((w) => w.item === subject.item);
    if (!war) {
      if (untold(subject.item)) changed = true;
      else subjects.push(subject);
      continue;
    }
    const narrower = narrowerThan(war, inside, { evidence, story, onlyWars, fromCategories, reading, kinds });
    if (!narrower) {
      subjects.push(subject);
      continue;
    }
    changed = true;
    via ??= narrower.via;
    subjects.push(...narrower.items.map(subjectOf));
  }
  if (!changed) return reading;
  const once = subjects.filter((subject, i) => subjects.findIndex((other) => other.item === subject.item) === i);
  return { via: via ?? reading.via, subjects: once };
}

/** What `narrowerThan` reads beside the war. */
interface NarrowingContext {
  evidence: WarEvidence;
  story: ReadonlySet<string> | null;
  onlyWars: boolean;
  fromCategories: boolean;
  reading: Commemorates;
  kinds: ReadonlyMap<string, SubjectKind>;
}

/** The first narrowing of a war that names anything, with the `via` it is stored under; null where none does. */
function narrowerThan(
  war: { item: string; span: Span },
  inside: (item: string, war: { item: string; span: Span }) => boolean,
  { evidence, story, onlyWars, fromCategories, reading, kinds }: NarrowingContext,
): { items: string[]; via: WarNarrowing | null } | null {
  const own = evidence.events.filter((item) => inside(item, war));
  if (own.length) return { items: own, via: WARS_NARROWED_BY_EVENT };
  const dedicated = evidence.dedicated.filter((item) => inside(item, war));
  if (dedicated.length) return { items: dedicated, via: WARS_NARROWED_BY_LEAD };
  const told = fromCategories && story ? reading.subjects.map((s) => s.item).filter((item) => story.has(item) && inside(item, war)) : [];
  if (told.length) return { items: told, via: null };
  const person = onlyWars ? personShown(evidence, kinds) : null;
  // Judged once the one person is known: dropping one of the two people a work shows makes the other no more its subject.
  return person && !evidence.dropped?.has(person) ? { items: [person], via: WARS_NARROWED_TO_PERSON } : null;
}

/** The one person a bust or statue shows: the one human `P180` names, or the one of `P180` and the lead's links its name carries. */
function personShown(evidence: WarEvidence, kinds: ReadonlyMap<string, SubjectKind>): string | null {
  const human = (item: string) => Boolean(kinds.get(item)?.human) || Boolean(evidence.biographies?.includes(item));
  const depicted = [...new Set(evidence.depicts.filter((item) => kinds.get(item)?.human))];
  if (depicted.length === 1) return depicted[0];
  const people = [...new Set([...depicted, ...(evidence.linked ?? []).filter(human)])]
    .map((item) => ({ item, label: kinds.get(item)?.label ?? '', articleUrl: null }));
  const named = wholeNameInPlace(people, evidence.name);
  return named.length === 1 ? named[0].item : null;
}

/**
 * Each reading that names a war, narrowed in place (`narrowWars`): the leads
 * of those places are read, every item they link resolved, and what a linked
 * item is learnt through `kindsOf`, the run's reading of what a subject is.
 * A link the place's name carries is asked of English Wikipedia's categories
 * too, where the run does not know it as a human: it may be the person a bust
 * shows. `kinds` and `articles` learn the linked items. Answers the places
 * whose lead could not be read this pass: their war stays as the reading
 * named it, which says nothing new of whom the place commemorates. `dropped`:
 * the subjects the check of each place's line dropped (`WarEvidence.dropped`).
 */
export async function narrowWarReadings(
  places: readonly CommemorationPlace[],
  readings: ReadonlyMap<string, PlaceReading>,
  claims: ReadonlyMap<string, SubjectClaims>,
  stores: { kinds: Map<string, SubjectKind>; articles: Map<string, string> },
  wiki: CommemorationWiki,
  kindsOf: (items: string[]) => Promise<Map<string, SubjectKind>>,
  dropped?: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Set<string>> {
  const { kinds, articles } = stores;
  const asked = places.filter((place) => readings.get(place.qid)?.commemorates?.subjects.some((subject) => kinds.get(subject.item)?.war));
  if (!asked.length) return new Set();
  const titleOf = new Map(asked.flatMap((place) => {
    const title = enwikiTitleOf(place.articleUrl);
    return title ? [[place.qid, title] as const] : [];
  }));
  const leads: Map<string, Lead> & { readonly failed?: ReadonlySet<string> } = titleOf.size
    ? await wiki.leads([...new Set(titleOf.values())])
    : new Map<string, Lead>();
  const linksOfPlace = new Map([...titleOf].flatMap(([qid, title]) => {
    const lead = leads.get(title)?.wikitext;
    return lead ? [[qid, { dedicated: dedicationLinks(lead), linked: leadLinks(lead) }] as const] : [];
  }));
  const titles = [...new Set([...linksOfPlace.values()].flatMap(({ linked }) => linked))];
  const resolved = titles.length ? await wiki.articleItems(titles) : new Map<string, { item: string }>();
  const items = new Map([...resolved].map(([title, { item }]) => [title, item]));
  const unknown = [...new Set([...items.values(), ...asked.flatMap((place) => {
    const own = claims.get(place.qid);
    return own ? [...own.significantEvents, ...own.depicts] : [];
  })])].filter((item) => !kinds.has(item));
  for (const [item, kind] of await kindsOf(unknown)) kinds.set(item, kind);
  for (const [title, item] of items) if (!articles.has(item)) articles.set(item, articleUrl(title));
  const itemsOf = (list: readonly string[]) => list.map((title) => items.get(title)).filter((item): item is string => Boolean(item));
  const biographies = await biographiesNamed(asked, linksOfPlace, items, kinds, wiki);
  for (const place of asked) {
    const reading = readings.get(place.qid);
    if (!reading?.commemorates) continue;
    const links = linksOfPlace.get(place.qid);
    const own = claims.get(place.qid);
    reading.commemorates = narrowWars(reading.commemorates, {
      events: own?.significantEvents ?? [],
      depicts: own?.depicts ?? [],
      dedicated: links ? itemsOf(links.dedicated) : [],
      linked: links ? itemsOf(links.linked) : null,
      name: place.label,
      biographies,
      dropped: dropped?.get(place.qid),
    }, kinds, articles);
  }
  return new Set([...titleOf].filter(([, title]) => leads.failed?.has(title)).map(([qid]) => qid));
}

/**
 * Of the lead links each place's name carries, the items whose English
 * article is a biography (`BIOGRAPHY_CATEGORY`) and that the run does not
 * already know as a human.
 */
async function biographiesNamed(
  places: readonly CommemorationPlace[],
  linksOfPlace: ReadonlyMap<string, { linked: string[] }>,
  items: ReadonlyMap<string, string>,
  kinds: ReadonlyMap<string, SubjectKind>,
  wiki: CommemorationWiki,
): Promise<string[]> {
  const titleOf = new Map<string, string>();
  for (const place of places) {
    const linked = (linksOfPlace.get(place.qid)?.linked ?? []).flatMap((title) => {
      const item = items.get(title);
      const kind = item ? kinds.get(item) : undefined;
      return item && kind && !kind.human ? [{ title, subject: { item, label: kind.label, articleUrl: null } }] : [];
    });
    const named = new Set(wholeNameInPlace(linked.map(({ subject }) => subject), place.label).map((subject) => subject.item));
    for (const { title, subject } of linked) if (named.has(subject.item)) titleOf.set(subject.item, title);
  }
  if (!titleOf.size) return [];
  const categories = await wiki.categories([...new Set(titleOf.values())]);
  return [...titleOf].filter(([, title]) => (categories.get(title) ?? []).some((category) => BIOGRAPHY_CATEGORY.test(category))).map(([item]) => item);
}

/** One page's lead as `prop=revisions` answers it under `formatversion=2`. */
const leadAnswerSchema = pagesAnswerSchema({
  /** A title no page can have, `[` in it. */
  invalid: z.unknown().optional(),
  revisions: z.array(z.object({
    revid: z.number().optional(),
    slots: z.object({ main: z.object({ content: z.string().optional() }).optional() }).optional(),
  })).optional(),
});

/** An article's lead: its wikitext, and the revision it was read from, which says whether it changed since (#2472). */
export interface Lead {
  wikitext: string;
  revid: number;
}

/**
 * The leads read, by the title asked, and the titles whose read failed: a
 * lead step tells a lead it could not read this pass from one there is none
 * of (#2491). `absent` names the titles the edition answered it has no article
 * for. A host's refusal (robots, `ai-input=no`) is neither: that lead is not
 * there to read, and asking again changes nothing.
 */
export class LeadsRead extends Map<string, Lead> {
  readonly failed = new Set<string>();
  readonly absent = new Set<string>();
}

/** How many articles' leads one ask reads: what the API answers with their text for a caller that is not signed in. */
export const LEADS_PER_ASK = 50;

/** How many whole articles one ask reads: twenty long ones stay under what one answer may hold. */
const ARTICLES_PER_ASK = 20;

/** What of an article is read: its lead (section 0) or all of it. */
interface Extent { section: Record<string, string>; perAsk: number; one: string; many: string }
const LEAD: Extent = { section: { rvsection: '0' }, perAsk: LEADS_PER_ASK, one: 'the lead of', many: 'the leads of' };
const WHOLE: Extent = { section: {}, perAsk: ARTICLES_PER_ASK, one: 'the article', many: 'the whole text of' };

/** What one ask reads, as a message names it. */
const readNamed = ({ one, many }: Extent, titles: readonly string[]) => (titles.length === 1
  ? `${one} ${titles[0]}` : `${many} ${titles.length} articles, ${titles[0]} first,`);

/**
 * One page's lead, or null where the edition has no such article; undefined
 * where the answer does not say, a page with neither a revision nor `missing`
 * having been cut off by the answer's size.
 */
function leadOf(page: PageOf<z.output<typeof leadAnswerSchema>>): Lead | null | undefined {
  const revision = page.revisions?.[0];
  if (!revision) return page.missing || page.invalid ? null : undefined;
  const wikitext = revision.slots?.main?.content;
  return wikitext && revision.revid ? { wikitext, revid: revision.revid } : null;
}

/** One ask's leads put under the titles asked for; a title the answer says nothing of is unread, not absent. */
async function readBatch(titles: string[], extent: Extent, options: CategoryOptions, budget: WaitBudget, out: LeadsRead): Promise<void> {
  const answer = await askWikipediaOnce({
    action: 'query', prop: 'revisions', rvprop: 'content|ids', rvslots: 'main', ...extent.section,
    redirects: '1', format: 'json', formatversion: '2', titles: titles.join('|'),
  }, options, budget, readNamed(extent, titles), leadAnswerSchema);
  const asked = askedTitles(titles, answer);
  for (const page of pagesOf(answer)) {
    const lead = leadOf(page);
    for (const title of asked.get(page.title ?? '') ?? []) {
      if (lead) out.set(title, lead);
      else if (lead === null) out.absent.add(title);
    }
  }
  for (const title of titles) if (!out.has(title) && !out.absent.has(title)) out.failed.add(title);
}

/** Leads that could not be read, logged, and named among the failed unless a host refused them. */
function unread(out: LeadsRead, extent: Extent, titles: readonly string[], error: unknown): void {
  if (!(error instanceof RobotsRefusal)) titles.forEach((title) => out.failed.add(title));
  console.warn(`${LOG_PREFIX} ${readNamed(extent, titles)} not read, so their places keep what they hold: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * The wikitext of each article's lead (section 0) and the revision it was
 * read from, by the title asked, `LEADS_PER_ASK` articles an ask. Leads that
 * cannot be read, their retries spent or the host refusing them, have no entry
 * and are logged: a war stays as the reading named it, and leads whose retries
 * were spent are named among the failed (`LeadsRead`). A cancelled run stops
 * here, and so does one that has spent its share of requests
 * (`liveRequests.ts`): every title it did not reach is among the failed.
 */
export const fetchLeads = (titles: readonly string[], options: CategoryOptions): Promise<LeadsRead> => fetchWikitext(titles, LEAD, options);

/** The whole wikitext of each article, by the rules `fetchLeads` reads its leads by. */
export const fetchWholeArticles = (titles: readonly string[], options: CategoryOptions): Promise<LeadsRead> => fetchWikitext(titles, WHOLE, options);

async function fetchWikitext(titles: readonly string[], extent: Extent, options: CategoryOptions): Promise<LeadsRead> {
  const out = new LeadsRead();
  const budget = options.budget ?? new WaitBudget(0);
  for (let at = 0; at < titles.length; at += extent.perAsk) {
    if (options.isCancelled?.() || !mayAskLive()) {
      titles.slice(at).forEach((left) => out.failed.add(left));
      break;
    }
    const batch = titles.slice(at, at + extent.perAsk);
    try {
      await readBatch(batch, extent, options, budget, out);
    } catch (error) {
      if (options.isCancelled?.()) throw error;
      unread(out, extent, batch, error);
    }
    await options.pause?.();
  }
  return out;
}
