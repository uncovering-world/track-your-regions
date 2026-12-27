/**
 * The shape of one gold file (#3175, #3176), built from the model's field
 * registry so the two cannot drift: a subject (a place or a work), its
 * identifiers, every statement the registry allows about it with the qualifiers
 * each field takes, and its kinds with the statements a membership holds.
 *
 * A statement is written short, as its bare value (`shape: point`), or whole,
 * as an object (`{value: neues-museum, from: "2009-10"}`), and a field takes
 * one statement or a list of them. A relation's value is a gold subject's slug:
 * `neues-museum` in the same city, `berlin/neues-museum` in another, or
 * `world/hadrians-wall` for what no reference city holds. What this schema cannot
 * hold of a statement on its own (a role allowed months, a period's order) is
 * checked by its refinement; what needs the other files (a reference that
 * resolves, a cycle) is `validate.ts`'s.
 */
import { IDENTIFIER_SHAPES, isOsmObject } from '@tyr/shared/identifiers';
import { TYPE_VOCABULARIES } from '@tyr/shared/placeTypes';
import { z } from 'zod';
import { endsBeforeItStarts, isEdtf, isOpenEnd } from './edtf.js';
import type { GoldField, GoldRegistry } from './registry.js';

/** A gold subject's slug, alone (same city) or under its city's folder or `world`. */
export const SUBJECT_REF = /^(?:[a-z0-9][a-z0-9-]*\/)?[a-z0-9][a-z0-9-]*$/;
export const SLUG = /^[a-z0-9][a-z0-9-]*$/;
const QID = /^Q[1-9]\d*$/;
const COUNTRY = /^(?:[A-Z]{2}|x-[a-z0-9-]+)$/;
const LANG = /^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/;

/** The relations whose source must be more than Wikidata, which the extractors read (#3175). */
export const RELATIONS = ['part_of', 'within', 'held_at', 'replica_of', 'copy_of', 'replaced_by', 'found_at'] as const;

const pointSchema = z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });
const osmSchema = z.strictObject({
  osm: z.union([z.string(), z.array(z.string()).min(1)]).refine(
    (refs) => (Array.isArray(refs) ? refs : [refs]).every(isOsmObject),
    'an OpenStreetMap object is node/…, way/… or relation/…',
  ),
});

/** The licences a dataset's shape is kept under: each lets it be published here with its source named. One more is added once its terms are read. */
const OPEN_LICENCES = [
  'CC0', 'Public Domain', 'CC BY', 'CC BY 3.0 AU', 'CC BY 3.0 IGO', 'CC BY 4.0', 'Datenlizenz Deutschland Zero 2.0',
  'INEGI, Términos de Libre Uso', 'Licence Ouverte 2.0',
] as const;
/** What a dataset's licence says where its shape may not be published here: its address stands, and no shape is kept. */
const CLOSED_LICENCES = ['not stated', 'non-commercial'] as const;

/**
 * A ground OpenStreetMap does not draw, as another open source publishes it (#3430): the dataset's page, the feature
 * of it that is the place, and the licence it is under. Its shape is kept beside the file where the licence lets it
 * be (`shapes.ts`).
 */
const datasetSchema = z.strictObject({
  dataset: z.url({ protocol: /^https?$/ }),
  feature: z.string().min(1),
  licence: z.enum([...OPEN_LICENCES, ...CLOSED_LICENCES]),
});
const groundSchema = z.union([osmSchema, datasetSchema]);

/**
 * A pattern of the registry, compiled once. Every pattern comes from the field table, a module of this
 * backend; none comes from a gold file or a request.
 */
const compiled = new Map<string, RegExp>();
function registryPattern(source: string): RegExp {
  let pattern = compiled.get(source);
  if (!pattern) {
    // eslint-disable-next-line security/detect-non-literal-regexp -- the registry's own pattern, from the field table
    pattern = new RegExp(source); // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- the registry's own pattern, from the field table in this backend's source; a gold file only supplies the text tested against it
    compiled.set(source, pattern);
  }
  return pattern;
}

