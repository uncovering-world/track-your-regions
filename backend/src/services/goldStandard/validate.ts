/**
 * Reads the gold folder whole and returns every problem in it (#3176): each
 * file against its schema, each kept shape against the dataset its file names,
 * then what only the files together can say: a
 * reference that resolves to a subject of the right sort, a cycle of parts, a
 * slug or a Wikidata item used twice, a file whose item is not its survey
 * line's, a survey line named twice or missing from a complete city, a relation
 * sourced by Wikidata alone, an unmodelled fact whose class `gap-classes.yaml`
 * does not define or a class no such fact is in, and a city's declared fields
 * held to the field table: a field the table renamed or
 * removed, one declared at an older version than the table's, and a statement in
 * a field its city has not declared (ADR-0270 decisions 2 and 3).
 *
 * Layout (`docs/tech/gold-standard.md`): `gold/<city>/<slug>.yaml`, one file per
 * subject, the shapes kept of other sources in `shapes/`, the city's `city.yaml`, `gold/world/` for what no reference city
 * holds, and the classes of what the model could not hold, `gold/gap-classes.yaml`. A city's folder is named by its survey region's slug.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { CoverageFiles } from '../catalogueCoverage/files.js';
import {
  RELATIONS, SLUG, cityFileSchema, gapClassesFileSchema, goldFileSchema, statementsOf, statementValue,
  type GapClass, type GoldFile, type GoldKinds,
} from './fileSchema.js';
import type { GoldRegistry } from './registry.js';
import { SHAPES, checkShapesKept, readShapes, type KeptShape } from './shapes.js';

export const WORLD = 'world';
const CITY_FILE = 'city.yaml';
const GAP_CLASSES_FILE = 'gap-classes.yaml';

/** A gold subject as read: its key (`city/slug`), its file, what it states and the shape kept beside it. */
export interface GoldSubject {
  key: string; city: string; slug: string; file: string; data: GoldFile;
  /** the shape of the dataset its outline or line names, where the licence lets it stand here */
  shape?: KeptShape;
}

export interface GoldRead {
  subjects: Map<string, GoldSubject>;
  problems: string[];
  /** each city's declared fields, by the field's name, at the version it was annotated at */
  declared: Map<string, Record<string, number>>;
  /** the cities whose gold is complete, by slug, sorted */
  complete: string[];
  /** what the files say the model could not hold, and the classes it is filed under, empty where their file failed its schema */
  gaps: { fact: string; subject: string; class: string }[];
  gapClasses: GapClass[];
}

function readYaml(path: string, label: string, problems: string[]): unknown {
  try {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- a file listed from the repository's gold folder
    return parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problems.push(`${label}: not YAML (${error instanceof Error ? error.message : String(error)})`);
    return undefined;
  }
}

type Issue = { code?: string; path: PropertyKey[]; message: string; keys?: string[] };

/** Each schema issue as a problem; a key the field table retired is named with what became of it. */
function issues(label: string, error: { issues: Issue[] }, problems: string[], retired: Record<string, string> = {}): void {
  for (const issue of error.issues) {
    const where = issue.path.length > 0 ? `${issue.path.map(String).join('.')}: ` : '';
    problems.push(`${label}: ${where}${issue.message}`);
    for (const key of issue.code === 'unrecognized_keys' ? issue.keys ?? [] : []) {
      if (Object.hasOwn(retired, key)) problems.push(`${label}: ${where}${key} is retired: ${retired[key]}`);
    }
  }
}

/** The kinds a gold file may name, from the coverage register. */
export function goldKinds(coverage: CoverageFiles): GoldKinds {
  return {
    slugs: coverage.kinds.map((kind) => kind.slug),
    worldHeritage: coverage.kinds.find((kind) => kind.experience_kind_id === 1)?.slug,
  };
}

/** Resolve a reference written in `city` to a subject key. */
function resolve(reference: string, city: string): string {
  return reference.includes('/') ? reference : `${city}/${reference}`;
}

