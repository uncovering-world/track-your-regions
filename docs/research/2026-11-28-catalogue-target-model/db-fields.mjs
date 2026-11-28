#!/usr/bin/env node
// The registry's generator (#2634); in the repository, scripts/db-fields.mjs, behind db:fields:check.
//
// Every value of the schema that @tyr/shared declares is emitted here, each block under its own marker, so the schema
// holds no copy written by hand (ADR-0065):
//   - from @tyr/shared/fields: the rows of the fields table and the value-domain CHECK of claim_versions, with the
//     (field, role) pairs whose values may carry an ordinal or months. The type
//     field's domain is each kind's vocabulary in @tyr/shared/placeTypes, under the kind id the coverage register gives
//     the kind's slug (db/catalogue-coverage/kinds.jsonl); a vocabulary whose kind has no id yet (a proposed kind) is
//     left out and named. The reasons of commemorates and depicts are the steps of the reading that named the subject,
//     its via in @tyr/shared/commemorates;
//   - the policy values both runtimes read: is_picture_url() from @tyr/shared/pictures, is_picture_credit() from the
//     credit's keys in @tyr/shared/fields, near_global_deg() and the hull's defaults (hull_defaults(), is_hull_params())
//     from @tyr/shared/geometry, short_move_m() from @tyr/shared/moves;
//   - the fields table's datatypes, from @tyr/shared/fields' DATATYPES;
//   - the maps' vocabularies from @tyr/shared/maps: how a map is drawn, the axis its nodes are dated on and the form a
//     node's dates take on each, what a feed reads, why a subject sits at a node, a gloss's status, and a map's two
//     questions with their answers; a node's season window is @tyr/shared/fields' SEASON_WINDOW, a season's;
//   - default_shape()'s arms, the shape a type gives a place, from @tyr/shared/fields' TYPE_SHAPES;
//   - from @tyr/shared/runStatuses: the statuses a run and an import may carry, and guard_run_status_move()'s moves;
//   - from @tyr/shared/curationLog: curation_log's acts and reason codes, each a CHECK, and the acts a curator's row
//     carries a reason for, with the Parts section's exception, the arms of curation_log_reason_required;
//   - the pattern of a component's list line (the whc_line scheme of identifiers): a component's reference,
//     @tyr/shared/fields' COMPONENT_REF (the component_ref field's pattern), then the line's ordinal.
// A block is found by its marker's sources, wherever in the model it stands: FILE is the driver model.sql, and the model
// is the files its \ir lines name (a monolith reads the same), a block is read in whichever file holds it and written
// back to that file.
//
//   node db-fields.mjs                 print every block
//   node db-fields.mjs --check FILE    exit 1, naming each block of the model FILE drives that differs from the package
//   node db-fields.mjs --write FILE    rewrite the generated blocks, each in the file that holds it
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readModel } from './run/model-files.mjs';
import { COMPONENT_REF, DATATYPES, FIELDS, MODEL_TYPE_VOCABULARIES, PICTURE_CREDIT_KEYS, PICTURE_CREDIT_OPTIONAL_KEYS, SEASON_WINDOW, TYPE_SHAPES } from './fields.ts';
import { FEED_RULES, FEED_SUBJECTS, GLOSS_STATUSES, GOAL_LEVELS, MAP_ASKS, MAP_AXES, MAP_DRAWINGS, NODE_BASES, NODE_LEADS, RULE_VOCABULARIES } from './maps.ts';
import { IMPORT_RUN_STATUSES, RUN_STATUSES, RUN_STATUS_MOVES } from './runStatuses.ts';
import { CURATION_LOG_ACTS, CURATION_REASON_CODES, REASON_FREE_PART, REASON_REQUIRED_ACTS } from './curationLog.ts';

const repo = new URL('../../../../../', import.meta.url);
const shared = (name) => import(new URL('packages/shared/src/' + name + '.ts', repo).href);
const { TYPE_VOCABULARIES } = await shared('placeTypes');
const { PICTURE_HOSTS, PICTURE_EXTENSIONS, isUploadHost } = await shared('pictures');
const { NEAR_GLOBAL_DEG, DEFAULT_HULL_PARAMS } = await shared('geometry');
const { SHORT_MOVE_METERS } = await shared('moves');
const via = await shared('commemorates');
// the via a subject line names (CommemorationVia, Depicts.via): a step of the reading, a narrowing of its war, or a curator
const READINGS = {
  commemorates: [...via.COMMEMORATION_STEPS, via.WARS_NARROWED_BY_EVENT, via.WARS_NARROWED_BY_LEAD,
                 via.WARS_NARROWED_TO_PERSON, via.CURATOR_COMMEMORATION],
  depicts: [...via.DEPICTION_STEPS, via.CURATOR_COMMEMORATION],
};
const register = readFileSync(new URL('db/catalogue-coverage/kinds.jsonl', repo), 'utf8')
  .split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