function textSchema(field: GoldField): z.ZodType<string> {
  const domain = field.domain ?? {};
  let schema = z.string().min(1);
  if (domain.trimmed) schema = schema.refine((text) => text === text.trim(), 'no space around the text');
  for (const refused of domain.textRefuses ?? []) schema = schema.refine((text) => !registryPattern(refused).test(text), `refused by ${refused}`);
  for (const wanted of domain.textMatches ?? []) schema = schema.refine((text) => registryPattern(wanted).test(text), `must match ${wanted}`);
  return schema;
}

/** The value a field's datatype takes, with its domain's bounds; null for a field with no value (`none`). */
function valueSchema(field: GoldField): z.ZodType | null {
  const domain = field.domain ?? {};
  switch (field.datatype) {
    case 'text':
    case 'url':
    case 'picture':
    case 'region':
      return textSchema(field);
    case 'code':
      if (domain.codes) return z.enum(domain.codes as [string, ...string[]]);
      return domain.pattern ? z.string().regex(registryPattern(domain.pattern)) : z.string().min(1);
    case 'number': {
      let schema = domain.integer ? z.number().int() : z.number();
      if (domain.min !== undefined) schema = schema.min(domain.min);
      return schema;
    }
    case 'place':
    case 'work':
      return z.string().regex(SUBJECT_REF, 'a gold subject: slug, city/slug or world/slug');
    case 'item':
      return z.string().regex(QID, 'a Wikidata item, Q…');
    case 'concept':
      return z.string().min(1);
    case 'country':
      return z.string().regex(COUNTRY, 'a country key: two capital letters, or x-…');
    case 'geometry':
      return domain.geometry?.includes('POINT') ? pointSchema : groundSchema;
    case 'none':
      return null;
  }
}

const statementKeys = {
  rule: z.string().min(1).optional(),
  role: z.string().optional(),
  from: z.string().optional(),
  until: z.string().optional(),
  lang: z.string().regex(LANG).optional(),
  months: z.string().optional(),
  ordinal: z.number().int().min(1).optional(),
  attributed: z.literal(true).optional(),
  withdrawn: z.literal(true).optional(),
  reason: z.string().optional(),
  source: z.string().min(1).optional(),
  note: z.string().min(1).optional(),
};

type Statement = {
  value?: unknown; rule?: string; role?: string; from?: string; until?: string; lang?: string; months?: string;
  ordinal?: number; attributed?: true; withdrawn?: true; reason?: string; source?: string; note?: string;
};

/** What a statement's value, rule and period say wrong of `field`. */
function valueAndPeriodProblems(statement: Statement, field: GoldField, hasValueType: boolean): string[] {
  const problems: string[] = [];
  const domain = field.domain ?? {};
  if (statement.rule !== undefined && field.goldClass !== 'acceptable') problems.push('a rule stands only for a field of several equally right values');
  const unnamedEnd = domain.unnamedEnd === true && statement.until !== undefined;
  if (hasValueType && statement.value === undefined && statement.rule === undefined && !statement.withdrawn && !unnamedEnd) {
    problems.push('a value, or a rule the value must meet');
  }
  const { from, until } = statement;
  if (!field.timed && (from !== undefined || until !== undefined)) problems.push('the field has no period');
  if (from !== undefined && !isEdtf(from)) problems.push(`from "${from}" is not a date of the model's EDTF subset`);
  if (until !== undefined && !isEdtf(until, true)) problems.push(`until "${until}" is not a date of the model's EDTF subset`);
  if (from !== undefined && until !== undefined && endsBeforeItStarts(from, until)) problems.push(`the period ends (${until}) before it starts (${from})`);
  if (statement.lang !== undefined && field.datatype !== 'text') problems.push('only a text carries a language');
  return problems;
}

/** What a statement's role says wrong of `field`: one it does not take, or none where one is needed. */
function roleProblems(statement: Statement, field: GoldField): string[] {
  const domain = field.domain ?? {};
  const { role } = statement;
  if (role === undefined) {
    if (field.roleIsKey) return ['the role is the key of this field: name it'];
    return domain.roles && !domain.roles.includes(null) ? [`a role: one of ${domain.roles.join(', ')}`] : [];
  }
  if (!domain.roles && !domain.rolePattern && domain.freeRole === undefined) return ['the field takes no role'];
  const problems: string[] = [];
  if (domain.roles && !domain.roles.includes(role)) problems.push(`role ${role} is not one of ${domain.roles.filter(Boolean).join(', ')}`);
  if (domain.rolePattern && !registryPattern(domain.rolePattern).test(role)) problems.push(`role ${role} does not match ${domain.rolePattern}`);
  if (domain.freeRole !== undefined && role.length > domain.freeRole) problems.push(`a role of at most ${domain.freeRole} characters`);
  return problems;
}

