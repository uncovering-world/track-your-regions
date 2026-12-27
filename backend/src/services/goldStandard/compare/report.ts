/**
 * The comparison of one city (#3249, ADR-0270 decisions 3, 5 and 7): the
 * alignment of its subjects, then each declared field the live model holds,
 * compared field by field on the subjects found, then what was not compared: the
 * fields the city has not annotated and the declared fields the live model does
 * not hold yet. Its own step over the subjects' kinds says which of the live
 * kinds a subject is offered in.
 *
 * A field's reading here says how the two sides meet where the live model holds
 * less than the gold: one name where the gold holds several, a whole with no
 * role, a place's makers with roles the gold does not use. The comparison never
 * reads what the model derives from the gold's own facts: `within` is compared
 * as the containment a tick reads, every place a subject reaches through `within`
 * and `part_of` save its direct whole (`docs/tech/gold-standard.md`).
 */
import { isOpenEnd } from '../edtf.js';
import { statementsOf, statementValue } from '../fileSchema.js';
import type { GoldField, GoldRegistry } from '../registry.js';
import type { GoldSubject } from '../validate.js';
import { foldName, wholesOf, type Alignment } from './align.js';
import { compareField, goldStatements, sureness, type FieldVerdict, type GoldStatement, type Outcome } from './fields.js';
import type { CatalogueStatement, CatalogueSubject } from './types.js';

/** How a field's two sides meet where the live model holds less than the gold. */
interface Reading {
  /** the live model holds no role the gold's match, so roles are not compared */
  noRoles?: true;
  /** the live model holds no period, so periods are not compared */
  noPeriods?: true;
  /** the live model holds today's value only, so the gold's past ones are left out */
  todayOnly?: true;
  /** the live model holds one value where the gold holds several (a name per language): it agrees when it is one of them */
  oneOf?: true;
  /** a field whose gold values the catalogue's one value may also be: a name the gold lists among its aliases */
  orOneOf?: string;
  /** the catalogue may hold a place's whole where the gold names the place: a work in the Vatican Museums, not its Raphael Rooms */
  orItsWhole?: true;
  /** a start one side does not know is not compared: the live model holds a venue's start only where a source dates it */
  startWhereBothKnow?: true;
}

const READINGS: Record<string, Reading> = {
  name: { noPeriods: true, oneOf: true, orOneOf: 'alias' },
  location: { noPeriods: true, todayOnly: true },
  part_of: { noRoles: true, noPeriods: true },
  held_at: { noRoles: true, orItsWhole: true, startWhereBothKnow: true },
  maker: { noRoles: true },
  commemorates: { noRoles: true },
  depicts: { noRoles: true },
};

export interface Case { gold: string; outcome: Outcome; goldSays: string; catalogueSays: string }
/** A field's outcomes: every subject's case, an agreement too; the report prints the others, the quality sheet reads them all. */
export interface FieldReport { name: string; goldClass: string; counts: Record<Outcome, number>; cases: Case[] }

export interface CityReport {
  city: string;
  alignment: Alignment;
  /** the register's live kinds, which tell a place the catalogue can hold from one filed under no live kind */
  liveKinds: LiveKinds;
  kinds: FieldReport;
  fields: FieldReport[];
  /** fields of the table, not machinery, that the city has not declared */
  notAnnotated: string[];
  /** fields the city declared that the live model does not hold yet, with the table's note */
  notLive: { name: string; note?: string }[];
}

const OUTCOMES: Outcome[] = ['agree', 'differ', 'review', 'only in the catalogue', 'only in the gold'];

function emptyCounts(): Record<Outcome, number> {
  return Object.fromEntries(OUTCOMES.map((outcome) => [outcome, 0])) as Record<Outcome, number>;
}

/** A statement in words, for a case of the report. */
function said(statement: GoldStatement | CatalogueStatement, name: (value: unknown) => string): string {
  const rule = 'rule' in statement && statement.rule ? `rule: ${statement.rule}` : 'yes';
  const value = statement.value === undefined ? rule : name(statement.value);
  const role = statement.role ? ` (${statement.role})` : '';
  const period = statement.from !== undefined || statement.until !== undefined ? ` ${statement.from ?? '…'}–${statement.until ?? '..'}` : '';
  return `${value}${role}${statement.attributed ? ' (attributed)' : ''}${period}`;
}