const kindId = new Map(register.filter((k) => k.experience_kind_id != null).map((k) => [k.slug, k.experience_kind_id]));

const lit = (v) => (v === null ? 'NULL' : typeof v === 'number' ? String(v) : "'" + String(v).replaceAll("'", "''") + "'");
const list = (vs) => vs.map(lit).join(', ');

function roleCondition(domain) {
  // a role of a pattern (a classification's property, P149): required, as a field whose roles leave out "none" is
  if (domain && domain.rolePattern) return 'coalesce(role ~ ' + lit(domain.rolePattern) + ', false)';
  if (domain && domain.freeRole) return '(role IS NULL OR (role = btrim(role) AND length(role) BETWEEN 1 AND ' + domain.freeRole + '))';
  const roles = domain && domain.roles ? domain.roles : [null];
  const named = roles.filter((r) => r !== null);
  const parts = [];
  if (roles.includes(null)) parts.push('role IS NULL');
  if (named.length === 1) parts.push('role = ' + lit(named[0]));
  if (named.length > 1) parts.push('role IN (' + list(named) + ')');
  // a field whose roles leave out "none" requires one: a NULL role would make the arm NULL, which a CHECK passes
  if (!roles.includes(null)) return 'coalesce(' + parts[0] + ', false)';
  return parts.length > 1 ? '(' + parts.join(' OR ') + ')' : parts[0];
}

function typePairs() {
  const skipped = [];
  const byKind = [];
  for (const [slug, vocabulary] of Object.entries(TYPE_VOCABULARIES)) {
    const id = kindId.get(slug);
    if (id == null) { skipped.push(slug); continue; }
    byKind.push([id, vocabulary.map((t) => t.value)]);
  }
  // a kind placeTypes holds no vocabulary for yet (the canon's special places, kind 10)
  for (const [id, values] of Object.entries(MODEL_TYPE_VOCABULARIES)) byKind.push([Number(id), [...values]]);
  byKind.sort((a, b) => a[0] - b[0]);
  const lines = [];
  for (const [id, values] of byKind) {
    for (let i = 0; i < values.length; i += 6) lines.push(values.slice(i, i + 6).map((v) => '(' + id + ', ' + lit(v) + ')').join(', '));
  }
  return { lines, skipped };
}

const KNOWN = new Set(['codes', 'min', 'integer', 'geometry', 'pattern', 'kindTypes', 'roles', 'ordinalRoles', 'monthsRoles', 'reasons', 'readings', 'kindKey', 'trimmed', 'textMatches', 'textRefuses', 'freeRole', 'unnamedEnd', 'rolePattern']);

function valueCondition(name, entry) {
  const d = entry.domain;
  if (!d) return null;
  for (const k of Object.keys(d)) if (!KNOWN.has(k)) throw new Error('field ' + name + ': a domain the generator does not know (' + k + ')');
  const parts = [];
  if (d.kindKey !== undefined) parts.push('kind_key = ' + d.kindKey);
  if (d.trimmed) parts.push("value_text = btrim(regexp_replace(value_text, '\\s+', ' ', 'g'))");
  for (const p of d.textMatches ?? []) parts.push('value_text ~ ' + lit(p));
  for (const p of d.textRefuses ?? []) parts.push('value_text !~* ' + lit(p));
  if (d.codes) parts.push('value_code IN (' + list(d.codes) + ')');
  if (d.min !== undefined) parts.push('value_num >= ' + d.min + (d.integer ? ' AND value_num = trunc(value_num)' : ''));
  if (d.geometry) parts.push(d.geometry.length === 1 ? 'GeometryType(value_geom) = ' + lit(d.geometry[0]) : 'GeometryType(value_geom) IN (' + list(d.geometry) + ')');
  if (d.pattern) parts.push('value_code ~ ' + lit(d.pattern));
  if (d.kindTypes) {
    const { lines } = typePairs();
    parts.push('(kind_key, value_code) IN (\n            ' + lines.join(',\n            ') + ')');
  }
  return parts.length ? parts.join(' AND ') : null;
}

