/**
 * Whom or what a place commemorates (#2144): the line Public art's and
 * Monuments & memorials' runs write (`experience_subject_lines` and
 * `experience_subjects`, `db/init/04-subjects.sql`), the reader's card shows as
 * its "Commemorates" line and a review card words, read alike on both sides
 * (ADR-0065). A line travels as one value (`Commemorates`): what a run proposes,
 * what a held change files and what a curator sends, under the field name
 * `subjects.commemorates` (`SUBJECT_LINE_FIELDS`).
 *
 * The value names the subjects and the one step of the reading that named
 * them (`via`): Wikidata's *commemorates* statement first, then English
 * Wikipedia's *Monuments and memorials to …* categories, the main subject and
 * the namesake where each is a person or an event, the *Statues of …*
 * categories, the person a statue depicts, and last, for a place none of
 * those names, the linked article two language models both read from the
 * lead of its English Wikipedia article as its dedication (#2472)
 * (`backend/src/services/sync/places/commemorates.ts`). Two values are the same
 * when they name the same items in the same roles (`sameSubjects`): a label or
 * an article Wikidata re-words, or another step naming the same people,
 * changes nothing a curator is asked about.
 *
 * A curator corrects the list from the place's curation dialog and the value is
 * then theirs (`via: 'curator'`, `CURATOR_COMMEMORATION`), claimed as a website
 * is. Their list may be empty: India Gate commemorating nobody is a decision a
 * run must not undo, so "nobody" is a line with no subjects rather than no
 * line. Such a value names nobody: no card line, no subject in the API, and the
 * same as no value to `sameSubjects`.
 *
 * A holy figure a religious work shows is not whom it commemorates (#2404):
 * Christ the Redeemer depicts Jesus Christ and the Tian Tan Buddha the Buddha,
 * and neither was raised to remember them. The reading keeps such a figure
 * apart, on the line `depicts` in the same shape (`Depicts`), and the card
 * says "Depicts: Jesus Christ" on a line of its own. Only the steps that read
 * what a work shows name one (`DEPICTION_STEPS`); a statement or a category
 * that says whom a place is a memorial to stays a dedication. A curator
 * corrects the line as they correct *Commemorates*, and may move a subject
 * from one line to the other (#2421): Big Vishnu depicts Vishnu as well as
 * Garuda. Their list is theirs (`via: 'curator'`), claimed and kept the same way.
 *
 * The same line also names everyone else a work shows, as Wikidata's
 * *depicts* names them (#2436): the people of a scene, figures of fiction,
 * myth and legend, a personification. The Republic Monument in Istanbul
 * commemorates none of its five founders and depicts all five. Nobody the
 * dedication names is named again.
 *
 * A subject may carry the form the work shows it in (#2485), its role, stored
 * without the "as" the card puts before it: the Neptune Fountain in Berlin
 * shows the Rhine, the Elbe, the Oder and the Vistula as women, and the Lady
 * Godiva statue in Coventry shows Lady Godiva as an equestrian. A run reads it
 * from Wikidata's *object of statement has role* on the place's *depicts*
 * statement, a curator types it, and the card names it after the figures that
 * share it (`subjectLineParts`). A subject without one reads as it always has.
 */

/**
 * The sources whose runs read whom a place commemorates and what it depicts:
 * Public art (3) and Monuments & memorials (6), read in one pass, and Famous
 * people's markers (14) and houses (15), which name whose life a place was part
 * of and depict nobody. A place any of them holds may carry both lines, so its curation
 * dialog corrects them.
 * Every other run keeps what the place holds while one of these stands on it
 * and admits it, and proposes taking the runs' lines off once none does
 * (#2144, #2404, #2421, ADR-0190).
 */
export const SUBJECT_LINE_SOURCE_IDS: readonly number[] = [3, 6, 14, 15];

/** Famous people's markers, whose subjects say what each person did at the place (ADR-0279). */
export const LIFE_MARKERS_SOURCE_ID = 14;

/** Famous people's houses, whose subjects say it too (ADR-0293). */
export const LIFE_HOMES_SOURCE_ID = 15;