/** What a statement's months, ordinal, attribution, reason and source say wrong of `field`. */
function qualifierProblems(statement: Statement, field: GoldField, window: RegExp): string[] {
  const domain = field.domain ?? {};
  const role = statement.role ?? null;
  const problems: string[] = [];
  if (statement.months !== undefined && !(domain.monthsRoles ?? []).includes(role)) problems.push('months stand only on a role that takes them');
  else if (statement.months !== undefined && !window.test(statement.months)) {
    problems.push(`months "${statement.months}" is no window of the year (MM[-DD]/MM[-DD], ~ for a shifting one)`);
  }
  if (statement.ordinal !== undefined && !(domain.ordinalRoles ?? []).includes(role ?? '')) problems.push('an ordinal stands only on a role that takes one');
  if (statement.attributed && !domain.attributable) problems.push('attributed stands only on a maker');
  if (statement.reason !== undefined && !(domain.reasons ?? []).includes(statement.reason)) {
    problems.push(domain.reasons ? `reason ${statement.reason} is not one of ${domain.reasons.join(', ')}` : 'the field takes no reason');
  }
  if (statement.source === 'judgement' && statement.note === undefined) problems.push('a judgement carries its note');
  return problems;
}

/** A place that stopped standing on a day says how: a dated end with no reason is most often the start's own uncertainty. */
function endingProblems(name: string, statement: Statement): string[] {
  if (name !== 'stood' || !statement.until || isOpenEnd(statement.until) || statement.reason !== undefined) return [];
  return [`it ends (${statement.until}) with no reason; an uncertain start is a from alone`];
}

/** One statement of `name` written whole. */
function statementObject(name: string, field: GoldField, seasonWindow: string) {
  const value = valueSchema(field);
  const shape = value ? { value: value.optional(), ...statementKeys } : statementKeys;
  const window = registryPattern(`^${seasonWindow}$`);
  return z.strictObject(shape).superRefine((written, ctx) => {
    const statement = written as Statement;
    const problems = [
      ...valueAndPeriodProblems(statement, field, value !== null),
      ...roleProblems(statement, field),
      ...qualifierProblems(statement, field, window),
      ...endingProblems(name, statement),
    ];
    for (const problem of problems) ctx.addIssue({ code: 'custom', message: `${name}: ${problem}` });
  });
}

function holdsOne(statements: unknown[]): boolean {
  const current = statements.filter((statement) => !(typeof statement === 'object' && statement !== null && 'withdrawn' in statement));
  return current.length <= 1;
}

/** A field: one statement or a list, each short or whole. */
function fieldSchemaOf(name: string, field: GoldField, seasonWindow: string): z.ZodType {
  const value = valueSchema(field);
  const whole = statementObject(name, field, seasonWindow);
  // a field whose every statement names its role (a part's component or member, a classification's property)
  // has no short form: a bare value would be a statement without one
  const roleRequired = field.roleIsKey === true || (field.domain?.roles !== undefined && !field.domain.roles.includes(null));
  const one = roleRequired ? whole : z.union([value ?? z.literal(true), whole]);
  // a field of one value states one: a second shape or length leaves the comparison no answer. A period, a
  // language or a list of accepted values is what lets a field of one value hold several statements
  const single = !field.many && !field.timed && field.datatype !== 'text' && field.goldClass !== 'acceptable';
  const list = z.array(one).min(1);
  return z.union([one, single ? list.refine(holdsOne, `${name}: a field of one value, stated once`) : list]);
}