function reasonCondition(domain) {
  if (domain && domain.readings && !READINGS[domain.readings]) throw new Error('a reading the generator does not know (' + domain.readings + ')');
  const reasons = domain ? (domain.readings ? READINGS[domain.readings] : domain.reasons) : undefined;
  if (!reasons) return null;
  return '(reason IS NULL OR reason IN (' + list(reasons) + '))';
}

const begin = (from, indent = '') => indent + '-- BEGIN GENERATED by scripts/db-fields.mjs from ' + from + ': do not edit here';
const reEscape = (s) => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
const CHECK_FROM = '@tyr/shared/fields, @tyr/shared/placeTypes and @tyr/shared/commemorates';
const ROWS_FROM = '@tyr/shared/fields';
const PICTURES_FROM = '@tyr/shared/pictures';
const CREDIT_FROM = '@tyr/shared/fields (picture credits)';
const GEOMETRY_FROM = '@tyr/shared/geometry';
const HULL_FROM = '@tyr/shared/geometry (hull)';
const MOVES_FROM = '@tyr/shared/moves';
const DATATYPES_FROM = '@tyr/shared/fields (datatypes)';
const LINES_FROM = '@tyr/shared/fields (component references)';
const DRAWINGS_FROM = '@tyr/shared/maps (drawings)';
const AXES_FROM = '@tyr/shared/maps (axes)';
const NODE_FORMS_FROM = '@tyr/shared/maps (axes of nodes)';
const WINDOWS_FROM = '@tyr/shared/fields (season windows)';
const GOALS_FROM = '@tyr/shared/maps (goals and leads)';
const SUBJECTS_FROM = '@tyr/shared/maps (subjects)';
const GLOSSES_FROM = '@tyr/shared/maps (glosses)';
const BASES_FROM = '@tyr/shared/maps (bases)';
const ASKS_FROM = '@tyr/shared/maps (asks)';
const FEED_RULES_FROM = '@tyr/shared/maps (feed rules)';
const NODE_TERMS_FROM = '@tyr/shared/maps (vocabularies of node terms)';
const EDGES_FROM = '@tyr/shared/maps (vocabularies of edges)';
const ANSWERS_FROM = '@tyr/shared/maps (vocabularies of answers)';
const SHAPES_FROM = '@tyr/shared/fields (type shapes)';
const RUNS_FROM = '@tyr/shared/runStatuses (runs)';
const IMPORTS_FROM = '@tyr/shared/runStatuses (import runs)';
const MOVES_OF_RUNS_FROM = '@tyr/shared/runStatuses (moves)';
const LOG_ACTS_FROM = '@tyr/shared/curationLog (acts)';
const LOG_REASONS_FROM = '@tyr/shared/curationLog (reason codes)';
const LOG_REASON_REQUIRED_FROM = '@tyr/shared/curationLog (acts that need a reason)';
const [LINK, REFUSAL] = RULE_VOCABULARIES;
const [YEARS, DAY_OF_YEAR] = MAP_AXES;

// the (field, role) pairs whose values may carry an ordinal, each role one the field takes
function ordinalPairs() {
  const pairs = [];
  for (const [name, entry] of Object.entries(FIELDS)) {
    for (const role of entry.domain?.ordinalRoles ?? []) {
      if (!(entry.domain.roles ?? []).includes(role)) throw new Error('field ' + name + ': an ordered role it does not take (' + role + ')');
      pairs.push('(' + lit(name) + ', ' + lit(role) + ')');
    }
  }
  return pairs;
}

// the (field, role) arms whose values may carry months, each role one the field takes (null: its value with no role)
function monthsArms() {
  const arms = [];
  for (const [name, entry] of Object.entries(FIELDS)) {
    for (const role of entry.domain?.monthsRoles ?? []) {
      if (!(entry.domain.roles ?? [null]).includes(role)) throw new Error('field ' + name + ': months on a role it does not take (' + role + ')');
      arms.push('(field = ' + lit(name) + ' AND ' + (role === null ? 'role IS NULL' : 'role = ' + lit(role)) + ')');
    }
  }
  return arms;
}

// the text fields whose version may leave the name out when it dates only an end
function unnamedEnds() {
  const names = [];
  for (const [name, entry] of Object.entries(FIELDS)) {
    if (!entry.domain?.unnamedEnd) continue;
    if (entry.datatype !== 'text' || !entry.timed) throw new Error('field ' + name + ': only a timed text may go unnamed');
    names.push(name);
  }
  return names;
}