/** The routes a gold subject is a stop of: a stop is no ground of its route, so nothing in it stands in the route. */
function routesOf(subject: GoldSubject, subjects: Map<string, GoldSubject>): Set<string> {
  return new Set(wholesOf(subject, 'member').filter((key) => {
    const shape = (subjects.get(key)?.data.statements as Record<string, unknown> | undefined)?.shape;
    return statementsOf(shape).some((statement) => statementValue(statement) === 'line');
  }));
}

/**
 * The places a gold subject stands within, as the comparison expects them: through within and part_of, save its
 * direct wholes and the routes it, or a place around it, is a stop of.
 */
export function expectedWithin(subject: GoldSubject, subjects: Map<string, GoldSubject>): string[] {
  const direct = new Set(wholesOf(subject));
  const reached = new Set<string>();
  const outward = (key: string): string[] => {
    const held = subjects.get(key);
    if (!held) return [];
    const within = statementsOf((held.data.statements as Record<string, unknown>).within)
      .filter((statement) => !(statement as { withdrawn?: true }).withdrawn).map(statementValue)
      .filter((value): value is string => typeof value === 'string')
      .map((reference) => (reference.includes('/') ? reference : `${held.city}/${reference}`));
    const routes = routesOf(held, subjects);
    return [...within, ...wholesOf(held).filter((whole) => !routes.has(whole))];
  };
  const queue = outward(subject.key);
  while (queue.length > 0) {
    const key = queue.shift()!;
    if (reached.has(key) || key === subject.key) continue;
    reached.add(key);
    queue.push(...outward(key));
  }
  return [...reached].filter((key) => !direct.has(key)).sort();
}

/** Every gold subject a subject stands in through `part_of`, at any depth. */
export function wholesAbove(key: string, subjects: Map<string, GoldSubject>): Set<string> {
  const reached = new Set<string>();
  const queue = [key];
  while (queue.length > 0) {
    const held = subjects.get(queue.shift()!);
    for (const whole of held ? wholesOf(held) : []) {
      if (!reached.has(whole) && whole !== key) {
        reached.add(whole);
        queue.push(whole);
      }
    }
  }
  return reached;
}

/** A gold statement naming a place whose whole the catalogue names instead, written as that whole. */
function asHeldWholes(gold: GoldStatement[], catalogue: CatalogueStatement[], subjects: Map<string, GoldSubject>): GoldStatement[] {
  const held = new Set(catalogue.map((statement) => statement.value).filter((value): value is string => typeof value === 'string'));
  return gold.map((statement) => {
    if (typeof statement.value !== 'string' || held.has(statement.value)) return statement;
    const whole = [...wholesAbove(statement.value, subjects)].find((key) => held.has(key));
    return whole ? { ...statement, value: whole } : statement;
  });
}

/** One field of one found subject, read as `READINGS` has it. */
function subjectVerdict(
  name: string, field: GoldField, gold: GoldSubject, catalogue: CatalogueStatement[], subjects: Map<string, GoldSubject>, registry: GoldRegistry,
): FieldVerdict | null {
  const statements = gold.data.statements as Record<string, unknown>;
  const stated = goldStatements(name === 'within' ? expectedWithin(gold, subjects) : statements[name], field, gold);
  const goldSide = READINGS[name]?.orItsWhole ? asHeldWholes(stated, catalogue, subjects) : stated;
  const also = READINGS[name]?.orOneOf;
  const alsoSide = also && registry.fields[also] ? goldStatements(statements[also], registry.fields[also], gold) : [];
  return verdictOf(name, field, goldSide, catalogue, alsoSide);
}

/** A person named for certain in one statement and by attribution in another is named for certain (ADR-0320 decision 1). */
function surest<T extends GoldStatement | CatalogueStatement>(statements: T[]): T[] {
  const nameOf = (statement: T): string => (typeof statement.value === 'string' ? foldName(statement.value) : JSON.stringify(statement.value));
  const certain = new Set(statements.filter((statement) => !statement.attributed).map(nameOf));
  return statements.filter((statement) => !statement.attributed || !certain.has(nameOf(statement)));
}

