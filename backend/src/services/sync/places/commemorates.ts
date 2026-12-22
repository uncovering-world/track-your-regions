/**
 * Whom or what a place commemorates (#2144): the subjects the card of a place
 * Public art or Monuments & memorials offers names on its "Commemorates" line,
 * read in seven steps, the first that names anyone answering. A later step is
 * not read for a place an earlier one answered, except that steps 3 and 4 may
 * widen what step 2 read (below). Towers, Bridges & engineering
 * marvels and Squares & streets read none of it (`SUBJECT_LINE_SOURCE_IDS`): their
 * namesake is the engineer or the patron, and the Eiffel Tower does not
 * commemorate Gustave Eiffel.
 *
 * 1. `P547` *commemorates*, every item value: the Lincoln Memorial →
 *    Abraham Lincoln.
 * 2. English Wikipedia's *Monuments and memorials to X*, *Memorials to X* or
 *    *Monuments to X* category of the place's article, X a name resolved to
 *    the article titled X exactly and that article to its item: the Statue of
 *    Unity is filed under *Memorials to Vallabhbhai Patel*.
 * 3. `P921` *main subject*, a value that is a person or an event: the
 *    Hermannsdenkmal → Arminius.
 * 4. `P138` *named after*, the same: the Alexander Column → Alexander I of
 *    Russia, where the Brandenburg Gate's namesake is a town and names
 *    nobody.
 * 5. *Statues of X*, resolved as in step 2.
 * 6. `P180` *depicts*, a person only: Nelson's Column → Horatio Nelson, and
 *    not the lions or the battles on its plinth.
 * 7. The lead of the place's English Wikipedia article, where two language
 *    models name the same linked article as whom or what the place
 *    commemorates today, a person, an occurrence or a group (`leadDedication.ts`, #2472):
 *    the Shaheed Minar in Dhaka → the Bengali language movement; where that
 *    names none or there is none, the lead of its article in its country's
 *    language (`ownLanguage.ts`, #2491): the Democracy Monument → the Siamese
 *    revolution of 1932. Read after a war is narrowed, and only where the run
 *    has both models' keys.
 *
 * Step 2 also reads English Wikipedia's *Monuments and memorials related to X*
 * or *concerning X*, *X monuments and memorials*, *X memorials in Y* and
 * *X memorials*, X a person or an event there, since those titles also name
 * classes (*Military monuments and memorials*): the National Monument of
 * Scotland → the Napoleonic Wars, Mamayev Kurgan (*World War II memorials in
 * Russia*) → World War II, which its lead then narrows to the Battle of
 * Stalingrad. A war a category names that began after the place did stands
 * only beside one the place began after (#2707, ADR-0245 decision 3,
 * `readingOfPlace`).
 * A category names only the people English Wikipedia has one for, so where
 * step 3 or 4 names everyone step 2 named and more, that statement answers
 * instead (`widenedCategory`, #2456): the Marx-Engels-Forum is filed under
 * Karl Marx alone and named after Marx and Engels.
 *
 * What a work shows is not always whom it was raised for (#2404). A holy
 * figure — a deity in Wikidata's class tree, Jesus Christ among them, or a
 * person the churches canonised, the Buddha among them — that a step reading
 * what a work shows names (3, 5 and 6, `DEPICTION_STEPS`) is kept as what the
 * place depicts, never as its dedication: Christ the Redeemer depicts Jesus
 * Christ. The first of those steps to name one answers it, whether or not a
 * dedication was read. A step that names only holy figures leaves the
 * dedication to the steps after it.
 *
 * A group is no dedication. A work filed under several *Statues of*
 * categories shows many figures, and those categories name nothing of it, not
 * even what it depicts: the Holy Trinity Column in Olomouc, under *Statues of
 * Jesus* and *Statues of the Virgin Mary*, shows the Trinity, the Virgin and
 * dozens of saints. A work that depicts more than `MAX_DEDICATED_FIGURES`
 * people is a scene, and of them only those whose name the place's own name
 * carries are its dedication: the Luther Monument in Worms commemorates Martin
 * Luther and not the eight reformers and princes around him, and Istanbul's
 * Republic Monument, naming none of its five founders, names no dedication.
 *
 * What a work shows is also everyone its `P180` names (#2436), a person, a
 * holy figure or a named figure of fiction, myth or legend (`someone`), after
 * the holy figures and with no one the dedication names: the Republic
 * Monument depicts its five founders, the Monument to Miguel de Cervantes Don
 * Quixote and Sancho Panza. A horse, a lion or a sword is no one. This never
 * changes the dedication.
 *
 * A `P180` statement may say in what form the work shows its figure, by its
 * `P3831` *object of statement has role* (#2485): the Lady Godiva statue in
 * Coventry shows Lady Godiva as an equestrian. The role item's English label
 * goes on that figure, on whichever line it stands (`withRoles`).
 *
 * Every line these steps name is then checked against the lead of the place's
 * English article by the same two models (`lineCheck.ts`, #3365, ADR-0295),
 * where the run has their keys. A subject the check drops is no value of the
 * place's line at any step: the line keeps the others, and one left with
 * nobody is read again as though its step had named nobody, narrowed and
 * checked the same way (`checkReadings`). *Depicts* is read by its own rule and
 * is not checked, so a person the work's `P180` shows and the line lost is
 * named there: Napoleon, who raised the Vendôme Column to the battle of
 * Austerlitz and stands on top of it.
 *
 * Statements are read at their best rank, in the item's order; a category's
 * subjects by item id. A person is `P31` human (Q5); an event carries a point
 * in time (`P585`), a start (`P580`) or an end (`P582`). A value with no label
 * in any language names nobody a reader can read, and is not taken. A
 * subject's article is Wikidata's English sitelink, or, for one a category
 * named, the article its title resolved to.
 *
 * Wikidata is read through the run's door, from the local subset where the run
 * reads it (`subset/commemorates.ts`). English Wikipedia's categories are read
 * from the copy of its structure where one is built, and from the live API
 * otherwise (`commemorationWiki`). Both follow a title that is a redirect, the
 * copy through English Wikipedia's redirect table (`wikipediaStructure.ts`),
 * and a category's subject only a redirect named is kept only where it is a
 * person, an event or a holy figure (`withoutLooseRedirects`).
 */