export function checkBlock() {
  const arms = [];
  for (const [name, entry] of Object.entries(FIELDS)) {
    if (entry.many !== (entry.combine !== undefined)) throw new Error('field ' + name + ': a many field says how sets combine, a single one does not');
    const value = valueCondition(name, entry);
    const role = roleCondition(entry.domain);
    const reason = reasonCondition(entry.domain);
    if (value === null && role === 'role IS NULL' && reason === null) continue;
    arms.push('        WHEN ' + lit(name).padEnd(16) + ' THEN ' + [value, role, reason].filter((x) => x !== null).join(' AND '));
  }
  return [
    begin(CHECK_FROM, '    '),
    '    -- a "no value" and a drop hold no value to bound (claim_versions_value_fits_datatype)',
    '    CONSTRAINT claim_versions_value_in_domain CHECK (withdrawn OR dropped OR CASE field',
    ...arms,
    '        ELSE role IS NULL END),',
    '    -- an ordinal orders the values of a role the registry orders, never a "no value" or a drop',
    '    CONSTRAINT claim_versions_ordinal_in_domain CHECK (ordinal IS NULL OR (NOT withdrawn AND NOT dropped AND ordinal >= 1'
      + (ordinalPairs().length ? ' AND (field, role) IN (' + ordinalPairs().join(', ') + ')' : ' AND false') + ')),',
    '    -- months qualify the values of a role the registry lets them, a window of the year in a season\'s pattern (puffins in',
    '    -- Iceland, 06/08), never a "no value" or a drop',
    '    CONSTRAINT claim_versions_months_in_domain CHECK (months IS NULL OR (NOT withdrawn AND NOT dropped AND months ~ ' + lit('^' + SEASON_WINDOW + '$')
      + ' AND ' + (monthsArms().length ? '(' + monthsArms().join(' OR ') + ')' : 'false') + ')),',
    '    -- a text is named, but for an end whose name and start the source does not give (an unnamed use, ADR-0217 d2)',
    "    CONSTRAINT claim_versions_text_named CHECK (withdrawn OR dropped OR datatype <> 'text' OR value_text IS NOT NULL"
      + (unnamedEnds().length ? ' OR (field IN (' + list(unnamedEnds()) + ") AND valid_from IS NULL AND valid_until IS NOT NULL AND valid_until <> '..')" : '') + '),',
    '    -- END GENERATED',
  ].join('\n');
}

export function rowsBlock() {
  const rows = Object.entries(FIELDS).map(([name, f]) =>
    '    (' + [lit(name), lit(f.datatype), lit(f.scope), f.many, lit(f.combine ?? null), f.timed, f.shown,
               f.asked === true, f.curatorOnly === true, f.reported === true, f.roleIsKey === true].join(', ') + ')');
  return [
    begin(ROWS_FROM),
    'INSERT INTO fields (name, datatype, scope, many, combine, timed, shown, asked, curator_only, traveller_reports, role_is_key) VALUES',
    rows.join(',\n'),
    'ON CONFLICT (name) DO NOTHING;',
    '-- END GENERATED',
  ].join('\n');
}

// A picture is a file on a host whose licence lets it be shown, never the page about a file, or a file we host under
// /images/ (ADR-0043): the rule isCommonsPictureUrl and isDisplayablePictureUrl apply on the storing side
export function picturesBlock() {
  const host = (h) => reEscape(h) + (isUploadHost(h) ? '/wikipedia/commons' : '');
  const ext = PICTURE_EXTENSIONS.map((e) => reEscape(e.replace(/^\./, ''))).join('|');
  return [
    begin(PICTURES_FROM),
    'CREATE OR REPLACE FUNCTION is_picture_url(u text) RETURNS boolean',
    'LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$',
    "  SELECT ((u ~ '^https://(" + PICTURE_HOSTS.map(host).join('|') + ")/' AND u !~* '^https://[^/]+/wiki/File(:|%3A)')",
    "          OR (u ~ '^/images/[A-Za-z0-9._/-]+$' AND u !~ '(^|/)\\.\\.?(/|$)'))   -- no '.' or '..' segment leaves /images/",
    "     AND lower(u) ~ '\\.(" + ext + ")(\\?.*)?$'",
    '$$;',
    '-- END GENERATED',
  ].join('\n');
}

// A held picture's credit: the keys it always has and the ones it may have, and nothing else (ADR-0043), the lists
// PictureCredit is typed from
export function creditBlock() {
  const required = 'ARRAY[' + list(PICTURE_CREDIT_KEYS) + ']';
  return [
    begin(CREDIT_FROM),
    'CREATE OR REPLACE FUNCTION is_picture_credit(c jsonb) RETURNS boolean',
    'LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$',
    "  SELECT jsonb_typeof(c) = 'object' AND c ?& " + required,
    '     AND c - ARRAY[' + list([...PICTURE_CREDIT_KEYS, ...PICTURE_CREDIT_OPTIONAL_KEYS]) + "] = '{}'::jsonb",
    '$$;',
    '-- END GENERATED',
  ].join('\n');
}