function isWikidataSource(source: string): boolean {
  return /(^|\/\/|\.)wikidata\.org(\/|$)/.test(source);
}

type City = { complete: boolean; fields: Record<string, number>; skipped: { slug: string; reason: string }[] };

/** One city's folder: its city.yaml (none for world/) and each subject file held to the schema. */
function readFolder(
  goldDir: string, city: string, schema: ReturnType<typeof goldFileSchema>, read: GoldRead, cities: Map<string, City>,
  retired: Record<string, string>,
): void {
  const dir = join(goldDir, city);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- a folder of the repository's gold folder
  const entries = readdirSync(dir).sort();
  const files = entries.filter((name) => name.endsWith('.yaml') && SLUG.test(name.slice(0, -'.yaml'.length)));
  for (const name of entries.filter((entry) => entry !== SHAPES && !files.includes(entry))) {
    read.problems.push(`${city}/${name}: a gold folder holds <slug>.yaml files and ${SHAPES}/ only, a slug of lowercase letters, digits and hyphens`);
  }
  if (city !== WORLD) readCityFile(dir, city, files, read.problems, cities);
  for (const name of files.filter((file) => file !== CITY_FILE)) {
    const slug = name.replace(/\.yaml$/, '');
    const label = `${city}/${name}`;
    const parsed = schema.safeParse(readYaml(join(dir, name), label, read.problems));
    if (parsed.success) read.subjects.set(`${city}/${slug}`, { key: `${city}/${slug}`, city, slug, file: label, data: parsed.data });
    else issues(label, parsed.error, read.problems, retired);
  }
  readShapes(goldDir, city, read.subjects, read.problems);
}

function readCityFile(dir: string, city: string, files: string[], problems: string[], cities: Map<string, City>): void {
  if (!files.includes(CITY_FILE)) {
    problems.push(`${city}/${CITY_FILE}: the file is missing`);
    return;
  }
  const parsed = cityFileSchema.safeParse(readYaml(join(dir, CITY_FILE), `${city}/${CITY_FILE}`, problems));
  if (parsed.success) cities.set(city, parsed.data);
  else issues(`${city}/${CITY_FILE}`, parsed.error, problems);
}

/** Every problem the gold folder holds, and the subjects it read. */
export function validateGold(goldDir: string, registry: GoldRegistry, coverage: CoverageFiles): GoldRead {
  const read: GoldRead = { subjects: new Map(), problems: [], declared: new Map(), complete: [], gaps: [], gapClasses: [] };
  const schema = goldFileSchema(registry, goldKinds(coverage));
  const regions = new Set(coverage.regions.map((region) => region.slug));
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder
  const folders = existsSync(goldDir) ? readdirSync(goldDir).filter((name) => statSync(join(goldDir, name)).isDirectory()).sort() : [];
  const cities = new Map<string, City>();
  for (const city of folders) {
    if (city !== WORLD && !regions.has(city)) read.problems.push(`${city}/: no survey region has this slug (regions.jsonl)`);
    readFolder(goldDir, city, schema, read, cities, registry.retired);
  }
  const { subjects, problems } = read;
  checkShapesKept(subjects, problems);
  checkReferences(subjects, registry, problems);
  checkCycles(subjects, problems);
  checkIdentifiers(subjects, problems);
  const named = nameSurveyLines(subjects, coverage, problems);
  checkCities(named, cities, coverage, problems);
  checkDeclarations(subjects, cities, registry, problems);
  for (const [city, held] of cities) read.declared.set(city, held.fields);
  read.complete = [...cities].filter(([, held]) => held.complete).map(([city]) => city).sort();
  checkRelationSources(subjects, problems);
  checkGaps(goldDir, read);
  return read;
}