import {
  DEPICTION_STEPS, MAX_COMMEMORATED_SUBJECTS, MAX_SUBJECT_ROLE_LENGTH, tidyRole, type CommemoratedSubject, type Commemorates,
  type CommemorationStep, type CommemorationVia, type Depicts, type DepictionStep, type SubjectLine,
} from '@tyr/shared/commemorates';
import { chunk, fetchEnglishArticles, values, type SparqlFn } from '../wikidataQueries.js';
import {
  delay, extractQid, isQid, LABEL_LANGS, SPARQL_DELAY_MS, SPARQL_WAIT_BUDGET_MS, statementIdOf, WaitBudget, waitMessage,
  WIKIDATA_USER_AGENT, type SparqlBinding,
} from '../wikidataUtils.js';
import { readsSubset } from '../subset/reader.js';
import { CLASSICAL_MYTHOLOGY_CLASSES } from '../publicArt/classes.js';
import { yearOfLiteral } from '../publicArt/queries.js';
import { CLAIM_PROPERTIES, withStatement, type SubjectProperty } from './subjectStatements.js';
import { DEITY, FIGURE_CLASSES, GROUP_CLASSES, OCCURRENCE, spanOf, subsetSubjectClaims, subsetSubjectKinds, WAR } from '../subset/commemorates.js';
import { articleUrl } from '../subset/values.js';
import { latestStructure } from '../../dumps/wikipedia/structureTables.js';
import { structureArticleItems, structureCategories } from '../wikipediaStructure.js';
import { enwikiTitleOf, fetchWikipediaCategories, type CategoryOptions } from '../wikipediaCategories.js';
import { articleItemsOfRun } from './articleItems.js';
import { openingsOfRun, plainOpeningsOfRun } from './articleOpenings.js';
import { narrowWarReadings, type Lead, type Span } from './warNarrowing.js';
import type { PlainLeads } from '../plainLeads.js';
import { checkLines, type LineCheck } from './lineCheck.js';
import { namedInPlace } from './placeNames.js';
import { readLeadDedications, type LeadDedicationReader } from './leadDedication.js';
import { fetchOwnLanguageArticles } from './ownLanguage.js';
import type { SyncProgress } from '../types.js';

const BATCH = 50;

const NO_CLAIMS: SubjectClaims = { commemorates: [], mainSubjects: [], namedAfter: [], depicts: [], significantEvents: [] };

/** The items a place names, by property, at their best rank. */
export interface SubjectClaims {
  /** `P547` commemorates. */
  commemorates: string[];
  /** `P921` main subject. */
  mainSubjects: string[];
  /** `P138` named after. */
  namedAfter: string[];
  /** `P180` depicts. */
  depicts: string[];
  /** `P793` significant event, which may narrow a war the reading names (`warNarrowing.ts`). */
  significantEvents: string[];
  /**
   * The form each depicted item is shown in, by item, where the `P180`
   * statement's `P3831` *object of statement has role* names one with an
   * English label (#2485): Lady Godiva → equestrian.
   */
  roles?: Record<string, string>;
  /**
   * The id of the best-rank statement that names each item, by property and
   * item (`Q…$…`): where a subject was read, kept on its row (#2650).
   */
  statements?: Partial<Record<SubjectProperty, Record<string, string>>>;
  /**
   * The year the place began, its earliest `P571` *inception*, where Wikidata
   * says: a war or an event a category names that began after it is no
   * dedication the place was raised with (#2707).
   */
  began?: number;
}

/** The claims that list items, each read from a column of the live answer. */
export type ClaimList = Exclude<keyof SubjectClaims, 'roles' | 'statements' | 'began'>;


/** What a value is: its label, whether it is a person or an event, and whether it is a holy figure. */
export interface SubjectKind {
  label: string;
  human: boolean;
  event: boolean;
  /** A deity (`P31` under Q178885) or a person canonised (`P411`): what a religious work shows. */
  holy: boolean;
  /** A figure of classical mythology (`CLASSICAL_MYTHOLOGY_CLASSES`): art's subject, and no religion's (#2279). */
  classical: boolean;
  /** A war (`P31` under Q198), which the place's lead may narrow (`warNarrowing.ts`). */
  war: boolean;
  /** An occurrence (`P31` under Q1190554): what a war may be narrowed to, where an item with dates may be a peninsula. */
  occurrence: boolean;
  /** A named figure of fiction, myth or legend, or a personification (`FIGURE_CLASSES`): someone a work shows (#2436). */
  figure: boolean;
  /** A group of people, a family or an ethnic group (`GROUP_CLASSES`): whom a dedication read from a lead may name (#2472). */
  group: boolean;
  /** When it happened: its start (`P580`) or point in time (`P585`) to its end (`P582`), where Wikidata says. */
  span: Span | null;
}

/** The items English Wikipedia's categories of a place's article name, by step, in item order. */
export interface FiledSubjects {
  /** *Monuments and memorials to X*: anyone. */
  memorials: string[];
  /** *Monuments and memorials related to X*, *X monuments and memorials*: a person or an event. */
  concerning: string[];
  statues: string[];
  /** How many *Statues of* categories the article is filed under, resolved or not. */
  statueCategories: number;
}

/** The two values of one place: whom it commemorates, and the people and figures it depicts. */
export interface PlaceReading {
  commemorates: Commemorates | null;
  depicts: Depicts | null;
  /**
   * Whether the work is raised to no one and depicts a figure no classical myth
   * holds, which makes a plain sculpture a religious statue (#2279). A work the
   * reading names a dedication for is that dedication's first: the Column of
   * Marcus Aurelius carries Paul the Apostle and is named for the emperor.
   */
  religious?: boolean;
  /**
   * The holy figures the reading's own steps named, apart from the people and
   * figures `P180` adds: what alone decides `religious`, so a fountain's
   * Triton and Oceanus make no religious statue of the Trevi Fountain (#2436).
   */
  holyFigures?: string[];
}

/**
 * The most people a work may depict for them all to be whom it was raised
 * for: Mount Rushmore's four presidents and Cape Town's four laureates on
 * Nobel Square are, the nine figures of the Luther Monument in Worms and the
 * five founders on Istanbul's Republic Monument are a scene, of whom only the
 * one the place is named for is its dedication (#2404).
 */
export const MAX_DEDICATED_FIGURES = 4;

/** The item a title resolves to, and whether only a redirect led there. */
export interface ResolvedArticle {
  item: string;
  redirected: boolean;
}

/**
 * English Wikipedia as the reading reads it: each article's categories, the
 * item of each article titled so or redirected to from that title, and the
 * wikitext of an article's lead with its revision, which narrows a war
 * (`warNarrowing.ts`) and names a dedication no other step does
 * (`leadDedication.ts`). The lead and the item of a title are also asked of
 * the edition of a place's own language (#2491).
 */
