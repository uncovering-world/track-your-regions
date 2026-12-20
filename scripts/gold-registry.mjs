#!/usr/bin/env node
/**
 * The field registry a gold-standard file is written against (#3175, #3176),
 * written out of the target model's snapshot, with the fields decided after it (`ADDED`), into the gold
 * folder as JSON.
 *
 *   node scripts/gold-registry.mjs           write db/catalogue-coverage/gold/registry.generated.json
 *   node scripts/gold-registry.mjs --check   fail when that file is not what the snapshot and ADDED give
 *
 * The snapshot (`docs/research/2026-11-28-catalogue-target-model/fields.ts`)
 * is a dated record and is never edited, and the backend compiles only its own
 * `src/`, so this script is the one reader of it: Node strips its types on
 * load, and the backend's gold validator reads the JSON it writes. When a
 * shared registry exists in `packages/shared`, this script reads it instead.
 *
 * Beside each field it writes the field's class in a gold file
 * (`docs/tech/gold-standard.md` § Field classes), which only this file states:
 * - `strict`: the gold states it whole, and a catalogue value beyond it or
 *   other than it is an extraction error;
 * - `acceptable`: several values are equally right, so the gold states the
 *   values or a rule it accepts, and a value it says nothing of goes to review;
 * - `machinery`: a means of the pipeline, not a fact about the world, which the
 *   gold never states (what it leads to, whether a place is shown, is asked of
 *   the screen instead).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { repoFile } from './repo-root.mjs';

const SNAPSHOT = 'docs/research/2026-11-28-catalogue-target-model/fields.ts';
export const REGISTRY_FILE = 'db/catalogue-coverage/gold/registry.generated.json';

const MACHINERY = [
  'admission', 'tier', 'crowding', 'editions', 'readers', 'guide_editions', 'osm_tag', 'component_ref',
  'list_ordinal', 'kind_answer',
  // a country a source names is that source's statement; which country a place is in is a reading of its ground
  // under a point of view, never a fact of the place
  'country',
];
const ACCEPTABLE = [
  'alias', 'description', 'subtitle', 'picture', 'wikipedia_url', 'website', 'address', 'outline', 'line',
  'length_km', 'stop', 'arrival_point', 'buffer_outline', 'commemorates', 'depicts', 'dedicated_to',
  'classified_as', 'season_rule',
];

// Fields decided after the snapshot, each with the decision that made it (ADR-0270 decision 2: a later decision
// updates the field's line):
// - `ruined`: a ruin is a period of the place, stored as `says = 'ruined'` (ADR-0267 decision 1), from a date or
//   one not known, until a date or open, many to a place;
// - `not_in_worship`: the span a place of worship is not in worship (#3133, the maintainer's decision of
//   2026-12-20), a dated condition shown as a mark, as a ruin is, and written as what a traveller meets
//   (ADR-0270 decision 7).
const ADDED = {
  ruined: { datatype: 'none', scope: 'place', many: true, timed: true, shown: true, asked: true },
  not_in_worship: { datatype: 'none', scope: 'place', many: true, timed: true, shown: true, asked: true },
};

// Roles the snapshot offers that a later decision retired, so the gold never writes them. #3181: a place seen
// only inside another is a `feature` of it, and the role only_inside of `within` is not built.
const RETIRED_ROLES = { within: ['only_inside'] };

/** A field's entry with its retired roles taken out; a field left with no role but none takes no role. */
function withoutRetiredRoles(name, field) {
  const retired = RETIRED_ROLES[name];
  if (!retired) return field;
  if (!field.domain?.roles) throw new Error(`${name} has no roles to retire`);
  const roles = field.domain.roles.filter((role) => !retired.includes(role));
  const domain = { ...field.domain, roles };
  if (!roles.some((role) => role !== null)) delete domain.roles;
  const entry = { ...field, domain };
  if (Object.keys(domain).length === 0) delete entry.domain;
  return entry;
}

function classOf(name) {
  if (MACHINERY.includes(name)) return 'machinery';
  return ACCEPTABLE.includes(name) ? 'acceptable' : 'strict';
}

/** The registry as the gold reads it: each field's entry with its class, in the snapshot's order. */
export async function goldRegistry() {
  const model = await import(pathToFileURL(repoFile(SNAPSHOT)).href);
  const names = Object.keys(model.FIELDS);
  for (const name of [...MACHINERY, ...ACCEPTABLE]) {
    if (!names.includes(name)) throw new Error(`${name} is classed here but the registry has no such field`);
  }
  for (const name of Object.keys(ADDED)) {
    if (names.includes(name)) throw new Error(`${name} is added here but the snapshot already has it`);
  }
  const fields = Object.fromEntries([
    ...names.map((name) => [name, { ...withoutRetiredRoles(name, model.FIELDS[name]), goldClass: classOf(name) }]),
    ...Object.entries(ADDED).map(([name, field]) => [name, { ...field, goldClass: classOf(name) }]),
  ]);
  return { source: SNAPSHOT, datatypes: [...model.DATATYPES], seasonWindow: model.SEASON_WINDOW, fields };
}

function render(registry) {
  return `${JSON.stringify(registry, null, 2)}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const wanted = render(await goldRegistry());
  const path = repoFile(REGISTRY_FILE);
  if (process.argv.includes('--check')) {
    let held = '';
    try {
      held = readFileSync(path, 'utf8');
    } catch {
      held = '';
    }
    if (held !== wanted) {
      console.error(`${REGISTRY_FILE} is not what ${SNAPSHOT} and ADDED give: run node scripts/gold-registry.mjs`);
      process.exit(1);
    }
    console.log(`${REGISTRY_FILE}: current`);
  } else {
    writeFileSync(path, wanted);
    console.log(`wrote ${REGISTRY_FILE}`);
  }
}