/** Each relation a subject states: the field, and the reference as written. */
function relationsOf(subject: GoldSubject, registry: GoldRegistry): [string, string][] {
  const statements = subject.data.statements as Record<string, unknown>;
  return Object.entries(statements).flatMap(([name, field]) => {
    const sort = registry.fields[name]?.datatype;
    if (sort !== 'place' && sort !== 'work') return [];
    return statementsOf(field).map(statementValue).filter((value): value is string => typeof value === 'string')
      .map((reference): [string, string] => [name, reference]);
  });
}

/** Every relation's target exists, and is a place where the field takes a place and a work where it takes a work, or a place too. */
function checkReferences(subjects: Map<string, GoldSubject>, registry: GoldRegistry, problems: string[]): void {
  for (const subject of subjects.values()) {
    for (const [name, reference] of relationsOf(subject, registry)) {
      const sort = registry.fields[name]?.datatype;
      const target = subjects.get(resolve(reference, subject.city));
      if (!target) problems.push(`${subject.file}: ${name} names ${reference}, which no gold file is`);
      else if (target.data.subject !== sort && !(target.data.subject === 'place' && registry.fields[name]?.domain?.placeToo)) problems.push(`${subject.file}: ${name} names ${reference}, a ${target.data.subject}, where a ${sort} stands`);
      else if (target.key === subject.key) problems.push(`${subject.file}: ${name} names the subject itself`);
    }
  }
}

/** No subject is, through its wholes, a part of itself. */
function checkCycles(subjects: Map<string, GoldSubject>, problems: string[]): void {
  const wholes = new Map<string, string[]>();
  for (const subject of subjects.values()) {
    const partOf = (subject.data.statements as Record<string, unknown>).part_of;
    wholes.set(subject.key, statementsOf(partOf).map(statementValue).filter((value): value is string => typeof value === 'string')
      .map((reference) => resolve(reference, subject.city)));
  }
  const reported = new Set<string>();
  for (const start of wholes.keys()) {
    const path: string[] = [];
    const walk = (key: string): void => {
      if (path.includes(key)) {
        const cycle = path.slice(path.indexOf(key));
        const id = [...cycle].sort().join(' ');
        if (!reported.has(id)) {
          reported.add(id);
          problems.push(`part_of goes round: ${[...cycle, key].join(' → ')}`);
        }
        return;
      }
      path.push(key);
      for (const whole of wholes.get(key) ?? []) walk(whole);
      path.pop();
    };
    walk(start);
  }
}

/** Whether two subjects are one thing met in two cities: döner in Berlin and in Istanbul, which stands nowhere. */
function metInTwoCities(one: GoldSubject, other: GoldSubject): boolean {
  const standsNowhere = (subject: GoldSubject): boolean => statementValue((subject.data.statements as Record<string, unknown>).shape) === 'none';
  return one.city !== other.city && standsNowhere(one) && standsNowhere(other);
}

/**
 * One Wikidata item, World Heritage reference or OpenStreetMap object identifies one gold subject. A dish, a drink
 * or a custom that stands nowhere may have a file in each city that has it on its list.
 */
function checkIdentifiers(subjects: Map<string, GoldSubject>, problems: string[]): void {
  const seen = new Map<string, GoldSubject[]>();
  for (const subject of subjects.values()) {
    for (const [scheme, values] of Object.entries(subject.data.ids ?? {})) {
      for (const value of [values].flat()) {
        if (typeof value !== 'string') continue;
        const id = `${scheme}:${value}`;
        const holders = seen.get(id) ?? [];
        const taken = holders.find((holder) => !metInTwoCities(holder, subject));
        if (taken) problems.push(`${subject.file}: ${id} already identifies ${taken.file}`);
        seen.set(id, [...holders, subject]);
      }
    }
  }
}

/**
 * The gold and its survey line name one item. An id written from memory is the error this catches; where the
 * survey line holds the wrong item, the line is corrected with its source, never the gold left to disagree.
 */