/** The two sources of Famous people's places. */
export const LIFE_SOURCE_IDS: readonly number[] = [LIFE_MARKERS_SOURCE_ID, LIFE_HOMES_SOURCE_ID];

/** The steps of the reading, in the order they are tried; the first that names anyone answers. */
export const COMMEMORATION_STEPS = [
  'commemorates',
  'memorials-category',
  'main-subject',
  'named-after',
  'statues-category',
  'depicts',
  'lead',
] as const;

export type CommemorationStep = (typeof COMMEMORATION_STEPS)[number];

/**
 * The steps that read what a work shows rather than whom it was raised for:
 * the only ones whose holy figures are kept on the line `depicts` (#2404).
 */
export const DEPICTION_STEPS = ['main-subject', 'statues-category', 'depicts'] as const satisfies readonly CommemorationStep[];

export type DepictionStep = (typeof DEPICTION_STEPS)[number];

/**
 * The `via` of a reading whose war the place's English Wikipedia lead narrowed
 * to the battle, campaign or other event the place is for (#2404, #2412): the
 * Soviet War Memorial in Treptower Park, said by Wikidata to commemorate World
 * War II, commemorates the Battle of Berlin.
 */
export const WARS_NARROWED_BY_LEAD = 'war-narrowed-by-lead';

/**
 * The `via` of a reading whose war the place's own significant event within it
 * replaced (#2412): Wikidata says the Hiroshima Peace Memorial's significant
 * event is the atomic bombing of Hiroshima, and that is what it commemorates
 * of World War II.
 */
export const WARS_NARROWED_BY_EVENT = 'war-narrowed-by-event';

/**
 * The `via` of a reading that named only a war, replaced by the one person a
 * bust or statue shows (#2412): the bust of Roman Shukhevych in Edmonton,
 * filed under *World War II memorials in Canada*, commemorates him.
 */
export const WARS_NARROWED_TO_PERSON = 'war-narrowed-to-person';

/**
 * The `via` of a marker of a famous person's life (ADR-0277): the people its
 * OpenStreetMap object names as its subject (`subject:wikidata`) whose life
 * the inscription says the marked place was part of. Ada Lovelace's plaque at
 * Fordhook in London names her.
 */
export const MAP_SUBJECT = 'map-subject';

/**
 * The `via` of a house that was part of a famous person's life (ADR-0293): the
 * people whose own data names it, and those its Wikipedia article says lived,
 * worked, were born or died there. The Casa Azul in Mexico City names Frida
 * Kahlo.
 */
export const LIFE_HOUSE = 'life-house';

/** The steps that name whose life a place was part of, whose subjects say what each did there. */
export const LIFE_VIAS = [MAP_SUBJECT, LIFE_HOUSE] as const;

/** Whether a line was read as whose life the place was part of. */
export const namesALife = (via: CommemorationVia | undefined): boolean => LIFE_VIAS.some(life => life === via);

/**
 * What a life marker's inscription, or a house's article, may say its person did
 * at the place (ADR-0277, ADR-0293), in the order a sentence tells a life. The stele on Elin Pelin's
 * house in Sofia says he lived, worked and died there.
 */
export const LIFE_ACTS = ['born', 'lived', 'studied', 'worked', 'held', 'died'] as const;

export type LifeAct = (typeof LIFE_ACTS)[number];

/**
 * The acts a text is asked about one by one. That somebody was held at a place
 * against their will, as Nelson Mandela at Pollsmoor Prison, is asked apart, and
 * only where a place is one people are held at (#3910).
 */
export const ASKED_ACTS = ['born', 'lived', 'studied', 'worked', 'died'] as const satisfies readonly LifeAct[];

export type AskedAct = (typeof ASKED_ACTS)[number];

/** The acts a sentence says with "was": "was born", "was held". */
const DONE_TO_THEM: readonly LifeAct[] = ['born', 'held'];