/** Which fields stand where: on the subject itself, or under one of its kinds. */
function fieldsFor(registry: GoldRegistry, where: 'place' | 'work' | 'kind'): Record<string, z.ZodType> {
  const scopes = {
    place: ['place', 'any', 'place_or_kind', 'any_or_kind'],
    work: ['work', 'any', 'any_or_kind'],
    kind: ['membership', 'place_or_kind', 'any_or_kind'],
  }[where];
  const entries = Object.entries(registry.fields)
    .filter(([, field]) => field.goldClass !== 'machinery' && scopes.includes(field.scope))
    .map(([name, field]) => [name, fieldSchemaOf(name, field, registry.seasonWindow).optional()] as const);
  return Object.fromEntries(entries);
}

/** The kinds a gold file may file its subject under, by slug, and which of them is World Heritage. */
export interface GoldKinds { slugs: string[]; worldHeritage: string | undefined }

const idsSchema = z.strictObject(Object.fromEntries(Object.entries(IDENTIFIER_SHAPES).map(([scheme, shape]) => {
  const one = z.string().regex(shape);
  return [scheme, z.union([one, z.array(one).min(1)]).optional()];
})));

/** A gold file: the subject and everything the gold states about it. */
export function goldFileSchema(registry: GoldRegistry, kinds: GoldKinds) {
  const placeFields = fieldsFor(registry, 'place');
  const workFields = fieldsFor(registry, 'work');
  const kindFields = fieldsFor(registry, 'kind');
  const kindKeyed = new Set(Object.entries(registry.fields).filter(([, field]) => field.domain?.kindKey !== undefined).map(([name]) => name));
  const membership = z.strictObject(kindFields);
  const common = {
    expectation: z.string().regex(SLUG).nullable(),
    ids: idsSchema.optional(),
    kinds: z.partialRecord(z.enum(kinds.slugs as [string, ...string[]]), membership).optional(),
    sources: z.array(z.string().min(1)).min(1),
    unmodelled: z.array(z.strictObject({ fact: z.string().min(1), class: z.string().regex(SLUG), missing: z.string().min(1) })).optional(),
    notes: z.string().optional(),
  };
  return z.discriminatedUnion('subject', [
    z.strictObject({ subject: z.literal('place'), ...common, statements: z.strictObject(placeFields) }),
    z.strictObject({ subject: z.literal('work'), ...common, statements: z.strictObject(workFields) }),
  ]).superRefine((file, ctx) => {
    for (const [slug, held] of Object.entries(file.kinds ?? {})) {
      for (const [field, message] of kindProblems(slug, held as Record<string, unknown>, file.subject, kindKeyed, kinds.worldHeritage)) {
        ctx.addIssue({ code: 'custom', path: ['kinds', slug, ...(field ? [field] : [])], message });
      }
    }
  });
}

/** What a subject's statements under one kind say wrong: a type outside the kind's vocabulary, a field of another kind. */
function kindProblems(
  slug: string, statements: Record<string, unknown>, subject: 'place' | 'work', kindKeyed: Set<string>, worldHeritage: string | undefined,
): [string | null, string][] {
  if (subject === 'work') {
    return Object.keys(statements).length > 0 ? [[null, 'a work is filed under a kind, and holds no membership statement']] : [];
  }
  const problems: [string | null, string][] = [];
  const vocabulary = (TYPE_VOCABULARIES as Record<string, readonly { value: string }[]>)[slug];
  const types = statementsOf(statements.type).map(statementValue);
  if (types.length > 0 && !vocabulary) problems.push(['type', `${slug} has no type vocabulary: no type stands under it`]);
  for (const type of types) {
    if (vocabulary && !vocabulary.some((entry) => entry.value === type)) problems.push(['type', `${String(type)} is not a type of ${slug}`]);
  }
  for (const name of Object.keys(statements)) {
    if (kindKeyed.has(name) && slug !== worldHeritage) problems.push([name, `${name} stands only under ${worldHeritage}`]);
  }
  return problems;
}

export type GoldFile = z.infer<ReturnType<typeof goldFileSchema>>;

/**
 * A city's own file: whether it is done, the fields it has annotated, each at the version of the field table it was
 * annotated at (ADR-0270 decision 3), and the survey lines it leaves out with why.
 */
export const cityFileSchema = z.strictObject({
  complete: z.boolean(),
  fields: z.record(z.string().regex(/^[a-z][a-z_]*$/), z.number().int().min(1)).default({}),
  skipped: z.array(z.strictObject({ slug: z.string().regex(SLUG), reason: z.string().min(1) })).default([]),
  notes: z.string().optional(),
});