function adjust(field: GoldField, reading: Reading, gold: GoldStatement[], catalogue: CatalogueStatement[]) {
  const strip = <T extends GoldStatement | CatalogueStatement>(statement: T): T => ({
    ...statement,
    ...(reading.noRoles ? { role: undefined } : {}),
    ...(reading.noPeriods ? { from: undefined, until: undefined } : {}),
  });
  let kept = reading.todayOnly ? gold.filter((statement) => isOpenEnd(statement.until)) : gold;
  let held = catalogue;
  if (reading.startWhereBothKnow) {
    // a start is dropped from both sides' statements of one value where either side holds that value with no start
    const undated = (statements: (GoldStatement | CatalogueStatement)[]): Set<string> => new Set(statements
      .filter((statement) => statement.from === undefined).map((statement) => JSON.stringify(statement.value)));
    const [goldUndated, catalogueUndated] = [undated(kept), undated(held)];
    const unknown = (value: unknown): boolean => goldUndated.has(JSON.stringify(value)) || catalogueUndated.has(JSON.stringify(value));
    kept = kept.map((statement) => (unknown(statement.value) ? { ...statement, from: undefined } : statement));
    held = held.map((statement) => (unknown(statement.value) ? { ...statement, from: undefined } : statement));
  }
  // what is left once a role or a period is stripped may say one thing twice: a maker who was architect and engineer
  const once = <T>(statements: T[]): T[] => [...new Map(statements.map((statement) => [JSON.stringify(statement), statement])).values()];
  const read = <T extends GoldStatement | CatalogueStatement>(statements: T[]): T[] => once(surest(statements.map(strip)));
  return { field: reading.noPeriods ? { ...field, timed: false } : field, gold: read(kept), catalogue: read(held) };
}

function verdictOf(
  name: string, field: GoldField, gold: GoldStatement[], catalogue: CatalogueStatement[], also: GoldStatement[] = [],
): FieldVerdict | null {
  const reading = READINGS[name] ?? {};
  const adjusted = adjust(field, reading, gold, catalogue);
  const accepted = [...adjusted.gold, ...adjust(field, reading, also, []).gold];
  const verdict = compareField(adjusted.field, adjusted.gold, adjusted.catalogue);
  // a subject the gold names by aliases alone is met by one of them too
  if (verdict && reading.oneOf && (verdict.outcome === 'differ' || verdict.outcome === 'only in the catalogue') && accepted.length > 0
    && adjusted.catalogue.every((held) => accepted.some((statement) => compareField(adjusted.field, [statement], [held])?.outcome === 'agree'))) {
    return { ...verdict, outcome: 'agree' };
  }
  return verdict;
}

/**
 * The register's live kinds, by the sort they hold. A place stands in the place kinds its memberships name; a work
 * the catalogue publishes stands in every work kind, which no membership names.
 */
export interface LiveKinds { place: Set<string>; work: Set<string> }