// a policy number both runtimes read, as a function of no argument
function numberBlock(from, fn, value) {
  if (!Number.isFinite(value)) throw new Error(from + ': ' + fn + ' is not a number');
  return [
    begin(from),
    'CREATE OR REPLACE FUNCTION ' + fn + '() RETURNS double precision',
    'LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT ' + value + '::double precision $$;',
    '-- END GENERATED',
  ].join('\n');
}

// the hull's defaults (DEFAULT_HULL_PARAMS) and the shape of a region's saved parameters: those keys, each a number >= 0
function hullBlock() {
  const keys = Object.keys(DEFAULT_HULL_PARAMS);
  for (const k of keys) if (!Number.isFinite(DEFAULT_HULL_PARAMS[k])) throw new Error(HULL_FROM + ': ' + k + ' is not a number');
  return [
    begin(HULL_FROM),
    'CREATE OR REPLACE FUNCTION hull_defaults() RETURNS jsonb',
    "LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT " + lit(JSON.stringify(DEFAULT_HULL_PARAMS)) + "::jsonb $$;",
    'CREATE OR REPLACE FUNCTION is_hull_params(p jsonb) RETURNS boolean',
    'LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$',
    "  SELECT jsonb_typeof(p) = 'object' AND p - ARRAY[" + list(keys) + "] = '{}'::jsonb",
    "     AND coalesce((SELECT bool_and(jsonb_typeof(e.v) = 'number' AND e.v::text::double precision >= 0) FROM jsonb_each(p) e(k, v)), true)",
    '$$;',
    '-- END GENERATED',
  ].join('\n');
}

// a column of a table and the CHECK holding it to a vocabulary, inside the table's text
function columnBlock(from, lines) {
  return [begin(from, '    '), ...lines.map((l) => '    ' + l), '    -- END GENERATED'].join('\n');
}

// a component's list line, the arm of identifiers_value_fits_scheme: its reference, as the component_ref field's
// domain reads it, then the line's ordinal (823-001B#1), so the reference is spelled once
export function componentLineBlock() {
  if (!COMPONENT_REF.startsWith('^') || !COMPONENT_REF.endsWith('$')) throw new Error('COMPONENT_REF is not anchored at both ends');
  return [
    begin(LINES_FROM, '        '),
    "        WHEN 'whc_line'   THEN value ~ " + lit(COMPONENT_REF.slice(0, -1) + '#[1-9][0-9]*$'),
    '        -- END GENERATED',
  ].join('\n');
}

// the datatypes a field names, each the value column a version fills
export function datatypesBlock() {
  return columnBlock(DATATYPES_FROM, [
    'datatype     varchar(10) NOT NULL CONSTRAINT fields_datatype_check CHECK (datatype IN',
    '             (' + list(DATATYPES) + ')),',
  ]);
}

// a map's two questions: each names its row, and takes its own answers
export function mapAsksBlock() {
  const pairs = Object.entries(MAP_ASKS).flatMap(([ask, answers]) => answers.map((a) => '(' + lit(ask) + ', ' + lit(a) + ')'));
  return columnBlock(ASKS_FROM, [
    "CONSTRAINT questions_of_a_map CHECK ((ask = 'map_reason') = (map_value_id IS NOT NULL) AND (ask = 'map_flag') = (map_node_term_id IS NOT NULL)",
    '    AND (ask NOT IN (' + list(Object.keys(MAP_ASKS)) + ') OR answer IS NULL OR (ask, answer) IN (' + pairs.join(', ') + '))),',
  ]);
}

// the shape a type gives a place, default_shape()'s arms: each word one of a kind's vocabulary, so a word no kind
// holds (a dead one) fails here rather than standing in the schema
export function typeShapesBlock() {
  const words = new Set([...Object.values(TYPE_VOCABULARIES).flatMap((v) => v.map((t) => t.value)),
                         ...Object.values(MODEL_TYPE_VOCABULARIES).flat()]);
  for (const w of Object.values(TYPE_SHAPES).flat()) if (!words.has(w)) throw new Error('TYPE_SHAPES: no kind has the type ' + w);
  const arr = (ws) => 'ARRAY[' + list(ws) + ']';
  return [
    begin(SHAPES_FROM, '    '),
    '    WHEN types && ' + arr(TYPE_SHAPES.line) + " THEN 'line'",
    '    WHEN types && ' + arr(TYPE_SHAPES.lineWhenLong) + ' AND line IS NOT NULL',
    "      THEN CASE WHEN ST_Length(ST_LongestLine(line, line)::geography) >= 1000 THEN 'line' ELSE 'point' END",
    '    WHEN types && ' + arr(TYPE_SHAPES.area) + " THEN 'area'",
    '    -- END GENERATED',
  ].join('\n');
}