export interface CommemorationWiki {
  categories(titles: string[]): Promise<Map<string, string[]>>;
  /** `host`: another edition than English (`ru`), whose own title-to-item lookup answers (#2491). */
  articleItems(titles: string[], host?: string): Promise<Map<string, ResolvedArticle>>;
  /**
   * `forModel`: the leads go to a language model, which a site's `ai-input=no`
   * signal refuses (`modelInput`); `host`: another edition than English, the
   * place's own language's (`ownLanguage.ts`, #2491). `failed` names the
   * titles whose read failed, a host's refusal aside (`LeadsRead`).
   */
  leads(titles: string[], forModel?: boolean, host?: string): Promise<Map<string, Lead> & { readonly failed?: ReadonlySet<string> }>;
  /** The leads in plain words, cut as the check of a line reads them (`lineCheck.ts`), always as a model's input. */
  plainLeads(titles: string[], host?: string): Promise<PlainLeads>;
}

/** The place the reading is asked about: its item, and its English Wikipedia article. */
export interface CommemorationPlace {
  qid: string;
  articleUrl: string | null;
  /** The place's name, which says whom of a group scene it is for (`MAX_DEDICATED_FIGURES`). */
  label?: string;
}

/**
 * A category that names whom a place is a memorial to, X captured. X is a
 * name: it starts with a capital letter, and a leading *the* is not X's.
 * English Wikipedia writes a class of people with a small letter inside a
 * category title (*Statues of military personnel*, *Statues of men in
 * Poland*), and a class is nobody a card can name.
 */
export const MEMORIALS_CATEGORY = /^(?:Monuments and memorials|Memorials|Monuments) to (?:the )?(\p{Lu}.*)$/u;

/**
 * Categories that name what a memorial concerns, X captured: *Monuments and
 * memorials related to the Napoleonic Wars*, *Warsaw Uprising monuments and
 * memorials*, *World War I memorials in New Zealand*, *Balkan Wars memorials*. They name classes too
 * (*Military monuments and memorials*), so X counts only where it is a person
 * or an event.
 */
export const CONCERNING_CATEGORIES: readonly RegExp[] = [
  /^(?:Monuments and memorials|Memorials|Monuments) (?:related to|concerning) (?:the )?(\p{Lu}.*)$/u,
  /^(?:The )?(\p{Lu}.*?) monuments and memorials$/u,
  // Not *Monuments and memorials in Warsaw*, which says where and not what.
  /^(?:The )?(?!Monuments and memorials )(\p{Lu}.*?) (?:monuments and memorials|memorials) in \p{Lu}.*$/u,
  // *Balkan Wars memorials*, with no place after it (#2707).
  /^(?:The )?(?!Monuments and )(\p{Lu}.*?)(?<! monuments and) memorials$/u,
];

/**
 * A memorials category's X with the place after it taken off (#2434):
 * *Monuments and memorials to Mustafa Kemal Atatürk in Turkey* captures
 * "Mustafa Kemal Atatürk in Turkey", which is no article's title. The place is
 * the name after the last " in ", a word with a capital letter, "the" before it
 * allowed. Null where X holds none.
 */
export function withoutPlace(title: string): string | null {
  const at = title.lastIndexOf(' in ');
  // A country's name may take "the" before it: "Abraham Lincoln in the United States".
  return at > 0 && /^(?:the )?\p{Lu}/u.test(title.slice(at + ' in '.length)) ? title.slice(0, at) : null;
}

/** A category that names whom a statue shows, X captured, as `MEMORIALS_CATEGORY`. */
export const STATUES_CATEGORY = /^Statues of (?:the )?(\p{Lu}.*)$/u;

/** The article titles the categories name under `pattern`, in the categories' order, once each. */
export function categoryTitles(categories: readonly string[], pattern: RegExp): string[] {
  return [...new Set(categories.map((category) => pattern.exec(category)?.[1]?.trim()).filter((x): x is string => Boolean(x)))];
}

/** Item ids by their number, the order a category's subjects are read in. */
const byItem = (a: string, b: string) => Number(a.slice(1)) - Number(b.slice(1));

type Accepts = (kind: SubjectKind) => boolean;
const anyone: Accepts = () => true;
const humanOrEvent: Accepts = (kind) => kind.human || kind.event;
const human: Accepts = (kind) => kind.human;
const humanEventOrHoly: Accepts = (kind) => kind.human || kind.event || kind.holy;
/** Someone a card names among what a work shows: a person, a holy figure, a named figure of fiction, myth or legend (#2436). */
const someone: Accepts = (kind) => kind.human || kind.holy || kind.figure;

const SHOWS: ReadonlySet<CommemorationStep> = new Set<CommemorationStep>(DEPICTION_STEPS);

/** What a step found: the dedication it names, and the holy figures it shows. */
interface Found {
  dedicated: CommemoratedSubject[];
  holy: CommemoratedSubject[];
}

/** One step: what it reads, which values it takes, and what it keeps of what it found where that is a group. */
type Step = [CommemorationStep, ReadonlyArray<readonly [readonly string[], Accepts]>, (found: Found) => Found];

const asFound = (found: Found) => found;

/** The values a step accepts, once each in its order: its holy figures apart where the step reads what a work shows. */
function subjectsOfStep(
  lists: Step[1], shows: boolean, kinds: ReadonlyMap<string, SubjectKind>, articles: ReadonlyMap<string, string>,
): Found {
  const dedicated: CommemoratedSubject[] = [];
  const holy: CommemoratedSubject[] = [];
  const seen = new Set<string>();
  for (const [items, accepts] of lists) {
    for (const item of items) {
      const kind = kinds.get(item);
      if (seen.has(item) || !kind || !accepts(kind)) continue;
      seen.add(item);
      (shows && kind.holy ? holy : dedicated).push({ item, label: kind.label, articleUrl: articles.get(item) ?? null });
    }
  }
  return { dedicated, holy };
}

/** The year a war or an event began, where Wikidata says; a span's ends are days, YYYYMMDD, negative before the common era. */
function yearBegun(kind: SubjectKind | undefined): number | null {
  return kind?.span && (kind.event || kind.occurrence) ? Math.trunc(kind.span.from / 10000) : null;
}

/** Whether a war or an event began in a year after `began`, the place's own; false where either is not known. */
function laterThan(kind: SubjectKind, began: number | undefined): boolean {
  const year = yearBegun(kind);
  return began !== undefined && year !== null && year > began;
}

/** Whether a war or an event began in the place's year `began` or before it; false where either is not known. */
function earlierThan(kind: SubjectKind | undefined, began: number | undefined): boolean {
  const year = yearBegun(kind);
  return began !== undefined && year !== null && year <= began;
}

/** The statement steps that may widen a category's reading (#2456). */
const WIDENING_STEPS: ReadonlySet<CommemorationStep> = new Set<CommemorationStep>(['main-subject', 'named-after']);