/** Compare one city. */
export function compareCity(
  city: string, subjects: Map<string, GoldSubject>, declared: Record<string, number>, registry: GoldRegistry,
  alignment: Alignment, liveKinds: LiveKinds, placeName: (key: string) => string,
): CityReport {
  const goldName = (key: string): string => key.replace(`${city}/`, '');
  const nameOf = (value: unknown): string => {
    if (typeof value !== 'string') return JSON.stringify(value);
    if (/^(place|work):\d+$/.test(value)) {
      const gold = alignment.goldOf.get(value);
      return gold ? goldName(gold) : `${placeName(value)} [catalogue ${value}]`;
    }
    return subjects.has(value) ? goldName(value) : value;
  };
  // a relation's catalogue value is a catalogue subject: the gold subject it was found as, so the two compare
  const resolve = (statement: CatalogueStatement): CatalogueStatement => (
    typeof statement.value === 'string' && alignment.goldOf.has(statement.value) ? { ...statement, value: alignment.goldOf.get(statement.value) } : statement);

  const compared = Object.keys(declared).filter((name) => registry.fields[name]?.live).sort();
  const reports = new Map<string, FieldReport>(compared.map((name) => [name, {
    name, goldClass: registry.fields[name]!.goldClass, counts: emptyCounts(), cases: [],
  }]));
  const kinds: FieldReport = { name: 'kinds', goldClass: 'strict', counts: emptyCounts(), cases: [] };
  const record = (report: FieldReport, subject: string, verdict: FieldVerdict | null): void => {
    if (!verdict) return;
    const field = registry.fields[report.name]!;
    const held = (statement: CatalogueStatement): string => {
      const wrong = sureness(field, verdict.gold, statement);
      return said(statement, nameOf) + (wrong ? `: ${wrong}` : '');
    };
    report.counts[verdict.outcome] += 1;
    report.cases.push({
      gold: subject, outcome: verdict.outcome,
      goldSays: verdict.gold.map((statement) => said(statement, nameOf)).join('; ') || '—',
      catalogueSays: verdict.catalogue.map(held).join('; ') || '—',
    });
  };

  for (const { gold, catalogue } of alignment.found) {
    const label = goldName(gold.key);
    for (const name of compared) {
      const field = registry.fields[name]!;
      if (field.scope === 'membership') continue;
      record(reports.get(name)!, label, subjectVerdict(name, field, gold, (catalogue.statements[name] ?? []).map(resolve), subjects, registry));
    }
    compareKinds(gold, catalogue, liveKinds, kinds, label, (name, held, goldSide, catalogueSide) => {
      const field = registry.fields[name];
      const report = reports.get(name);
      if (field && report) record(report, `${label} in ${held}`, verdictOf(name, field, goldStatements(goldSide, field, gold), (catalogueSide ?? []).map(resolve)));
    });
  }

  const notAnnotated = Object.entries(registry.fields)
    .filter(([name, field]) => field.goldClass !== 'machinery' && !Object.hasOwn(declared, name)).map(([name]) => name).sort();
  const notLive = Object.keys(declared).filter((name) => registry.fields[name] && !registry.fields[name].live).sort()
    .map((name) => ({ name, note: registry.fields[name]!.note }));
  return { city, alignment, liveKinds, kinds, fields: [...reports.values()], notAnnotated, notLive };
}

/** Two sets of kinds' outcome, or null when neither side files the subject under a live kind. */
function kindsOutcome(gold: string[], catalogue: string[]): Outcome | null {
  if (gold.length === 0) return catalogue.length === 0 ? null : 'only in the catalogue';
  if (catalogue.length === 0) return 'only in the gold';
  return gold.join() === catalogue.join() ? 'agree' : 'differ';
}

/** The subject's live kinds against the catalogue's offered ones, then each kind both hold, field by field. */
function compareKinds(
  gold: GoldSubject, catalogue: CatalogueSubject, liveKinds: LiveKinds, report: FieldReport, label: string,
  each: (name: string, kind: string, gold: unknown, catalogue: CatalogueStatement[] | undefined) => void,
): void {
  const live = new Set([...liveKinds.place, ...liveKinds.work]);
  const goldKinds = Object.keys(gold.data.kinds ?? {}).filter((slug) => live.has(slug)).sort();
  const held = catalogue.sort === 'work' ? [...liveKinds.work].sort() : Object.keys(catalogue.kinds).filter((slug) => live.has(slug)).sort();
  const outcome = kindsOutcome(goldKinds, held);
  if (outcome) {
    report.counts[outcome] += 1;
    report.cases.push({ gold: label, outcome, goldSays: goldKinds.join(', ') || '—', catalogueSays: held.join(', ') || '—' });
  }
  if (gold.data.subject !== 'place') return;
  for (const slug of goldKinds.filter((kind) => held.includes(kind))) {
    const goldHeld = ((gold.data.kinds ?? {}) as Record<string, Record<string, unknown>>)[slug] ?? {};
    const catalogueHeld = catalogue.kinds[slug] ?? {};
    for (const name of new Set([...Object.keys(goldHeld), ...Object.keys(catalogueHeld)])) each(name, slug, goldHeld[name], catalogueHeld[name]);
  }
}