// A run's status move the lifecycle does not list is refused (#794), whatever writer tries it; the trigger fires only on
// a move (OLD.status IS DISTINCT FROM NEW.status), so staying put is never refused
export function runMovesBlock() {
  const moves = Object.entries(RUN_STATUS_MOVES).flatMap(([table, pairs]) => {
    const statuses = table === 'runs' ? RUN_STATUSES : IMPORT_RUN_STATUSES;
    return pairs.map(([from, to]) => {
      if (!statuses.includes(from) || !statuses.includes(to) || from === to) throw new Error(table + ': no move ' + from + ' -> ' + to);
      return '(' + [table, from, to].map(lit).join(', ') + ')';
    });
  });
  const rows = [];
  for (let i = 0; i < moves.length; i += 4) rows.push(moves.slice(i, i + 4).join(', '));
  return [
    begin(MOVES_OF_RUNS_FROM),
    'CREATE OR REPLACE FUNCTION guard_run_status_move() RETURNS trigger',
    'LANGUAGE plpgsql AS $$',
    'BEGIN',
    '    IF (TG_TABLE_NAME::text, OLD.status::text, NEW.status::text) NOT IN (',
    '        ' + rows.join(',\n        ') + ') THEN',
    "        RAISE EXCEPTION 'status may not move from % to % on %', OLD.status, NEW.status, TG_TABLE_NAME",
    "            USING ERRCODE = 'check_violation';",
    '    END IF;',
    '    RETURN NEW;',
    'END;',
    '$$;',
    '-- END GENERATED',
  ].join('\n');
}

// a column held to a vocabulary by an IN list, six words to a line under the column; each word distinct and within the
// column's width, so a word the column cannot hold fails here rather than at the first write of it
function vocabularyColumn(column, width, head, words) {
  const seen = new Set();
  for (const w of words) {
    if (seen.has(w)) throw new Error(column + ': ' + w + ' listed twice');
    if (w.length > width) throw new Error(column + ': ' + w + ' is longer than varchar(' + width + ')');
    seen.add(w);
  }
  const lines = [head];
  for (let i = 0; i < words.length; i += 6) {
    lines.push('             ' + list(words.slice(i, i + 6)) + (i + 6 < words.length ? ',' : ')),'));
  }
  return lines;
}

// the curation log's acts and its reason codes (ADR-0040 d7, #863)
export function logActsBlock() {
  return columnBlock(LOG_ACTS_FROM, vocabularyColumn('curation_log.act', 24,
    'act          varchar(24) NOT NULL CONSTRAINT curation_log_act_check CHECK (act IN (', CURATION_LOG_ACTS));
}
export function logReasonsBlock() {
  return columnBlock(LOG_REASONS_FROM, vocabularyColumn('curation_log.reason_code', 20,
    'reason_code  varchar(20) CONSTRAINT curation_log_reason_code_check CHECK (reason_code IN (', CURATION_REASON_CODES));
}

// A curator's row carries a reason code where its act needs one, but for a part added to or taken out of its whole
// from the Parts section (#863)
export function logReasonRequiredBlock() {
  for (const a of REASON_REQUIRED_ACTS) if (!CURATION_LOG_ACTS.includes(a)) throw new Error('REASON_REQUIRED_ACTS: no act ' + a);
  for (const a of REASON_FREE_PART.acts) {
    if (!REASON_REQUIRED_ACTS.includes(a)) throw new Error('REASON_FREE_PART: ' + a + ' needs no reason to be spared one');
  }
  if (!(REASON_FREE_PART.field in FIELDS)) throw new Error('REASON_FREE_PART: no field ' + REASON_FREE_PART.field);
  return columnBlock(LOG_REASON_REQUIRED_FROM, [
    "CONSTRAINT curation_log_reason_required CHECK (actor <> 'curator' OR reason_code IS NOT NULL",
    '    OR (act IN (' + list(REASON_FREE_PART.acts) + ') AND field = ' + lit(REASON_FREE_PART.field) + ' AND other_place_id IS NOT NULL)',
    '    OR act NOT IN (' + list(REASON_REQUIRED_ACTS) + '))',
  ]);
}

