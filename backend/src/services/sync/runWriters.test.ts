/**
 * Every function by which a run writes a catalogue fact, and what decides the
 * write (ADR-0283 decision 2.1, #3350): the gate (`gate.ts`), or a reason it is
 * not the gate's to decide.
 *
 * The list is read from the code: a function under `services/`, or a step that
 * follows a run (`controllers/admin/afterRun.ts`), whose SQL writes
 * one of `FACT_TABLES`, or that calls a function of `db/` or `controllers/`
 * whose SQL does. It fails on a writer named in neither list below, so a new
 * write that does not ask the gate is seen before it merges; on a name no function answers to;
 * on a gated writer from which no call leads to its decider; and on a reason
 * that cites neither a decision nor an issue. Read by
 * names within a module and by its imports, so a writer handed in as an
 * argument is not seen.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { backendSrc } from '../../testSupport/repoFile.js';

/**
 * The tables that hold what the catalogue says of a place, a work or a record of either. A question
 * put to a curator, a run's own log and a figure a rule ranks by are none of these.
 */
const FACT_TABLES = [
  'experiences', 'source_records', 'treasures', 'experience_treasures', 'experience_treasure_placements',
  'experience_makers', 'experience_subjects', 'experience_subject_lines', 'place_periods', 'record_periods',
  'experience_treasure_periods', 'experience_treasure_period_views', 'experience_relations', 'experience_relation_periods',
  'place_seasons', 'record_listings', 'record_heritage_inscriptions', 'record_danger_periods', 'record_geometries',
  'record_addresses', 'person_portraits',
];

/** The writers the gate decides for, each with the function that asks it. */
const GATED: Record<string, string> = {
  'addedPartContents.ts:writePart': 'decide',
  'componentAreas.ts:recordComponentAreas': 'recordComponentAreas',
  'componentContentWriter.ts:writeComponentContents': 'decide',
  'componentItemRelease.ts:releaseNumberItems': 'releaseNumberItems',
  'componentLineWriter.ts:writePlan': 'underClaims',
  'experienceUpsert.ts:writeUnderLock': 'fileDiff',
  'heritageWrites.ts:writeHeritage': 'listingDecision',
  'lifetimeWrites.ts:writeLifetime': 'listVerdict',
  'makerWrites.ts:writeRunMakers': 'decideMakers',
  'museum/linkPeriodWrites.ts:writeLinkTimes': 'linkAction',
  'museum/treasureWriter.ts:writeWork': 'underClaims',
  'subjectWrites.ts:writeSubjects': 'decideLine',
};

const TAKEN = 'a curator\'s answer, not a run\'s reading (ADR-0038)';
const STATE = 'says how the record stands with its source, and writes no value a reader is shown';
const CASTS = 'a work\'s casts, each found by its own statement: a name and a point no curator claimed (ADR-0232 decision 4)';
const VIEW = 'a record\'s own view of an outline, which no gate holds: the place derives the one it shows (ADR-0232)';