/**
 * A category's reading, or a later statement's that names everyone it named
 * and more (#2456): English Wikipedia files a place only under the people it
 * has a *Monuments and memorials to* category for, so the Marx-Engels-Forum is
 * filed under Karl Marx alone while its `P138` names Marx and Engels. A
 * statement that names fewer, or others, leaves the category's reading.
 */
function widenedCategory(
  category: Commemorates, steps: readonly Step[], kinds: ReadonlyMap<string, SubjectKind>, articles: ReadonlyMap<string, string>,
  dropped: ReadonlySet<string>,
): Commemorates {
  const named = category.subjects.map((subject) => subject.item);
  for (const [via, lists, ofGroup] of steps) {
    if (!WIDENING_STEPS.has(via)) continue;
    // Read within what the line keeps, so a subject the category named is never cut off by the limit.
    const kept = ofGroup(subjectsOfStep(lists, SHOWS.has(via), kinds, articles)).dedicated
      .filter((subject) => !dropped.has(subject.item)).slice(0, MAX_COMMEMORATED_SUBJECTS);
    const items = new Set(kept.map((subject) => subject.item));
    if (items.size > named.length && named.every((item) => items.has(item))) return { via, subjects: kept };
  }
  return category;
}

/** The six steps over one place's claims and categories, in the order they answer. */
function stepsOf(claims: SubjectClaims, filed: FiledSubjects, kinds: ReadonlyMap<string, SubjectKind>, placeName?: string): readonly Step[] {
  // A war or an event a category names that began after the place did is a
  // later dedication, which may not stand today (#2707): the Congress Column,
  // raised in 1850 for the National Congress, is filed under World War I
  // memorials for the tomb at its foot. Where the category also names one the
  // place began after, the place was raised for that one and the later one
  // extends it: the Shrine of Remembrance, begun in 1918, commemorates World
  // War I and World War II. Where a later one is all it names, the later steps
  // and the lead answer.
  const raisedFor = [...filed.memorials, ...filed.concerning].some((item) => earlierThan(kinds.get(item), claims.began));
  const before = (accepts: Accepts): Accepts => (kind) => accepts(kind) && (raisedFor || !laterThan(kind, claims.began));
  return [
    ['commemorates', [[claims.commemorates, anyone]], asFound],
    ['memorials-category', [[filed.memorials, before(anyone)], [filed.concerning, before(humanOrEvent)]], asFound],
    ['main-subject', [[claims.mainSubjects, humanEventOrHoly]], asFound],
    ['named-after', [[claims.namedAfter, humanOrEvent]], asFound],
    ['statues-category', [[filed.statues, anyone]], (found) => (filed.statueCategories > 1 ? { dedicated: [], holy: [] } : found)],
    ['depicts', [[claims.depicts, human]], ({ dedicated, holy }) => ({
      dedicated: dedicated.length > MAX_DEDICATED_FIGURES ? namedInPlace(dedicated, placeName) : dedicated, holy,
    })],
  ];
}

const NOBODY: ReadonlySet<string> = new Set();

/**
 * Whom the first step that names a dedication names. A subject the check
 * dropped is taken off after the step has counted its group, so a scene of
 * five is no dedication of the four left.
 */
function dedicationOf(
  steps: readonly Step[], kinds: ReadonlyMap<string, SubjectKind>, articles: ReadonlyMap<string, string>, dropped: ReadonlySet<string>,
): Commemorates | null {
  for (const [via, lists, ofGroup] of steps) {
    const dedicated = ofGroup(subjectsOfStep(lists, SHOWS.has(via), kinds, articles)).dedicated.filter((subject) => !dropped.has(subject.item));
    if (!dedicated.length) continue;
    const line: Commemorates = { via, subjects: dedicated.slice(0, MAX_COMMEMORATED_SUBJECTS) };
    return via === 'memorials-category' ? widenedCategory(line, steps, kinds, articles, dropped) : line;
  }
  return null;
}

/** The holy figures of the first step reading what a work shows that names one. */
function holyShown(steps: readonly Step[], kinds: ReadonlyMap<string, SubjectKind>, articles: ReadonlyMap<string, string>): Depicts | null {
  for (const [via, lists, ofGroup] of steps) {
    const { holy } = ofGroup(subjectsOfStep(lists, SHOWS.has(via), kinds, articles));
    if (holy.length) return { via: via as DepictionStep, subjects: holy };
  }
  return null;
}

/** What the check said of a place's line, as its reading takes it. */
export interface CheckedLine {
  /** The items it dropped, which no step names a dedication for. */
  dropped?: ReadonlySet<string>;
  /** The place's line where it is decided already, null for none: *Depicts* is read beside it. */
  line?: Commemorates | null;
}

/**
 * The two values of one place: the accepted values of the first step that
 * names a dedication, and what the work shows (the holy figures of the first
 * step reading it that names one, then everyone `P180` names), each with its
 * labels and articles, at most `MAX_COMMEMORATED_SUBJECTS` of them, or null
 * where no step does.
 */
export function readingOfPlace(
  claims: SubjectClaims,
  filed: FiledSubjects,
  kinds: ReadonlyMap<string, SubjectKind>,
  articles: ReadonlyMap<string, string>,
  placeName?: string,
  { dropped = NOBODY, line }: CheckedLine = {},
): PlaceReading {
  const steps = stepsOf(claims, filed, kinds, placeName);
  const commemorates = line === undefined ? dedicationOf(steps, kinds, articles, dropped) : line;
  const holy = holyShown(steps, kinds, articles);
  // Everyone `P180` names follows the holy figures, the people of a scene
  // among them (#2436): the Republic Monument shows its five founders, though
  // it commemorates none of them.
  const seen = new Set<string>();
  const figures = [...(holy?.subjects ?? []), ...subjectsOfStep([[claims.depicts, someone]], false, kinds, articles).dedicated]
    .filter((subject) => !seen.has(subject.item) && seen.add(subject.item));
  // A figure the dedication already names is not said twice: Nelson's Column
  // commemorates Horatio Nelson, and depicting him adds nothing.
  const dedicatedTo = new Set(commemorates?.subjects.map((subject) => subject.item));
  const shown = figures.filter((subject) => !dedicatedTo.has(subject.item));
  const holyFigures = (holy?.subjects ?? []).map((subject) => subject.item).filter((item) => !dedicatedTo.has(item));
  // The step that named the first figure kept, which is `P180` where no holy figure a step named is left.
  const via = holyFigures.length && holy ? holy.via : 'depicts';
  return {
    commemorates,
    depicts: shown.length ? { via, subjects: shown.slice(0, MAX_COMMEMORATED_SUBJECTS) } : null,
    ...(holyFigures.length ? { holyFigures } : {}),
  };
}