/**
 * The classes a gap is filed under, each with the definition an annotator applies to the next fact, and what the
 * review of the gaps settled: the model is asked to hold it, in the issues named, or prose can say it.
 */
export const gapClassesFileSchema = z.array(z.discriminatedUnion('verdict', [
  z.strictObject({ class: z.string().regex(SLUG), verdict: z.literal('asked'), issues: z.array(z.number().int().positive()).min(1), definition: z.string().min(1) }),
  z.strictObject({ class: z.string().regex(SLUG), verdict: z.literal('prose'), definition: z.string().min(1) }),
]));
export type GapClass = z.infer<typeof gapClassesFileSchema>[number];

/** What a difference of the comparison is on: a field of the table, a subject's kinds, or whether it was found at all. */
const DIFFERENCES = ['missing', 'other shape', 'differ', 'review', 'only in the catalogue', 'only in the gold'] as const;
export type DifferenceOutcome = typeof DIFFERENCES[number];

/** The differences a cause takes: every part a selector names must hold. */
const selectorSchema = z.strictObject({
  field: z.string().regex(/^[a-z][a-z_]*$/),
  outcome: z.array(z.enum(DIFFERENCES)).min(1),
  /** one of the subject's kinds, or for a kind's own field the kind it is stated under */
  kinds: z.array(z.string().regex(SLUG)).min(1).optional(),
  /** a subject the product has a kind for (true), or one filed under no live kind (false) */
  live: z.boolean().optional(),
  sort: z.enum(['place', 'work']).optional(),
  /** words the gold's or the catalogue's side of the difference holds */
  gold: z.string().min(1).optional(),
  catalogue: z.string().min(1).optional(),
  /** these subjects alone, by key: 'rome/pantheon' */
  subjects: z.array(z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/)).min(1).optional(),
});
export type Selector = z.infer<typeof selectorSchema>;

const causeBase = { cause: z.string().regex(SLUG), finding: z.string().min(1), match: z.array(selectorSchema).min(1) };

/**
 * The causes of the comparison's differences over all the cities (#3473), each with what became of it: open issues own
 * it, the ranking of the missing kinds of place does, or nothing is done, with the reason.
 */
export const findingsFileSchema = z.array(z.discriminatedUnion('verdict', [
  z.strictObject({ ...causeBase, verdict: z.literal('asked'), issues: z.array(z.number().int().positive()).min(1) }),
  z.strictObject({ ...causeBase, verdict: z.literal('kinds') }),
  z.strictObject({ ...causeBase, verdict: z.literal('accepted'), reason: z.string().min(1) }),
]));
export type Finding = z.infer<typeof findingsFileSchema>[number];

/** The last reading of the causes, written by `gold:review --write`. */
export const findingsReadSchema = z.strictObject({
  read: z.iso.date(),
  cities: z.array(z.string()),
  causes: z.record(z.string(), z.strictObject({ facts: z.number(), subjects: z.number(), cities: z.record(z.string(), z.number()) })),
  without_cause: z.number(),
});
export type FindingsRead = z.infer<typeof findingsReadSchema>;

/** Whether a statement is written whole, as an object with its qualifiers: a point or a named ground is a value itself. */
export function isWhole(statement: unknown): statement is Statement {
  return statement !== null && typeof statement === 'object' && !Array.isArray(statement)
    && !('lat' in statement) && !('osm' in statement) && !('dataset' in statement);
}

/** A statement's value as written, short or whole. */
export function statementValue(statement: unknown): unknown {
  return isWhole(statement) ? statement.value : statement;
}

/** Whether a ground is one another open source publishes, no OpenStreetMap object. */
export function isDataset(value: unknown): value is z.infer<typeof datasetSchema> {
  return value !== null && typeof value === 'object' && 'dataset' in value;
}

/** Whether a dataset's licence lets its shape be kept. */
export function isOpen(named: z.infer<typeof datasetSchema>): boolean {
  return (OPEN_LICENCES as readonly string[]).includes(named.licence);
}

/** A field's statements as a list, whichever way it was written. */
export function statementsOf(field: unknown): unknown[] {
  if (field === undefined) return [];
  return Array.isArray(field) ? field : [field];
}