/** The writers the gate does not decide for, each with why. */
const OUTSIDE: Record<string, string> = {
  'componentLineWriter.ts:writeComponentLines': 'moves the parts whose record `writePlan` moved (ADR-0287)',

  'componentLineWriter.ts:writeLineItems': 'the item that states a component\'s number, never over a curator\'s claim nor one refused for the component (ADR-0088, ADR-0301)',
  'controllers/admin/afterRun.ts:runSteps': 'joins the places that claim one item, never two a curator keeps apart (ADR-0046 decisions 2 and 4), and parts a record from a part whose item is another place, moving what it brought (ADR-0301)',
  'controllers/admin/afterRun.ts:settleItems': 'takes the item that is another place off its part, with the record it brought, on the catalogue\'s own answer, never over a curator\'s (ADR-0301)',
  'pictureRepair.ts:putPicture': 'an operator\'s act, which writes instead of asking (ADR-0043 decision 4), and never a picture a curator declined (ADR-0038)',
  'pictureRepair.ts:clearUnshowablePicture': 'an operator\'s act: a picture the product may not show goes at once (ADR-0043 decision 4)',

  'heritageWrites.ts:publishHeritage': TAKEN,
  'lifetimeWrites.ts:writeStandingInKind': TAKEN,
  'lifetimeWrites.ts:soleKindStanding': TAKEN,
  'heritageWrites.ts:acceptHeritage': TAKEN,
  'makerWrites.ts:writeTakenMakers': TAKEN,
  'subjectWrites.ts:writeTakenLines': TAKEN,
  'statementPartWriter.ts:withdrawStatementPartRecord': 'a curator takes back an answer of the catalogue (ADR-0225 decision 20)',

  'acceptedRunWrite.ts:acceptRunReadings': 'accepts what the upsert\'s gate left nobody to ask about (ADR-0287)',
  'chosenItemWebsites.ts:fillChosenItemWebsites': 'fills a website where the part shows none, off the item a curator chose, never over a curator\'s own (#3650); a published kind\'s record of the item decides (ADR-0287)',
  'componentLineWriter.ts:clearLineItems': 'takes off the items `releaseNumberItems` asked the gate about (ADR-0298)',

  'museum/linkCopies.ts:writeCopies': 'which copy of a print a museum holds, a value no curator can claim: the maintainer decided that nobody is asked (#1733)',
  'lifetimeWrites.ts:settleRoles': 'keeps every kind\'s standing as it was once one was decided (ADR-0273)',
  'spotStanding.ts:openTheSpot': 'a place whose spot is offered is open, whatever another kind\'s end says (ADR-0293)',
  'componentItemJob.ts:runComponentItemSearch': 'the catalogue\'s own answer to a candidate, never over a curator\'s (ADR-0141, ADR-0264, ADR-0271), and parts a record from a part whose item is another place, moving what it brought (ADR-0301), in the step before it (`settleFirst`)',
  'landmarkSyncService.ts:writeWorkInOnePlace': CASTS,
  'landmarkSyncService.ts:writeWorkOfCasts': CASTS,

  'componentLineWriter.ts:insertPart': 'a new part, which replaces nothing and arrives behind its record\'s own gate (ADR-0213)',
  'componentLineWriter.ts:insertLines': 'a new record, which arrives held or passed as its source is (ADR-0213)',
  'statementPartWriter.ts:insertRecord': 'a new record of a statement, which replaces nothing (ADR-0225 decision 20)',
  'museum/treasureWriter.ts:writeLink': 'a new link, which arrives held or passed as its source is (ADR-0025), and the run\'s own placement on it (ADR-0084)',
  'componentListingStarts.ts:writeStarts': 'a list\'s own dates of a part, never over a curator\'s (ADR-0217 decision 4)',

  'museum/linkWithdrawal.ts:restoreLinks': 'a work its source places here again comes back in the state it had (ADR-0021)',
  'museum/linkWithdrawal.ts:mark': 'a work its source places here no longer; one a reader sees waits for its new place (ADR-0044)',
  'experienceUpsert.ts:relistOwnMembership': `${STATE} (ADR-0020)`,
  'missingDetection.ts:markMemberships': `${STATE} (ADR-0020)`,
  'experienceUpsert.ts:moveMembershipKey': `${STATE}: its key follows Wikidata's redirect (#1895)`,
  'admission.ts:markRefused': `${STATE}: the kind's rule, which a curator's pin outranks (ADR-0024)`,
  'admission.ts:restoreAdmission': `${STATE}: the kind's rule, which a curator's pin outranks (ADR-0024)`,
  'admission.ts:markNotAdmitted': `${STATE}: the kind's rule, which a curator's pin outranks (ADR-0024)`,
  'admission.ts:filePutBackTypes': 'the type of a row a curator put back, never over a claimed one (ADR-0193)',
  'curationDecay.ts:retirePassAfterNewContent': `${STATE} (ADR-0025)`,
  'heldProposalPointer.ts:pointHeldProposalAt': 'names the run whose held change a curator is asked about (ADR-0037)',
  'heldProposalPointer.ts:clearPartsProposal': 'names the run whose held change a curator is asked about (ADR-0037)',
  'pinQuestion.ts:writePinQuestions': 'the question to a curator itself (#1367)',
  'successorProposals.ts:proposeStatedSuccessors': 'the question to a curator itself: every pair a source states waits (#3022, ADR-0225 decision 21)',

  'experienceUpsert.ts:writeOwnOutline': VIEW,
  'archaeology/refusedOutlines.ts:writeRefusedOutlines': VIEW,
  'osm/namedOutlines.ts:writeNamedOutlines': VIEW,
  'osm/partOutlines.ts:writePartOutlines': VIEW,
  'osm/partOutlines.ts:followPartOutlines': 'moves the parts to where their records\' outlines put them (ADR-0218)',
  'osm/siteOutlines.ts:writeSiteOutlines': VIEW,
  'osm/siteOutlines.ts:writeLiveSquareOutlines': VIEW,
  'osm/streetLines.ts:writeStreetLines': VIEW,
  'osm/streetLines.ts:writeLiveStreetLines': VIEW,
  'osm/liveOutlines.ts:readLiveOutlines': VIEW,
  'osm/placesOutlines.ts:readPlacesOutlines': VIEW,
  'services/dumps/osm/layerBuild.ts:linesFrom': VIEW,
  'recordAddresses.ts:writeSaidAddress': 'the address a source gives a place, a house or a place that was one: every value passes unasked, and a curator\'s own stands before it (#1193, ADR-0312 decision 4)',
  'lifeMarkers/service.ts:writeMarker': 'the map\'s address of a marker, which follows from the position already accepted and never waits (ADR-0312 decision 3)',
  'places/personPortraits.ts:refreshPortraits': 'a famous person\'s portrait, which is no fact of a place and waits for nobody (ADR-0313 decision 5)',
};