/** Which binding of the live answer each list of a place's claims is read from. */
const CLAIM_COLUMNS: ReadonlyArray<[string, ClaimList]> = [
  ['commemorates', 'commemorates'], ['subject', 'mainSubjects'], ['namesake', 'namedAfter'], ['depicts', 'depicts'],
  ['happened', 'significantEvents'],
];

/**
 * The role item behind each role a place's live claims hold, by the item shown:
 * the live answer has no row order, so the lowest role id wins, as in the
 * subset reading, and a run does not flip a role between two it names.
 */
const roleItemOf = new WeakMap<SubjectClaims, Map<string, string>>();

/** What one row of the live answer adds to its place's claims: one statement. */
function addClaim(claims: SubjectClaims, row: SparqlBinding): void {
  for (const [column, list] of CLAIM_COLUMNS) {
    const value = extractQid(row[column]?.value ?? '');
    if (!isQid(value)) continue;
    // Two statements may name one item: it is listed once, under the first.
    if (!claims[list].includes(value)) claims[list].push(value);
    if (row.st?.value) withStatement(claims, CLAIM_PROPERTIES[list], value, statementIdOf(row.st.value));
  }
  const shown = extractQid(row.shown?.value ?? '');
  const role = extractQid(row.role?.value ?? '');
  const label = row.roleLabel?.value;
  if (!isQid(shown) || !isQid(role) || !label) return;
  const chosen = roleItemOf.get(claims) ?? new Map<string, string>();
  const current = chosen.get(shown);
  if (current !== undefined && byItem(current, role) <= 0) return;
  chosen.set(shown, role);
  roleItemOf.set(claims, chosen);
  claims.roles = { ...claims.roles, [shown]: label };
}

/** The claims of each place, as `subsetSubjectClaims` answers; a place that names none has no entry. */
export async function fetchSubjectClaims(sparql: SparqlFn, qids: string[]): Promise<Map<string, SubjectClaims>> {
  if (readsSubset(sparql)) return subsetSubjectClaims(qids);
  const out = new Map<string, SubjectClaims>();
  for (const batch of chunk(qids, BATCH)) {
    const rows = await sparql(`
      SELECT ?e ?st ?commemorates ?subject ?namesake ?depicts ?happened ?inception ?shown ?role ?roleLabel WHERE {
        VALUES ?e { ${values(batch)} }
        { ?e p:P547 ?st . ?st a wikibase:BestRank ; ps:P547 ?commemorates }
        UNION { ?e p:P921 ?st . ?st a wikibase:BestRank ; ps:P921 ?subject }
        UNION { ?e p:P138 ?st . ?st a wikibase:BestRank ; ps:P138 ?namesake }
        UNION { ?e p:P180 ?st . ?st a wikibase:BestRank ; ps:P180 ?depicts }
        UNION { ?e p:P793 ?st . ?st a wikibase:BestRank ; ps:P793 ?happened }
        UNION { ?e p:P571 ?st . ?st a wikibase:BestRank ; ps:P571 ?inception }
        UNION {
          ?e p:P180 ?statement . ?statement a wikibase:BestRank ; ps:P180 ?shown ; pq:P3831 ?role .
          ?role rdfs:label ?roleLabel . FILTER(LANG(?roleLabel) = "en")
        }
      }`, { kind: 'edges', label: `whom or what ${batch.length} places commemorate` });
    for (const row of rows) {
      const qid = extractQid(row.e?.value ?? '');
      if (!isQid(qid)) continue;
      const claims = out.get(qid) ?? { commemorates: [], mainSubjects: [], namedAfter: [], depicts: [], significantEvents: [] };
      addClaim(claims, row);
      const began = yearOfLiteral(row.inception?.value);
      if (began !== null && (claims.began === undefined || began < claims.began)) claims.began = began;
      out.set(qid, claims);
    }
  }
  // The live answer has no statement order: by item, as a category's subjects are.
  for (const claims of out.values()) for (const [, list] of CLAIM_COLUMNS) claims[list].sort(byItem);
  return out;
}

/** Each value's label and what it is, as `subsetSubjectKinds` answers; a value with no label has no entry. */
export async function fetchSubjectKinds(sparql: SparqlFn, qids: string[]): Promise<Map<string, SubjectKind>> {
  if (readsSubset(sparql)) return subsetSubjectKinds(qids);
  const out = new Map<string, SubjectKind>();
  for (const batch of chunk(qids, BATCH)) {
    const rows = await sparql(`
      SELECT ?v ?vLabel ?human ?event ?holy ?classical ?war ?occurrence ?figure ?group ?start ?end ?at WHERE {
        VALUES ?v { ${values(batch)} }
        OPTIONAL { ?v wdt:P31 wd:Q5 . BIND(true AS ?human) }
        OPTIONAL { ?v wdt:P585|wdt:P580|wdt:P582 ?when . BIND(true AS ?event) }
        OPTIONAL {
          { ?v p:P31 ?cls . ?cls ps:P31/wdt:P279* wd:${DEITY} . FILTER NOT EXISTS { ?cls wikibase:rank wikibase:DeprecatedRank } }
          UNION { ?v wdt:P411 ?canonised }
          BIND(true AS ?holy)
        }
        OPTIONAL { VALUES ?myth { ${values(Object.keys(CLASSICAL_MYTHOLOGY_CLASSES))} } ?v wdt:P31 ?myth . BIND(true AS ?classical) }
        OPTIONAL { ?v wdt:P31/wdt:P279* wd:${WAR} . BIND(true AS ?war) }
        OPTIONAL { ?v wdt:P31/wdt:P279* wd:${OCCURRENCE} . BIND(true AS ?occurrence) }
        OPTIONAL { VALUES ?root { ${values([...FIGURE_CLASSES])} } ?v wdt:P31/wdt:P279* ?root . BIND(true AS ?figure) }
        OPTIONAL { VALUES ?people { ${values([...GROUP_CLASSES])} } ?v wdt:P31/wdt:P279* ?people . BIND(true AS ?group) }
        OPTIONAL { ?v wdt:P580 ?start }
        OPTIONAL { ?v wdt:P582 ?end }
        OPTIONAL { ?v wdt:P585 ?at }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "${LABEL_LANGS}" }
      }`, { kind: 'entities', label: `what ${batch.length} commemorated subjects are` });
    for (const row of rows) {
      const qid = extractQid(row.v?.value ?? '');
      const label = row.vLabel?.value;
      // The label service answers an item it has no name for with its id, which names nobody.
      if (!isQid(qid) || !label || isQid(label)) continue;
      const known = out.get(qid);
      const times = { start: row.start?.value, end: row.end?.value, at: row.at?.value };
      out.set(qid, {
        label,
        human: Boolean(row.human) || Boolean(known?.human),
        event: Boolean(row.event) || Boolean(known?.event),
        holy: Boolean(row.holy) || Boolean(known?.holy),
        classical: Boolean(row.classical) || Boolean(known?.classical),
        war: Boolean(row.war) || Boolean(known?.war),
        occurrence: Boolean(row.occurrence) || Boolean(known?.occurrence),
        figure: Boolean(row.figure) || Boolean(known?.figure),
        group: Boolean(row.group) || Boolean(known?.group),
        span: known?.span ?? spanOf(times.start ?? times.at, times.end ?? times.at),
      });
    }
  }
  return out;
}