function itemProblems(subject: GoldSubject, entry: { slug: string; wikidata: string | null; same_as: string[] }): string[] {
  if (!entry.wikidata) return [];
  const held = statementsOf(subject.data.ids?.wikidata);
  const line = [entry.wikidata, ...entry.same_as];
  if (held.some((id) => line.includes(String(id)))) return [];
  const named = held.length > 0 ? `names ${held.join(', ')}` : 'names no Wikidata item';
  return [`${subject.file}: survey line ${entry.slug} is ${line.join(' or ')}, and the file ${named}: the two name one item`];
}

/** Each survey line a gold file names, by `city/slug`, with the file; a line named twice or no line of its city is a problem. */
function nameSurveyLines(subjects: Map<string, GoldSubject>, coverage: CoverageFiles, problems: string[]): Map<string, string> {
  const named = new Map<string, string>();
  for (const subject of subjects.values()) {
    const line = subject.data.expectation;
    if (line === null) continue;
    if (subject.city === WORLD) {
      problems.push(`${subject.file}: a subject of world/ names no one city's survey line`);
      continue;
    }
    const entry = (coverage.expectations.get(subject.city) ?? []).find((candidate) => candidate.slug === line);
    if (!entry) problems.push(`${subject.file}: expectation ${line} is no line of expectations/${subject.city}.jsonl`);
    else problems.push(...itemProblems(subject, entry));
    const first = named.get(`${subject.city}/${line}`);
    if (first) problems.push(`${subject.file}: expectation ${line} is already ${first}'s`);
    else named.set(`${subject.city}/${line}`, subject.file);
  }
  return named;
}

/** A skipped line has no gold file, and a complete city answers each of its survey lines with a file or a skip. */
function checkCities(named: Map<string, string>, cities: Map<string, City>, coverage: CoverageFiles, problems: string[]): void {
  for (const [city, held] of cities) {
    const skipped = new Set(held.skipped.map((entry) => entry.slug));
    const lines = new Set((coverage.expectations.get(city) ?? []).map((entry) => entry.slug));
    for (const slug of skipped) {
      if (!lines.has(slug)) problems.push(`${city}/${CITY_FILE}: ${slug} is skipped, but it is no line of expectations/${city}.jsonl`);
      if (named.has(`${city}/${slug}`)) problems.push(`${city}/${CITY_FILE}: ${slug} is skipped and also has a gold file`);
    }
    if (!held.complete) continue;
    const unanswered = (coverage.expectations.get(city) ?? []).filter((entry) => !named.has(`${city}/${entry.slug}`) && !skipped.has(entry.slug));
    for (const entry of unanswered) problems.push(`${city}: the city is complete, but survey line ${entry.slug} has no gold file and is not skipped`);
  }
}

/** A city's declaration against the field table: a field it names that the table retired, lacks or holds at another version. */
function declarationProblems(city: string, declared: Record<string, number>, registry: GoldRegistry): string[] {
  const label = `${city}/${CITY_FILE}`;
  return Object.entries(declared).flatMap(([name, version]) => {
    if (Object.hasOwn(registry.retired, name)) return [`${label}: ${name} is declared, and the field table retired it: ${registry.retired[name]}`];
    const field = Object.hasOwn(registry.fields, name) ? registry.fields[name] : undefined;
    if (!field) return [`${label}: ${name} is declared, and the field table has no such field`];
    if (field.goldClass === 'machinery') return [`${label}: ${name} is declared, and it is the pipeline's machinery, which the gold never states`];
    if (version < field.version) {
      return [`${label}: ${name} is declared at version ${version}, and the field table holds it at ${field.version}: its meaning changed, so migrate the city's values and raise the declaration, or withdraw it`];
    }
    if (version > field.version) return [`${label}: ${name} is declared at version ${version}, and the field table holds it at ${field.version}`];
    return [];
  });
}