interface Fn {
  /** Its module, from `src/`. */
  file: string;
  name: string;
  /** Every name its body uses. */
  uses: ReadonlySet<string>;
  writes: boolean;
  asks: boolean;
}

const SYNC = 'services/sync/';
/** The steps that follow a run. */
const AFTER_RUN = 'controllers/admin/afterRun.ts';
const WRITES = new RegExp(`\\b(?:INSERT\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(?:${FACT_TABLES.join('|')}|\\$\\{MEMBERSHIPS\\})(?!\\w)`, 'i');

const modules = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name);
  if (entry.isDirectory()) return entry.name === 'seed' || entry.name === 'testSupport' ? [] : modules(path);
  return /(?<!\.test|\.d)\.ts$/.test(entry.name) ? [path] : [];
});

/** A statement's text without its SQL comments, which may name a write it does not make. */
const withoutComments = (sql: string) => sql.split('\n').map(line => `${line.split('--')[0]}\n`).join('');

/** The functions and constants one module declares, and the names it imports. */
function readModule(file: string, text: string): { fns: Fn[]; imports: Set<string> } {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const imports = new Set<string>();
  const fns: Fn[] = [];
  const read = (name: string, node: ts.Node) => {
    const uses = new Set<string>();
    let sql = '';
    const visit = (one: ts.Node) => {
      if (ts.isIdentifier(one)) uses.add(one.text);
      if (ts.isStringLiteralLike(one) || ts.isTemplateExpression(one)) sql += withoutComments(one.getText());
      ts.forEachChild(one, visit);
    };
    visit(node);
    uses.delete(name);
    fns.push({ file, name, uses, writes: WRITES.test(sql), asks: uses.has('gateVerdict') || uses.has('openVerdict') });
  };
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const named = statement.importClause?.namedBindings;
      if (named && ts.isNamedImports(named)) named.elements.forEach(one => imports.add(one.name.text));
    } else if (ts.isFunctionDeclaration(statement) && statement.name) read(statement.name.text, statement);
    else if (ts.isVariableStatement(statement)) statement.declarationList.declarations.forEach(one => read(one.name.getText(), one));
  }
  return { fns, imports };
}