/**
 * The items each place's article is filed as a memorial to, as concerning and
 * as a statue of, how many statues categories it is in, the article each of
 * those items was resolved from, and, per place, the items only a redirect of
 * that place's categories led to.
 */
async function readFiled(places: readonly CommemorationPlace[], wiki: CommemorationWiki): Promise<{
  filed: Map<string, FiledSubjects>; articles: Map<string, string>; redirectedTo: Map<string, Set<string>>;
}> {
  const titleOfPlace = new Map(places.flatMap((place) => {
    const title = enwikiTitleOf(place.articleUrl);
    return title ? [[place.qid, title] as const] : [];
  }));
  const categories = await wiki.categories([...new Set(titleOfPlace.values())]);
  const named = new Map([...titleOfPlace].map(([qid, title]) => {
    const filed = categories.get(title) ?? [];
    return [qid, {
      memorials: categoryTitles(filed, MEMORIALS_CATEGORY),
      concerning: [...new Set(CONCERNING_CATEGORIES.flatMap((pattern) => categoryTitles(filed, pattern)))],
      statues: categoryTitles(filed, STATUES_CATEGORY),
    }] as const;
  }));
  const asked = [...new Set([...named.values()].flatMap(({ memorials, concerning, statues }) => [...memorials, ...concerning, ...statues]))];
  const items = asked.length ? await wiki.articleItems(asked) : new Map<string, ResolvedArticle>();
  // A memorials category's X that resolves to nothing is asked again without
  // the place after it (#2434); one that resolves whole keeps its "in".
  const shortened = new Map([...new Set([...named.values()].flatMap(({ memorials }) => memorials))]
    .filter((title) => !items.has(title))
    .flatMap((title) => {
      const short = withoutPlace(title);
      return short ? [[title, short] as const] : [];
    }));
  if (shortened.size) {
    for (const [title, item] of await wiki.articleItems([...new Set(shortened.values())])) items.set(title, item);
  }
  const resolvedTitle = (title: string) => {
    const short = shortened.get(title);
    return short !== undefined && items.has(short) ? short : title;
  };
  for (const [qid, subjects] of named) named.set(qid, { ...subjects, memorials: subjects.memorials.map(resolvedTitle) });
  const itemsOf = (titles: readonly string[]) => [...new Set(titles.flatMap((title) => items.get(title)?.item ?? []))].sort(byItem);
  // A place's item is direct where one of its own categories names its title; a
  // title another place's category names says nothing about this one's.
  const redirectedOnly = (titles: readonly string[]) => {
    const found = titles.flatMap((title) => items.get(title) ?? []);
    const direct = new Set(found.filter((f) => !f.redirected).map((f) => f.item));
    return new Set(found.filter((f) => f.redirected && !direct.has(f.item)).map((f) => f.item));
  };
  return {
    filed: new Map([...named].map(([qid, { memorials, concerning, statues }]) => [qid, {
      memorials: itemsOf(memorials), concerning: itemsOf(concerning), statues: itemsOf(statues), statueCategories: statues.length,
    }])),
    articles: new Map([...items].map(([title, { item }]) => [item, articleUrl(title)])),
    redirectedTo: new Map([...named].map(([qid, { memorials, concerning, statues }]) => [qid, redirectedOnly([...memorials, ...concerning, ...statues])])),
  };
}

/**
 * A category's subject only a redirect named is taken where it is a person,
 * an event or a holy figure (#2416): *Holocaust* is *The Holocaust* and
 * *Virgin Mary* is *Mary, mother of Jesus*, while *Pilgrims* redirects to
 * *Pilgrimage* and *Madonna and Child* to the art's genre, which a memorial to
 * the Pilgrims or a statue of the Virgin is neither.
 */
function withoutLooseRedirects(
  filed: Map<string, FiledSubjects>, redirectedTo: ReadonlyMap<string, ReadonlySet<string>>, kinds: ReadonlyMap<string, SubjectKind>,
): void {
  for (const [qid, subjects] of filed) {
    const loose = redirectedTo.get(qid);
    const keep = (item: string) => {
      const kind = kinds.get(item);
      return !loose?.has(item) || Boolean(kind && (kind.human || kind.event || kind.holy));
    };
    subjects.memorials = subjects.memorials.filter(keep);
    subjects.concerning = subjects.concerning.filter(keep);
    subjects.statues = subjects.statues.filter(keep);
  }
}

const NONE: FiledSubjects = { memorials: [], concerning: [], statues: [], statueCategories: 0 };

/**
 * The readings of a pass, by the place's item, and the places whose
 * *Commemorates* it could not read (`unread`): a lead it could not fetch, a
 * model could not answer about or the two models read differently, or one a
 * deployment without both keys does not ask. Of those the pass knows nothing
 * new, so the run leaves the line the place holds as it is
 * (`SubjectReading.unread`) rather than reading a key's outage, or two
 * models' disagreement, as a monument that commemorates nobody.
 */
export class CommemorationReadings extends Map<string, PlaceReading> {
  readonly unread = new Set<string>();
  /** The places among `unread` the two models left unread, a lead unasked or unagreed or a line unchecked: what a run left for its next pass of the leads. */
  readonly unreadLeads = new Set<string>();
}

/** Reads a place's two values again, from what the pass knows. */
type ReadPlace = (place: CommemorationPlace, checked?: CheckedLine) => void;

/** English Wikipedia, whose articles the steps' lines are checked against. */
const ENGLISH = { wiki: 'enwiki' };

/**
 * The steps' lines checked against the places' English articles
 * (`lineCheck.ts`), and each place read again by what the check says: a line
 * that lost a subject keeps the others, and one that lost them all is read as
 * though its step named nobody, `narrow` taking its war again, and checked in
 * its turn. The Tomb of the Unknown Soldier in Moscow, narrowed to an Eastern
 * Front its lead does not name, is asked about World War II next. Every round
 * drops a subject of each place it reads again, so the rounds end. Answers the
 * places whose line could not be checked, which hold no line of this pass, and
 * those whose war's lead could not be read on a later round.
 */