// every block, under the sources its marker names, with what an error calls it
const want = new Map([
  [DATATYPES_FROM, ['the fields datatypes', datatypesBlock()]],
  [LINES_FROM, ['the whc_line pattern', componentLineBlock()]],
  [DRAWINGS_FROM, ['the maps drawings', columnBlock(DRAWINGS_FROM, [
    "drawn_as       varchar(8) NOT NULL DEFAULT 'tree' CONSTRAINT maps_drawn_as_check CHECK (drawn_as IN (" + list(MAP_DRAWINGS) + ')),'])]],
  [AXES_FROM, ['the map axes', columnBlock(AXES_FROM, [
    'axis           varchar(11) NOT NULL DEFAULT ' + lit(YEARS) + ' CONSTRAINT maps_axis_check CHECK (axis IN (' + list(MAP_AXES) + ')),'])]],
  [WINDOWS_FROM, ['the season window of a node', columnBlock(WINDOWS_FROM, [
    'season         text CONSTRAINT map_nodes_season_check CHECK (season ~ ' + lit('^' + SEASON_WINDOW + '$') + '),'])]],
  [NODE_FORMS_FROM, ['the form of a node\'s dates', columnBlock(NODE_FORMS_FROM, [
    'CONSTRAINT map_nodes_form_fits_axis CHECK (CASE axis WHEN ' + lit(DAY_OF_YEAR) + ' THEN valid_from IS NULL AND valid_until IS NULL ELSE season IS NULL END),'])]],
  [GOALS_FROM, ['a node\'s goal level and leads', columnBlock(GOALS_FROM, [
    'goal           smallint CONSTRAINT map_nodes_goal_check CHECK (goal IN (' + list(GOAL_LEVELS) + ')),',
    'leads          smallint NOT NULL DEFAULT ' + lit(NODE_LEADS[0]) + ' CONSTRAINT map_nodes_leads_check CHECK (leads IN (' + list(NODE_LEADS) + ')),'])]],
  [SUBJECTS_FROM, ['the feed subjects', columnBlock(SUBJECTS_FROM, [
    'subjects text[] NOT NULL CONSTRAINT map_feeds_subjects_check',
    '         CHECK (cardinality(subjects) > 0 AND subjects <@ ARRAY[' + list(FEED_SUBJECTS) + ']),'])]],
  [GLOSSES_FROM, ['the gloss statuses', columnBlock(GLOSSES_FROM, [
    'gloss_status varchar(8) CONSTRAINT map_texts_gloss_status_check CHECK (gloss_status IN (' + list(GLOSS_STATUSES) + ')),'])]],
  [BASES_FROM, ['the node bases', columnBlock(BASES_FROM, [
    'basis      varchar(5) NOT NULL CONSTRAINT node_subjects_basis_check CHECK (basis IN (' + list(NODE_BASES) + ')),'])]],
  [ASKS_FROM, ['the map asks', mapAsksBlock()]],
  [FEED_RULES_FROM, ['the feed rules', columnBlock(FEED_RULES_FROM, [
    "feed     varchar(40) NOT NULL CONSTRAINT map_feeds_feed_check CHECK (feed ~ '^P[1-9][0-9]*$' OR feed IN (" + list(FEED_RULES) + ')),'])]],
  [NODE_TERMS_FROM, ['the vocabularies of node terms', columnBlock(NODE_TERMS_FROM, [
    'vocab   varchar(30) NOT NULL CONSTRAINT map_node_terms_vocab_check CHECK (vocab NOT IN (' + list([LINK, REFUSAL]) + ')),'])]],
  [EDGES_FROM, ['the vocabulary of edges', columnBlock(EDGES_FROM, [
    'vocab     varchar(30) NOT NULL DEFAULT ' + lit(LINK) + ' CONSTRAINT map_edges_vocab_check CHECK (vocab = ' + lit(LINK) + '),'])]],
  [ANSWERS_FROM, ['the vocabulary of answers', columnBlock(ANSWERS_FROM, [
    'vocab      varchar(30) NOT NULL DEFAULT ' + lit(REFUSAL) + ' CONSTRAINT map_values_vocab_check CHECK (vocab = ' + lit(REFUSAL) + '),'])]],
  [PICTURES_FROM, ['is_picture_url()', picturesBlock()]],
  [CREDIT_FROM, ['is_picture_credit()', creditBlock()]],
  [GEOMETRY_FROM, ['near_global_deg()', numberBlock(GEOMETRY_FROM, 'near_global_deg', NEAR_GLOBAL_DEG)]],
  [HULL_FROM, ['hull_defaults()', hullBlock()]],
  [CHECK_FROM, ['the value-domain CHECK', checkBlock()]],
  [MOVES_FROM, ['short_move_m()', numberBlock(MOVES_FROM, 'short_move_m', SHORT_MOVE_METERS)]],
  [ROWS_FROM, ['the fields rows', rowsBlock()]],
  [SHAPES_FROM, ['the type shapes', typeShapesBlock()]],
  [RUNS_FROM, ['the run statuses', columnBlock(RUNS_FROM, [
    "status                   varchar(12) NOT NULL DEFAULT 'running'",
    '                         CONSTRAINT runs_status_check CHECK (status IN (' + list(RUN_STATUSES) + ')),'])]],
  [IMPORTS_FROM, ['the import statuses', columnBlock(IMPORTS_FROM, [
    "status           varchar(20) NOT NULL DEFAULT 'running'",
    '                 CONSTRAINT import_runs_status_check CHECK (status IN (' + list(IMPORT_RUN_STATUSES) + ')),'])]],
  [MOVES_OF_RUNS_FROM, ['guard_run_status_move()', runMovesBlock()]],
  [LOG_ACTS_FROM, ['the curation log acts', logActsBlock()]],
  [LOG_REASONS_FROM, ['the curation log reason codes', logReasonsBlock()]],
  [LOG_REASON_REQUIRED_FROM, ['the acts that need a reason', logReasonRequiredBlock()]],
]);