/** The fields a subject states, on itself and under its kinds. */
function fieldsStated(subject: GoldSubject): Set<string> {
  const kinds = Object.values(subject.data.kinds ?? {}) as Record<string, unknown>[];
  return new Set([...Object.keys(subject.data.statements), ...kinds.flatMap((held) => Object.keys(held))]);
}

/** Each city's declaration holds to the field table, and a city's subject states only the fields its city declared. */
function checkDeclarations(subjects: Map<string, GoldSubject>, cities: Map<string, City>, registry: GoldRegistry, problems: string[]): void {
  for (const [city, held] of cities) problems.push(...declarationProblems(city, held.fields, registry));
  for (const subject of subjects.values()) {
    const declared = cities.get(subject.city)?.fields;
    if (!declared) continue;
    for (const name of fieldsStated(subject)) {
      if (!Object.hasOwn(declared, name)) problems.push(`${subject.file}: ${name} is stated, and ${subject.city}/${CITY_FILE} does not declare it`);
    }
  }
}

/** Whether a relation's statement rests on Wikidata alone: its own source is Wikidata, or it has none and the file names nothing else. */
function sourcedByWikidataAlone(statement: unknown, fileHasOtherSource: boolean): boolean {
  const own = typeof statement === 'object' && statement !== null ? (statement as { source?: string }).source : undefined;
  return own === undefined ? !fileHasOtherSource : isWikidataSource(own);
}

/** A relation is sourced beyond Wikidata: its own source, or one of its file's, or a judgement with its note. */
function checkRelationSources(subjects: Map<string, GoldSubject>, problems: string[]): void {
  for (const subject of subjects.values()) {
    const fileHasOtherSource = subject.data.sources.some((source) => !isWikidataSource(source));
    const statements = subject.data.statements as Record<string, unknown>;
    for (const name of RELATIONS) {
      for (const statement of statementsOf(statements[name]).filter((one) => sourcedByWikidataAlone(one, fileHasOtherSource))) {
        problems.push(`${subject.file}: ${name} ${String(statementValue(statement))} is sourced by Wikidata alone, which the extractors read`);
      }
    }
  }
}

/** The classes of the gap register, as read: each named once, each a gap's, and every gap's class one of them. */
function checkGapClasses(goldDir: string, gaps: { subject: string; class: string }[], problems: string[]): GoldRead['gapClasses'] {
  const path = join(goldDir, GAP_CLASSES_FILE);
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- the repository's gold folder
  if (!existsSync(path)) {
    problems.push(`${GAP_CLASSES_FILE}: the file is missing`);
    return [];
  }
  const parsed = gapClassesFileSchema.safeParse(readYaml(path, GAP_CLASSES_FILE, problems) ?? []);
  if (!parsed.success) {
    issues(GAP_CLASSES_FILE, parsed.error, problems);
    return [];
  }
  const classes = new Set<string>();
  for (const { class: name } of parsed.data) {
    if (classes.has(name)) problems.push(`${GAP_CLASSES_FILE}: ${name} is defined twice`);
    classes.add(name);
  }
  const used = new Set(gaps.map((gap) => gap.class));
  for (const gap of gaps) {
    if (!classes.has(gap.class)) problems.push(`${gap.subject}.yaml: ${gap.class} is no class of ${GAP_CLASSES_FILE}`);
  }
  for (const name of classes) {
    if (!used.has(name)) problems.push(`${GAP_CLASSES_FILE}: ${name} holds no gap; remove it with its last entry`);
  }
  return parsed.data;
}

/** The gap register: what each subject's file says the model could not hold, under the classes the gaps are filed by. */
function checkGaps(goldDir: string, read: GoldRead): void {
  read.gaps = [...read.subjects.values()].flatMap(({ key, data }) =>
    (data.unmodelled ?? []).map(({ fact, class: name }) => ({ fact, subject: key, class: name })));
  read.gapClasses = checkGapClasses(goldDir, read.gaps, read.problems);
}