async function checkReadings(
  places: readonly CommemorationPlace[], out: CommemorationReadings, wiki: CommemorationWiki, check: LineCheck,
  read: ReadPlace, narrow: (asked: readonly CommemorationPlace[]) => Promise<ReadonlySet<string>>,
): Promise<{ unchecked: Set<string>; unreadWars: Set<string> }> {
  const unchecked = new Set<string>();
  const unreadWars = new Set<string>();
  let asked = places;
  try {
    while (asked.length) {
      const again = await checkRound(asked, out, wiki, check, read, unchecked);
      const unread = await narrow(again);
      for (const qid of unread) unreadWars.add(qid);
      asked = again.filter(({ qid }) => !unread.has(qid));
    }
  } finally {
    // A cancelled pass has paid for the calls it made too; the lead step logs its own.
    await Promise.all(check.reader.models.map((model) => model.logUsage(`Commemorates lines of ${check.checked.size} places checked against their articles`)));
  }
  return { unchecked, unreadWars };
}

/**
 * One round of `checkReadings` over the places whose line is still to check:
 * the places left with nobody, read again. A place whose line could not be
 * checked is added to `unchecked` and holds none.
 */
async function checkRound(
  asked: readonly CommemorationPlace[], out: CommemorationReadings, wiki: CommemorationWiki, check: LineCheck, read: ReadPlace, unchecked: Set<string>,
): Promise<CommemorationPlace[]> {
  const outcomes = await checkLines(asked.flatMap(({ qid, label, articleUrl: url }) => {
    const title = enwikiTitleOf(url);
    const subjects = out.get(qid)?.commemorates?.subjects;
    return title && subjects ? [{ qid, name: label ?? title, title, subjects }] : [];
  }), ENGLISH, false, wiki, check);
  const again: CommemorationPlace[] = [];
  for (const place of asked) {
    const outcome = outcomes.get(place.qid);
    const line = out.get(place.qid)?.commemorates;
    if (!outcome || !line || (outcome.read && !outcome.dropped.size)) continue;
    if (!outcome.read) {
      unchecked.add(place.qid);
      read(place, { line: null });
      // Its step named a dedication, so the work is no religious statue for want of an answer (`PlaceReading.religious`).
      delete out.get(place.qid)?.religious;
      continue;
    }
    const left = line.subjects.filter((subject) => !outcome.dropped.has(subject.item));
    read(place, left.length ? { line: { ...line, subjects: left } } : { dropped: check.dropped.get(place.qid) });
    if (!left.length) again.push(place);
  }
  return again;
}

/**
 * The reading of every place asked about, by its item; a place no step
 * answers has no entry. `sparql` is the run's door to Wikidata, `wiki` its
 * door to English Wikipedia's categories (`commemorationWiki`), `leads`
 * the two models that read a dedication from a lead, null where the
 * deployment has no key for one (`leadDedicationReader`), and `check` what the
 * same models check every line with, null where nothing is checked.
 */
export async function readCommemorates(
  places: readonly CommemorationPlace[], sparql: SparqlFn, wiki: CommemorationWiki,
  leads: LeadDedicationReader | null = null, check: LineCheck | null = null,
): Promise<CommemorationReadings> {
  const out = new CommemorationReadings();
  if (!places.length) return out;
  const claims = await fetchSubjectClaims(sparql, [...new Set(places.map((place) => place.qid))]);
  const { filed, articles: resolved, redirectedTo } = await readFiled(places, wiki);
  const values = [...new Set([
    ...[...claims.values()].flatMap((c) => [...c.commemorates, ...c.mainSubjects, ...c.namedAfter, ...c.depicts]),
    ...[...filed.values()].flatMap((f) => [...f.memorials, ...f.concerning, ...f.statues]),
  ])];
  const [kinds, sitelinks] = await Promise.all([fetchSubjectKinds(sparql, values), fetchEnglishArticles(sparql, values)]);
  // Wikidata's sitelink first; the article a category's title resolved to where the item carries none.
  const articles = new Map([...resolved, ...sitelinks]);
  const known = new Map(kinds);
  withoutLooseRedirects(filed, redirectedTo, known);
  const read: ReadPlace = ({ qid, label }, checked) => {
    const reading = readingOfPlace(claims.get(qid) ?? NO_CLAIMS, filed.get(qid) ?? NONE, known, articles, label, checked);
    // A holy figure the reading's own steps named that no classical myth holds, never one `P180` adds.
    const religious = !reading.commemorates && Boolean(reading.holyFigures?.some((item) => !known.get(item)?.classical));
    if (reading.commemorates || reading.depicts) out.set(qid, religious ? { ...reading, religious } : reading);
    else out.delete(qid);
  };
  for (const place of places) read(place);
  const kindsOf = (items: string[]) => fetchSubjectKinds(sparql, items);
  const narrow = (asked: readonly CommemorationPlace[]) =>
    narrowWarReadings(asked, out, claims, { kinds: known, articles }, wiki, kindsOf, check?.dropped);
  const unreadWars = await narrow(places);
  const checked = check && await checkReadings(places.filter(({ qid }) => !unreadWars.has(qid)), out, wiki, check, read, narrow);
  const unchecked = checked?.unchecked ?? new Set<string>();
  const unreadLeads = leads
    // A line that could not be checked answers nothing yet, so no later step answers for it.
    ? await readLeadDedications(places.filter(({ qid }) => !unchecked.has(qid)), out, { kinds: known, articles }, wiki, {
      kindsOf,
      ownArticles: (qids) => fetchOwnLanguageArticles(sparql, qids),
      englishArticles: (items) => fetchEnglishArticles(sparql, items),
    }, leads, check)
    // ADR-0201 decision 7: without both keys no lead is read, and nothing it would have read changes.
    : places.map(({ qid }) => qid).filter((qid) => !out.get(qid)?.commemorates);
  for (const qid of [...unreadWars, ...checked?.unreadWars ?? [], ...unchecked, ...unreadLeads]) out.unread.add(qid);
  for (const qid of [...unchecked, ...unreadLeads]) out.unreadLeads.add(qid);
  // An unread place's Commemorates is not this pass's to change, so its Depicts is read against the stored line, by the gate.
  for (const [qid, reading] of out) if (!out.unread.has(qid)) withoutDedicated(reading);
  for (const [qid, reading] of out) out.set(qid, withProvenance(withRoles(reading, claims.get(qid)?.roles), claims.get(qid)?.statements));
  return out;
}