// the generated blocks of a schema file, each with the sources its marker names
function blocksOf(text) {
  const re = /^ *-- BEGIN GENERATED by scripts\/db-fields\.mjs from ([^:\n]+): do not edit here\n[\s\S]*?^ *-- END GENERATED$/gm;
  return [...text.matchAll(re)].map((m) => ({ from: m[1], at: m.index, text: m[0] }));
}

const [mode, ...rest] = process.argv.slice(2);
let path = rest[0];
if (!mode) {
  const { skipped } = typePairs();
  process.stdout.write([...want.values()].map(([, block]) => block).join('\n\n') + '\n');
  if (skipped.length) process.stderr.write('left out, no kind id in the coverage register: ' + skipped.join(', ') + '\n');
} else if (mode === '--check' || mode === '--write') {
  const model = readModel(path);
  if (statSync(path).isDirectory()) path = join(path, 'model.sql');
  const found = blocksOf(model.text);
  const problems = [];
  for (const [from, [name]] of want) {
    const n = found.filter((b) => b.from === from).length;
    if (n !== 1) problems.push(name + ': ' + n + ' blocks marked from ' + from + ', expected one');
  }
  for (const b of found) if (!want.has(b.from)) problems.push('a block marked from ' + b.from + ', which the generator does not write');
  if (problems.length) { console.error(path + ': ' + problems.join('; ')); process.exit(1); }
  const differ = found.filter((b) => b.text !== want.get(b.from)[1]).map((b) => want.get(b.from)[0]);
  if (mode === '--check') {
    if (differ.length) { console.error(path + ': ' + differ.join(', ') + (differ.length > 1 ? ' differ' : ' differs') + ' from @tyr/shared; run db-fields.mjs --write'); process.exit(1); }
    const functions = [...want.values()].filter(([, block]) => block.includes('CREATE OR REPLACE FUNCTION')).length;
    console.log('db-fields: ' + path + ' holds the registry (' + Object.keys(FIELDS).length + ' fields), the maps\' vocabularies and the policy values of ' + functions + ' functions');
  } else {
    const root = dirname(path);
    const written = new Set();
    for (const file of new Set(model.files.map((x) => x.path))) {
      const disk = join(root, file);
      const text = readFileSync(disk, 'utf8');
      let out = text;
      for (const b of [...blocksOf(text)].sort((x, y) => y.at - x.at)) out = out.slice(0, b.at) + want.get(b.from)[1] + out.slice(b.at + b.text.length);
      if (out !== text) { writeFileSync(disk, out); written.add(file); }
    }
    console.log('db-fields: wrote ' + path + (differ.length ? ' (' + differ.join(', ') + ')' : ', unchanged') + (written.size ? ' in ' + [...written].join(', ') : ''));
  }
} else {
  console.error('usage: db-fields.mjs [--check FILE | --write FILE]');
  process.exit(2);
}