/** A Markdown table; a cell's backslash, pipe and line break are kept from breaking its row. */
export function table(header: string[], body: string[][]): string {
  // the cell's own backslashes first, so one before a pipe cannot cancel that pipe's escape
  const escape = (cell: string): string => cell.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...body.map((row) => `| ${row.map(escape).join(' | ')} |`)].join('\n');
}

/** The report in Markdown: found, held in another shape, missing; each field; what was not compared. */
export function renderCityReport(report: CityReport): string {
  const { alignment } = report;
  const label = (subject: GoldSubject): string => subject.key.replace(`${report.city}/`, '');
  const groups = ['places in a live kind', 'places in no live kind', 'works'];
  const groupOf = (subject: GoldSubject): string => {
    if (subject.data.subject === 'work') return 'works';
    return Object.keys(subject.data.kinds ?? {}).some((kind) => report.liveKinds.place.has(kind)) ? groups[0]! : groups[1]!;
  };
  const count = (subjects: GoldSubject[], group: string): string => String(subjects.filter((subject) => groupOf(subject) === group).length);
  const foundBy = (how: string): GoldSubject[] => alignment.found.filter((entry) => entry.by === how).map((entry) => entry.gold);
  const rows: [string, GoldSubject[]][] = [
    ['found by Wikidata item', foundBy('wikidata')],
    ['found by World Heritage reference', foundBy('whc')],
    ['found by OpenStreetMap object', foundBy('osm')],
    ['found by name and point', foundBy('name and point')],
    ['of the found, waiting for a curator', alignment.found.filter((entry) => entry.catalogue.waiting).map((entry) => entry.gold)],
    ['held in another shape', alignment.otherShape.map((entry) => entry.gold)],
    ['missing', alignment.missing.map((entry) => entry.gold)],
  ];
  const out: string[] = [`# The catalogue against the gold standard: ${report.city}`, ''];
  out.push('## Subjects', '', table(['', ...groups], rows.map(([label, subjects]) => [label, ...groups.map((group) => count(subjects, group))])), '');
  if (alignment.found.some((entry) => entry.by === 'name and point')) {
    out.push('### Found by name and point', '', table(['gold', 'catalogue'], alignment.found.filter((entry) => entry.by === 'name and point')
      .map((entry) => [label(entry.gold), `${entry.catalogue.name} [${entry.catalogue.sort}:${entry.catalogue.id}]`])), '');
  }
  if (alignment.otherShape.length > 0) {
    out.push('### Held in another shape', '', table(['gold', 'how'], alignment.otherShape.map((entry) => [label(entry.gold), entry.why])), '');
  }
  if (alignment.missing.length > 0) {
    out.push('### Missing', '', table(['gold', 'group', 'catalogue places near it'], alignment.missing.map((entry) => [
      label(entry.gold), groupOf(entry.gold),
      entry.near.map((near) => `${near.catalogue.name} [place:${near.catalogue.id}], ${Math.round(near.metres)} m`).join('; ') || '—',
    ])), '');
  }
  const fields = [report.kinds, ...report.fields];
  out.push('## Fields, on the subjects found', '', table(['field', 'class', ...OUTCOMES], fields.map((field) => [
    field.name, field.goldClass, ...OUTCOMES.map((outcome) => String(field.counts[outcome])),
  ])), '');
  // an agreement is counted, not listed
  const differences = (field: FieldReport): Case[] => field.cases.filter((entry) => entry.outcome !== 'agree');
  for (const field of fields.filter((entry) => differences(entry).length > 0)) {
    out.push(`### ${field.name}`, '', table(['gold', 'outcome', 'the gold says', 'the catalogue says'],
      differences(field).map((entry) => [entry.gold, entry.outcome, entry.goldSays, entry.catalogueSays])), '');
  }
  out.push('## Not compared', '', `**Not annotated in ${report.city}:** ${report.notAnnotated.join(', ') || 'none'}.`, '');
  out.push('**Declared, and not in the live model yet:**', '', table(['field', 'why'], report.notLive.map((entry) => [entry.name, entry.note ?? '—'])), '');
  return `${out.join('\n')}\n`;
}