/**
 * The reading with each subject the place's `P180` shows in a role carrying
 * it (#2485), on whichever line it stands: Lady Godiva is the person the
 * statue in Coventry is raised for, and the form it shows her in is still
 * what its *depicts* statement says. A role longer than a short phrase is no
 * role a card can say, and is left out.
 */
export function withRoles(reading: PlaceReading, roles: Readonly<Record<string, string>> | undefined): PlaceReading {
  if (!roles) return reading;
  const roled = <T extends Commemorates | Depicts>(value: T | null): T | null => {
    if (!value) return value;
    return {
      ...value,
      subjects: value.subjects.map((subject) => {
        const role = tidyRole(Object.hasOwn(roles, subject.item) ? roles[subject.item] : '');
        return role && role.length <= MAX_SUBJECT_ROLE_LENGTH ? { ...subject, role } : subject;
      }),
    };
  };
  return { ...reading, commemorates: roled(reading.commemorates), depicts: roled(reading.depicts) };
}

/** The property a step reads, where it reads a statement. */
const STEP_PROPERTY: Partial<Record<CommemorationVia, SubjectProperty>> = {
  'commemorates': 'P547', 'main-subject': 'P921', 'named-after': 'P138', 'depicts': 'P180',
  'war-narrowed-by-event': 'P793', 'war-narrowed-to-person': 'P180',
};

/** The steps that read a category of the place's English article. */
const BY_CATEGORY: ReadonlySet<CommemorationVia> = new Set<CommemorationVia>(['memorials-category', 'statues-category']);

/** The properties a subject's statement is looked for under, after its own step's. */
const ANY_STATEMENT: readonly SubjectProperty[] = ['P547', 'P921', 'P138', 'P180', 'P793'];

/**
 * The property a line's own statements are read under whichever step named
 * it: *Depicts* adds every figure `P180` names to the figures a category or a
 * main subject named first.
 */
const LINE_PROPERTY: Readonly<Record<SubjectLine, SubjectProperty | undefined>> = { commemorates: undefined, depicts: 'P180' };

/**
 * Where one subject of a line was read (#2650): the statement of the step that
 * named the line, or of the line's own property, where it names this subject
 * (a figure `P180` adds to a line a *Statues of …* category named is read from
 * its statement, not the category); a category where the step read one; any
 * other statement of the place that names it (a subject a war's narrowing
 * kept); and else the lead of the place's article, which a dedication read by
 * two models and a war narrowed to what the lead links are read from.
 */
export function provenanceOf(
  via: CommemorationVia, item: string, statements: SubjectClaims['statements'], line: SubjectLine = 'commemorates',
): Pick<CommemoratedSubject, 'readFrom' | 'statement'> {
  const ownStatement = [STEP_PROPERTY[via], LINE_PROPERTY[line]]
    .map((property) => (property ? statements?.[property]?.[item] : undefined)).find(Boolean);
  if (ownStatement) return { readFrom: 'statement', statement: ownStatement };
  if (BY_CATEGORY.has(via)) return { readFrom: 'category' };
  const stated = ANY_STATEMENT.map((property) => statements?.[property]?.[item]).find(Boolean);
  return stated ? { readFrom: 'statement', statement: stated } : { readFrom: 'lead-reading' };
}

/** The reading with each subject saying where it was read (`provenanceOf`). */
export function withProvenance(reading: PlaceReading, statements: SubjectClaims['statements']): PlaceReading {
  const read = <T extends Commemorates | Depicts>(value: T | null, line: SubjectLine): T | null => value && {
    ...value,
    subjects: value.subjects.map((subject) => ({ ...subject, ...provenanceOf(value.via, subject.item, statements, line) })),
  };
  return { ...reading, commemorates: read(reading.commemorates, 'commemorates'), depicts: read(reading.depicts, 'depicts') };
}

/**
 * A reading whose war a narrowing replaced with a person the work shows names
 * that person under *Depicts* no more (#2436): the Kemal Atatürk Memorial
 * commemorates Atatürk once his war is narrowed to him, and depicting him adds
 * nothing. The retype was decided before (`holyFigures`) and stands.
 */
function withoutDedicated(reading: PlaceReading): void {
  if (!reading.commemorates || !reading.depicts) return;
  const dedicated = new Set(reading.commemorates.subjects.map((subject) => subject.item));
  const subjects = reading.depicts.subjects.filter((subject) => !dedicated.has(subject.item));
  if (subjects.length !== reading.depicts.subjects.length) reading.depicts = subjects.length ? { ...reading.depicts, subjects } : null;
}

/**
 * English Wikipedia's categories read from the copy of its structure
 * (ADR-0121), and the leads, which the copy does not hold, from what was read
 * before (`articleOpenings.ts`).
 */
export function structureWiki(options: CategoryOptions): CommemorationWiki {
  const onEdition = editionItems(options);
  return {
    categories: structureCategories,
    // The copy holds English Wikipedia alone: another edition's titles are asked of that edition.
    articleItems: async (titles, host) => (host && host !== 'en'
      ? onEdition(titles, host)
      : new Map((await structureArticleItems(titles)).map((a) => [a.title, { item: a.item, redirected: a.redirected }]))),
    leads: openingsOfRun(options),
    plainLeads: plainOpeningsOfRun(options),
  };
}

/** Each title's item on the edition `host` names (`articleItems.ts`). A redirect's target is answered as the title's own. */
function editionItems(options: CategoryOptions): (titles: string[], host: string) => Promise<Map<string, ResolvedArticle>> {
  const itemsOn = articleItemsOfRun(options);
  return async (titles, host) => new Map([...await itemsOn(titles, host)].map(([title, item]) => [title, { item, redirected: false }]));
}

/** English Wikipedia asked of the live API. */
function liveWiki(options: CategoryOptions): CommemorationWiki {
  const onEdition = editionItems(options);
  return {
    categories: (titles) => fetchWikipediaCategories(titles, options),
    articleItems: (titles, host) => onEdition(titles, host ?? 'en'),
    leads: openingsOfRun(options),
    plainLeads: plainOpeningsOfRun(options),
  };
}

/**
 * The run's door to English Wikipedia: the copy of its structure where one is
 * built, the live API otherwise, on the run's patience and with its cancel heard.
 */
export async function commemorationWiki(progress: SyncProgress): Promise<CommemorationWiki> {
  const budget = new WaitBudget(SPARQL_WAIT_BUDGET_MS);
  const options: CategoryOptions = {
    userAgent: WIKIDATA_USER_AGENT,
    isCancelled: () => progress.cancel,
    pause: () => delay(SPARQL_DELAY_MS),
    budget,
    onWait: (wait) => { progress.statusMessage = waitMessage('Wikipedia', wait, budget); },
  };
  return (await latestStructure()) ? structureWiki(options) : liveWiki(options);
}