/** The writers among `files`' functions, and whether a call leads from one to a decider that asks the gate. */
function runWriters(files: ReadonlyMap<string, string>) {
  const read = new Map([...files].map(([file, text]) => [file, readModule(file, text)]));
  const all = [...read.values()].flatMap(one => one.fns);
  const byName = new Map<string, Fn[]>();
  for (const fn of all) byName.set(fn.name, [...byName.get(fn.name) ?? [], fn]);
  const usedBy = (fn: Fn) => [...fn.uses].flatMap(name => byName.get(name) ?? [])
    .filter(one => one.file === fn.file || read.get(fn.file)!.imports.has(one.name));
  const ofARun = (fn: Fn) => fn.file.startsWith('services/') || fn.file === AFTER_RUN;
  const shared = new Set(all.filter(fn => !ofARun(fn) && fn.writes));
  // A shared function that calls a shared writer is one too: the set grows until none is added.
  for (let before = -1; before !== shared.size;) {
    before = shared.size;
    all.filter(fn => !ofARun(fn) && usedBy(fn).some(one => shared.has(one))).forEach(fn => shared.add(fn));
  }
  const writers = all.filter(fn => ofARun(fn) && (fn.writes || usedBy(fn).some(one => shared.has(one))));
  const reaches = (from: Fn, decider: string): boolean => {
    const seen = new Set([from]);
    for (const fn of seen) {
      if (fn.name === decider && fn.asks) return true;
      usedBy(fn).forEach(one => seen.add(one));
    }
    return false;
  };
  return { writers: new Map(writers.map(fn => [fn.file.replace(SYNC, '') + ':' + fn.name, fn])), reaches };
}

describe('what decides a run\'s write', () => {
  const { writers, reaches } = runWriters(new Map(modules(backendSrc).map(path => [relative(backendSrc, path), readFileSync(path, 'utf8')])));

  it('is said of every writer, once, and of nothing else', () => {
    const said = [...Object.keys(GATED), ...Object.keys(OUTSIDE)];
    expect([...writers.keys()].filter(writer => !said.includes(writer)),
      'ask gateVerdict (gate.ts) and name the writer in GATED, or say in OUTSIDE why the gate does not decide').toEqual([]);
    expect(said.filter(writer => !writers.has(writer)), 'named here, and no longer a writer').toEqual([]);
    expect(new Set(said).size).toBe(said.length);
  });

  it.each(Object.entries(GATED))('is the gate for %s, asked by %s', (writer, decider) => {
    expect(reaches(writers.get(writer)!, decider)).toBe(true);
  });

  it.each(Object.entries(OUTSIDE))('is a decision or an issue for %s', (_writer, reason) => {
    expect(reason).toMatch(/ADR-\d{4}|#\d+/);
  });

  it('is asked of a new writer, whether it spells the statement or calls a shared one', () => {
    const { writers: found, reaches: leads } = runWriters(new Map([
      ['db/makerWriter.ts', 'export const writeMakers = (c) => c.query(`INSERT INTO experience_makers (id) VALUES (1)`);'],
      ['services/sync/gate.ts', 'export const gateVerdict = () => "written";'],
      ['services/sync/a.ts', "import { writeMakers } from '../../db/makerWriter.js';\nexport function past(c) { return writeMakers(c); }"],
      ['services/sync/b.ts', 'export const spelled = (c) => c.query("UPDATE treasures SET name = $1");\nexport const reads = (c) => c.query("SELECT name FROM treasures -- UPDATE treasures");'],
      ['services/sync/c.ts', "import { gateVerdict } from './gate.js';\nconst decide = () => gateVerdict();\nexport const asked = (c) => decide() && c.query(`UPDATE ${MEMBERSHIPS} rec SET x = 1`);"],
    ]));
    expect([...found.keys()]).toEqual(['a.ts:past', 'b.ts:spelled', 'c.ts:asked']);
    expect(leads(found.get('a.ts:past')!, 'decide')).toBe(false);
    expect(leads(found.get('c.ts:asked')!, 'decide')).toBe(true);
  });
});