/** "A", "A and B", "A, B and C". */
export function listed(words: readonly string[]): string {
  return words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** What someone did, as a sentence says it of them, in the order of a life: "was born", "lived, worked and died", "was held and died". */
export function actWords(acts: readonly LifeAct[]): string {
  return listed(LIFE_ACTS.filter(act => acts.includes(act)).map(act => (DONE_TO_THEM.includes(act) ? `was ${act}` : act)));
}

/** One person as a place's title reads them: their name, and what they did there where that is known. */
type NamedLife = Pick<CommemoratedSubject, 'label' | 'acts' | 'near'>;

/** What a title says of somebody whose life the place was part of, where nobody has read how. */
export const SPENT_TIME = 'spent time';

/** People who did the same there, and what: "Paul Cézanne and Paul Signac: lived and worked here", "Ada Lovelace: lived near here". */
function deedsOf(lives: readonly NamedLife[]): string {
  const [{ acts = [], near }] = lives;
  return `${listed(lives.map(({ label }) => label))}: ${acts.length ? listed(acts) : SPENT_TIME} ${near ? 'near ' : ''}here`;
}

/**
 * The title of a place in Famous people's places (ADR-0289), made of whose life
 * it was part of and what they did there: "Franz Schubert: born here", "Elin
 * Pelin: lived, worked and died here", and of two people who did different
 * things "A: lived here; B: died here". It starts with the person and names
 * neither the plaque nor the house. Null where nobody is named, which leaves
 * nothing to make a title of.
 */
export function lifePlaceName(lives: readonly NamedLife[]): string | null {
  if (lives.length === 0) return null;
  const alike = new Map<string, NamedLife[]>();
  for (const life of lives) {
    const acts = LIFE_ACTS.filter(act => life.acts?.includes(act));
    const near = life.near === true && acts.length > 0;
    const key = `${acts.join(' ')} ${near}`;
    alike.set(key, [...(alike.get(key) ?? []), { label: life.label, acts, near }]);
  }
  return [...alike.values()].map(deedsOf).join('; ');
}

const ANY_ACT = `(${LIFE_ACTS.join('|')})`;

/** What a title says after a person's colon, as a regular expression: "lived, worked and died here", "spent time here". */
const DEEDS_PATTERN = `(${ANY_ACT}(, ${ANY_ACT})*( and ${ANY_ACT})?|${SPENT_TIME}) (near )?here`;

/**
 * What a name made of lives looks like (`lifePlaceName`), as one regular
 * expression JavaScript and Postgres both read, asked without regard to case.
 * Built from the words `lifePlaceName` writes, so a title it makes is always
 * one this finds.
 *
 * It finds the form ADR-0281 gave these names too, "Where Elin Pelin lived",
 * "Birthplace of Franz Schubert" and "A place in the life of Karl Marx": a
 * place keeps the name it is stored under until its source's next run.
 */
export const LIVES_NAME_PATTERN = [
  `^.+: ${DEEDS_PATTERN}$`,
  '^(near the )?birthplace of .',
  '^a place in the life of .',
  '^(near )?where .+ (was born|were born|lived|studied|worked|died)( |,|$)',
].join('|');

const LIVES_NAME = new RegExp(LIVES_NAME_PATTERN, 'i');

/** Whether a name says what happened in someone's life rather than what the place is called: "Elin Pelin: lived here". */
export const isMadeOfLives = (name: string): boolean => LIVES_NAME.test(name);

/**
 * What a place is called in Famous people's places (ADR-0331): its own name
 * where it has one, "Woolsthorpe Manor", however many people lived there. A
 * place known only for its people is called by what happened there, "Ada
 * Lovelace: lived here", made afresh of the lives it holds, since its stored
 * name may be an earlier run's.
 */
export function nameInLives(ownName: string, lives: readonly NamedLife[]): string {
  return isMadeOfLives(ownName) ? lifePlaceName(lives) ?? ownName : ownName;
}

/** One piece of a title: a person's name, which a screen sets in bold, or the words round it. */
export interface TitlePart {
  text: string;
  person: boolean;
}

const TITLE = new RegExp(`^.+: ${DEEDS_PATTERN}$`, 'i');
const DEEDS = new RegExp(`(.+?)(: ${DEEDS_PATTERN}(?:; |$))`, 'gi');

/**
 * A title of a place in Famous people's places as its parts, whose texts joined
 * are the title, or null for any other name, which has no part to tell apart: a
 * place's own, or one a curator wrote in words of their own. Read off the title
 * itself, since most of what shows a place carries its name alone.
 *
 * The last "and" parts two people. A comma never does: "Arthur Wellesley, 1st
 * Duke of Wellington" holds one, so the first two of three people are one part.
 */
export function titleParts(name: string): TitlePart[] | null {
  if (!TITLE.test(name)) return null;
  return [...name.matchAll(DEEDS)].flatMap(([, people, deeds]) => {
    const and = people.lastIndexOf(' and ');
    const named = and < 0
      ? [{ text: people, person: true }]
      : [{ text: people.slice(0, and), person: true }, { text: ' and ', person: false }, { text: people.slice(and + 5), person: true }];
    return [...named, { text: deeds, person: false }];
  });
}

/** One group of a title, "Ada Lovelace: lived near here", as a clause: "Ada Lovelace lived", near the place. */
function clauseOf(people: string, deeds: string): { said: string; near: boolean } {
  const words = deeds.toLowerCase().split(/\W+/);
  const acts = LIFE_ACTS.filter(act => words.includes(act));
  const did = acts.length ? actWords(acts) : SPENT_TIME;
  return { said: `${people} ${people.includes(' and ') ? did.replace(/\bwas\b/g, 'were') : did}`, near: / near here/i.test(deeds) };
}

/**
 * A place's name as a sentence takes it (ADR-0289): a title made of lives has a
 * colon of its own, so "the same place as Franz Kafka: lived here" becomes
 * "the same place as the place where Franz Kafka lived". Any other name is
 * itself. `start` opens the sentence, and gives the phrase its capital.
 *
 * Read off the title, as `titleParts` is, so a caller holds the name alone. A
 * title standing as a title keeps its form: a heading, a list's row.
 */
export function placeInSentence(name: string, at: 'start' | 'within' = 'within'): string {
  if (!TITLE.test(name)) return name;
  const clauses = [...name.matchAll(DEEDS)].map(([, people, deeds]) => clauseOf(people, deeds));
  // Each clause says "where" again only where one stands at the place and the one before it near it, or the reverse.
  const said = clauses.map(({ said: clause, near }, index) => {
    if (index > 0 && clauses[index - 1].near === near) return clause;
    return near ? `near where ${clause}` : `where ${clause}`;
  });
  return `${at === 'start' ? 'The' : 'the'} place ${listed(said)}`;
}

/** How many people the world list of ADR-0277 names, whose markers carry a badge (`db/famous-people/people.jsonl`). */
export const WORLD_LIST_SIZE = 500;

/** The `via` of a curator's own list: no step of the reading, and the one `via` whose list may be empty. */
export const CURATOR_COMMEMORATION = 'curator';

/**
 * The most subjects a place names, read or listed by a curator: a run keeps the
 * first this many a step yields, and a curator's list may hold as many, so a
 * list a run stored can always be saved back with one name removed.
 */
export const MAX_COMMEMORATED_SUBJECTS = 50;

/** The ways a war a reading names is narrowed to what the place is for. */
export type WarNarrowing = typeof WARS_NARROWED_BY_EVENT | typeof WARS_NARROWED_BY_LEAD | typeof WARS_NARROWED_TO_PERSON;

/** Who named a stored value's subjects: a step of the reading, a narrowing of its war, a reading of whose life the place was part of, or a curator. */
export type CommemorationVia = CommemorationStep | WarNarrowing | (typeof LIFE_VIAS)[number] | typeof CURATOR_COMMEMORATION;

/** The longest role a subject carries: a short phrase, "women" or "equestrian", never a sentence. */
export const MAX_SUBJECT_ROLE_LENGTH = 60;

/** The two lines of a card, as the schema names them (`experience_subject_lines.line`). */
export const SUBJECT_LINES = ['commemorates', 'depicts'] as const;

export type SubjectLine = (typeof SUBJECT_LINES)[number];

/**
 * The name a run's change record and a curator's claim give each line
 * (`curated_fields`), as World Heritage's facts are named `heritage.<fact>`.
 */
export const SUBJECT_LINE_FIELDS = {
  commemorates: 'subjects.commemorates',
  depicts: 'subjects.depicts',
} as const satisfies Record<SubjectLine, string>;

export type SubjectLineField = (typeof SUBJECT_LINE_FIELDS)[SubjectLine];

/** The line a field name names, or null for any other field. */
export function subjectLineOf(field: string): SubjectLine | null {
  return SUBJECT_LINES.find((line) => SUBJECT_LINE_FIELDS[line] === field) ?? null;
}

/**
 * Where a subject was read (`experience_subjects.read_from`): a statement of the
 * place's item, a category of its English Wikipedia article, the lead of that
 * article, the `subject:wikidata` tag of its OpenStreetMap object, that tag
 * with a photo of Wikimedia Commons that says what they did there (ADR-0294),
 * the article of a house in any edition, an article about the person that names
 * the place (ADR-0336), or a curator's list. A statement that names a house is
 * the person's own.
 */
export const SUBJECT_READ_FROM = ['statement', 'category', 'lead-reading', 'map-tag', 'photo', 'article', 'biography', 'curator'] as const;

export type SubjectReadFrom = (typeof SUBJECT_READ_FROM)[number];

/**
 * One subject: its Wikidata item, its label, its Wikipedia article where it
 * has one, who they were and the form the work shows it in where either is
 * said, and, on a run's reading, where it was read.
 */
export interface CommemoratedSubject {
  item: string;
  label: string;
  articleUrl: string | null;
  /** Who they were, as Wikidata's short English description says it (#3363): "Austrian dramatist and poet (1791-1872)". Absent, never empty, where none is known. */
  description?: string;
  /** The role, without "as" (#2485): `women`, `equestrian`. Absent, never empty, where none is said. */
  role?: string;
  /** Where a run read it; absent on a curator's list, which is the curator's word. */
  readFrom?: Exclude<SubjectReadFrom, 'curator'>;
  /** The id of the statement it was read from (`Q…$…`), where `readFrom` is `statement`. */
  statement?: string;
  /**
   * What they did there, on a place of a famous person's life, in the order of
   * `LIFE_ACTS`: as a run read it off the inscription (`readFrom: 'map-tag'`),
   * as a photo beside a marker with no words is filed (`photo`), off the house's
   * article, the person's statement or their biography, or as a curator says. Empty where none of
   * them is known, absent where no run has read it and on every subject whose
   * life the place was no part of.
   */
  acts?: LifeAct[];
  /** With `acts`: whether they did it near the marker rather than at it. */
  near?: boolean;
  /** With `acts`: the year the inscription, the article or a curator says they were first there; absent where none is said. */
  fromYear?: number;
  /** With `acts`: the year they were last there. One year alone is both. */
  untilYear?: number;
}

/** The line `commemorates`: the subjects, and the step or the curator that named them. */
export interface Commemorates {
  via: CommemorationVia;
  subjects: CommemoratedSubject[];
}

/**
 * The line `depicts`: the holy figures a religious work shows and
 * everyone else Wikidata's *depicts* names, and the step that named the first
 * (`via: 'depicts'` for a work with no holy figure), or the curator that named
 * them. A run's list is never empty; a curator's may be, as their word that
 * the work shows no named figure (#2421).
 */
export interface Depicts {
  via: DepictionStep | typeof CURATOR_COMMEMORATION;
  subjects: CommemoratedSubject[];
}

const VIAS: ReadonlySet<string> = new Set<string>([
  ...COMMEMORATION_STEPS, WARS_NARROWED_BY_EVENT, WARS_NARROWED_BY_LEAD, WARS_NARROWED_TO_PERSON, ...LIFE_VIAS,
  CURATOR_COMMEMORATION,
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A role as it is stored (#2485): its spaces tidied, and the "as" a curator may
 * type before it taken off, since the card says it. Empty where nothing is left.
 */
export function tidyRole(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/^as\s+/i, '');
}

const RUN_READ_FROM: ReadonlySet<string> = new Set(SUBJECT_READ_FROM.filter((from) => from !== 'curator'));

/** Where a subject value says a run read it, key by key: none for anything else. */
function readAt(value: Record<string, unknown>): Pick<CommemoratedSubject, 'readFrom' | 'statement'> {
  if (typeof value.readFrom !== 'string' || !RUN_READ_FROM.has(value.readFrom)) return {};
  const readFrom = value.readFrom as NonNullable<CommemoratedSubject['readFrom']>;
  return readFrom === 'statement' && typeof value.statement === 'string' ? { readFrom, statement: value.statement } : { readFrom };
}

/** The latest year a marker may name: the bound of the columns that hold one. */
export const LAST_MARKER_YEAR = 2100;

/** Whether a value is a year a marker may name (`experience_subjects.from_year`). */
const isMarkerYear = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= LAST_MARKER_YEAR;

/** What a subject says of a person's life at their marker. */
export type MarkedLife = Required<Pick<CommemoratedSubject, 'acts' | 'near'>> & Pick<CommemoratedSubject, 'fromYear' | 'untilYear'>;

/**
 * A life at a marker as it is stored: each act once, in the order of a life, near
 * only where there is one, and a year only where one is said. Two years that run
 * backwards are none.
 */
export function lifeOf(held: { acts: readonly unknown[]; near?: unknown; fromYear?: unknown; untilYear?: unknown }): MarkedLife {
  const acts = LIFE_ACTS.filter(act => held.acts.includes(act));
  const life = { acts, near: held.near === true && acts.length > 0 };
  const from = isMarkerYear(held.fromYear) ? { fromYear: held.fromYear } : {};
  const until = isMarkerYear(held.untilYear) ? { untilYear: held.untilYear } : {};
  const backwards = from.fromYear !== undefined && until.untilYear !== undefined && from.fromYear > until.untilYear;
  return backwards ? life : { ...life, ...from, ...until };
}

/** Where a run reads what someone did at a place; a curator's own list names none. */
const ACTS_READ_FROM: ReadonlySet<unknown> = new Set([undefined, 'map-tag', 'photo', 'article', 'biography', 'statement']);

/** Whether a run that read a subject from there may say what they did (`experience_subjects_acts_read`). */
export const readsActs = (readFrom: CommemoratedSubject['readFrom']): boolean => ACTS_READ_FROM.has(readFrom);

/**
 * What a subject value says the person did at the place and when, key by key, or
 * nothing where it holds no acts. An empty list is near nothing.
 */
function lifeAt(value: Record<string, unknown>): Partial<MarkedLife> {
  const { acts, near, fromYear, untilYear } = value;
  if (!ACTS_READ_FROM.has(value.readFrom) || !Array.isArray(acts)) return {};
  return lifeOf({ acts, near, fromYear, untilYear });
}

/** One subject value, key by key, or null where it names no item or no label; a role only where one is said. */
function subjectOf(value: unknown): CommemoratedSubject | null {
  if (!isRecord(value) || typeof value.item !== 'string' || typeof value.label !== 'string' || !value.label) return null;
  const subject = { item: value.item, label: value.label, articleUrl: typeof value.articleUrl === 'string' ? value.articleUrl : null, ...readAt(value), ...lifeAt(value) };
  const description = typeof value.description === 'string' ? value.description.trim() : '';
  const role = typeof value.role === 'string' ? tidyRole(value.role) : '';
  return { ...subject, ...(description ? { description } : {}), ...(role ? { role } : {}) };
}

/**
 * A stored value in this shape, key by key, or null where it is none or a
 * reading that names nobody: stored JSON reaches a reader only through the keys
 * named here. A curator's list is answered even empty, since that is their word
 * that the place commemorates nobody; a reader of the subjects shows none.
 */
export function commemoratesOf(value: unknown): Commemorates | null {
  if (!isRecord(value) || typeof value.via !== 'string' || !VIAS.has(value.via) || !Array.isArray(value.subjects)) return null;
  const via = value.via as CommemorationVia;
  const subjects = value.subjects.map(subjectOf).filter((s): s is CommemoratedSubject => s !== null);
  return subjects.length || via === CURATOR_COMMEMORATION ? { via, subjects } : null;
}

const DEPICTION_VIAS: ReadonlySet<string> = new Set<string>([...DEPICTION_STEPS, CURATOR_COMMEMORATION]);

/**
 * A line `depicts` in this shape, key by key, or null where it is
 * none or names nobody. A curator's list is kept even when it is empty, as
 * `commemoratesOf` keeps one (#2421): the work shows no named figure.
 */
export function depictsOf(value: unknown): Depicts | null {
  if (!isRecord(value) || typeof value.via !== 'string' || !DEPICTION_VIAS.has(value.via) || !Array.isArray(value.subjects)) return null;
  const via = value.via as Depicts['via'];
  const subjects = value.subjects.map(subjectOf).filter((s): s is CommemoratedSubject => s !== null);
  return subjects.length || via === CURATOR_COMMEMORATION ? { via, subjects } : null;
}

/** Each subject a stored value names, as its item and its role: what `sameSubjects` compares. */
function subjectKeys(value: unknown): Set<string> {
  return new Set(commemoratesOf(value)?.subjects.map(subject => `${subject.item} ${subject.role ?? ''}`) ?? []);
}

/**
 * Whether two stored values name the same items in the same roles, whatever
 * their order, labels, articles, descriptions, acts, years or step: a curator's empty list and no
 * value both name nobody. A line `depicts` is compared the same way, its
 * steps being steps of the reading. A role is part of the subject (#2485): a
 * curator's "the Rhine as women" is not the run's plain "the Rhine", so a
 * reading without the role never reads as the line the curator saved.
 */
export function sameSubjects(a: unknown, b: unknown): boolean {
  const [left, right] = [subjectKeys(a), subjectKeys(b)];
  return left.size === right.size && [...left].every(key => right.has(key));
}

/** What a subject must carry to be grouped by its role: the read's `role: null` and the stored shape's absent role alike. */
export interface RoledSubject {
  role?: string | null;
}

/**
 * The subjects by role (#2485): those without one first, then each role in the
 * order its first figure is listed, each group's figures in their own order.
 */
export function subjectGroups<T extends RoledSubject>(subjects: readonly T[]): { role: string | null; subjects: T[] }[] {
  const groups = new Map<string, T[]>([['', []]]);
  for (const subject of subjects) {
    const role = subject.role ?? '';
    groups.set(role, [...(groups.get(role) ?? []), subject]);
  }
  return [...groups].filter(([, members]) => members.length).map(([role, members]) => ({ role: role || null, subjects: members }));
}

/** One piece of a subject line: a subject the reader's surface names its own way, or the words between. */
export type SubjectLinePart<T> = { subject: T } | { text: string };

/**
 * A line of subjects as a card words it (#2485): "Neptune, Triton; Rhine,
 * Elbe, Oder and Vistula as women". The figures without a role come first,
 * listed with commas as the line always listed them. Each role's figures
 * follow, the last joined with "and" and the role after them. A semicolon
 * parts the groups, since a group holds commas of its own.
 */
export function subjectLineParts<T extends RoledSubject>(subjects: readonly T[]): SubjectLinePart<T>[] {
  return subjectGroups(subjects).flatMap((group, g) => {
    const last = group.subjects.length - 1;
    const names = group.subjects.flatMap((subject, i): SubjectLinePart<T>[] => {
      if (i === 0) return [{ subject }];
      return [{ text: group.role && i === last ? ' and ' : ', ' }, { subject }];
    });
    return [...(g > 0 ? [{ text: '; ' }] : []), ...names, ...(group.role ? [{ text: ` as ${group.role}` }] : [])];
  });
}
